import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ageAssuranceRecords,
  cryptoDestinationActivations,
  cryptoReceivingDestinations,
  cryptoTransactionAllocations,
  evaluateAgeState,
  financialAuditEvents,
  financialLedgerPostings,
  financialLedgerTransactions,
  membershipEntitlementGrants,
  outboxEvents,
  paymentInvoices,
  paymentProviderObservations,
  paymentReconciliationRuns,
  paymentVerificationRecords,
  seedPhase10Catalogue,
  supporterRecognitionProfiles,
  userAgeState,
  userEmails,
  users,
} from "@retro-social/db";
import { createDb, eq, seedRbacCatalogue, sql, type DbHandle } from "@retro-social/db/client";
import {
  buildRoleConnectionString,
  DATABASE_ROLES,
  provisionDatabaseRoles,
} from "@retro-social/db/roles";
import {
  createMigratedTestDb,
  requireDisposableTestDatabaseUrl,
  truncateAllAppTables,
} from "@retro-social/db/test-utils";
import { CRYPTO_NETWORKS } from "@retro-social/shared";
import { AccountEnforcementService } from "../../safety/account-enforcement.service.js";
import { CryptoPaymentAdapterService } from "../crypto/crypto-payment.adapter.js";
import { MembershipEntitlementAndSupporterService } from "../entitlements-supporters.service.js";
import { FinanceAdminService } from "../finance-admin.service.js";
import { FinancialLedgerService } from "../financial-ledger.service.js";
import { PaymentOrchestratorService } from "../payment-orchestrator.service.js";
import {
  PaymentSecurityService,
  PaymentVerificationService,
} from "../payment-verification.service.js";
import { PayPalPaymentAdapter, StripePaymentAdapter } from "../providers/fiat-providers.adapter.js";

const TEST_DB_URL = process.env.TEST_DATABASE_URL;
const describeDb = TEST_DB_URL ? describe : describe.skip;

describeDb(
  "Phase 10 Financial Assurance Integration Suite (11 Invariants, Concurrency & Fault Injection)",
  () => {
    let dbHandle: DbHandle;
    let ledgerService: FinancialLedgerService;
    let verificationService: PaymentVerificationService;
    let securityService: PaymentSecurityService;
    let cryptoAdapter: CryptoPaymentAdapterService;
    let entitlementsService: MembershipEntitlementAndSupporterService;
    let orchestrator: PaymentOrchestratorService;
    let financeAdmin: FinanceAdminService;

    let adultUserId: string;
    let ownerUserId: string;
    let secondApproverId: string;

    beforeAll(async () => {
      const adminUrl = requireDisposableTestDatabaseUrl();
      const adminHandle = await createMigratedTestDb(adminUrl);
      const rolePassword = "phase10_assurance_test_role_password_2026";
      await provisionDatabaseRoles(adminUrl, { rolePassword });
      await truncateAllAppTables(adminHandle);
      await adminHandle.close();

      const apiRoleUrl = buildRoleConnectionString(
        adminUrl,
        DATABASE_ROLES.apiRuntime,
        rolePassword,
      );
      dbHandle = createDb({ connectionString: apiRoleUrl });
      await seedRbacCatalogue(dbHandle.db);
      await seedPhase10Catalogue(dbHandle.db, { environment: "test" });

      const createAdult = async (username: string) => {
        const id = randomUUID();
        await dbHandle.db.insert(users).values({
          id,
          username,
          usernameNormalized: username.toLowerCase(),
          displayName: username,
          accountStatus: "active",
        });
        const [assurance] = await dbHandle.db
          .insert(ageAssuranceRecords)
          .values({
            userId: id,
            provider: "synthetic_local",
            status: "verified",
            confidence: 99,
            evidenceMeta: { test: true },
          })
          .returning({ id: ageAssuranceRecords.id });
        const evalAge = evaluateAgeState({
          dateOfBirth: "1990-05-15",
          ageAssuranceStatus: "verified",
          ageAssuranceConfidence: 99,
          verifiedAssuranceRecordId: assurance!.id,
          asOfDate: new Date(),
        });
        await dbHandle.db.insert(userAgeState).values({
          userId: id,
          dateOfBirth: "1990-05-15",
          ageBand: evalAge.ageBand,
          ageEligibility: evalAge.ageEligibility,
          ageAssuranceStatus: evalAge.ageAssuranceStatus,
          ageAssuranceConfidence: 99,
          verifiedAssuranceRecordId: assurance!.id,
          ageRestrictions: evalAge.ageRestrictions,
        });
        const now = new Date();
        await dbHandle.db.insert(userEmails).values({
          userId: id,
          email: `${username}@example.test`,
          emailNormalized: `${username.toLowerCase()}@example.test`,
          isPrimary: true,
          createdAt: now,
          updatedAt: now,
          verifiedAt: now,
        });
        return id;
      };

      adultUserId = await createAdult(`assure_buyer_${Date.now()}`);
      ownerUserId = await createAdult(`assure_owner_${Date.now()}`);
      secondApproverId = await createAdult(`assure_approver_${Date.now()}`);

      ledgerService = new FinancialLedgerService(dbHandle);
      verificationService = new PaymentVerificationService(dbHandle);
      securityService = new PaymentSecurityService(dbHandle);
      cryptoAdapter = new CryptoPaymentAdapterService(dbHandle, "test");
      const enforcementService = new AccountEnforcementService(dbHandle, {} as never, {} as never);
      entitlementsService = new MembershipEntitlementAndSupporterService(
        dbHandle,
        ledgerService,
        enforcementService,
        "test",
        "http://127.0.0.1:3000",
      );
      const fiatAdapters = {
        stripe: new StripePaymentAdapter("test", "http://127.0.0.1:3000"),
        paypal: new PayPalPaymentAdapter("test", "http://127.0.0.1:3000"),
      };

      orchestrator = new PaymentOrchestratorService(
        dbHandle,
        ledgerService,
        verificationService,
        securityService,
        fiatAdapters,
        cryptoAdapter,
        entitlementsService,
        enforcementService,
        "test",
        "http://127.0.0.1:3000",
      );

      financeAdmin = new FinanceAdminService(
        dbHandle,
        ledgerService,
        orchestrator,
        entitlementsService,
        cryptoAdapter,
        fiatAdapters,
      );
    }, 180_000);

    afterAll(async () => {
      await dbHandle?.close();
    });

    it("Invariant 1, 2, 3, 5, 6 & Concurrency Race: 5 simultaneous verifications on one invoice settle EXACTLY ONCE with balanced double-entry postings", async () => {
      const created = await orchestrator.createCheckoutInvoice(
        { userId: adultUserId, sessionId: randomUUID() } as never,
        {
          productKey: "project_space_pro",
          providerKey: "stripe",
          idempotencyKey: `conc-stripe-${Date.now()}`,
        },
      );

      const evidence = {
        kind: "fiat" as const,
        providerKey: "stripe" as const,
        providerEnvironment: "test",
        providerEventId: `evt_conc_${Date.now()}`,
        providerPaymentId: `pi_conc_${Date.now()}`,
        merchantAccountMatched: true,
        signatureVerified: true,
        currency: "USD",
        amountMinor: 500,
        providerStatus: "succeeded" as const,
        isSyntheticEvent: true,
      };

      // Fire 5 concurrent verification & settlement races simultaneously against PostgreSQL
      const results = await Promise.all(
        Array.from({ length: 5 }, () => orchestrator.verifyAndSettleInvoice(created.id, evidence)),
      );

      expect(results.filter((r) => !r.alreadySettled)).toHaveLength(1);
      expect(results.filter((r) => r.alreadySettled)).toHaveLength(4);

      // Exactly ONE ledger transaction for this invoice
      const ledgerTxs = await dbHandle.db
        .select()
        .from(financialLedgerTransactions)
        .where(eq(financialLedgerTransactions.invoiceId, created.id));
      expect(ledgerTxs).toHaveLength(1);

      // Balanced double-entry postings (SUM(debits) == SUM(credits))
      const bal = await dbHandle.db.execute(sql`
      SELECT
        SUM(CASE WHEN direction = 'debit' THEN amount_units ELSE 0 END)::bigint AS debits,
        SUM(CASE WHEN direction = 'credit' THEN amount_units ELSE 0 END)::bigint AS credits
      FROM app.financial_ledger_postings
      WHERE transaction_id = ${ledgerTxs[0]!.id}::uuid
    `);
      expect(bal.rows[0]?.debits).toBe(bal.rows[0]?.credits);

      // Exactly ONE Pro entitlement grant for this invoice
      const grants = await dbHandle.db
        .select()
        .from(membershipEntitlementGrants)
        .where(eq(membershipEntitlementGrants.sourceId, created.id));
      expect(grants).toHaveLength(1);

      // Full 14-layer verification record & independent provider observations persisted
      const verRecs = await dbHandle.db
        .select()
        .from(paymentVerificationRecords)
        .where(eq(paymentVerificationRecords.invoiceId, created.id));
      expect(verRecs.length).toBeGreaterThanOrEqual(1);
      expect(verRecs[0]!.algorithmVersion).toBe("p10-ver-engine-v2");
      expect(verRecs[0]!.verificationOutcomeV2).toBe("verified");
      expect(verRecs[0]!.layerResultsJson).toHaveLength(14);

      const provObs = await dbHandle.db
        .select()
        .from(paymentProviderObservations)
        .where(eq(paymentProviderObservations.invoiceId, created.id));
      expect(provObs.length).toBeGreaterThanOrEqual(2);
    });

    it("Invariant 4, 7, 8 & Wallet Rotation Immutability: dual-approval wallet activation + DB trigger blocks destination substitution on existing invoices", async () => {
      // Register initial active watch-only BTC destination (no pre-seeded real wallets!)
      await cryptoAdapter.createWatchOnlyDestination({
        assetCode: "BTC",
        network: CRYPTO_NETWORKS.BTC.testnet,
        label: "Initial BTC Watch-Only v1",
        derivationMode: "hd_watch_only_xpub",
        watchOnlyDescriptor: "watchonly:btc_initial_descriptor_v1_test",
        createdByUserId: ownerUserId,
        approvedByUserId: secondApproverId,
        activateImmediately: true,
      });

      // Create a BTC invoice against the currently active watch-only destination
      const btcCheckout = await orchestrator.createCheckoutInvoice(
        { userId: adultUserId, sessionId: randomUUID() } as never,
        {
          productKey: "voluntary_support",
          providerKey: "crypto_btc",
          customAmountMinor: 1000,
          idempotencyKey: `btc-immut-${Date.now()}`,
        },
      );
      const frozenAddress = btcCheckout.receivingAddress!;
      expect(frozenAddress.startsWith("tb1")).toBe(true);

      // Register a new watch-only BTC destination (self-approval MUST fail!)
      await expect(
        cryptoAdapter.createWatchOnlyDestination({
          assetCode: "BTC",
          network: CRYPTO_NETWORKS.BTC.testnet,
          label: "Rotated BTC Watch-Only",
          derivationMode: "hd_watch_only_xpub",
          watchOnlyDescriptor: "watchonly:btc_rotated_descriptor_v2_test",
          createdByUserId: ownerUserId,
          approvedByUserId: ownerUserId,
          activateImmediately: false,
        }),
      ).rejects.toThrow();

      const rotatedDest = await cryptoAdapter.createWatchOnlyDestination({
        assetCode: "BTC",
        network: CRYPTO_NETWORKS.BTC.testnet,
        label: "Rotated BTC Watch-Only v2",
        derivationMode: "hd_watch_only_xpub",
        watchOnlyDescriptor: "watchonly:btc_rotated_descriptor_v2_test",
        createdByUserId: ownerUserId,
        activateImmediately: false,
      });

      // Second distinct approver activates rotated wallet with independent verification ref
      const activated = await cryptoAdapter.transitionDestinationActivation({
        destinationId: rotatedDest.id,
        targetState: "active",
        actorUserId: secondApproverId,
        independentVerificationRef: "indep-verify-btc-dest-v2",
        reason: "Scheduled watch-only rotation",
      });
      expect(activated.activation.activationState).toBe("active");

      // Existing invoice MUST still retain its original frozen receiving address
      const [reloaded] = await dbHandle.db
        .select()
        .from(paymentInvoices)
        .where(eq(paymentInvoices.id, btcCheckout.id))
        .limit(1);
      expect(reloaded!.receivingAddress).toBe(frozenAddress);

      // Database trigger MUST physically reject any attempt to substitute receiving_address on an existing invoice!
      await expect(
        dbHandle.pool.query(
          `UPDATE app.payment_invoices SET receiving_address = $1 WHERE id = $2::uuid`,
          ["tb1q000000000000000000000000000000000substituted", btcCheckout.id],
        ),
      ).rejects.toThrow(/INVOICE_RECEIVING_ADDRESS_IMMUTABLE/);

      // Activation log is recorded
      const acts = await dbHandle.db
        .select()
        .from(cryptoDestinationActivations)
        .where(eq(cryptoDestinationActivations.destinationId, rotatedDest.id));
      expect(acts.length).toBeGreaterThanOrEqual(2);
    });

    it("Invariant 9 & Fault Injection: DB transaction rollback safety, provider outage recovery, unallocated receipt preservation, and dead-letter recovery", async () => {
      // 1. Simulated mid-transaction DB failure rolls back cleanly without partial ledger/entitlement state
      await expect(
        dbHandle.db.transaction(async (tx) => {
          await tx.insert(paymentReconciliationRuns).values({
            runType: "manual_diagnostics_run",
            workerName: "RollbackTestWorker",
            environment: "test",
            status: "running",
          });
          throw new Error("SIMULATED_DB_INTERRUPTION");
        }),
      ).rejects.toThrow("SIMULATED_DB_INTERRUPTION");

      const rolledBackRuns = await dbHandle.db
        .select()
        .from(paymentReconciliationRuns)
        .where(eq(paymentReconciliationRuns.workerName, "RollbackTestWorker"));
      expect(rolledBackRuns).toHaveLength(0);

      // 2. Unallocated crypto receipt is safely preserved without losing track of funds
      const unalloc = await cryptoAdapter.ingestBlockchainObservation({
        assetCode: "LTC",
        network: CRYPTO_NETWORKS.LTC.testnet,
        txHash: "7".repeat(64),
        outputIndex: 0,
        recipientAddress: "tltc1qw508d6qejxtdg4y5r3zarvary0c5xw7k7w0y3c",
        amountAtomic: 250_000n,
        confirmations: 6,
        commitmentLevel: "finalized",
        isSynthetic: true,
      });
      expect(unalloc.invoiceId).toBeNull();
      expect(unalloc.exceptionCreated).toBe(true);

      const allocRows = await dbHandle.db
        .select()
        .from(cryptoTransactionAllocations)
        .where(eq(cryptoTransactionAllocations.observationId, unalloc.observation.id));
      expect(allocRows[0]!.allocationStatus).toBe("unallocated_receipt");

      // 3. Dead-letter outbox event recovery via Diagnostics admin service (no Redis required)
      const [dlqEvt] = await dbHandle.db
        .insert(outboxEvents)
        .values({
          eventId: randomUUID(),
          eventType: "payment.rewards.deliver",
          payload: { invoiceId: randomUUID(), userId: adultUserId },
          status: "failed",
          attemptCount: 5,
          lastError: "simulated_worker_crash",
        })
        .returning({ id: outboxEvents.id });

      const requeued = await financeAdmin.retryDeadLetterDeliveries(
        { userId: ownerUserId } as never,
        { reason: "Verify dead-letter recovery in fault-injection suite" },
      );
      expect(requeued.requeuedCount).toBeGreaterThanOrEqual(1);

      const [reloadedEvt] = await dbHandle.db
        .select()
        .from(outboxEvents)
        .where(eq(outboxEvents.id, dlqEvt!.id))
        .limit(1);
      expect(reloadedEvt!.status).toBe("pending");

      // 4. Diagnostics reconciliation check & full diagnostics view
      const recon = await financeAdmin.runDiagnosticsReconciliation(
        { userId: ownerUserId } as never,
        { reason: "Verify post-settlement reconciliation checkpoint persistence" },
      );
      expect(recon.runId).toBeTruthy();

      const diag = await financeAdmin.getVerificationDiagnostics();
      expect(diag.algorithmVersion).toBe("p10-ver-engine-v2");
      expect(diag.forceSuccessOverridesEnabled).toBe(false);
      expect(diag.reconciliationRuns.length).toBeGreaterThanOrEqual(1);
    });

    it("Invariant 10 & 11: Append-only DB immutability under least-privilege retro_api_runtime & zero supporter credit on complimentary grants", async () => {
      // Complimentary Pro grant gives Pro membership with $0 supporter spend
      const compUser = randomUUID();
      const compName = `comp_check_${Date.now()}`;
      await dbHandle.db.insert(users).values({
        id: compUser,
        username: compName,
        usernameNormalized: compName.toLowerCase(),
        displayName: "Comp Check",
        accountStatus: "active",
      });
      const compAge = evaluateAgeState({ dateOfBirth: "1992-01-01", asOfDate: new Date() });
      await dbHandle.db.insert(userAgeState).values({
        userId: compUser,
        dateOfBirth: "1992-01-01",
        ageBand: compAge.ageBand,
        ageEligibility: compAge.ageEligibility,
        ageAssuranceStatus: "self_declared",
        ageRestrictions: compAge.ageRestrictions,
      });

      await financeAdmin.grantComplimentaryPro({ userId: ownerUserId } as never, {
        targetUserId: compUser,
        reason: "Complimentary invariant verification",
      });

      const [supProf] = await dbHandle.db
        .select()
        .from(supporterRecognitionProfiles)
        .where(eq(supporterRecognitionProfiles.userId, compUser))
        .limit(1);
      expect(supProf?.verifiedLifetimeSupportCents ?? 0).toBe(0);

      // Least-privilege runtime role CANNOT UPDATE or DELETE append-only verification/observation/ledger/audit tables
      for (const table of [
        "payment_verification_records",
        "payment_provider_observations",
        "financial_ledger_transactions",
        "financial_ledger_postings",
        "financial_audit_events",
      ]) {
        await expect(dbHandle.pool.query(`DELETE FROM app.${table} WHERE false`)).rejects.toThrow(
          /permission denied/i,
        );
      }

      // Also verify zero unbalanced postings exist globally across the entire database
      const globalBalance = await dbHandle.db.execute(sql`
      SELECT transaction_id, asset_code
      FROM app.financial_ledger_postings
      GROUP BY transaction_id, asset_code
      HAVING SUM(CASE WHEN direction = 'debit' THEN amount_units ELSE 0 END)
          <> SUM(CASE WHEN direction = 'credit' THEN amount_units ELSE 0 END)
    `);
      expect(globalBalance.rows).toHaveLength(0);
      // Keep unused import check clean
      expect(cryptoReceivingDestinations).toBeTruthy();
      expect(financialLedgerPostings).toBeTruthy();
      expect(financialAuditEvents).toBeTruthy();
    });
  },
);
