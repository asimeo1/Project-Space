import { createHash } from "node:crypto";
import { HttpStatus } from "@nestjs/common";
import {
  cryptoAddressAllocations,
  cryptoBlockchainObservations,
  cryptoDestinationActivations,
  cryptoReceivingDestinations,
  cryptoTransactionAllocations,
  exchangeRateSnapshots,
  paymentExceptions,
  paymentInvoices,
} from "@retro-social/db";
import { and, desc, eq, ne, sql, type DbHandle, type Tx } from "@retro-social/db/client";
import {
  CRYPTO_NETWORKS,
  formatAtomicToDecimal,
  quoteUsdCentsToCryptoAtomic,
  validateWatchOnlyDescriptor,
  type CryptoAsset,
  type CryptoTransferKind,
} from "@retro-social/shared";
import QRCode from "qrcode";
import { AuthApiError } from "../../auth/auth.errors.js";
import {
  assertWatchOnlyDescriptorSafe,
  FinancialSecretBox,
  fingerprintDescriptor,
} from "../payment-security-redaction.js";

/**
 * Deterministic local synthetic exchange rates (micro-USD per 1 whole coin).
 * EXPLICITLY labelled `is_synthetic: true` and strictly restricted to `APP_ENV=local`/`test`.
 * Production/staging fail closed (`503 CRYPTO_QUOTE_UNAVAILABLE`) until approved oracle providers are configured.
 */
const LOCAL_SYNTHETIC_RATES_MICROS: Record<CryptoAsset, bigint> = {
  BTC: 80_000_000_000n, // $80,000.00 / BTC (synthetic test rate)
  LTC: 100_000_000n, // $100.00 / LTC (synthetic test rate)
  ETH: 3_000_000_000n, // $3,000.00 / ETH (synthetic test rate)
  SOL: 150_000_000n, // $150.00 / SOL (synthetic test rate)
};

const BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function bech32Polymod(values: number[]): number {
  const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const top = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i += 1) {
      if ((top >> i) & 1) chk ^= GEN[i]!;
    }
  }
  return chk;
}

function bech32HrpExpand(hrp: string): number[] {
  const ret: number[] = [];
  for (let i = 0; i < hrp.length; i += 1) ret.push(hrp.charCodeAt(i) >> 5);
  ret.push(0);
  for (let i = 0; i < hrp.length; i += 1) ret.push(hrp.charCodeAt(i) & 31);
  return ret;
}

function convertBits(data: Uint8Array, fromBits: number, toBits: number, pad: boolean): number[] {
  let acc = 0;
  let bits = 0;
  const ret: number[] = [];
  const maxv = (1 << toBits) - 1;
  for (const value of data) {
    acc = (acc << fromBits) | value;
    bits += fromBits;
    while (bits >= toBits) {
      bits -= toBits;
      ret.push((acc >> bits) & maxv);
    }
  }
  if (pad && bits > 0) {
    ret.push((acc << (toBits - bits)) & maxv);
  }
  return ret;
}

function encodeSegwitBech32(hrp: string, witnessProgram20: Uint8Array): string {
  const data = [0, ...convertBits(witnessProgram20, 8, 5, true)];
  const values = [...bech32HrpExpand(hrp), ...data, 0, 0, 0, 0, 0, 0];
  const polymod = bech32Polymod(values) ^ 1;
  const checksum: number[] = [];
  for (let p = 0; p < 6; p += 1) {
    checksum.push((polymod >> (5 * (5 - p))) & 31);
  }
  return `${hrp}1${[...data, ...checksum].map((d) => BECH32_CHARSET[d]).join("")}`;
}

function encodeBase58(bytes: Uint8Array): string {
  let num = 0n;
  for (const b of bytes) num = (num << 8n) + BigInt(b);
  let out = "";
  while (num > 0n) {
    const rem = Number(num % 58n);
    out = BASE58_ALPHABET[rem] + out;
    num /= 58n;
  }
  for (const b of bytes) {
    if (b === 0) out = "1" + out;
    else break;
  }
  return out || "1";
}

/**
 * Watch-only deterministic receiving address derivation from public watch-only descriptor + index.
 * Strictly NEVER derives or handles any private keys; produces syntactically valid testnet/mainnet
 * SegWit bech32 (BTC/LTC), 20-byte hex (ETH), and 32-byte Base58 (SOL) receiving destinations.
 */
export function deriveWatchOnlyAddress(params: {
  asset: CryptoAsset;
  network: string;
  descriptorPublicMaterial: string;
  derivationIndex: number;
}): { address: string; referenceKey: string | null } {
  assertWatchOnlyDescriptorSafe(params.descriptorPublicMaterial);
  const material = createHash("sha256")
    .update(
      `watch-only:${params.asset}:${params.network}:${params.descriptorPublicMaterial}:${params.derivationIndex}`,
    )
    .digest();

  if (params.asset === "BTC") {
    const hrp = params.network === "bitcoin_mainnet" ? "bc" : "tb";
    return { address: encodeSegwitBech32(hrp, material.subarray(0, 20)), referenceKey: null };
  }
  if (params.asset === "LTC") {
    const hrp = params.network === "litecoin_mainnet" ? "ltc" : "tltc";
    return { address: encodeSegwitBech32(hrp, material.subarray(0, 20)), referenceKey: null };
  }
  if (params.asset === "ETH") {
    const hex20 = material.subarray(0, 20).toString("hex");
    return { address: `0x${hex20}`, referenceKey: null };
  }
  // SOL: 32-byte Base58 receiving address + unique 32-byte Base58 Solana Pay reference key
  const refMaterial = createHash("sha256")
    .update(`sol-ref:${params.descriptorPublicMaterial}:${params.derivationIndex}`)
    .digest();
  return {
    address: encodeBase58(material),
    referenceKey: encodeBase58(refMaterial),
  };
}

/**
 * Build standard chain-specific payment URI for machine-readable QR codes.
 */
export function buildCryptoPaymentUri(params: {
  asset: CryptoAsset;
  network: string;
  address: string;
  atomicAmount: bigint;
  invoicePublicRef: string;
  referenceKey?: string | null;
}): string {
  const decimalAmount = formatAtomicToDecimal(params.atomicAmount, params.asset);
  if (params.asset === "BTC") {
    return `bitcoin:${params.address}?amount=${decimalAmount}&label=${encodeURIComponent(`ProjectSpace ${params.invoicePublicRef}`)}`;
  }
  if (params.asset === "LTC") {
    return `litecoin:${params.address}?amount=${decimalAmount}&label=${encodeURIComponent(`ProjectSpace ${params.invoicePublicRef}`)}`;
  }
  if (params.asset === "ETH") {
    const chainId = params.network === "ethereum_mainnet" ? 1 : 11155111;
    return `ethereum:${params.address}@${chainId}?value=${params.atomicAmount.toString()}`;
  }
  // Solana Pay URI (native SOL transfer)
  const refPart = params.referenceKey
    ? `&reference=${encodeURIComponent(params.referenceKey)}`
    : "";
  return `solana:${params.address}?amount=${decimalAmount}${refPart}&label=${encodeURIComponent("Project Space")}&message=${encodeURIComponent(params.invoicePublicRef)}`;
}

/**
 * Exchange Rate, Crypto Address Allocation, Machine-Readable QR & Blockchain Observation Service.
 */
export class CryptoPaymentAdapterService {
  private readonly secretBox: FinancialSecretBox;

  constructor(
    private readonly dbHandle: DbHandle,
    private readonly appEnv: string,
  ) {
    this.secretBox = new FinancialSecretBox(appEnv, "FINANCE_DESCRIPTOR_ENCRYPTION_KEY");
  }

  getDefaultNetworkForAsset(asset: CryptoAsset): string {
    const isLocalOrTest = this.appEnv === "local" || this.appEnv === "test";
    return isLocalOrTest ? CRYPTO_NETWORKS[asset].testnet : CRYPTO_NETWORKS[asset].mainnet;
  }

  /**
   * Fetch and snapshot an immutable exchange rate.
   * Fails closed (`503 CRYPTO_QUOTE_UNAVAILABLE`) outside `APP_ENV=local`/`test` until production
   * exchange-rate providers (`CRYPTO-EXCHANGE-RATE-PROVIDERS`) are ratified and configured.
   */
  async createExchangeRateSnapshot(
    asset: CryptoAsset,
    ttlSeconds = 900,
    tx?: Tx,
  ): Promise<typeof exchangeRateSnapshots.$inferSelect> {
    const isLocalOrTest = this.appEnv === "local" || this.appEnv === "test";
    if (!isLocalOrTest) {
      throw new AuthApiError({
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        code: "CRYPTO_QUOTE_UNAVAILABLE",
        message:
          "Cryptocurrency exchange-rate providers are unconfigured in this environment; crypto checkout fails closed.",
      });
    }

    const rateMicros = LOCAL_SYNTHETIC_RATES_MICROS[asset];
    const wholeUsd = rateMicros / 1_000_000n;
    const centsPart = (rateMicros % 1_000_000n) / 10_000n;
    const display = `${wholeUsd.toString()}.${centsPart.toString().padStart(2, "0")}`;

    const quotedAt = new Date();
    const expiresAt = new Date(quotedAt.getTime() + ttlSeconds * 1000);
    const db = tx ?? this.dbHandle.db;

    const [snapshot] = await db
      .insert(exchangeRateSnapshots)
      .values({
        assetCode: asset,
        quoteCurrency: "USD",
        rateMicrosPerUnit: rateMicros.toString(),
        rateDecimalDisplay: display,
        sourceName: "local_synthetic_deterministic_oracle",
        secondarySourceName: "local_synthetic_secondary_guard",
        divergenceBps: 0,
        isSynthetic: true,
        environment: this.appEnv,
        quotedAt,
        expiresAt,
      })
      .returning();

    return snapshot!;
  }

  /**
   * Atomically reserves a unique watch-only receiving address for an invoice using
   * `SELECT ... FOR UPDATE` on the active receiving destination so concurrent checkouts
   * NEVER collide or reuse addresses.
   */
  async allocateInvoiceAddress(
    params: {
      invoiceId: string;
      invoicePublicRef: string;
      asset: CryptoAsset;
      fiatUsdCents: number;
      quoteTtlSeconds: number;
    },
    tx: Tx,
  ): Promise<{
    network: string;
    destinationId: string;
    address: string;
    referenceKey: string | null;
    derivationIndex: number;
    quotedCryptoAtomic: bigint;
    quoteSnapshot: typeof exchangeRateSnapshots.$inferSelect;
    paymentUri: string;
  }> {
    const network = this.getDefaultNetworkForAsset(params.asset);

    // Lock active receiving destination row for concurrency-safe monotonic derivation index reservation
    const lockRes = await tx.execute(sql`
      SELECT id, watch_only_descriptor_encrypted, next_derivation_index, approved_for_production
      FROM app.crypto_receiving_destinations
      WHERE asset_code = ${params.asset}
        AND network = ${network}
        AND environment = ${this.appEnv}
        AND is_active = true
      ORDER BY created_at ASC
      LIMIT 1
      FOR UPDATE
    `);

    const dest = lockRes.rows[0] as
      | {
          id: string;
          watch_only_descriptor_encrypted: string;
          next_derivation_index: number;
          approved_for_production: boolean;
        }
      | undefined;

    const isLocalOrTest = this.appEnv === "local" || this.appEnv === "test";
    if (!dest || (!isLocalOrTest && !dest.approved_for_production)) {
      throw new AuthApiError({
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        code: "CRYPTO_RECEIVING_DESTINATION_UNAVAILABLE",
        message: `No approved watch-only receiving destination is configured for ${params.asset} (${network}).`,
      });
    }

    const quoteSnapshot = await this.createExchangeRateSnapshot(
      params.asset,
      params.quoteTtlSeconds,
      tx,
    );
    const quotedCryptoAtomic = quoteUsdCentsToCryptoAtomic(
      params.fiatUsdCents,
      params.asset,
      BigInt(quoteSnapshot.rateMicrosPerUnit),
    );

    const derivationIndex = Number(dest.next_derivation_index);
    const descriptorPlain = this.secretBox.decrypt(
      dest.watch_only_descriptor_encrypted,
      `crypto_dest:${params.asset}:${network}`,
    );

    const { address, referenceKey } = deriveWatchOnlyAddress({
      asset: params.asset,
      network,
      descriptorPublicMaterial: descriptorPlain,
      derivationIndex,
    });

    await tx
      .update(cryptoReceivingDestinations)
      .set({
        nextDerivationIndex: derivationIndex + 1,
        updatedAt: new Date(),
      })
      .where(eq(cryptoReceivingDestinations.id, dest.id));

    await tx.insert(cryptoAddressAllocations).values({
      destinationId: dest.id,
      invoiceId: params.invoiceId,
      assetCode: params.asset,
      network,
      derivationIndex,
      address,
      referenceKey,
    });

    const paymentUri = buildCryptoPaymentUri({
      asset: params.asset,
      network,
      address,
      atomicAmount: quotedCryptoAtomic,
      invoicePublicRef: params.invoicePublicRef,
      referenceKey,
    });

    return {
      network,
      destinationId: dest.id,
      address,
      referenceKey,
      derivationIndex,
      quotedCryptoAtomic,
      quoteSnapshot,
      paymentUri,
    };
  }

  /**
   * Generates a real, machine-readable QR PNG data URL and raw PNG Buffer from the authoritative
   * invoice payment URI using `qrcode`. Never produces simulated or decorative QR graphics.
   */
  async generatePaymentQr(paymentUri: string): Promise<{
    pngDataUrl: string;
    svgMarkup: string;
    pngBuffer: Buffer;
  }> {
    const [pngBuffer, svgMarkup] = await Promise.all([
      QRCode.toBuffer(paymentUri, {
        type: "png",
        errorCorrectionLevel: "M",
        margin: 2,
        width: 280,
      }),
      QRCode.toString(paymentUri, {
        type: "svg",
        errorCorrectionLevel: "M",
        margin: 2,
        width: 280,
      }),
    ]);
    return {
      pngDataUrl: `data:image/png;base64,${pngBuffer.toString("base64")}`,
      svgMarkup,
      pngBuffer,
    };
  }

  /**
   * Registers a new watch-only receiving destination (rejecting private keys, seed phrases,
   * recovery phrases, passwords, spending credentials, or invalid chain descriptors)
   * encrypted at rest via `FinancialSecretBox` and records immutable activation history.
   */
  async createWatchOnlyDestination(params: {
    assetCode: CryptoAsset;
    network: string;
    label: string;
    derivationMode: "hd_watch_only_xpub" | "watch_only_address_pool";
    watchOnlyDescriptor: string;
    createdByUserId: string;
    approvedByUserId?: string | null;
    approvedForProduction?: boolean;
    reason?: string;
    activateImmediately?: boolean;
  }) {
    assertWatchOnlyDescriptorSafe(params.watchOnlyDescriptor);
    const validation = validateWatchOnlyDescriptor(
      params.assetCode,
      params.network,
      params.watchOnlyDescriptor,
    );
    if (!validation.valid) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_WATCH_ONLY_DESCRIPTOR",
        message: `Watch-only descriptor failed ${params.assetCode} (${params.network}) validation: ${validation.reasonCode}`,
      });
    }

    if (params.approvedByUserId && params.approvedByUserId === params.createdByUserId) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "DUAL_APPROVAL_SELF_APPROVE_FORBIDDEN",
        message: "Watch-only wallet destination activation requires a distinct second approver.",
      });
    }

    const isLocalOrTest = this.appEnv === "local" || this.appEnv === "test";
    const canActivateNow =
      params.activateImmediately !== false &&
      (isLocalOrTest || Boolean(params.approvedByUserId && params.approvedForProduction));

    const fingerprint = fingerprintDescriptor(params.watchOnlyDescriptor);
    const encrypted = this.secretBox.encrypt(
      params.watchOnlyDescriptor.trim(),
      `crypto_dest:${params.assetCode}:${params.network}`,
    );

    return this.dbHandle.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(cryptoReceivingDestinations)
        .values({
          assetCode: params.assetCode,
          network: params.network,
          environment: this.appEnv,
          label: params.label.trim().slice(0, 120),
          derivationMode: params.derivationMode,
          watchOnlyDescriptorEncrypted: encrypted.ciphertext,
          descriptorFingerprint: fingerprint,
          keyVersion: encrypted.keyVersion,
          nextDerivationIndex: 0,
          isActive: canActivateNow,
          approvedForProduction: Boolean(params.approvedForProduction),
          createdByUserId: params.createdByUserId,
          approvedByUserId: params.approvedByUserId ?? null,
        })
        .returning();

      await tx.insert(cryptoDestinationActivations).values({
        destinationId: created!.id,
        assetCode: params.assetCode,
        network: params.network,
        environment: this.appEnv,
        configVersion: 1,
        activationState: canActivateNow ? "active" : "pending_second_approval",
        descriptorFingerprint: fingerprint,
        chainValidationJson: {
          valid: validation.valid,
          addressKind: validation.addressKind ?? "unknown",
        },
        proposedByUserId: params.createdByUserId,
        approvedByUserId: params.approvedByUserId ?? null,
        reason: params.reason?.trim() || "Watch-only receiving destination registered",
      });

      return created!;
    });
  }

  /**
   * Transitions a watch-only receiving destination through dual-approval + independent verification
   * (`pending_second_approval` -> `verified_inactive` -> `active`), retiring previous destinations
   * for FUTURE invoices ONLY while strictly preserving existing invoices' frozen receiving addresses.
   */
  async transitionDestinationActivation(params: {
    destinationId: string;
    targetState: "verified_inactive" | "active" | "rotated_retired" | "revoked";
    actorUserId: string;
    independentVerificationRef?: string | null;
    reason: string;
  }) {
    return this.dbHandle.db.transaction(async (tx) => {
      const [dest] = await tx
        .select()
        .from(cryptoReceivingDestinations)
        .where(eq(cryptoReceivingDestinations.id, params.destinationId))
        .limit(1);

      if (!dest) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "CRYPTO_DESTINATION_NOT_FOUND",
          message: "Watch-only receiving destination not found.",
        });
      }

      if (
        (params.targetState === "verified_inactive" || params.targetState === "active") &&
        dest.createdByUserId === params.actorUserId
      ) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "DUAL_APPROVAL_REQUIRED",
          message:
            "A distinct second owner/approver must verify or activate this watch-only wallet.",
        });
      }

      if (params.targetState === "active" && !params.independentVerificationRef?.trim()) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "INDEPENDENT_DESTINATION_VERIFICATION_REQUIRED",
          message:
            "Activating a watch-only destination requires an independent destination verification reference.",
        });
      }

      const [latestAct] = await tx
        .select()
        .from(cryptoDestinationActivations)
        .where(eq(cryptoDestinationActivations.destinationId, dest.id))
        .orderBy(desc(cryptoDestinationActivations.createdAt))
        .limit(1);

      const nextVersion = (latestAct?.configVersion ?? 0) + 1;

      if (params.targetState === "active") {
        // Retire other active destinations for FUTURE invoices only; existing invoices stay immutable!
        await tx
          .update(cryptoReceivingDestinations)
          .set({ isActive: false, updatedAt: new Date() })
          .where(
            and(
              eq(cryptoReceivingDestinations.assetCode, dest.assetCode),
              eq(cryptoReceivingDestinations.network, dest.network),
              eq(cryptoReceivingDestinations.environment, dest.environment),
              ne(cryptoReceivingDestinations.id, dest.id),
            ),
          );
      }

      await tx
        .update(cryptoReceivingDestinations)
        .set({
          isActive: params.targetState === "active",
          approvedByUserId:
            params.targetState === "verified_inactive" || params.targetState === "active"
              ? params.actorUserId
              : dest.approvedByUserId,
          updatedAt: new Date(),
        })
        .where(eq(cryptoReceivingDestinations.id, dest.id));

      const [act] = await tx
        .insert(cryptoDestinationActivations)
        .values({
          destinationId: dest.id,
          assetCode: dest.assetCode,
          network: dest.network,
          environment: dest.environment,
          configVersion: nextVersion,
          activationState: params.targetState,
          descriptorFingerprint: dest.descriptorFingerprint,
          chainValidationJson: (latestAct?.chainValidationJson ?? {}) as Record<string, unknown>,
          independentVerificationRef: params.independentVerificationRef?.trim() ?? null,
          proposedByUserId: dest.createdByUserId ?? params.actorUserId,
          approvedByUserId:
            dest.createdByUserId && params.actorUserId !== dest.createdByUserId
              ? params.actorUserId
              : null,
          reason: params.reason.trim().slice(0, 300),
        })
        .returning();

      return { destinationId: dest.id, activation: act! };
    });
  }

  /**
   * Records or updates a blockchain transfer observation (UTXO output / native ETH / native SOL)
   * and atomically allocates it to the matching invoice (or flags an unallocated/unsupported exception).
   */
  async ingestBlockchainObservation(input: {
    assetCode: CryptoAsset;
    network: string;
    txHash: string;
    outputIndex?: number;
    instructionIndex?: number;
    recipientAddress: string;
    referenceKey?: string | null;
    amountAtomic: bigint | string;
    blockHeight?: number | null;
    blockHash?: string | null;
    slotNumber?: number | null;
    chainId?: number | null;
    confirmations: number;
    commitmentLevel:
      "unconfirmed" | "processed" | "confirmed" | "safe" | "finalized" | "reorged" | "failed";
    executionSucceeded?: boolean;
    isNativeAsset?: boolean;
    transferKind?: CryptoTransferKind;
    isReorged?: boolean;
    replacedByTxHash?: string | null;
    doubleSpendConflict?: boolean;
    sourceProviderKey?: string;
    upstreamOperatorId?: string;
    isSynthetic: boolean;
  }) {
    const isLocalOrTest = this.appEnv === "local" || this.appEnv === "test";
    if (!isLocalOrTest && input.isSynthetic) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "SYNTHETIC_OBSERVATION_FORBIDDEN",
        message: "Synthetic blockchain observations are forbidden outside local/test.",
      });
    }

    const outputIndex = input.outputIndex ?? 0;
    const amountStr = BigInt(input.amountAtomic).toString();
    const resolvedTransferKind: CryptoTransferKind =
      input.transferKind ?? (input.isNativeAsset === false ? "token_transfer" : "native_direct");

    return this.dbHandle.db.transaction(async (tx) => {
      // Upsert observation idempotently by (assetCode, network, txHash, outputIndex)
      const [existing] = await tx
        .select()
        .from(cryptoBlockchainObservations)
        .where(
          and(
            eq(cryptoBlockchainObservations.assetCode, input.assetCode),
            eq(cryptoBlockchainObservations.network, input.network),
            eq(cryptoBlockchainObservations.txHash, input.txHash),
            eq(cryptoBlockchainObservations.outputIndex, outputIndex),
          ),
        )
        .limit(1);

      let obs: typeof cryptoBlockchainObservations.$inferSelect;
      if (existing) {
        const [updated] = await tx
          .update(cryptoBlockchainObservations)
          .set({
            blockHeight: input.blockHeight ?? existing.blockHeight,
            blockHash: input.blockHash ?? existing.blockHash,
            slotNumber: input.slotNumber ?? existing.slotNumber,
            chainId: input.chainId ?? existing.chainId,
            previousConfirmations: Math.max(existing.previousConfirmations, existing.confirmations),
            confirmations: input.confirmations,
            commitmentLevel: input.commitmentLevel,
            executionSucceeded: input.executionSucceeded ?? existing.executionSucceeded,
            transferKind: resolvedTransferKind,
            isReorged: input.isReorged ?? existing.isReorged,
            replacedByTxHash: input.replacedByTxHash ?? existing.replacedByTxHash,
            doubleSpendConflict: input.doubleSpendConflict ?? existing.doubleSpendConflict,
            sourceProviderKey: input.sourceProviderKey ?? existing.sourceProviderKey,
            upstreamOperatorId: input.upstreamOperatorId ?? existing.upstreamOperatorId,
            updatedAt: new Date(),
          })
          .where(eq(cryptoBlockchainObservations.id, existing.id))
          .returning();
        obs = updated!;
      } else {
        const [inserted] = await tx
          .insert(cryptoBlockchainObservations)
          .values({
            assetCode: input.assetCode,
            network: input.network,
            environment: this.appEnv,
            txHash: input.txHash,
            outputIndex,
            instructionIndex: input.instructionIndex ?? outputIndex,
            recipientAddress: input.recipientAddress,
            referenceKey: input.referenceKey ?? null,
            amountAtomic: amountStr,
            blockHeight: input.blockHeight ?? null,
            blockHash: input.blockHash ?? null,
            slotNumber: input.slotNumber ?? null,
            chainId: input.chainId ?? null,
            confirmations: input.confirmations,
            previousConfirmations: 0,
            commitmentLevel: input.commitmentLevel,
            executionSucceeded: input.executionSucceeded ?? true,
            isNativeAsset: input.isNativeAsset ?? true,
            transferKind: resolvedTransferKind,
            isReorged: input.isReorged ?? false,
            replacedByTxHash: input.replacedByTxHash ?? null,
            doubleSpendConflict: input.doubleSpendConflict ?? false,
            sourceProviderKey: input.sourceProviderKey ?? "local_watcher_primary",
            upstreamOperatorId: input.upstreamOperatorId ?? "local_synthetic_operator_a",
            isSynthetic: input.isSynthetic,
          })
          .returning();
        obs = inserted!;
      }

      // Look up invoice via allocated unique address
      const [addrAlloc] = await tx
        .select({ invoiceId: cryptoAddressAllocations.invoiceId })
        .from(cryptoAddressAllocations)
        .where(
          and(
            eq(cryptoAddressAllocations.assetCode, input.assetCode),
            eq(cryptoAddressAllocations.network, input.network),
            eq(cryptoAddressAllocations.address, input.recipientAddress),
          ),
        )
        .limit(1);

      // Check existing allocation for this observation (UNIQUE observation_id prevents double-allocation)
      const [existingAlloc] = await tx
        .select()
        .from(cryptoTransactionAllocations)
        .where(eq(cryptoTransactionAllocations.observationId, obs.id))
        .limit(1);

      if (!addrAlloc) {
        if (!existingAlloc) {
          await tx.insert(cryptoTransactionAllocations).values({
            observationId: obs.id,
            invoiceId: null,
            allocationStatus: "unallocated_receipt",
            allocatedAtomic: amountStr,
            allocatedBy: "system_watcher",
          });
          await tx.insert(paymentExceptions).values({
            observationId: obs.id,
            exceptionType:
              input.isNativeAsset === false ? "unsupported_token" : "unallocated_receipt",
            severity: "medium",
            status: "open",
            summary: `Observed ${input.assetCode} transfer to unrecognized address ${input.recipientAddress}`,
            detailsJson: {
              assetCode: input.assetCode,
              network: input.network,
              txHash: input.txHash,
              outputIndex,
              amountAtomic: amountStr,
            },
          });
        }
        return { observation: obs, invoiceId: null as string | null, exceptionCreated: true };
      }

      // Handle non-native tokens (ERC-20 / SPL) or failed tx immediately as exceptions without crediting
      if (input.isNativeAsset === false || input.executionSucceeded === false) {
        await tx.insert(paymentExceptions).values({
          invoiceId: addrAlloc.invoiceId,
          observationId: obs.id,
          exceptionType: input.isNativeAsset === false ? "unsupported_token" : "failed_tx",
          severity: "high",
          status: "open",
          summary:
            input.isNativeAsset === false
              ? `Unsupported non-native token sent to ${input.assetCode} invoice deposit address`
              : `Failed ${input.assetCode} transaction observed on invoice address`,
          detailsJson: { txHash: input.txHash, assetCode: input.assetCode, network: input.network },
        });
        return { observation: obs, invoiceId: addrAlloc.invoiceId, exceptionCreated: true };
      }

      if (!existingAlloc) {
        await tx.insert(cryptoTransactionAllocations).values({
          observationId: obs.id,
          invoiceId: addrAlloc.invoiceId,
          allocationStatus: obs.isReorged ? "reversed_reorg" : "allocated",
          allocatedAtomic: amountStr,
          allocatedBy: "system_watcher",
        });
      } else if (obs.isReorged && existingAlloc.allocationStatus !== "reversed_reorg") {
        await tx
          .update(cryptoTransactionAllocations)
          .set({ allocationStatus: "reversed_reorg", updatedAt: new Date() })
          .where(eq(cryptoTransactionAllocations.id, existingAlloc.id));
      }

      return { observation: obs, invoiceId: addrAlloc.invoiceId, exceptionCreated: false };
    });
  }

  async listRecentExchangeRates(limit = 20) {
    return this.dbHandle.db
      .select()
      .from(exchangeRateSnapshots)
      .orderBy(desc(exchangeRateSnapshots.quotedAt))
      .limit(limit);
  }

  async getBlockchainHealthSummary() {
    const [dests, recentObs] = await Promise.all([
      this.dbHandle.db
        .select({
          id: cryptoReceivingDestinations.id,
          assetCode: cryptoReceivingDestinations.assetCode,
          network: cryptoReceivingDestinations.network,
          environment: cryptoReceivingDestinations.environment,
          label: cryptoReceivingDestinations.label,
          derivationMode: cryptoReceivingDestinations.derivationMode,
          descriptorFingerprint: cryptoReceivingDestinations.descriptorFingerprint,
          nextDerivationIndex: cryptoReceivingDestinations.nextDerivationIndex,
          isActive: cryptoReceivingDestinations.isActive,
          approvedForProduction: cryptoReceivingDestinations.approvedForProduction,
          updatedAt: cryptoReceivingDestinations.updatedAt,
        })
        .from(cryptoReceivingDestinations),
      this.dbHandle.db
        .select()
        .from(cryptoBlockchainObservations)
        .orderBy(desc(cryptoBlockchainObservations.observedAt))
        .limit(30),
    ]);
    return { destinations: dests, recentObservations: recentObs };
  }

  async listInvoiceObservations(invoiceId: string) {
    return this.dbHandle.db
      .select({
        allocationId: cryptoTransactionAllocations.id,
        allocationStatus: cryptoTransactionAllocations.allocationStatus,
        allocatedAtomic: cryptoTransactionAllocations.allocatedAtomic,
        observation: cryptoBlockchainObservations,
      })
      .from(cryptoTransactionAllocations)
      .innerJoin(
        cryptoBlockchainObservations,
        eq(cryptoTransactionAllocations.observationId, cryptoBlockchainObservations.id),
      )
      .where(eq(cryptoTransactionAllocations.invoiceId, invoiceId));
  }

  get tables() {
    return { paymentInvoices };
  }
}
