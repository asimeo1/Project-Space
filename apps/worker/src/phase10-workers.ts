import {
  achievementDefinitions,
  computeEffectiveAgePermissions,
  discordAccountLinks,
  discordSyncJobs,
  financialAuditEvents,
  financialLedgerTransactions,
  membershipEntitlementGrants,
  notifications,
  outboxEvents,
  paymentInvoices,
  supporterLeaderboardEntries,
  supporterLeaderboardSnapshots,
  supporterRecognitionProfiles,
  userAchievements,
  userAgeState,
  users,
  type AgeAssuranceStatus,
  type AgeBand,
  type AgeEligibility,
} from "@retro-social/db";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  lte,
  sql,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";

const ALLOWED_DISCORD_ROLE_KEYS = new Set<string>([
  "project_space_pro",
  "supporter_founding",
  "supporter_digital_friend",
  "supporter_community_patron",
  "supporter_retro_enthusiast",
  "supporter_internet_guardian",
  "supporter_space_pioneer",
  "supporter_golden_patron",
  "supporter_digital_architect",
  "supporter_legacy_builder",
  "supporter_eternal_legacy",
]);

/**
 * 1. InvoiceExpiryWorker — transitions overdue awaiting_payment/created invoices to `expired`
 * without ever discarding detected, underpaid, overpaid, or settled transactions.
 */
export class InvoiceExpiryWorker {
  constructor(private readonly dbHandle: DbHandle) {}

  async runBatch(now: Date = new Date()): Promise<{ expiredCount: number }> {
    const expiredRows = await withTransaction(this.dbHandle.db, async (tx) => {
      const candidates = await tx
        .select({
          id: paymentInvoices.id,
          userId: paymentInvoices.userId,
          publicRef: paymentInvoices.publicRef,
        })
        .from(paymentInvoices)
        .where(
          and(
            inArray(paymentInvoices.paymentStatus, ["created", "awaiting_payment"]),
            lte(paymentInvoices.expiresAt, now),
          ),
        )
        .limit(100);

      for (const inv of candidates) {
        await tx
          .update(paymentInvoices)
          .set({ paymentStatus: "expired", updatedAt: now })
          .where(eq(paymentInvoices.id, inv.id));

        await tx
          .insert(notifications)
          .values({
            recipientUserId: inv.userId,
            eventType: "invoice_expired",
            targetType: "payment_invoice",
            targetId: inv.id,
            groupKey: `pay_expired:${inv.id}`,
            safeSummary: `Invoice ${inv.publicRef} expired before payment was detected.`,
          })
          .onConflictDoNothing();
      }
      return candidates;
    });

    return { expiredCount: expiredRows.length };
  }
}

/**
 * 2. PaymentRewardOutboxWorker — durable recovery & idempotent delivery of `payment.rewards.deliver`
 * outbox events for settled invoices.
 */
export class PaymentRewardOutboxWorker {
  constructor(private readonly dbHandle: DbHandle) {}

  async runBatch(
    now: Date = new Date(),
  ): Promise<{ claimed: number; delivered: number; failed: number }> {
    let claimed = 0;
    let delivered = 0;
    let failed = 0;

    const events = await this.dbHandle.db
      .select()
      .from(outboxEvents)
      .where(
        and(
          eq(outboxEvents.eventType, "payment.rewards.deliver"),
          eq(outboxEvents.status, "pending"),
        ),
      )
      .orderBy(asc(outboxEvents.createdAt))
      .limit(50);

    for (const evt of events) {
      claimed += 1;
      try {
        const payload = evt.payload as {
          invoiceId?: string;
          userId?: string;
          productKey?: string;
        };
        if (!payload.invoiceId || !payload.userId) {
          throw new Error("missing_invoice_or_user_id");
        }

        await withTransaction(this.dbHandle.db, async (tx) => {
          const [inv] = await tx
            .select()
            .from(paymentInvoices)
            .where(eq(paymentInvoices.id, payload.invoiceId!))
            .limit(1);

          if (!inv || (inv.paymentStatus !== "settled" && inv.paymentStatus !== "completed")) {
            return;
          }

          if (inv.productKey === "project_space_pro") {
            const existing = await tx
              .select({ id: membershipEntitlementGrants.id })
              .from(membershipEntitlementGrants)
              .where(
                and(
                  eq(membershipEntitlementGrants.userId, inv.userId),
                  eq(membershipEntitlementGrants.entitlementKey, "project_space_pro"),
                  eq(membershipEntitlementGrants.sourceType, "verified_invoice"),
                  eq(membershipEntitlementGrants.sourceId, inv.id),
                ),
              )
              .limit(1);

            if (existing.length === 0) {
              await tx.insert(membershipEntitlementGrants).values({
                userId: inv.userId,
                entitlementKey: "project_space_pro",
                grantCategory: "pro_membership",
                sourceType: "verified_invoice",
                sourceId: inv.id,
                isComplimentary: false,
                status: "active",
                grantedAt: now,
              });
            }

            const [proAch] = await tx
              .select({ id: achievementDefinitions.id })
              .from(achievementDefinitions)
              .where(eq(achievementDefinitions.slug, "pro-lifetime-member"))
              .limit(1);

            if (proAch) {
              await tx
                .insert(userAchievements)
                .values({
                  userId: inv.userId,
                  achievementId: proAch.id,
                  status: "earned",
                  earnedAt: now,
                })
                .onConflictDoNothing();
            }
          }

          await tx
            .update(paymentInvoices)
            .set({
              paymentStatus: "completed",
              rewardStatus: "delivered",
              updatedAt: now,
            })
            .where(eq(paymentInvoices.id, inv.id));

          await tx
            .update(outboxEvents)
            .set({
              status: "published",
              attemptCount: evt.attemptCount + 1,
              publishedAt: now,
            })
            .where(eq(outboxEvents.id, evt.id));
        });

        delivered += 1;
      } catch (err) {
        failed += 1;
        await this.dbHandle.db
          .update(outboxEvents)
          .set({
            status: evt.attemptCount >= 4 ? "failed" : "pending",
            attemptCount: evt.attemptCount + 1,
            lastError: err instanceof Error ? err.message.slice(0, 200) : "reward_delivery_error",
          })
          .where(eq(outboxEvents.id, evt.id));
      }
    }

    return { claimed, delivered, failed };
  }
}

/**
 * 3. SupporterLeaderboardWorker — rebuilds current public Supporter Leaderboard snapshot
 * from verified net non-synthetic supporter totals, strictly enforcing adult-only opt-in & active standing.
 */
export class SupporterLeaderboardWorker {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly environment: string,
  ) {}

  async runBatch(now: Date = new Date()): Promise<{ snapshotId: string; rankedCount: number }> {
    const candidates = await this.dbHandle.db
      .select({
        userId: supporterRecognitionProfiles.userId,
        recognizedUsdMinor: supporterRecognitionProfiles.verifiedLifetimeSupportCents,
        highestMilestoneSlug: supporterRecognitionProfiles.highestMilestoneSlug,
        hideContributionAmount: supporterRecognitionProfiles.hideContributionAmount,
        anonymousRecognitionMode: supporterRecognitionProfiles.anonymousRecognitionMode,
        updatedAt: supporterRecognitionProfiles.updatedAt,
        accountStatus: users.accountStatus,
        createdAt: users.createdAt,
      })
      .from(supporterRecognitionProfiles)
      .innerJoin(users, eq(users.id, supporterRecognitionProfiles.userId))
      .where(
        and(
          eq(supporterRecognitionProfiles.publicRecognitionOptIn, true),
          eq(users.accountStatus, "active"),
          sql`${supporterRecognitionProfiles.verifiedLifetimeSupportCents} > 0`,
        ),
      )
      .orderBy(
        desc(supporterRecognitionProfiles.verifiedLifetimeSupportCents),
        asc(users.createdAt),
      )
      .limit(200);

    const eligible: typeof candidates = [];
    for (const c of candidates) {
      const [age] = await this.dbHandle.db
        .select()
        .from(userAgeState)
        .where(eq(userAgeState.userId, c.userId))
        .limit(1);

      if (!age) continue;
      const computed = computeEffectiveAgePermissions(
        {
          dateOfBirth: age.dateOfBirth,
          ageEligibility: age.ageEligibility as AgeEligibility,
          ageBand: age.ageBand as AgeBand,
          ageAssuranceStatus: age.ageAssuranceStatus as AgeAssuranceStatus,
          ageAssuranceConfidence:
            age.ageAssuranceConfidence === null ? null : Number(age.ageAssuranceConfidence),
          verifiedAssuranceRecordId: age.verifiedAssuranceRecordId,
          manualAgeLock: age.manualAgeLock,
          ageRestrictions: age.ageRestrictions,
        },
        now,
      );
      if (computed.evaluated.ageBand !== "adult" || !computed.effective.allowAdultCapabilities) {
        continue;
      }
      eligible.push(c);
    }

    return withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .update(supporterLeaderboardSnapshots)
        .set({ isCurrent: false })
        .where(
          and(
            eq(supporterLeaderboardSnapshots.environment, this.environment),
            eq(supporterLeaderboardSnapshots.isCurrent, true),
          ),
        );

      const [snap] = await tx
        .insert(supporterLeaderboardSnapshots)
        .values({
          environment: this.environment,
          isCurrent: true,
          totalEligibleSupporters: eligible.length,
          generatedAt: now,
        })
        .returning({ id: supporterLeaderboardSnapshots.id });

      let rank = 0;
      for (const c of eligible) {
        rank += 1;
        await tx.insert(supporterLeaderboardEntries).values({
          snapshotId: snap!.id,
          userId: c.userId,
          rankPosition: rank,
          verifiedLifetimeSupportCents: c.recognizedUsdMinor,
          highestMilestoneSlug: c.highestMilestoneSlug,
          hideContributionAmount: c.hideContributionAmount,
          anonymousRecognitionMode: c.anonymousRecognitionMode,
          firstReachedAt: c.updatedAt,
        });
      }

      return { snapshotId: snap!.id, rankedCount: eligible.length };
    });
  }
}

/**
 * 4. DiscordSyncWorker — drains pending/retryable Discord role sync jobs strictly enforcing
 * the allowlist of managed Pro/Supporter role keys (zero admin/mod role mutation).
 */
export class DiscordSyncWorker {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly environment: string,
  ) {}

  async runBatch(
    now: Date = new Date(),
  ): Promise<{ processed: number; synced: number; deferred: number }> {
    const isLocalOrTest = this.environment === "local" || this.environment === "test";
    const jobs = await this.dbHandle.db
      .select()
      .from(discordSyncJobs)
      .where(inArray(discordSyncJobs.status, ["pending", "failed"]))
      .orderBy(asc(discordSyncJobs.createdAt))
      .limit(50);

    let processed = 0;
    let synced = 0;
    let deferred = 0;

    for (const job of jobs) {
      processed += 1;
      const desired = Array.isArray(job.desiredRoleKeysJson)
        ? (job.desiredRoleKeysJson as string[]).filter((k) => ALLOWED_DISCORD_ROLE_KEYS.has(k))
        : [];

      if (isLocalOrTest) {
        await withTransaction(this.dbHandle.db, async (tx) => {
          await tx
            .update(discordSyncJobs)
            .set({
              status: "completed",
              attemptCount: job.attemptCount + 1,
              lastError: null,
              processedAt: now,
            })
            .where(eq(discordSyncJobs.id, job.id));

          await tx
            .update(discordAccountLinks)
            .set({
              syncStatus: "synced",
              assignedRolesJson: desired,
              lastSyncedAt: now,
              lastSyncErrorCode: null,
              updatedAt: now,
            })
            .where(eq(discordAccountLinks.userId, job.userId));
        });
        synced += 1;
      } else {
        // Fail-closed outside local/test until DISCORD-BOT-AND-ROLE-MAPPING is explicitly activated
        await this.dbHandle.db
          .update(discordSyncJobs)
          .set({
            status: "failed",
            attemptCount: job.attemptCount + 1,
            lastError: "discord_bot_not_configured_fail_closed",
          })
          .where(eq(discordSyncJobs.id, job.id));
        deferred += 1;
      }
    }

    return { processed, synced, deferred };
  }
}

/**
 * 5. FinancialReconciliationWorker — continuously checks double-entry balance integrity
 * (`SUM(debits) == SUM(credits)` per transaction/asset) and detects orphaned settled invoices.
 */
export class FinancialReconciliationWorker {
  constructor(private readonly dbHandle: DbHandle) {}

  async runBatch(): Promise<{
    transactionsChecked: number;
    unbalancedCount: number;
    orphanedRewardCount: number;
  }> {
    const balanceRes = await this.dbHandle.db.execute(sql`
      SELECT
        p.transaction_id,
        p.asset_code,
        SUM(CASE WHEN p.direction = 'debit' THEN p.amount_units ELSE 0 END) AS total_debits,
        SUM(CASE WHEN p.direction = 'credit' THEN p.amount_units ELSE 0 END) AS total_credits
      FROM app.financial_ledger_postings p
      GROUP BY p.transaction_id, p.asset_code
      HAVING SUM(CASE WHEN p.direction = 'debit' THEN p.amount_units ELSE 0 END)
          <> SUM(CASE WHEN p.direction = 'credit' THEN p.amount_units ELSE 0 END)
      LIMIT 50
    `);

    const [txCountRow] = await this.dbHandle.db
      .select({ n: sql<number>`count(*)::int` })
      .from(financialLedgerTransactions);

    const orphaned = await this.dbHandle.db
      .select({ id: paymentInvoices.id })
      .from(paymentInvoices)
      .where(
        and(
          eq(paymentInvoices.paymentStatus, "settled"),
          eq(paymentInvoices.rewardStatus, "not_ready"),
        ),
      )
      .limit(50);

    if (balanceRes.rows.length > 0) {
      await this.dbHandle.db.insert(financialAuditEvents).values({
        actionType: "ledger.integrity_mismatch_detected",
        targetEntityType: "financial_ledger",
        reason: `Reconciliation worker detected ${balanceRes.rows.length} unbalanced ledger group(s).`,
        afterJson: { unbalancedCount: balanceRes.rows.length },
      });
    }

    return {
      transactionsChecked: txCountRow?.n ?? 0,
      unbalancedCount: balanceRes.rows.length,
      orphanedRewardCount: orphaned.length,
    };
  }
}
