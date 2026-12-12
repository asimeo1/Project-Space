import { randomBytes } from "node:crypto";
import { HttpStatus } from "@nestjs/common";
import {
  achievementDefinitions,
  computeEffectiveAgePermissions,
  type AgeAssuranceStatus,
  type AgeBand,
  type AgeEligibility,
  discordAccountLinks,
  discordSyncJobs,
  financialAuditEvents,
  membershipEntitlementGrants,
  notifications,
  profiles,
  supporterLeaderboardEntries,
  supporterLeaderboardSnapshots,
  supporterMilestoneConfigs,
  supporterRecognitionProfiles,
  userAchievements,
  userAgeState,
  userBlocks,
  users,
} from "@retro-social/db";
import { and, asc, desc, eq, inArray, sql, type DbHandle, type Tx } from "@retro-social/db/client";
import {
  PROPOSED_PRO_COMMERCIAL_QUOTAS,
  STANDARD_COMMERCIAL_QUOTAS,
  type CommercialQuotaBundle,
} from "@retro-social/shared";
import { AuthApiError } from "../auth/auth.errors.js";
import { AccountEnforcementService } from "../safety/account-enforcement.service.js";
import { FinancialLedgerService } from "./financial-ledger.service.js";
import { FinancialSecretBox } from "./payment-security-redaction.js";

/** Strictly allowlisted Discord role keys manageable by Project Space (NEVER admin roles). */
export const MANAGED_DISCORD_ROLE_KEYS = new Set<string>([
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

export interface EffectiveMemberEntitlements {
  hasProMembership: boolean;
  proActivatedAt: string | null;
  hasComplimentaryProOnly: boolean;
  activeEntitlementKeys: string[];
  unlockedAssetCollectionSlugs: string[];
  quotas: CommercialQuotaBundle;
  desiredDiscordRoleKeys: string[];
  activeGrants: Array<{
    id: string;
    entitlementKey: string;
    grantCategory: string;
    sourceType: string;
    sourceId: string;
    isComplimentary: boolean;
    grantedAt: string;
  }>;
}

export interface SupporterLeaderboardRowView {
  rank: number;
  userId: string | null;
  username: string | null;
  displayName: string;
  avatarUrl: string | null;
  verifiedLifetimeSupportCents: number | null;
  highestMilestoneSlug: string | null;
  highestMilestoneName: string | null;
  isAnonymous: boolean;
  amountHidden: boolean;
  hasProBadge: boolean;
}

/**
 * Unified Membership Entitlement, Supporter Milestone, Zero-XP Achievement,
 * Adult Opt-In Supporter Leaderboard & Discord Role Synchronization Service.
 */
export class MembershipEntitlementAndSupporterService {
  private readonly discordTokenBox: FinancialSecretBox;
  /** In-memory bounded OAuth CSRF state map for local/test flows (also verifiable against session). */
  private readonly pendingDiscordStates = new Map<string, { userId: string; expiresAt: number }>();

  constructor(
    private readonly dbHandle: DbHandle,
    private readonly ledgerService: FinancialLedgerService,
    private readonly enforcementService: AccountEnforcementService,
    private readonly appEnv: string,
    private readonly publicOrigin: string,
  ) {
    this.discordTokenBox = new FinancialSecretBox(appEnv, "DISCORD_TOKEN_ENCRYPTION_KEY");
  }

  async resolveEffectiveCommercialQuotas(userId: string) {
    const eff = await this.getEffectiveEntitlements(userId);
    return eff.quotas;
  }

  async isUserEntitledToSupporterAsset(
    userId: string,
    _entitlementTier: string,
    assetSlug: string,
  ): Promise<boolean> {
    const eff = await this.getEffectiveEntitlements(userId);
    if (eff.hasProMembership) return true;
    return eff.unlockedAssetCollectionSlugs.some((slug) => assetSlug.includes(slug));
  }

  /**
   * Computes a user's authoritative entitlements from ALL active provenance-tracked grants.
   * Revoking one source grant NEVER strips an entitlement still backed by another active grant.
   */
  async getEffectiveEntitlements(
    userId: string,
    tx?: Tx | DbHandle["db"],
  ): Promise<EffectiveMemberEntitlements> {
    const db = tx ?? this.dbHandle.db;
    const grants = await db
      .select()
      .from(membershipEntitlementGrants)
      .where(
        and(
          eq(membershipEntitlementGrants.userId, userId),
          eq(membershipEntitlementGrants.status, "active"),
        ),
      )
      .orderBy(asc(membershipEntitlementGrants.grantedAt));

    const keys = new Set<string>();
    const collections = new Set<string>();
    const discordRoles = new Set<string>();
    let proActivatedAt: Date | null = null;
    let hasVerifiedPaidPro = false;
    let hasComplimentaryPro = false;

    for (const g of grants) {
      keys.add(g.entitlementKey);
      if (g.entitlementKey === "pro_membership") {
        if (!proActivatedAt || g.grantedAt < proActivatedAt) {
          proActivatedAt = g.grantedAt;
        }
        if (g.isComplimentary) hasComplimentaryPro = true;
        else hasVerifiedPaidPro = true;
        discordRoles.add("project_space_pro");
      }
      const payload = g.bundlePayloadJson as Record<string, unknown>;
      if (typeof payload.assetCollectionSlug === "string" && payload.assetCollectionSlug) {
        collections.add(payload.assetCollectionSlug);
      }
      if (
        typeof payload.discordRoleKey === "string" &&
        MANAGED_DISCORD_ROLE_KEYS.has(payload.discordRoleKey)
      ) {
        discordRoles.add(payload.discordRoleKey);
      }
    }

    const hasProMembership = keys.has("pro_membership");
    return {
      hasProMembership,
      proActivatedAt: proActivatedAt ? proActivatedAt.toISOString() : null,
      hasComplimentaryProOnly: hasComplimentaryPro && !hasVerifiedPaidPro,
      activeEntitlementKeys: Array.from(keys),
      unlockedAssetCollectionSlugs: Array.from(collections),
      quotas: hasProMembership
        ? { ...PROPOSED_PRO_COMMERCIAL_QUOTAS }
        : { ...STANDARD_COMMERCIAL_QUOTAS },
      desiredDiscordRoleKeys: Array.from(discordRoles),
      activeGrants: grants.map((g) => ({
        id: g.id,
        entitlementKey: g.entitlementKey,
        grantCategory: g.grantCategory,
        sourceType: g.sourceType,
        sourceId: g.sourceId,
        isComplimentary: g.isComplimentary,
        grantedAt: g.grantedAt.toISOString(),
      })),
    };
  }

  /**
   * Asset entitlement hook wired directly into `StudioAssetsService`.
   * Checks whether `userId` holds an active Pro or Supporter Milestone entitlement for `pro_supporter`
   * assets or a specific supporter collection slug.
   */
  async hasAssetTierOrCollectionEntitlement(
    userId: string,
    entitlementTier: string,
    assetSlug?: string,
  ): Promise<boolean> {
    const eff = await this.getEffectiveEntitlements(userId);
    if (entitlementTier === "pro_supporter") {
      return eff.hasProMembership;
    }
    if (assetSlug && eff.unlockedAssetCollectionSlugs.some((c) => assetSlug.startsWith(c))) {
      return true;
    }
    return false;
  }

  /**
   * Idempotently grants Pro membership & associated zero-XP Pro achievement from a verified invoice
   * or explicitly audited complimentary grant.
   */
  async grantProMembership(
    params: {
      userId: string;
      sourceType: "verified_invoice" | "admin_complimentary";
      sourceId: string;
      productVersion?: number;
      isComplimentary: boolean;
      grantedByUserId?: string | null;
    },
    tx?: Tx,
  ): Promise<void> {
    const run = async (db: Tx) => {
      await db
        .insert(membershipEntitlementGrants)
        .values({
          userId: params.userId,
          entitlementKey: "pro_membership",
          grantCategory: "pro_membership",
          sourceType: params.sourceType,
          sourceId: params.sourceId,
          productVersion: params.productVersion ?? 1,
          bundlePayloadJson: {
            discordRoleKey: "project_space_pro",
            quotas: PROPOSED_PRO_COMMERCIAL_QUOTAS,
            assetTiers: ["pro_supporter"],
          },
          isComplimentary: params.isComplimentary,
          status: "active",
          grantedByUserId: params.grantedByUserId ?? null,
        })
        .onConflictDoUpdate({
          target: [
            membershipEntitlementGrants.userId,
            membershipEntitlementGrants.entitlementKey,
            membershipEntitlementGrants.sourceType,
            membershipEntitlementGrants.sourceId,
          ],
          set: {
            status: "active",
            revokedAt: null,
            revokeReason: null,
            updatedAt: new Date(),
          },
        });

      await this.grantSupporterAchievementIdempotent(
        params.userId,
        "supporter-project-space-pro",
        db,
      );

      await this.enqueueDiscordSyncIfLinked(
        params.userId,
        params.isComplimentary ? "complimentary_pro_granted" : "pro_membership_activated",
        db,
      );
    };

    if (tx) return run(tx);
    await this.dbHandle.db.transaction(run);
  }

  /**
   * Revokes grants sourced from a refunded/disputed/fraudulent invoice WITHOUT deleting any
   * user-created profile or portfolio content, then recalculates supporter milestones & Discord roles.
   */
  async revokeGrantsForInvoice(
    params: {
      userId: string;
      invoiceId: string;
      reason: string;
      revokedByUserId?: string | null;
    },
    tx?: Tx,
  ): Promise<void> {
    const run = async (db: Tx) => {
      const now = new Date();
      await db
        .update(membershipEntitlementGrants)
        .set({
          status: "revoked",
          revokedAt: now,
          revokedByUserId: params.revokedByUserId ?? null,
          revokeReason: params.reason.slice(0, 300),
          updatedAt: now,
        })
        .where(
          and(
            eq(membershipEntitlementGrants.userId, params.userId),
            eq(membershipEntitlementGrants.sourceType, "verified_invoice"),
            eq(membershipEntitlementGrants.sourceId, params.invoiceId),
            eq(membershipEntitlementGrants.status, "active"),
          ),
        );

      // Only revoke the Pro achievement if NO other active Pro grant remains!
      const eff = await this.getEffectiveEntitlements(params.userId, db);
      if (!eff.hasProMembership) {
        await this.revokeSupporterAchievementIfPresent(
          params.userId,
          "supporter-project-space-pro",
          params.reason,
          db,
        );
      }

      await this.reconcileUserSupporterMilestones(params.userId, db);
      await this.enqueueDiscordSyncIfLinked(params.userId, `invoice_revoked:${params.reason}`, db);
    };

    if (tx) return run(tx);
    await this.dbHandle.db.transaction(run);
  }

  /**
   * Recomputes a user's verified lifetime support total from the immutable ledger and grants or
   * revokes supporter milestones + zero-XP supporter achievements idempotently.
   */
  async reconcileUserSupporterMilestones(
    userId: string,
    tx?: Tx,
  ): Promise<{
    verifiedLifetimeSupportCents: number;
    newlyUnlockedMilestones: string[];
    revokedMilestones: string[];
    highestMilestoneSlug: string | null;
  }> {
    const run = async (db: Tx) => {
      const totals = await this.ledgerService.computeUserSupporterTotals(
        userId,
        { environment: this.appEnv },
        db,
      );

      const milestones = await db
        .select()
        .from(supporterMilestoneConfigs)
        .where(eq(supporterMilestoneConfigs.isEnabled, true))
        .orderBy(asc(supporterMilestoneConfigs.thresholdUsdCents));

      const existingGrants = await db
        .select()
        .from(membershipEntitlementGrants)
        .where(
          and(
            eq(membershipEntitlementGrants.userId, userId),
            eq(membershipEntitlementGrants.grantCategory, "supporter_milestone"),
          ),
        );
      const existingByKey = new Map(existingGrants.map((g) => [g.entitlementKey, g]));

      const newlyUnlocked: string[] = [];
      const revoked: string[] = [];
      let highestSlug: string | null = null;

      for (const ms of milestones) {
        const key = `supporter_milestone:${ms.slug}`;
        const eligible = totals.verifiedLifetimeSupportCents >= ms.thresholdUsdCents;
        const prev = existingByKey.get(key);

        if (eligible) {
          highestSlug = ms.slug;
          if (!prev || prev.status !== "active") {
            await db
              .insert(membershipEntitlementGrants)
              .values({
                userId,
                entitlementKey: key,
                grantCategory: "supporter_milestone",
                sourceType: "supporter_milestone",
                sourceId: ms.slug,
                bundlePayloadJson: {
                  milestoneSlug: ms.slug,
                  milestoneName: ms.name,
                  thresholdUsdCents: ms.thresholdUsdCents,
                  assetCollectionSlug: ms.assetCollectionSlug,
                  discordRoleKey: ms.discordRoleKey,
                },
                isComplimentary: false,
                status: "active",
              })
              .onConflictDoUpdate({
                target: [
                  membershipEntitlementGrants.userId,
                  membershipEntitlementGrants.entitlementKey,
                  membershipEntitlementGrants.sourceType,
                  membershipEntitlementGrants.sourceId,
                ],
                set: {
                  status: "active",
                  revokedAt: null,
                  revokeReason: null,
                  updatedAt: new Date(),
                },
              });

            await this.grantSupporterAchievementIdempotent(userId, ms.achievementSlug, db);
            newlyUnlocked.push(ms.slug);

            // Privacy-safe milestone notification (no exact financial amounts exposed in previews)
            await this.emitFinancialNotification(
              {
                recipientUserId: userId,
                eventType: "supporter_milestone_unlocked",
                targetType: "supporter_milestone",
                targetId: userId,
                groupKey: `supporter_milestone:${userId}:${ms.slug}`,
                safeSummary: `You unlocked the ${ms.name} supporter milestone and badge.`,
                metadata: { milestoneSlug: ms.slug },
              },
              db,
            );
          }
        } else if (prev && prev.status === "active") {
          // Lifetime verified support dropped below milestone threshold (refund/dispute/reversal)
          await db
            .update(membershipEntitlementGrants)
            .set({
              status: "revoked",
              revokedAt: new Date(),
              revokeReason: "verified_support_below_threshold_after_adjustment",
              updatedAt: new Date(),
            })
            .where(eq(membershipEntitlementGrants.id, prev.id));

          await this.revokeSupporterAchievementIfPresent(
            userId,
            ms.achievementSlug,
            "verified_support_below_threshold_after_adjustment",
            db,
          );
          revoked.push(ms.slug);
        }
      }

      const now = new Date();
      await db
        .insert(supporterRecognitionProfiles)
        .values({
          userId,
          verifiedLifetimeSupportCents: totals.verifiedLifetimeSupportCents,
          verifiedProPurchaseCents: totals.verifiedProPurchaseCents,
          verifiedVoluntarySupportCents: totals.verifiedVoluntarySupportCents,
          firstVerifiedSupportAt: totals.firstVerifiedSupportAt,
          highestMilestoneSlug: highestSlug,
          reconciledAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: supporterRecognitionProfiles.userId,
          set: {
            verifiedLifetimeSupportCents: totals.verifiedLifetimeSupportCents,
            verifiedProPurchaseCents: totals.verifiedProPurchaseCents,
            verifiedVoluntarySupportCents: totals.verifiedVoluntarySupportCents,
            firstVerifiedSupportAt: totals.firstVerifiedSupportAt,
            highestMilestoneSlug: highestSlug,
            reconciledAt: now,
            updatedAt: now,
          },
        });

      if (newlyUnlocked.length > 0 || revoked.length > 0) {
        await this.enqueueDiscordSyncIfLinked(userId, "supporter_milestones_reconciled", db);
      }

      return {
        verifiedLifetimeSupportCents: totals.verifiedLifetimeSupportCents,
        newlyUnlockedMilestones: newlyUnlocked,
        revokedMilestones: revoked,
        highestMilestoneSlug: highestSlug,
      };
    };

    if (tx) return run(tx);
    return this.dbHandle.db.transaction(run);
  }

  private async grantSupporterAchievementIdempotent(
    userId: string,
    achievementSlug: string,
    db: Tx,
  ): Promise<void> {
    const [def] = await db
      .select({ id: achievementDefinitions.id })
      .from(achievementDefinitions)
      .where(eq(achievementDefinitions.slug, achievementSlug))
      .limit(1);
    if (!def) return;

    await db
      .insert(userAchievements)
      .values({
        userId,
        achievementId: def.id,
        status: "earned",
      })
      .onConflictDoUpdate({
        target: [userAchievements.userId, userAchievements.achievementId],
        set: {
          status: "earned",
          revokedAt: null,
          revokeReason: null,
          updatedAt: new Date(),
        },
      });
  }

  private async revokeSupporterAchievementIfPresent(
    userId: string,
    achievementSlug: string,
    reason: string,
    db: Tx,
  ): Promise<void> {
    const [def] = await db
      .select({ id: achievementDefinitions.id })
      .from(achievementDefinitions)
      .where(eq(achievementDefinitions.slug, achievementSlug))
      .limit(1);
    if (!def) return;

    await db
      .update(userAchievements)
      .set({
        status: "revoked",
        revokedAt: new Date(),
        revokeReason: reason.slice(0, 240),
        updatedAt: new Date(),
      })
      .where(and(eq(userAchievements.userId, userId), eq(userAchievements.achievementId, def.id)));
  }

  async emitFinancialNotification(
    params: {
      recipientUserId: string;
      eventType:
        | "payment_detected"
        | "payment_awaiting_verification"
        | "payment_verified"
        | "pro_membership_activated"
        | "supporter_milestone_unlocked"
        | "supporter_reward_available"
        | "payment_issue"
        | "invoice_expired"
        | "payment_refund_completed"
        | "payment_dispute_update"
        | "discord_role_synced"
        | "discord_sync_action_required";
      targetType: "payment_invoice" | "supporter_milestone" | "discord_link";
      targetId: string;
      groupKey: string;
      safeSummary: string;
      metadata?: Record<string, unknown>;
    },
    tx?: Tx,
  ): Promise<void> {
    const db = tx ?? this.dbHandle.db;
    await db
      .insert(notifications)
      .values({
        recipientUserId: params.recipientUserId,
        actorUserId: null,
        eventType: params.eventType,
        targetType: params.targetType,
        targetId: params.targetId,
        groupKey: params.groupKey.slice(0, 120),
        safeSummary: params.safeSummary.slice(0, 280),
        metadataJson: params.metadata ?? {},
      })
      .onConflictDoUpdate({
        target: [notifications.recipientUserId, notifications.groupKey],
        set: {
          safeSummary: params.safeSummary.slice(0, 280),
          readAt: null,
          updatedAt: new Date(),
        },
      });
  }

  async updateRecognitionPreferences(
    userId: string,
    prefs: {
      publicRecognitionOptIn?: boolean;
      hideContributionAmount?: boolean;
      anonymousRecognitionMode?: boolean;
      hideMilestoneBadges?: boolean;
    },
  ) {
    // Verify adult eligibility before allowing public recognition opt-in (NEVER expose minor financial activity)
    if (prefs.publicRecognitionOptIn) {
      const [age] = await this.dbHandle.db
        .select()
        .from(userAgeState)
        .where(eq(userAgeState.userId, userId))
        .limit(1);
      const eff = age
        ? computeEffectiveAgePermissions(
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
            new Date(),
          )
        : null;
      if (!eff || eff.evaluated.ageBand !== "adult" || !eff.effective.allowAdultCapabilities) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "MINOR_SUPPORTER_RECOGNITION_FORBIDDEN",
          message:
            "Public supporter recognition is strictly restricted to verified adult accounts.",
        });
      }
    }

    const now = new Date();
    await this.dbHandle.db
      .insert(supporterRecognitionProfiles)
      .values({
        userId,
        publicRecognitionOptIn: prefs.publicRecognitionOptIn ?? false,
        hideContributionAmount: prefs.hideContributionAmount ?? false,
        anonymousRecognitionMode: prefs.anonymousRecognitionMode ?? false,
        hideMilestoneBadges: prefs.hideMilestoneBadges ?? false,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: supporterRecognitionProfiles.userId,
        set: {
          ...(prefs.publicRecognitionOptIn !== undefined
            ? { publicRecognitionOptIn: prefs.publicRecognitionOptIn }
            : {}),
          ...(prefs.hideContributionAmount !== undefined
            ? { hideContributionAmount: prefs.hideContributionAmount }
            : {}),
          ...(prefs.anonymousRecognitionMode !== undefined
            ? { anonymousRecognitionMode: prefs.anonymousRecognitionMode }
            : {}),
          ...(prefs.hideMilestoneBadges !== undefined
            ? { hideMilestoneBadges: prefs.hideMilestoneBadges }
            : {}),
          updatedAt: now,
        },
      });

    await this.rebuildSupporterLeaderboardSnapshot();
    return this.getUserRecognitionProfile(userId);
  }

  async getUserRecognitionProfile(userId: string) {
    const [row] = await this.dbHandle.db
      .select()
      .from(supporterRecognitionProfiles)
      .where(eq(supporterRecognitionProfiles.userId, userId))
      .limit(1);

    return (
      row ?? {
        userId,
        verifiedLifetimeSupportCents: 0,
        verifiedProPurchaseCents: 0,
        verifiedVoluntarySupportCents: 0,
        firstVerifiedSupportAt: null,
        highestMilestoneSlug: null,
        publicRecognitionOptIn: false,
        hideContributionAmount: false,
        anonymousRecognitionMode: false,
        hideMilestoneBadges: false,
        leaderboardDisqualified: false,
        disqualifiedReason: null,
      }
    );
  }

  /**
   * Rebuilds the verified Top Project Space Supporters snapshot strictly from eligible verified
   * adult accounts with explicit opt-in, active standing, and deterministic tie-breaking:
   * `verified_lifetime_support_cents DESC, first_verified_support_at ASC, user_id ASC`.
   */
  async rebuildSupporterLeaderboardSnapshot(): Promise<{
    snapshotId: string;
    totalEligibleSupporters: number;
  }> {
    const candidates = await this.dbHandle.db
      .select({
        userId: supporterRecognitionProfiles.userId,
        cents: supporterRecognitionProfiles.verifiedLifetimeSupportCents,
        highestMilestoneSlug: supporterRecognitionProfiles.highestMilestoneSlug,
        hideContributionAmount: supporterRecognitionProfiles.hideContributionAmount,
        anonymousRecognitionMode: supporterRecognitionProfiles.anonymousRecognitionMode,
        firstAt: supporterRecognitionProfiles.firstVerifiedSupportAt,
        accountStatus: users.accountStatus,
      })
      .from(supporterRecognitionProfiles)
      .innerJoin(users, eq(users.id, supporterRecognitionProfiles.userId))
      .where(
        and(
          eq(supporterRecognitionProfiles.publicRecognitionOptIn, true),
          eq(supporterRecognitionProfiles.leaderboardDisqualified, false),
          eq(users.accountStatus, "active"),
          sql`${supporterRecognitionProfiles.verifiedLifetimeSupportCents} > 0`,
        ),
      )
      .orderBy(
        desc(supporterRecognitionProfiles.verifiedLifetimeSupportCents),
        asc(supporterRecognitionProfiles.firstVerifiedSupportAt),
        asc(supporterRecognitionProfiles.userId),
      )
      .limit(200);

    const eligible: typeof candidates = [];
    for (const c of candidates) {
      // Strictly exclude minors & unknown age
      const [age] = await this.dbHandle.db
        .select()
        .from(userAgeState)
        .where(eq(userAgeState.userId, c.userId))
        .limit(1);
      const computedAge = age
        ? computeEffectiveAgePermissions(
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
            new Date(),
          )
        : null;
      if (
        !computedAge ||
        computedAge.evaluated.ageBand !== "adult" ||
        !computedAge.effective.allowAdultCapabilities
      ) {
        continue;
      }

      // Live standing check (exclude active suspensions/terminations)
      const restrictions = await this.enforcementService.getEffectiveRestrictions(c.userId);
      if (
        restrictions.derivedAccountStatus === "suspended" ||
        restrictions.derivedAccountStatus === "terminated" ||
        !restrictions.canAccessStandardPlatform
      ) {
        continue;
      }
      eligible.push(c);
    }

    return this.dbHandle.db.transaction(async (tx) => {
      await tx
        .update(supporterLeaderboardSnapshots)
        .set({ isCurrent: false })
        .where(
          and(
            eq(supporterLeaderboardSnapshots.environment, this.appEnv),
            eq(supporterLeaderboardSnapshots.isCurrent, true),
          ),
        );

      const [snap] = await tx
        .insert(supporterLeaderboardSnapshots)
        .values({
          environment: this.appEnv,
          isCurrent: true,
          totalEligibleSupporters: eligible.length,
        })
        .returning();

      if (eligible.length > 0) {
        await tx.insert(supporterLeaderboardEntries).values(
          eligible.map((c, idx) => ({
            snapshotId: snap!.id,
            rankPosition: idx + 1,
            userId: c.userId,
            verifiedLifetimeSupportCents: c.cents,
            highestMilestoneSlug: c.highestMilestoneSlug,
            hideContributionAmount: c.hideContributionAmount,
            anonymousRecognitionMode: c.anonymousRecognitionMode,
            firstReachedAt: c.firstAt ?? new Date(),
          })),
        );
      }

      return { snapshotId: snap!.id, totalEligibleSupporters: eligible.length };
    });
  }

  /**
   * Returns live-filtered Top Project Space Supporters (for homepage Top 5 & `/leaderboards/supporters`),
   * applying real-time block checks, live account standing, adult verification, and user privacy settings
   * (amount hiding & anonymous recognition mode). Zero transaction IDs, methods, or wallets exposed.
   */
  async getPublicSupporterLeaderboard(params: {
    viewerUserId: string | null;
    limit?: number;
  }): Promise<{
    snapshotGeneratedAt: string | null;
    totalEligibleSupporters: number;
    items: SupporterLeaderboardRowView[];
  }> {
    const limit = Math.min(Math.max(params.limit ?? 50, 1), 100);
    const [snap] = await this.dbHandle.db
      .select()
      .from(supporterLeaderboardSnapshots)
      .where(
        and(
          eq(supporterLeaderboardSnapshots.environment, this.appEnv),
          eq(supporterLeaderboardSnapshots.isCurrent, true),
        ),
      )
      .orderBy(desc(supporterLeaderboardSnapshots.generatedAt))
      .limit(1);

    if (!snap) {
      return { snapshotGeneratedAt: null, totalEligibleSupporters: 0, items: [] };
    }

    const rawEntries = await this.dbHandle.db
      .select({
        rankPosition: supporterLeaderboardEntries.rankPosition,
        userId: supporterLeaderboardEntries.userId,
        cents: supporterLeaderboardEntries.verifiedLifetimeSupportCents,
        highestMilestoneSlug: supporterLeaderboardEntries.highestMilestoneSlug,
        hideContributionAmount: supporterLeaderboardEntries.hideContributionAmount,
        anonymousRecognitionMode: supporterLeaderboardEntries.anonymousRecognitionMode,
        username: users.username,
        displayName: users.displayName,
        accountStatus: users.accountStatus,
        avatarMediaId: profiles.avatarMediaId,
      })
      .from(supporterLeaderboardEntries)
      .innerJoin(users, eq(users.id, supporterLeaderboardEntries.userId))
      .leftJoin(profiles, eq(profiles.userId, users.id))
      .where(eq(supporterLeaderboardEntries.snapshotId, snap.id))
      .orderBy(asc(supporterLeaderboardEntries.rankPosition))
      .limit(limit + 20);

    // Fetch blocks relative to viewer
    const blockedIds = new Set<string>();
    if (params.viewerUserId && rawEntries.length > 0) {
      const blocks = await this.dbHandle.db
        .select({
          blockerId: userBlocks.blockerUserId,
          blockedId: userBlocks.blockedUserId,
        })
        .from(userBlocks)
        .where(
          sql`${userBlocks.blockerUserId} = ${params.viewerUserId}::uuid OR ${userBlocks.blockedUserId} = ${params.viewerUserId}::uuid`,
        );
      for (const b of blocks) {
        blockedIds.add(b.blockerId === params.viewerUserId ? b.blockedId : b.blockerId);
      }
    }

    const milestones = await this.dbHandle.db.select().from(supporterMilestoneConfigs);
    const milestoneNames = new Map(milestones.map((m) => [m.slug, m.name]));

    const proUserIds = new Set<string>();
    const candidateIds = rawEntries.map((e) => e.userId);
    if (candidateIds.length > 0) {
      const proRows = await this.dbHandle.db
        .select({ userId: membershipEntitlementGrants.userId })
        .from(membershipEntitlementGrants)
        .where(
          and(
            inArray(membershipEntitlementGrants.userId, candidateIds),
            eq(membershipEntitlementGrants.entitlementKey, "pro_membership"),
            eq(membershipEntitlementGrants.status, "active"),
          ),
        );
      for (const r of proRows) proUserIds.add(r.userId);
    }

    const items: SupporterLeaderboardRowView[] = [];
    let displayRank = 0;
    for (const row of rawEntries) {
      if (items.length >= limit) break;
      if (row.accountStatus !== "active") continue;
      if (blockedIds.has(row.userId)) continue;

      const restrictions = await this.enforcementService.getEffectiveRestrictions(row.userId);
      if (
        restrictions.derivedAccountStatus === "suspended" ||
        restrictions.derivedAccountStatus === "terminated" ||
        !restrictions.canAccessStandardPlatform
      ) {
        continue;
      }

      displayRank += 1;
      const isAnon = row.anonymousRecognitionMode;
      items.push({
        rank: displayRank,
        userId: isAnon ? null : row.userId,
        username: isAnon ? null : row.username,
        displayName: isAnon ? `Anonymous Supporter #${displayRank}` : row.displayName,
        avatarUrl:
          !isAnon && row.avatarMediaId
            ? `/v1/media/${row.avatarMediaId}/access?variant=thumbnail`
            : null,
        verifiedLifetimeSupportCents: row.hideContributionAmount ? null : row.cents,
        highestMilestoneSlug: row.highestMilestoneSlug,
        highestMilestoneName: row.highestMilestoneSlug
          ? (milestoneNames.get(row.highestMilestoneSlug) ?? row.highestMilestoneSlug)
          : null,
        isAnonymous: isAnon,
        amountHidden: row.hideContributionAmount,
        hasProBadge: !isAnon && proUserIds.has(row.userId),
      });
    }

    return {
      snapshotGeneratedAt: snap.generatedAt.toISOString(),
      totalEligibleSupporters: items.length,
      items,
    };
  }

  // ==================== Discord Account Linking & Role Sync ====================

  initiateDiscordOAuth(userId: string): {
    authorizationUrl: string;
    state: string;
    scope: "identify";
    mode: "local_synthetic" | "unconfigured_fail_closed";
  } {
    const isLocalOrTest = this.appEnv === "local" || this.appEnv === "test";
    if (!isLocalOrTest) {
      throw new AuthApiError({
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        code: "DISCORD_PRODUCTION_UNCONFIGURED",
        message:
          "Discord OAuth integration is disabled fail-closed pending DISCORD-PRODUCTION-CONFIGURATION ratification.",
      });
    }
    const state = randomBytes(24).toString("hex");
    this.pendingDiscordStates.set(state, {
      userId,
      expiresAt: Date.now() + 10 * 60 * 1000,
    });
    const callbackUrl = `${this.publicOrigin.replace(/\/$/, "")}/account/billing?discord_callback=1&state=${encodeURIComponent(state)}`;
    return {
      authorizationUrl: callbackUrl,
      state,
      scope: "identify",
      mode: "local_synthetic",
    };
  }

  async completeDiscordOAuthCallback(params: {
    userId: string;
    state: string;
    code: string;
    syntheticDiscordUserId?: string;
    syntheticDiscordUsername?: string;
  }) {
    const isLocalOrTest = this.appEnv === "local" || this.appEnv === "test";
    if (!isLocalOrTest) {
      throw new AuthApiError({
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        code: "DISCORD_PRODUCTION_UNCONFIGURED",
        message: "Discord OAuth callback is disabled fail-closed outside local/test.",
      });
    }

    const stored = this.pendingDiscordStates.get(params.state);
    this.pendingDiscordStates.delete(params.state);
    if (!stored || stored.userId !== params.userId || stored.expiresAt < Date.now()) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "DISCORD_OAUTH_STATE_INVALID",
        message: "Discord OAuth state is missing, expired, or belongs to another session.",
      });
    }

    const discordUserId = (
      params.syntheticDiscordUserId ??
      `discord_local_${params.code.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 20) || randomBytes(6).toString("hex")}`
    ).slice(0, 64);
    const discordUsername = (
      params.syntheticDiscordUsername ?? `member_${discordUserId.slice(-6)}`
    ).slice(0, 64);

    // Prevent associating a Discord account already linked to a different Project Space user
    const [conflict] = await this.dbHandle.db
      .select({ userId: discordAccountLinks.userId })
      .from(discordAccountLinks)
      .where(eq(discordAccountLinks.discordUserId, discordUserId))
      .limit(1);

    if (conflict && conflict.userId !== params.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.CONFLICT,
        code: "DISCORD_ACCOUNT_ALREADY_LINKED",
        message: "This Discord account is already linked to another Project Space member.",
      });
    }

    const encryptedToken = this.discordTokenBox.encrypt(
      `synthetic_discord_token_${params.code}`,
      `discord_token:${params.userId}`,
    );

    const [link] = await this.dbHandle.db
      .insert(discordAccountLinks)
      .values({
        userId: params.userId,
        discordUserId,
        discordUsername,
        oauthScope: "identify",
        accessTokenEncrypted: encryptedToken.ciphertext,
        tokenKeyVersion: encryptedToken.keyVersion,
        tokenExpiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        syncStatus: "linked",
      })
      .onConflictDoUpdate({
        target: discordAccountLinks.userId,
        set: {
          discordUserId,
          discordUsername,
          accessTokenEncrypted: encryptedToken.ciphertext,
          tokenKeyVersion: encryptedToken.keyVersion,
          syncStatus: "linked",
          lastSyncErrorCode: null,
          updatedAt: new Date(),
        },
      })
      .returning();

    await this.enqueueDiscordSyncIfLinked(params.userId, "discord_account_linked");
    const syncResult = await this.processPendingDiscordSyncJobsForUser(params.userId);
    return { link, syncResult };
  }

  async unlinkDiscordAccount(userId: string) {
    const [existing] = await this.dbHandle.db
      .select()
      .from(discordAccountLinks)
      .where(eq(discordAccountLinks.userId, userId))
      .limit(1);
    if (!existing) return { unlinked: false };

    await this.dbHandle.db.transaction(async (tx) => {
      await tx.delete(discordAccountLinks).where(eq(discordAccountLinks.userId, userId));
      await tx.insert(financialAuditEvents).values({
        actorUserId: userId,
        actorType: "user",
        actionType: "discord.account.unlinked",
        targetEntityType: "discord_account_link",
        targetEntityId: existing.id,
        targetUserId: userId,
        reason: "user_requested_unlink",
        beforeJson: { discordUserId: existing.discordUserId, roles: existing.assignedRolesJson },
        afterJson: {},
      });
    });

    return { unlinked: true };
  }

  async enqueueDiscordSyncIfLinked(
    userId: string,
    triggerReason: string,
    tx?: Tx,
  ): Promise<string | null> {
    const db = tx ?? this.dbHandle.db;
    const [link] = await db
      .select()
      .from(discordAccountLinks)
      .where(eq(discordAccountLinks.userId, userId))
      .limit(1);
    if (!link) return null;

    const eff = await this.getEffectiveEntitlements(userId, db);
    const allowlistedDesired = eff.desiredDiscordRoleKeys.filter((k) =>
      MANAGED_DISCORD_ROLE_KEYS.has(k),
    );

    const [job] = await db
      .insert(discordSyncJobs)
      .values({
        userId,
        discordUserId: link.discordUserId,
        desiredRoleKeysJson: allowlistedDesired,
        triggerReason: triggerReason.slice(0, 120),
        status: "pending",
      })
      .returning({ id: discordSyncJobs.id });

    return job!.id;
  }

  /**
   * Executes pending Discord sync jobs for a user (synthetic local adapter in local/test;
   * fails closed cleanly without invalidating Project Space payments when unavailable).
   */
  async processPendingDiscordSyncJobsForUser(
    userId: string,
    simulatedFailure?: "not_in_guild" | "permission_error" | "rate_limited" | "outage",
  ) {
    const jobs = await this.dbHandle.db
      .select()
      .from(discordSyncJobs)
      .where(and(eq(discordSyncJobs.userId, userId), eq(discordSyncJobs.status, "pending")))
      .orderBy(asc(discordSyncJobs.createdAt))
      .limit(10);

    let synced = 0;
    let failed = 0;

    for (const job of jobs) {
      const allowlisted = (job.desiredRoleKeysJson ?? []).filter((r) =>
        MANAGED_DISCORD_ROLE_KEYS.has(r),
      );

      if (simulatedFailure) {
        failed += 1;
        const statusMap = {
          not_in_guild: "not_in_guild",
          permission_error: "permission_error",
          rate_limited: "rate_limited",
          outage: "outage_retry",
        } as const;
        await this.dbHandle.db
          .update(discordSyncJobs)
          .set({
            status: job.attemptCount + 1 >= job.maxAttempts ? "dead" : "failed",
            attemptCount: job.attemptCount + 1,
            lastError: simulatedFailure,
            nextAttemptAt: new Date(Date.now() + 60_000),
          })
          .where(eq(discordSyncJobs.id, job.id));
        await this.dbHandle.db
          .update(discordAccountLinks)
          .set({
            syncStatus: statusMap[simulatedFailure],
            lastSyncErrorCode: simulatedFailure,
            updatedAt: new Date(),
          })
          .where(eq(discordAccountLinks.userId, userId));

        if (simulatedFailure === "not_in_guild") {
          await this.emitFinancialNotification({
            recipientUserId: userId,
            eventType: "discord_sync_action_required",
            targetType: "discord_link",
            targetId: job.id,
            groupKey: `discord_action:${userId}`,
            safeSummary:
              "Join the official Project Space Discord server and retry role sync to activate your supporter roles.",
          });
        }
        continue;
      }

      if (this.appEnv !== "local" && this.appEnv !== "test") {
        failed += 1;
        await this.dbHandle.db
          .update(discordSyncJobs)
          .set({
            status: "failed",
            attemptCount: job.attemptCount + 1,
            lastError: "DISCORD_BOT_UNCONFIGURED_FAIL_CLOSED",
          })
          .where(eq(discordSyncJobs.id, job.id));
        continue;
      }

      // Synthetic local sync applies strictly allowlisted supporter/Pro roles only
      await this.dbHandle.db
        .update(discordAccountLinks)
        .set({
          syncStatus: "synced",
          assignedRolesJson: allowlisted,
          lastSyncedAt: new Date(),
          lastSyncErrorCode: null,
          updatedAt: new Date(),
        })
        .where(eq(discordAccountLinks.userId, userId));

      await this.dbHandle.db
        .update(discordSyncJobs)
        .set({
          status: "completed",
          attemptCount: job.attemptCount + 1,
          processedAt: new Date(),
          lastError: null,
        })
        .where(eq(discordSyncJobs.id, job.id));

      await this.emitFinancialNotification({
        recipientUserId: userId,
        eventType: "discord_role_synced",
        targetType: "discord_link",
        targetId: job.id,
        groupKey: `discord_sync:${userId}:${job.id}`,
        safeSummary: `Your Project Space supporter Discord roles have been synchronized (${allowlisted.length} managed role(s)).`,
      });
      synced += 1;
    }

    return { synced, failed };
  }

  async getDiscordLinkStatus(userId: string) {
    const [link] = await this.dbHandle.db
      .select({
        id: discordAccountLinks.id,
        discordUserId: discordAccountLinks.discordUserId,
        discordUsername: discordAccountLinks.discordUsername,
        oauthScope: discordAccountLinks.oauthScope,
        syncStatus: discordAccountLinks.syncStatus,
        assignedRolesJson: discordAccountLinks.assignedRolesJson,
        lastSyncedAt: discordAccountLinks.lastSyncedAt,
        lastSyncErrorCode: discordAccountLinks.lastSyncErrorCode,
        linkedAt: discordAccountLinks.linkedAt,
      })
      .from(discordAccountLinks)
      .where(eq(discordAccountLinks.userId, userId))
      .limit(1);
    return link ?? null;
  }

  /**
   * Public profile badge projection — trustworthy platform-owned indicators rendered exclusively
   * in protected host chrome (never forgeable by profile CSS or sandboxed HTML).
   */
  async getPublicProfileSupporterBadges(userId: string): Promise<{
    hasProBadge: boolean;
    highestMilestoneSlug: string | null;
    highestMilestoneName: string | null;
    highestMilestoneArtworkSlug: string | null;
    hideMilestoneBadges: boolean;
  }> {
    const [eff, rec] = await Promise.all([
      this.getEffectiveEntitlements(userId),
      this.getUserRecognitionProfile(userId),
    ]);

    let milestoneName: string | null = null;
    let artworkSlug: string | null = null;
    if (rec.highestMilestoneSlug && !rec.hideMilestoneBadges) {
      const [ms] = await this.dbHandle.db
        .select({
          name: supporterMilestoneConfigs.name,
          artworkSlug: supporterMilestoneConfigs.artworkSlug,
        })
        .from(supporterMilestoneConfigs)
        .where(eq(supporterMilestoneConfigs.slug, rec.highestMilestoneSlug))
        .limit(1);
      milestoneName = ms?.name ?? null;
      artworkSlug = ms?.artworkSlug ?? null;
    }

    return {
      hasProBadge: eff.hasProMembership,
      highestMilestoneSlug: rec.hideMilestoneBadges ? null : rec.highestMilestoneSlug,
      highestMilestoneName: milestoneName,
      highestMilestoneArtworkSlug: artworkSlug,
      hideMilestoneBadges: rec.hideMilestoneBadges,
    };
  }
}
