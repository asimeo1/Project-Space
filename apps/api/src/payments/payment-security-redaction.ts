import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { detectForbiddenPrivateKeyMaterial } from "@retro-social/shared";

const SENSITIVE_KEY_RE =
  /(?:secret|token|password|private|mnemonic|seed|pan|card|cvv|cvc|iban|routing|xprv|tprv|wif|authorization|cookie|signature_secret|webhook_secret|bot_token)/i;

const CARD_PAN_RE = /\b(?:\d[ -]*?){13,19}\b/g;

/**
 * Recursively redacts any sensitive financial, credential, or card-like payload fields
 * prior to logging or persisting audit/event summaries.
 */
export function redactFinancialPayload(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[truncated]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    if (detectForbiddenPrivateKeyMaterial(value, { allowTxHash64Hex: true })) {
      return "[REDACTED_KEY_MATERIAL]";
    }
    return value.replace(CARD_PAN_RE, "[REDACTED_NUMBER]").slice(0, 1000);
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => redactFinancialPayload(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 60)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactFinancialPayload(v, depth + 1);
      }
    }
    return out;
  }
  return "[unsupported]";
}

/**
 * Validates that a watch-only receiving descriptor contains ZERO private keys or seed phrases.
 */
export function assertWatchOnlyDescriptorSafe(descriptor: string): void {
  const trimmed = descriptor.trim();
  if (trimmed.length < 16 || trimmed.length > 512) {
    throw new Error("Watch-only descriptor must be between 16 and 512 characters.");
  }
  const violation = detectForbiddenPrivateKeyMaterial(trimmed, { allowTxHash64Hex: false });
  if (violation) {
    throw new Error(`Private key or seed material is strictly forbidden (${violation}).`);
  }
  const forbiddenPrefixes = ["xprv", "yprv", "zprv", "tprv", "uprv", "vprv", "Ltpv", "Mtpv"];
  for (const p of forbiddenPrefixes) {
    if (trimmed.includes(p)) {
      throw new Error(`Private extended key prefix "${p}" is strictly forbidden.`);
    }
  }
}

export function fingerprintDescriptor(descriptor: string): string {
  return createHash("sha256").update(descriptor.trim()).digest("hex").slice(0, 16);
}

/**
 * Separated AES-256-GCM encryption for watch-only wallet descriptors and Discord OAuth tokens.
 * Fails closed outside `APP_ENV=local` / `test` unless an explicit dedicated key env var is supplied.
 */
export class FinancialSecretBox {
  private readonly keyBytes: Buffer | null;
  private readonly keyVersion: string;

  constructor(
    private readonly appEnv: string,
    envVarName: "FINANCE_DESCRIPTOR_ENCRYPTION_KEY" | "DISCORD_TOKEN_ENCRYPTION_KEY",
    env: NodeJS.ProcessEnv = process.env,
  ) {
    const raw = env[envVarName]?.trim();
    if (raw && raw.length >= 32) {
      this.keyBytes = createHash("sha256").update(`${envVarName}:${raw}`).digest();
      this.keyVersion = "env-v1";
    } else if (appEnv === "local" || appEnv === "test") {
      // Strictly local/test deterministic key — never used in staging/production
      this.keyBytes = createHash("sha256")
        .update(`local-dev-only:${envVarName}:project-space-p10`)
        .digest();
      this.keyVersion = "local-v1";
    } else {
      this.keyBytes = null;
      this.keyVersion = "unconfigured";
    }
  }

  isConfigured(): boolean {
    return this.keyBytes !== null;
  }

  getKeyVersion(): string {
    return this.keyVersion;
  }

  encrypt(plaintext: string, aad: string): { ciphertext: string; keyVersion: string } {
    if (!this.keyBytes) {
      throw new Error(
        `FinancialSecretBox unconfigured in APP_ENV=${this.appEnv}; refusing plaintext storage.`,
      );
    }
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.keyBytes, iv);
    cipher.setAAD(Buffer.from(aad, "utf8"));
    const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
      ciphertext: `enc:v1:${iv.toString("base64")}:${tag.toString("base64")}:${enc.toString("base64")}`,
      keyVersion: this.keyVersion,
    };
  }

  decrypt(payload: string, aad: string): string {
    if (
      payload.startsWith("watch_only_local_synthetic:") &&
      (this.appEnv === "local" || this.appEnv === "test")
    ) {
      return payload.slice("watch_only_local_synthetic:".length);
    }
    if (!this.keyBytes) {
      throw new Error(`FinancialSecretBox unconfigured in APP_ENV=${this.appEnv}.`);
    }
    const parts = payload.split(":");
    if (parts.length !== 5 || parts[0] !== "enc" || parts[1] !== "v1") {
      throw new Error("Malformed encrypted financial secret payload.");
    }
    const iv = Buffer.from(parts[2]!, "base64");
    const tag = Buffer.from(parts[3]!, "base64");
    const data = Buffer.from(parts[4]!, "base64");
    const decipher = createDecipheriv("aes-256-gcm", this.keyBytes, iv);
    decipher.setAAD(Buffer.from(aad, "utf8"));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  }
}
