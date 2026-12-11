import {
  ageAssuranceRecords,
  discordAccountLinks,
  discordSyncJobs,
  evaluateAgeState,
  financialLedgerAccounts,
  financialLedgerPostings,
  financialLedgerTransactions,
  membershipEntitlementGrants,
  outboxEvents,
  paymentInvoices,
  paymentPricingVersions,
  seedPhase10Catalogue,
  supporterLeaderboardEntries,
  supporterRecognitionProfiles,
  userAgeState,
  users,
} from "@retro-social/db";
import { createDb, eq, type DbHandle } from "@retro-social/db/client";
import { applyMigrations } from "@retro-social/db/migrate";
import { truncateAllAppTables } from "@retro-social/db/test-utils";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  DiscordSyncWorker,
  FinancialReconciliationWorker,
  InvoiceExpiryWorker,
  PaymentRewardOutboxWorker,
  SupporterLeaderboardWorker,
} from "./phase10-workers.js";

const TEST_DB_URL =
  process.env.DATABASE_URL ??
  "postgres://retrosocial_test:local_test_only_change_me@127.0.0.1:5433/retrosocial_test";

describe("Phase 10 durable workers integration suite", () => {
  let dbHandle: DbHandle;

  beforeAll(async () => {
    dbHandle = createDb({ connectionString: TEST_DB_URL, max: 4 });
    await applyMigrations(TEST_DB_URL);
  }, 60_000);

  beforeEach(async () => {
    await truncateAllAppTables(dbHandle);
    await seedPhase10Catalogue(dbHandle.db, { environment: "test" });
  }, 30_000);

  afterAll(async () => {
    await dbHandle.close();
  });

  async function createAdultUser(username: string): Promise<string> {
    const [u] = await dbHandle.db
      .insert(users)
      .values({
        username,
        usernameNormalized: username.toLowerCase(),
        displayName: username,
        accountStatus: "active",
      })
      .returning({ id: users.id });

    const [assurance] = await dbHandle.db
      .insert(ageAssuranceRecords)
      .values({
        userId: u!.id,
        provider: "synthetic_local",
        status: "verified",
        confidence: 99,
        evidenceMeta: { test: true },
      })
      .returning({ id: ageAssuranceRecords.id });

    const evaluated = evaluateAgeState({
      dateOfBirth: "1995-05-15",
      ageAssuranceStatus: "verified",
      ageAssuranceConfidence: 100,
      verifiedAssuranceRecordId: assurance!.id,
      asOfDate: new Date(),
    });

    await dbHandle.db.insert(userAgeState).values({
      userId: u!.id,
      dateOfBirth: "1995-05-15",
      ageEligibility: evaluated.ageEligibility,
      ageBand: evaluated.ageBand,
      ageAssuranceStatus: evaluated.ageAssuranceStatus,
      ageAssuranceConfidence: evaluated.ageAssuranceConfidence,
      verifiedAssuranceRecordId: assurance!.id,
      ageRestrictions: evaluated.ageRestrictions,
    });

    return u!.id;
  }

  it("expires overdue invoices, delivers outbox Pro rewards, rebuilds supporter leaderboard, syncs allowlisted Discord roles, and verifies balanced ledger", async () => {
    const adultId = await createAdultUser("worker_supporter_1");
    const [proPricing] = await dbHandle.db
      .select()
      .from(paymentPricingVersions)
      .where(eq(paymentPricingVersions.isActive, true))
      .limit(1);

    // 1. Overdue invoice -> expired by InvoiceExpiryWorker
    const [overdueInv] = await dbHandle.db
      .insert(paymentInvoices)
      .values({
        publicRef: "INV-WRKEXPIRED0001",
        userId: adultId,
        productKey: "project_space_pro",
        productVersion: 1,
        pricingVersionId: proPricing!.id,
        expectedFiatMinor: 500,
        fiatCurrency: "USD",
        providerKey: "stripe",
        paymentMethod: "card",
        paymentStatus: "awaiting_payment",
        verificationStatus: "pending",
        rewardStatus: "not_ready",
        termsVersion: "provisional-v1",
        environment: "test",
        isSynthetic: true,
        idempotencyKey: "wrk-exp-1",
        expiresAt: new Date(Date.now() - 60_000),
      })
      .returning();

    const expiryWorker = new InvoiceExpiryWorker(dbHandle);
    const expRes = await expiryWorker.runBatch();
    expect(expRes.expiredCount).toBe(1);

    const [afterExp] = await dbHandle.db
      .select()
      .from(paymentInvoices)
      .where(eq(paymentInvoices.id, overdueInv!.id));
    expect(afterExp!.paymentStatus).toBe("expired");

    // 2. Settled invoice + pending outbox event -> PaymentRewardOutboxWorker delivers Pro entitlement
    const [settledInv] = await dbHandle.db
      .insert(paymentInvoices)
      .values({
        publicRef: "INV-WRKSETTLED0001",
        userId: adultId,
        productKey: "project_space_pro",
        productVersion: 1,
        pricingVersionId: proPricing!.id,
        expectedFiatMinor: 500,
        fiatCurrency: "USD",
        providerKey: "stripe",
        paymentMethod: "card",
        paymentStatus: "settled",
        verificationStatus: "verified_exact",
        rewardStatus: "not_ready",
        termsVersion: "provisional-v1",
        environment: "test",
        isSynthetic: true,
        idempotencyKey: "wrk-set-1",
        expiresAt: new Date(Date.now() + 3600_000),
      })
      .returning();

    await dbHandle.db.insert(outboxEvents).values({
      eventId: "00000000-0000-4000-8000-000000000901",
      eventType: "payment.rewards.deliver",
      payloadVersion: 1,
      payload: {
        invoiceId: settledInv!.id,
        userId: adultId,
        productKey: "project_space_pro",
      },
      status: "pending",
      attemptCount: 0,
      idempotencyKey: `wrk_reward:${settledInv!.id}`,
    });

    const rewardWorker = new PaymentRewardOutboxWorker(dbHandle);
    const rRes = await rewardWorker.runBatch();
    expect(rRes.delivered).toBe(1);

    const grants = await dbHandle.db
      .select()
      .from(membershipEntitlementGrants)
      .where(eq(membershipEntitlementGrants.userId, adultId));
    expect(grants).toHaveLength(1);
    expect(grants[0]!.entitlementKey).toBe("project_space_pro");

    // 3. SupporterLeaderboardWorker ranks opt-in verified adult supporter
    await dbHandle.db.insert(supporterRecognitionProfiles).values({
      userId: adultId,
      publicRecognitionOptIn: true,
      verifiedLifetimeSupportCents: 2_500,
      highestMilestoneSlug: "community-patron",
    });

    const lbWorker = new SupporterLeaderboardWorker(dbHandle, "test");
    const lbRes = await lbWorker.runBatch();
    expect(lbRes.rankedCount).toBe(1);

    const lbEntries = await dbHandle.db.select().from(supporterLeaderboardEntries);
    expect(lbEntries).toHaveLength(1);
    expect(lbEntries[0]!.rankPosition).toBe(1);

    // 4. DiscordSyncWorker strictly strips non-allowlisted admin roles while syncing Pro role
    await dbHandle.db.insert(discordAccountLinks).values({
      userId: adultId,
      discordUserId: "999888777666",
      discordUsername: "RetroSupporter",
      syncStatus: "linked",
    });

    await dbHandle.db.insert(discordSyncJobs).values({
      userId: adultId,
      discordUserId: "999888777666",
      desiredRoleKeysJson: ["project_space_pro", "server_owner_admin_injected"],
      triggerReason: "worker_test",
      status: "pending",
    });

    const discordWorker = new DiscordSyncWorker(dbHandle, "test");
    const dRes = await discordWorker.runBatch();
    expect(dRes.synced).toBe(1);

    const [afterLink] = await dbHandle.db
      .select()
      .from(discordAccountLinks)
      .where(eq(discordAccountLinks.userId, adultId));
    expect(afterLink!.assignedRolesJson).toEqual(["project_space_pro"]);

    // 5. FinancialReconciliationWorker verifies balanced double-entry ledger (0 unbalanced)
    const [debitAcct] = await dbHandle.db
      .select()
      .from(financialLedgerAccounts)
      .where(eq(financialLedgerAccounts.accountCode, "asset:stripe_receivable:USD"))
      .limit(1);
    const [creditAcct] = await dbHandle.db
      .select()
      .from(financialLedgerAccounts)
      .where(eq(financialLedgerAccounts.accountCode, "revenue:pro_membership:USD"))
      .limit(1);

    const [ltx] = await dbHandle.db
      .insert(financialLedgerTransactions)
      .values({
        idempotencyKey: "wrk-bal-tx-1",
        transactionType: "pro_purchase_settlement",
        invoiceId: settledInv!.id,
        userId: adultId,
        providerKey: "stripe",
        environment: "test",
        isSynthetic: true,
        reason: "Balanced test transaction",
      })
      .returning();

    await dbHandle.db.insert(financialLedgerPostings).values([
      {
        transactionId: ltx!.id,
        accountCode: debitAcct!.accountCode,
        direction: "debit",
        assetCode: "USD",
        amountUnits: "500",
      },
      {
        transactionId: ltx!.id,
        accountCode: creditAcct!.accountCode,
        direction: "credit",
        assetCode: "USD",
        amountUnits: "500",
      },
    ]);

    const recWorker = new FinancialReconciliationWorker(dbHandle);
    const recRes = await recWorker.runBatch();
    expect(recRes.transactionsChecked).toBe(1);
    expect(recRes.unbalancedCount).toBe(0);
    expect(recRes.orphanedRewardCount).toBe(0);
  });
});
