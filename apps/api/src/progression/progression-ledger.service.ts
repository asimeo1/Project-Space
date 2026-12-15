import { HttpStatus } from "@nestjs/common";
import {
  communityLayoutApplications,
  communityLayouts,
  computeEffectiveAgePermissions,
  notificationPreferences,
  notifications,
  privacySettings,
  progressionEvents,
  progressionFraudSignals,
  progressionLevelConfigs,
  progressionRankConfigs,
  assessPhase9Baseline,
  initializePhase9Baseline,
  userAgeState,
  userProgressionState,
  users,
  xpEventRules,
  xpLedger,
  xpRuleVersions,
  type AgeAssuranceStatus,
  type AgeBand,
  type AgeEligibility,
} from "@retro-social/db";
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  or,
  sql,
  withTransaction,
  type DbHandle,
  type Tx,
} from "@retro-social/db/client";
import {
  computeLevelFromXp,
  type LevelCurveRow,
  type ProgressionEntitlementContract,
  type ProgressionVisibility,
} from "@retro-social/shared";
import { AuthApiError } from "../auth/auth.errors.js";

/**
 * Source entity types strictly forbidden from emitting XP or being inspected for progression.
 * Private messages (mail, IM, group chat, community chat) and moderation reports NEVER yield XP.
 */
export const FORBIDDEN_PROGRESSION_SOURCES = new Set<string>([
  "private_mail",
  "instant_message",
  "group_chat",
  "community_chat",
  "message",
  "conversation",
  "moderation_report",
  "report",
]);

/**
 * Maps short/legacy event aliases cleanly to canonical v1 ruleKey names.
 */
const EVENT_TYPE_ALIASES: Record<string, string> = {
  email_verified: "onboarding.email_verified",
  profile_completed: "profile.completed",
  studio_first_publish: "profile.studio_first_publish",
  friendship_accepted: "social.first_mutual_friend",
  community_joined: "community.first_join",
  layout_published: "layout.community_published",
  layout_adopted_other_user: "layout.qualified_adoption",
  blog_published: "blog.published_discoverable",
  received_kudos: "blog.qualified_kudos_milestone",
  blog_featured_editorial: "blog.editorial_featured",
  forum_topic_created: "forum.topic_approved",
  forum_reply_created: "forum.reply_meaningful",
  forum_poll_created: "forum.topic_approved",
  post_published: "post.approved_meaningful",
  comment_created: "post.meaningful_comment",
  reaction_given: "post.qualified_engagement_milestone",
  received_reaction: "post.qualified_engagement_milestone",
  community_topic_created: "community.discussion_topic_approved",
  community_reply_created: "community.discussion_reply_approved",
  community_created: "community.stewardship_monthly",
  community_announcement_created: "community.discussion_topic_approved",
  bulletin_posted: "post.approved_meaningful",
  achievement_unlocked: "achievement.unlocked_bonus",
};

export const PHASE9_ENTITLEMENT_CONTRACT: ProgressionEntitlementContract = {
  proSupporterActive: false,
  paidXpMultiplier: 1,
  paidTrustBoost: false,
  paidLeaderboardBoost: false,
  unlockedCosmeticTiers: ["free", "official", "achievement", "seasonal"],
};

export interface EnqueueProgressionEventInput {
  userId: string;
  actorUserId?: string | null;
  eventType: string;
  sourceEntityType: string;
  sourceEntityId: string;
  idempotencyKey: string;
  metadata?: Record<string, unknown>;
  occurredAt?: Date;
}

export interface ProcessProgressionEventResult {
  eventId: string;
  outcome: "processed" | "skipped" | "failed";
  reason?: string;
  ledgerEntryId?: string;
  xpDelta?: number;
  pendingXpDelta?: number;
  newLevel?: number;
  leveledUp?: boolean;
  rankedUp?: boolean;
}

export interface ReversalResult {
  reversedCount: number;
  totalXpReversed: number;
  pendingXpVoided: number;
  ledgerEntryIds: string[];
}

export class ProgressionLedgerService {
  private seededOnce = false;

  constructor(private readonly dbHandle: DbHandle) {}

  async ensureSeeded(): Promise<void> {
    // One-shot per process: do not re-assess on later calls. Integration/admin paths may
    // intentionally mutate catalogues after the initial baseline; re-running init would
    // either no-op (ON CONFLICT DO NOTHING) or false-fail completeness checks.
    if (this.seededOnce) return;

    const existing = await assessPhase9Baseline(this.dbHandle.pool);
    if (existing.complete) {
      this.seededOnce = true;
      return;
    }

    const appEnv = process.env.APP_ENV?.trim();
    const result = await initializePhase9Baseline(this.dbHandle.db, this.dbHandle.pool, {
      localDevMode: appEnv === "local" || appEnv === "test",
    });
    if (!result.assessmentAfter.complete) {
      throw new Error(
        `phase9_baseline_incomplete:${result.assessmentAfter.missing.join(",") || "unknown"}`,
      );
    }
    this.seededOnce = true;
  }

  resolveCanonicalRuleKey(eventType: string): string {
    return EVENT_TYPE_ALIASES[eventType] ?? eventType;
  }

  async enqueueEvent(
    input: EnqueueProgressionEventInput,
    tx?: Tx,
  ): Promise<{ id: string | null; enqueued: boolean }> {
    if (
      FORBIDDEN_PROGRESSION_SOURCES.has(input.sourceEntityType) ||
      FORBIDDEN_PROGRESSION_SOURCES.has(input.eventType)
    ) {
      return { id: null, enqueued: false };
    }
    if (!tx) {
      await this.ensureSeeded();
    }
    const runner = tx ?? this.dbHandle.db;
    const now = input.occurredAt ?? new Date();
    const inserted = await runner
      .insert(progressionEvents)
      .values({
        dedupeKey: input.idempotencyKey.slice(0, 220),
        eventType: this.resolveCanonicalRuleKey(input.eventType),
        recipientUserId: input.userId,
        actorUserId: input.actorUserId ?? null,
        sourceEntityType: input.sourceEntityType,
        sourceEntityId: input.sourceEntityId,
        payloadJson: input.metadata ?? {},
        status: "pending",
        createdAt: now,
      })
      .onConflictDoNothing({ target: progressionEvents.dedupeKey })
      .returning({ id: progressionEvents.id });

    if (!inserted[0]) {
      return { id: null, enqueued: false };
    }
    return { id: inserted[0].id, enqueued: true };
  }

  async lockOrCreateUserStateInTx(tx: Tx, userId: string, now: Date) {
    await tx
      .insert(userProgressionState)
      .values({
        userId,
        totalXp: 0,
        pendingXp: 0,
        lifetimeEarnedXp: 0,
        lifetimeReversedXp: 0,
        currentLevel: 1,
        grandfatheredMinLevel: 1,
        currentRankKey: "guestbook_signer",
        curveVersion: 1,
        levelReachedAt: now,
        achievementsEarnedCount: 0,
        leaderboardExcluded: false,
        reconciledAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing({ target: userProgressionState.userId });

    const locked = await tx.execute<{
      user_id: string;
      total_xp: number;
      pending_xp: number;
      lifetime_earned_xp: number;
      lifetime_reversed_xp: number;
      current_level: number;
      grandfathered_min_level: number;
      current_rank_key: string;
      curve_version: number;
      level_reached_at: Date;
      achievements_earned_count: number;
      leaderboard_excluded: boolean;
      fraud_restricted_until: Date | null;
    }>(sql`
      SELECT user_id, total_xp, pending_xp, lifetime_earned_xp, lifetime_reversed_xp,
             current_level, grandfathered_min_level, current_rank_key, curve_version,
             level_reached_at, achievements_earned_count, leaderboard_excluded,
             fraud_restricted_until
      FROM app.user_progression_state
      WHERE user_id = ${userId}::uuid
      FOR UPDATE
    `);

    const row = locked.rows[0];
    if (!row) {
      throw new Error(`Failed to lock user_progression_state for ${userId}`);
    }
    return row;
  }

  async loadActiveLevelCurveInTx(tx: Tx): Promise<{ curveVersion: number; rows: LevelCurveRow[] }> {
    const rows = await tx
      .select({
        curveVersion: progressionLevelConfigs.curveVersion,
        level: progressionLevelConfigs.level,
        cumulativeXp: progressionLevelConfigs.cumulativeXp,
        xpToNext: progressionLevelConfigs.xpToNext,
      })
      .from(progressionLevelConfigs)
      .where(eq(progressionLevelConfigs.isActive, true))
      .orderBy(asc(progressionLevelConfigs.level));

    return {
      curveVersion: rows[0]?.curveVersion ?? 1,
      rows: rows.map((r) => ({
        level: r.level,
        cumulativeXp: r.cumulativeXp,
        xpToNext: r.xpToNext,
      })),
    };
  }

  async resolveRankForLevelInTx(tx: Tx, level: number) {
    const [rank] = await tx
      .select()
      .from(progressionRankConfigs)
      .where(
        and(
          eq(progressionRankConfigs.isActive, true),
          lte(progressionRankConfigs.minLevel, level),
          or(isNull(progressionRankConfigs.maxLevel), gte(progressionRankConfigs.maxLevel, level)),
        ),
      )
      .orderBy(desc(progressionRankConfigs.minLevel))
      .limit(1);

    if (rank) return rank;

    const [highest] = await tx
      .select()
      .from(progressionRankConfigs)
      .where(eq(progressionRankConfigs.isActive, true))
      .orderBy(desc(progressionRankConfigs.minLevel))
      .limit(1);
    return highest ?? null;
  }

  async emitDeduplicatedNotificationInTx(
    tx: Tx,
    input: {
      userId: string;
      eventType: string;
      targetType: string;
      targetId: string;
      groupKey: string;
      safeSummary: string;
      linkPath: string;
      now: Date;
    },
  ): Promise<void> {
    const [prefs] = await tx
      .select({ inAppProgression: notificationPreferences.inAppProgression })
      .from(notificationPreferences)
      .where(eq(notificationPreferences.userId, input.userId))
      .limit(1);

    if (prefs && prefs.inAppProgression === false) {
      return;
    }

    const existing = await tx
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(
          eq(notifications.recipientUserId, input.userId),
          eq(notifications.groupKey, input.groupKey),
        ),
      )
      .limit(1);
    if (existing[0]) return;

    await tx.insert(notifications).values({
      recipientUserId: input.userId,
      actorUserId: null,
      eventType: input.eventType,
      targetType: input.targetType,
      targetId: input.targetId,
      groupKey: input.groupKey,
      safeSummary: input.safeSummary,
      metadataJson: { linkPath: input.linkPath, count: 1 },
      createdAt: input.now,
      updatedAt: input.now,
    });
  }

  async recomputeProjectionFromLedgerInTx(
    tx: Tx,
    userId: string,
    now: Date,
    options?: { emitNotifications?: boolean; lastLedgerId?: string | null },
  ) {
    const prev = await this.lockOrCreateUserStateInTx(tx, userId, now);

    const agg = await tx.execute<{
      posted_net: string;
      lifetime_earned: string;
      lifetime_reversed: string;
      pending_net: string;
    }>(sql`
      SELECT
        COALESCE(SUM(xp_delta), 0)::text AS posted_net,
        COALESCE(SUM(CASE WHEN xp_delta > 0 THEN xp_delta ELSE 0 END), 0)::text AS lifetime_earned,
        COALESCE(SUM(CASE WHEN xp_delta < 0 THEN ABS(xp_delta) ELSE 0 END), 0)::text AS lifetime_reversed,
        COALESCE(SUM(pending_xp_delta), 0)::text AS pending_net
      FROM app.xp_ledger
      WHERE recipient_user_id = ${userId}::uuid
    `);

    const r = agg.rows[0];
    const totalXp = Math.max(0, Number(r?.posted_net ?? 0));
    const lifetimeEarnedXp = Math.max(0, Number(r?.lifetime_earned ?? 0));
    const lifetimeReversedXp = Math.max(0, Number(r?.lifetime_reversed ?? 0));
    const pendingXp = Math.max(0, Number(r?.pending_net ?? 0));

    const { curveVersion, rows: curve } = await this.loadActiveLevelCurveInTx(tx);
    // When XP decreases (e.g. reversal, fraud invalidation, negative admin adjustment),
    // clamp grandfatheredMinLevel down to the raw earned level so XP reversals ALWAYS
    // accurately lower the user's level and rank.
    const rawLevelInfo = computeLevelFromXp(totalXp, curve, 1);
    const effectiveGrandfather =
      totalXp < prev.total_xp
        ? Math.min(prev.grandfathered_min_level, rawLevelInfo.level)
        : prev.grandfathered_min_level;
    const levelInfo = computeLevelFromXp(totalXp, curve, effectiveGrandfather);
    const rank = await this.resolveRankForLevelInTx(tx, levelInfo.level);
    const prevRank = prev.current_rank_key
      ? (
          await tx
            .select()
            .from(progressionRankConfigs)
            .where(
              and(
                eq(progressionRankConfigs.isActive, true),
                eq(progressionRankConfigs.rankKey, prev.current_rank_key),
              ),
            )
            .limit(1)
        )[0]
      : null;

    const achCountRes = await tx.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n
      FROM app.user_achievements
      WHERE user_id = ${userId}::uuid
        AND status = 'earned'
        AND revoked_at IS NULL
    `);
    const achievementsEarnedCount = Number(achCountRes.rows[0]?.n ?? 0);

    const leveledUp = levelInfo.level > prev.current_level;
    const rankedUp =
      rank !== null &&
      rank.rankKey !== prev.current_rank_key &&
      (prevRank ? rank.minLevel > prevRank.minLevel : rank.minLevel > 1);

    await tx
      .update(userProgressionState)
      .set({
        totalXp,
        pendingXp,
        lifetimeEarnedXp,
        lifetimeReversedXp,
        currentLevel: levelInfo.level,
        grandfatheredMinLevel: effectiveGrandfather,
        currentRankKey: rank?.rankKey ?? "guestbook_signer",
        curveVersion,
        levelReachedAt: leveledUp
          ? now
          : prev.level_reached_at
            ? new Date(prev.level_reached_at)
            : now,
        achievementsEarnedCount,
        ...(options?.lastLedgerId ? { lastLedgerId: options.lastLedgerId } : {}),
        reconciledAt: now,
        updatedAt: now,
      })
      .where(eq(userProgressionState.userId, userId));

    if (options?.emitNotifications !== false) {
      if (leveledUp) {
        await this.emitDeduplicatedNotificationInTx(tx, {
          userId,
          eventType: "progression_level_up",
          targetType: "progression_level",
          targetId: userId,
          groupKey: `progression:level:${levelInfo.level}`,
          safeSummary: `You reached Level ${levelInfo.level}${rank ? ` (${rank.name})` : ""}!`,
          linkPath: "/progression",
          now,
        });
      }
      if (rankedUp && rank) {
        await this.emitDeduplicatedNotificationInTx(tx, {
          userId,
          eventType: "progression_rank_up",
          targetType: "progression_rank",
          targetId: rank.id,
          groupKey: `progression:rank:${rank.rankKey}`,
          safeSummary: `New community rank unlocked: ${rank.name}!`,
          linkPath: "/progression",
          now,
        });
      }
    }

    return {
      totalXp,
      pendingXp,
      lifetimeEarnedXp,
      lifetimeReversedXp,
      level: levelInfo.level,
      rankKey: rank?.rankKey ?? "guestbook_signer",
      rankName: rank?.name ?? "Guestbook Signer",
      leveledUp,
      rankedUp,
      achievementsEarnedCount,
    };
  }

  async processEventById(
    eventId: string,
    now: Date = new Date(),
  ): Promise<ProcessProgressionEventResult> {
    await this.ensureSeeded();
    return withTransaction(this.dbHandle.db, async (tx) => {
      const evRes = await tx.execute<{
        id: string;
        dedupe_key: string;
        event_type: string;
        recipient_user_id: string;
        actor_user_id: string | null;
        source_entity_type: string;
        source_entity_id: string;
        payload_json: Record<string, unknown>;
        status: string;
      }>(sql`
        SELECT id, dedupe_key, event_type, recipient_user_id, actor_user_id,
               source_entity_type, source_entity_id, payload_json, status
        FROM app.progression_events
        WHERE id = ${eventId}::uuid
        FOR UPDATE
      `);
      const ev = evRes.rows[0];
      if (!ev) {
        return { eventId, outcome: "skipped", reason: "EVENT_NOT_FOUND" };
      }
      if (ev.status === "processed" || ev.status === "skipped") {
        return { eventId, outcome: "skipped", reason: "ALREADY_FINALIZED" };
      }

      const markSkipped = async (reason: string): Promise<ProcessProgressionEventResult> => {
        await tx
          .update(progressionEvents)
          .set({
            status: "skipped",
            processedAt: now,
            lastError: reason,
          })
          .where(eq(progressionEvents.id, ev.id));
        return { eventId: ev.id, outcome: "skipped", reason };
      };

      if (
        FORBIDDEN_PROGRESSION_SOURCES.has(ev.source_entity_type) ||
        FORBIDDEN_PROGRESSION_SOURCES.has(ev.event_type)
      ) {
        return markSkipped("FORBIDDEN_PRIVATE_SOURCE");
      }

      const [u] = await tx
        .select({
          accountStatus: users.accountStatus,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(eq(users.id, ev.recipient_user_id))
        .limit(1);
      if (!u || (u.accountStatus !== "active" && u.accountStatus !== "restricted")) {
        return markSkipped("ACCOUNT_NOT_ELIGIBLE");
      }

      const [age] = await tx
        .select({ ageEligibility: userAgeState.ageEligibility })
        .from(userAgeState)
        .where(eq(userAgeState.userId, ev.recipient_user_id))
        .limit(1);
      if (age && age.ageEligibility !== "eligible_16_plus") {
        return markSkipped("AGE_INELIGIBLE");
      }

      const state = await this.lockOrCreateUserStateInTx(tx, ev.recipient_user_id, now);
      if (state.fraud_restricted_until && new Date(state.fraud_restricted_until) > now) {
        return markSkipped("PROGRESSION_FRAUD_RESTRICTED");
      }

      const [activeVersion] = await tx
        .select()
        .from(xpRuleVersions)
        .where(eq(xpRuleVersions.isActive, true))
        .orderBy(desc(xpRuleVersions.version))
        .limit(1);
      if (!activeVersion) {
        return markSkipped("NO_ACTIVE_RULE_VERSION");
      }

      const canonicalKey = this.resolveCanonicalRuleKey(ev.event_type);
      const [rule] = await tx
        .select()
        .from(xpEventRules)
        .where(
          and(
            eq(xpEventRules.ruleVersion, activeVersion.version),
            eq(xpEventRules.ruleKey, canonicalKey),
          ),
        )
        .limit(1);

      if (!rule || !rule.isEnabled || rule.xpAmount <= 0) {
        return markSkipped("RULE_DISABLED_OR_MISSING");
      }

      const criteria = (rule.criteriaJson ?? {}) as Record<string, unknown>;
      const meta = ev.payload_json ?? {};

      // Anti-self interaction check
      if (
        criteria.disallowSelf === true &&
        ev.actor_user_id &&
        ev.actor_user_id === ev.recipient_user_id
      ) {
        return markSkipped("SELF_INTERACTION_EXCLUDED");
      }

      // Account age requirement on rule
      if (rule.minAccountAgeDays > 0) {
        const accountAgeDays = (now.getTime() - u.createdAt.getTime()) / 86_400_000;
        if (accountAgeDays < rule.minAccountAgeDays) {
          return markSkipped("ACCOUNT_AGE_BELOW_RULE_MIN");
        }
      }

      // Minimum quality length check
      const minChars =
        typeof criteria.minChars === "number"
          ? criteria.minChars
          : typeof criteria.minCharsOutsideQuotes === "number"
            ? criteria.minCharsOutsideQuotes
            : 0;
      if (minChars > 0) {
        const charLen =
          typeof meta.charLength === "number"
            ? meta.charLength
            : typeof meta.textLength === "number"
              ? meta.textLength
              : minChars;
        if (charLen < minChars) {
          return markSkipped("BELOW_MIN_QUALITY_CHARS");
        }
      }

      // One-time rule guard
      if (rule.isOneTime) {
        const prevOneTime = await tx.execute<{ n: number }>(sql`
          SELECT count(*)::int AS n
          FROM app.xp_ledger
          WHERE recipient_user_id = ${ev.recipient_user_id}::uuid
            AND source_event_type = ${canonicalKey}
            AND entry_type IN ('award','pending_hold')
        `);
        if (Number(prevOneTime.rows[0]?.n ?? 0) > 0) {
          return markSkipped("ONE_TIME_RULE_ALREADY_AWARDED");
        }
      }

      // Cooldown check
      if (rule.cooldownSeconds > 0) {
        const cooldownSince = new Date(now.getTime() - rule.cooldownSeconds * 1000);
        const recent = await tx.execute<{ n: number }>(sql`
          SELECT count(*)::int AS n
          FROM app.xp_ledger
          WHERE recipient_user_id = ${ev.recipient_user_id}::uuid
            AND source_event_type = ${canonicalKey}
            AND entry_type IN ('award','pending_hold')
            AND created_at >= ${cooldownSince}
        `);
        if (Number(recent.rows[0]?.n ?? 0) > 0) {
          return markSkipped("COOLDOWN_ACTIVE");
        }
      }

      // UTC-day rule cap & global daily repeatable cap
      const dayStartUtc = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0),
      );
      if (rule.dailyCap !== null && rule.dailyCap > 0) {
        const dayCountRes = await tx.execute<{ n: number }>(sql`
          SELECT count(*)::int AS n
          FROM app.xp_ledger
          WHERE recipient_user_id = ${ev.recipient_user_id}::uuid
            AND source_event_type = ${canonicalKey}
            AND entry_type IN ('award','pending_hold')
            AND created_at >= ${dayStartUtc}
        `);
        if (Number(dayCountRes.rows[0]?.n ?? 0) >= rule.dailyCap) {
          return markSkipped("DAILY_RULE_CAP_REACHED");
        }
      }

      if (rule.weeklyCap !== null && rule.weeklyCap > 0) {
        const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
        const weekCountRes = await tx.execute<{ n: number }>(sql`
          SELECT count(*)::int AS n
          FROM app.xp_ledger
          WHERE recipient_user_id = ${ev.recipient_user_id}::uuid
            AND source_event_type = ${canonicalKey}
            AND entry_type IN ('award','pending_hold')
            AND created_at >= ${weekAgo}
        `);
        if (Number(weekCountRes.rows[0]?.n ?? 0) >= rule.weeklyCap) {
          return markSkipped("WEEKLY_RULE_CAP_REACHED");
        }
      }

      let grantedXp = rule.xpAmount;

      // Global daily repeatable XP cap (one-time milestones & achievement bonuses bypass!)
      const bypassGlobalCap =
        rule.isOneTime ||
        canonicalKey === "achievement.unlocked_bonus" ||
        canonicalKey === "blog.editorial_featured" ||
        canonicalKey === "account.anniversary";

      if (!bypassGlobalCap && activeVersion.dailyRepeatableCap > 0) {
        const globalRes = await tx.execute<{ xp_sum: string }>(sql`
          SELECT COALESCE(SUM(GREATEST(xp_delta, pending_xp_delta)), 0)::text AS xp_sum
          FROM app.xp_ledger
          WHERE recipient_user_id = ${ev.recipient_user_id}::uuid
            AND entry_type IN ('award','pending_hold')
            AND source_event_type NOT IN (
              'achievement.unlocked_bonus',
              'onboarding.email_verified',
              'profile.completed',
              'profile.studio_first_publish',
              'social.first_mutual_friend',
              'community.first_join',
              'blog.editorial_featured',
              'account.anniversary'
            )
            AND created_at >= ${dayStartUtc}
        `);
        const todayGlobalXp = Number(globalRes.rows[0]?.xp_sum ?? 0);
        const remainingGlobal = Math.max(0, activeVersion.dailyRepeatableCap - todayGlobalXp);
        if (remainingGlobal <= 0) {
          return markSkipped("GLOBAL_DAILY_REPEATABLE_CAP");
        }
        grantedXp = Math.min(grantedXp, remainingGlobal);
      }

      if (grantedXp <= 0) {
        return markSkipped("ZERO_NET_XP");
      }

      const isPending = rule.holdSeconds > 0;
      const holdReleasesAt = isPending ? new Date(now.getTime() + rule.holdSeconds * 1000) : null;

      const insertedLedger = await tx
        .insert(xpLedger)
        .values({
          eventId: ev.id,
          idempotencyKey: `evt:${ev.dedupe_key}`,
          entryType: isPending ? "pending_hold" : "award",
          sourceEventType: canonicalKey,
          sourceEntityType: ev.source_entity_type,
          sourceEntityId: ev.source_entity_id,
          recipientUserId: ev.recipient_user_id,
          ruleVersion: activeVersion.version,
          xpDelta: isPending ? 0 : grantedXp,
          pendingXpDelta: isPending ? grantedXp : 0,
          awardState: isPending ? "pending" : "finalized",
          holdReleasesAt,
          reasonCode: canonicalKey,
          metadataJson: {
            ...meta,
            description: rule.description,
            actorUserId: ev.actor_user_id,
          },
          createdAt: now,
        })
        .onConflictDoNothing({ target: xpLedger.idempotencyKey })
        .returning({ id: xpLedger.id });

      if (!insertedLedger[0]) {
        return markSkipped("DUPLICATE_LEDGER_IDEMPOTENCY");
      }

      const proj = await this.recomputeProjectionFromLedgerInTx(tx, ev.recipient_user_id, now, {
        lastLedgerId: insertedLedger[0].id,
      });

      await tx
        .update(progressionEvents)
        .set({
          status: "processed",
          processedAt: now,
          lastError: null,
        })
        .where(eq(progressionEvents.id, ev.id));

      return {
        eventId: ev.id,
        outcome: "processed",
        ledgerEntryId: insertedLedger[0].id,
        xpDelta: isPending ? 0 : grantedXp,
        pendingXpDelta: isPending ? grantedXp : 0,
        newLevel: proj.level,
        leveledUp: proj.leveledUp,
        rankedUp: proj.rankedUp,
      };
    });
  }

  async processPendingEvents(
    limit = 50,
    now: Date = new Date(),
  ): Promise<ProcessProgressionEventResult[]> {
    await this.ensureSeeded();
    const pending = await this.dbHandle.db
      .select({ id: progressionEvents.id })
      .from(progressionEvents)
      .where(eq(progressionEvents.status, "pending"))
      .orderBy(asc(progressionEvents.createdAt))
      .limit(limit);

    const results: ProcessProgressionEventResult[] = [];
    for (const row of pending) {
      results.push(await this.processEventById(row.id, now));
    }
    return results;
  }

  async reverseLedgerEntriesForSource(input: {
    sourceEntityType: string;
    sourceEntityId: string;
    reasonCode: string;
    reasonText: string;
    reversalType?: "reversal" | "fraud_invalidation";
    maxAgeHours?: number;
    now?: Date;
  }): Promise<ReversalResult> {
    await this.ensureSeeded();
    const now = input.now ?? new Date();
    const entryType = input.reversalType ?? "reversal";
    const awardState = entryType === "fraud_invalidation" ? "invalidated" : "reversed";

    return withTransaction(this.dbHandle.db, async (tx) => {
      const candidates = await tx
        .select()
        .from(xpLedger)
        .where(
          and(
            eq(xpLedger.sourceEntityType, input.sourceEntityType),
            eq(xpLedger.sourceEntityId, input.sourceEntityId),
            inArray(xpLedger.entryType, ["award", "pending_hold", "hold_release"]),
          ),
        )
        .orderBy(asc(xpLedger.createdAt));

      const affectedUsers = new Set<string>();
      const ledgerEntryIds: string[] = [];
      let reversedCount = 0;
      let totalXpReversed = 0;
      let pendingXpVoided = 0;

      const lockedUsers = new Set<string>();
      for (const orig of candidates) {
        if (input.maxAgeHours !== undefined) {
          const ageHours = (now.getTime() - orig.createdAt.getTime()) / 3_600_000;
          if (ageHours > input.maxAgeHours) continue;
        }

        if (!lockedUsers.has(orig.recipientUserId)) {
          await this.lockOrCreateUserStateInTx(tx, orig.recipientUserId, now);
          lockedUsers.add(orig.recipientUserId);
        }

        const existingRev = await tx
          .select({ id: xpLedger.id })
          .from(xpLedger)
          .where(eq(xpLedger.reversesLedgerId, orig.id))
          .limit(1);
        if (existingRev[0]) continue;

        if (orig.entryType === "pending_hold") {
          const existingRel = await tx
            .select({ id: xpLedger.id })
            .from(xpLedger)
            .where(eq(xpLedger.releasesLedgerId, orig.id))
            .limit(1);
          if (existingRel[0]) continue;
        }

        const isPendingHold = orig.entryType === "pending_hold";
        const xpDelta = isPendingHold ? 0 : -Math.abs(orig.xpDelta);
        const pendingXpDelta = isPendingHold ? -Math.abs(orig.pendingXpDelta) : 0;

        const inserted = await tx
          .insert(xpLedger)
          .values({
            idempotencyKey: `rev:${orig.id}`,
            entryType,
            sourceEventType: orig.sourceEventType,
            sourceEntityType: orig.sourceEntityType,
            sourceEntityId: orig.sourceEntityId,
            recipientUserId: orig.recipientUserId,
            ruleVersion: orig.ruleVersion,
            xpDelta,
            pendingXpDelta,
            awardState,
            reversesLedgerId: orig.id,
            reasonCode: input.reasonCode,
            metadataJson: { reasonText: input.reasonText, reversedLedgerId: orig.id },
            createdAt: now,
          })
          .onConflictDoNothing({ target: xpLedger.idempotencyKey })
          .returning({ id: xpLedger.id });

        if (inserted[0]) {
          ledgerEntryIds.push(inserted[0].id);
          affectedUsers.add(orig.recipientUserId);
          reversedCount += 1;
          if (isPendingHold) pendingXpVoided += Math.abs(pendingXpDelta);
          else totalXpReversed += Math.abs(xpDelta);
        }
      }

      for (const uid of affectedUsers) {
        await this.recomputeProjectionFromLedgerInTx(tx, uid, now, { emitNotifications: false });
      }

      return { reversedCount, totalXpReversed, pendingXpVoided, ledgerEntryIds };
    });
  }

  async releaseMaturedPendingHolds(now: Date = new Date()): Promise<{
    released: number;
    voided: number;
  }> {
    await this.ensureSeeded();
    const dueHolds = await this.dbHandle.db.execute<{
      id: string;
      recipient_user_id: string;
      rule_version: number;
      source_event_type: string;
      source_entity_type: string;
      source_entity_id: string;
      pending_xp_delta: number;
    }>(sql`
      SELECT h.id, h.recipient_user_id, h.rule_version, h.source_event_type,
             h.source_entity_type, h.source_entity_id, h.pending_xp_delta
      FROM app.xp_ledger h
      WHERE h.entry_type = 'pending_hold'
        AND h.hold_releases_at IS NOT NULL
        AND h.hold_releases_at <= ${now}
        AND NOT EXISTS (
          SELECT 1 FROM app.xp_ledger c
          WHERE c.releases_ledger_id = h.id OR c.reverses_ledger_id = h.id
        )
      ORDER BY h.hold_releases_at ASC
      LIMIT 100
    `);

    let released = 0;
    let voided = 0;

    for (const hold of dueHolds.rows) {
      await withTransaction(this.dbHandle.db, async (tx) => {
        const state = await this.lockOrCreateUserStateInTx(tx, hold.recipient_user_id, now);
        let stillValid =
          !state.fraud_restricted_until || new Date(state.fraud_restricted_until) <= now;

        if (stillValid) {
          const [severeFraud] = await tx
            .select({ id: progressionFraudSignals.id })
            .from(progressionFraudSignals)
            .where(
              and(
                eq(progressionFraudSignals.userId, hold.recipient_user_id),
                eq(progressionFraudSignals.status, "open"),
                inArray(progressionFraudSignals.severity, ["high", "critical"]),
              ),
            )
            .limit(1);
          if (severeFraud) stillValid = false;
        }

        if (stillValid && hold.source_event_type === "layout.qualified_adoption") {
          const [appRow] = await tx
            .select({
              id: communityLayoutApplications.id,
              layoutId: communityLayoutApplications.layoutId,
            })
            .from(communityLayoutApplications)
            .where(eq(communityLayoutApplications.id, hold.source_entity_id))
            .limit(1);
          if (!appRow) {
            stillValid = false;
          } else {
            const [layoutRow] = await tx
              .select({ status: communityLayouts.status })
              .from(communityLayouts)
              .where(eq(communityLayouts.id, appRow.layoutId))
              .limit(1);
            if (!layoutRow || layoutRow.status !== "published") {
              stillValid = false;
            }
          }
        }

        const holdAmt = Math.abs(hold.pending_xp_delta);

        if (stillValid) {
          const inserted = await tx
            .insert(xpLedger)
            .values({
              idempotencyKey: `rel:${hold.id}`,
              entryType: "hold_release",
              sourceEventType: hold.source_event_type,
              sourceEntityType: hold.source_entity_type,
              sourceEntityId: hold.source_entity_id,
              recipientUserId: hold.recipient_user_id,
              ruleVersion: hold.rule_version,
              xpDelta: holdAmt,
              pendingXpDelta: -holdAmt,
              awardState: "finalized",
              releasesLedgerId: hold.id,
              reasonCode: "pending_hold_released",
              metadataJson: {
                holdLedgerId: hold.id,
                reasonText: "Pending verification hold matured and released",
              },
              createdAt: now,
            })
            .onConflictDoNothing({ target: xpLedger.idempotencyKey })
            .returning({ id: xpLedger.id });
          if (inserted[0]) released += 1;
        } else {
          const inserted = await tx
            .insert(xpLedger)
            .values({
              idempotencyKey: `void:${hold.id}`,
              entryType: "reversal",
              sourceEventType: hold.source_event_type,
              sourceEntityType: hold.source_entity_type,
              sourceEntityId: hold.source_entity_id,
              recipientUserId: hold.recipient_user_id,
              ruleVersion: hold.rule_version,
              xpDelta: 0,
              pendingXpDelta: -holdAmt,
              awardState: "reversed",
              reversesLedgerId: hold.id,
              reasonCode: "pending_hold_voided",
              metadataJson: {
                holdLedgerId: hold.id,
                reasonText: "Pending hold voided because layout or standing no longer qualified",
              },
              createdAt: now,
            })
            .onConflictDoNothing({ target: xpLedger.idempotencyKey })
            .returning({ id: xpLedger.id });
          if (inserted[0]) voided += 1;
        }

        await this.recomputeProjectionFromLedgerInTx(tx, hold.recipient_user_id, now);
      });
    }

    return { released, voided };
  }

  async reconcileUserProjection(userId: string, now: Date = new Date()) {
    await this.ensureSeeded();
    return withTransaction(this.dbHandle.db, async (tx) => {
      const before = await this.lockOrCreateUserStateInTx(tx, userId, now);
      const after = await this.recomputeProjectionFromLedgerInTx(tx, userId, now, {
        emitNotifications: false,
      });
      const drifted =
        before.total_xp !== after.totalXp ||
        before.pending_xp !== after.pendingXp ||
        before.current_level !== after.level ||
        before.current_rank_key !== after.rankKey;
      return { userId, drifted, before, after };
    });
  }

  async appendDirectLedgerEntryInTx(
    tx: Tx,
    input: {
      userId: string;
      entryType: "award" | "admin_adjustment" | "fraud_invalidation" | "reversal";
      sourceEventType: string;
      sourceEntityType: string;
      sourceEntityId: string;
      xpDelta: number;
      idempotencyKey: string;
      reasonCode: string;
      reasonText: string;
      auditLogId?: string | null;
      metadata?: Record<string, unknown>;
      now?: Date;
      emitNotifications?: boolean;
    },
  ) {
    const now = input.now ?? new Date();
    const [activeVer] = await tx
      .select({ version: xpRuleVersions.version })
      .from(xpRuleVersions)
      .where(eq(xpRuleVersions.isActive, true))
      .orderBy(desc(xpRuleVersions.version))
      .limit(1);

    const awardState =
      input.entryType === "fraud_invalidation"
        ? "invalidated"
        : input.entryType === "reversal"
          ? "reversed"
          : "finalized";

    const inserted = await tx
      .insert(xpLedger)
      .values({
        idempotencyKey: input.idempotencyKey,
        entryType: input.entryType,
        sourceEventType: input.sourceEventType,
        sourceEntityType: input.sourceEntityType,
        sourceEntityId: input.sourceEntityId,
        recipientUserId: input.userId,
        ruleVersion: activeVer?.version ?? 1,
        xpDelta: input.xpDelta,
        pendingXpDelta: 0,
        awardState,
        auditLogId: input.auditLogId ?? null,
        reasonCode: input.reasonCode,
        metadataJson: { ...(input.metadata ?? {}), reasonText: input.reasonText },
        createdAt: now,
      })
      .onConflictDoNothing({ target: xpLedger.idempotencyKey })
      .returning({ id: xpLedger.id });

    if (!inserted[0]) {
      return { inserted: false, ledgerEntryId: null, projection: null };
    }

    const projection = await this.recomputeProjectionFromLedgerInTx(tx, input.userId, now, {
      emitNotifications: input.emitNotifications,
      lastLedgerId: inserted[0].id,
    });
    return { inserted: true, ledgerEntryId: inserted[0].id, projection };
  }

  async getMyProgressionSummary(userId: string) {
    await this.ensureSeeded();
    const now = new Date();

    const state = await withTransaction(this.dbHandle.db, async (tx) => {
      await this.lockOrCreateUserStateInTx(tx, userId, now);
      const [row] = await tx
        .select()
        .from(userProgressionState)
        .where(eq(userProgressionState.userId, userId))
        .limit(1);
      const { rows: curve } = await this.loadActiveLevelCurveInTx(tx);
      const levelInfo = computeLevelFromXp(
        row?.totalXp ?? 0,
        curve,
        row?.grandfatheredMinLevel ?? 1,
      );
      const rank = await this.resolveRankForLevelInTx(tx, levelInfo.level);
      const allRanks = await tx
        .select()
        .from(progressionRankConfigs)
        .where(eq(progressionRankConfigs.isActive, true))
        .orderBy(asc(progressionRankConfigs.minLevel));
      const nextRank = rank ? (allRanks.find((r) => r.minLevel > rank.minLevel) ?? null) : null;
      return { row: row!, levelInfo, rank, nextRank };
    });

    const [priv] = await this.dbHandle.db
      .select({
        profileVisibility: privacySettings.profileVisibility,
        progressionVisibility: privacySettings.progressionVisibility,
        leaderboardOptIn: privacySettings.leaderboardOptIn,
        showAchievementsOnProfile: privacySettings.showAchievementsOnProfile,
      })
      .from(privacySettings)
      .where(eq(privacySettings.userId, userId))
      .limit(1);

    const [ageRow] = await this.dbHandle.db
      .select()
      .from(userAgeState)
      .where(eq(userAgeState.userId, userId))
      .limit(1);

    let verifiedAdultForLeaderboards = false;
    if (ageRow) {
      const computed = computeEffectiveAgePermissions(
        {
          dateOfBirth: ageRow.dateOfBirth,
          ageEligibility: ageRow.ageEligibility as AgeEligibility,
          ageBand: ageRow.ageBand as AgeBand,
          ageAssuranceStatus: ageRow.ageAssuranceStatus as AgeAssuranceStatus,
          ageAssuranceConfidence:
            ageRow.ageAssuranceConfidence === null ? null : Number(ageRow.ageAssuranceConfidence),
          verifiedAssuranceRecordId: ageRow.verifiedAssuranceRecordId,
          manualAgeLock: ageRow.manualAgeLock,
          ageRestrictions: ageRow.ageRestrictions,
        },
        now,
      );
      verifiedAdultForLeaderboards =
        computed.evaluated.ageEligibility === "eligible_16_plus" &&
        computed.evaluated.ageBand === "adult" &&
        computed.evaluated.ageAssuranceStatus === "verified" &&
        computed.effective.allowAdultCapabilities === true;
    }

    const style = (state.rank?.visualStyleJson ?? {}) as Record<string, unknown>;
    const colorHex = typeof style.accentHex === "string" ? style.accentHex : "#003399";
    const isFraudRestricted = Boolean(
      state.row.fraudRestrictedUntil && state.row.fraudRestrictedUntil > now,
    );

    return {
      userId,
      totalXp: state.row.totalXp,
      pendingXp: state.row.pendingXp,
      lifetimeEarnedXp: state.row.lifetimeEarnedXp,
      lifetimeReversedXp: state.row.lifetimeReversedXp,
      currentLevel: state.levelInfo.level,
      grandfatheredMinLevel: state.row.grandfatheredMinLevel,
      levelFloorXp: state.levelInfo.levelFloorXp,
      nextLevelXp: state.levelInfo.nextLevelXp,
      remainingXp: state.levelInfo.remainingXp,
      progressPercent: state.levelInfo.progressPercent,
      achievementsEarnedCount: state.row.achievementsEarnedCount,
      fraudRestricted: isFraudRestricted,
      leaderboardExcluded: state.row.leaderboardExcluded,
      rank: state.rank
        ? {
            id: state.rank.id,
            rankKey: state.rank.rankKey,
            name: state.rank.name,
            unlockSummary: state.rank.unlockSummary,
            minLevel: state.rank.minLevel,
            maxLevel: state.rank.maxLevel,
            colorHex,
            featuredBadgeSlots: state.rank.featuredBadgeSlots,
            badgeArtworkSlug: state.rank.badgeArtworkSlug,
            artworkUrl: `/v1/progression/artwork/${state.rank.badgeArtworkSlug}`,
          }
        : null,
      nextRank: state.nextRank
        ? {
            rankKey: state.nextRank.rankKey,
            name: state.nextRank.name,
            minLevel: state.nextRank.minLevel,
          }
        : null,
      privacy: {
        progressionVisibility: (priv?.progressionVisibility ?? "public") as ProgressionVisibility,
        leaderboardOptIn: priv?.leaderboardOptIn ?? false,
        showAchievementsOnProfile: priv?.showAchievementsOnProfile ?? true,
        canOptInLeaderboards: verifiedAdultForLeaderboards && priv?.profileVisibility === "public",
      },
      entitlementContract: PHASE9_ENTITLEMENT_CONTRACT,
    };
  }

  async getMyLedger(userId: string, query: { limit?: number; offset?: number } = {}) {
    await this.ensureSeeded();
    const limit = Math.min(Math.max(query.limit ?? 30, 1), 100);
    const offset = Math.max(query.offset ?? 0, 0);

    const [items, totalRes] = await Promise.all([
      this.dbHandle.db
        .select({
          id: xpLedger.id,
          entryType: xpLedger.entryType,
          sourceEventType: xpLedger.sourceEventType,
          sourceEntityType: xpLedger.sourceEntityType,
          sourceEntityId: xpLedger.sourceEntityId,
          xpDelta: xpLedger.xpDelta,
          pendingXpDelta: xpLedger.pendingXpDelta,
          awardState: xpLedger.awardState,
          holdReleasesAt: xpLedger.holdReleasesAt,
          reversesLedgerId: xpLedger.reversesLedgerId,
          releasesLedgerId: xpLedger.releasesLedgerId,
          reasonCode: xpLedger.reasonCode,
          metadataJson: xpLedger.metadataJson,
          createdAt: xpLedger.createdAt,
        })
        .from(xpLedger)
        .where(eq(xpLedger.recipientUserId, userId))
        .orderBy(desc(xpLedger.createdAt))
        .limit(limit)
        .offset(offset),
      this.dbHandle.db
        .select({ count: sql<number>`count(*)::int` })
        .from(xpLedger)
        .where(eq(xpLedger.recipientUserId, userId)),
    ]);

    return {
      items: items.map((i) => {
        const meta = (i.metadataJson ?? {}) as Record<string, unknown>;
        const reasonText =
          typeof meta.reasonText === "string"
            ? meta.reasonText
            : typeof meta.description === "string"
              ? meta.description
              : i.reasonCode;
        return {
          id: i.id,
          entryType: i.entryType,
          sourceEventType: i.sourceEventType,
          sourceEntityType: i.sourceEntityType,
          sourceEntityId: i.sourceEntityId,
          xpDelta: i.xpDelta,
          pendingXpDelta: i.pendingXpDelta,
          awardState: i.awardState,
          holdReleasesAt: i.holdReleasesAt?.toISOString() ?? null,
          reversesLedgerId: i.reversesLedgerId,
          releasesLedgerId: i.releasesLedgerId,
          reasonCode: i.reasonCode,
          reasonText,
          createdAt: i.createdAt.toISOString(),
        };
      }),
      total: totalRes[0]?.count ?? 0,
      limit,
      offset,
    };
  }

  async updateProgressionPrivacy(
    userId: string,
    input: {
      progressionVisibility?: ProgressionVisibility;
      leaderboardOptIn?: boolean;
      showAchievementsOnProfile?: boolean;
    },
    now: Date = new Date(),
  ) {
    if (input.leaderboardOptIn === true) {
      const [[age], [currentPriv]] = await Promise.all([
        this.dbHandle.db
          .select()
          .from(userAgeState)
          .where(eq(userAgeState.userId, userId))
          .limit(1),
        this.dbHandle.db
          .select({
            profileVisibility: privacySettings.profileVisibility,
            progressionVisibility: privacySettings.progressionVisibility,
          })
          .from(privacySettings)
          .where(eq(privacySettings.userId, userId))
          .limit(1),
      ]);

      let verifiedAdult = false;
      if (age) {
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
        verifiedAdult =
          computed.evaluated.ageEligibility === "eligible_16_plus" &&
          computed.evaluated.ageBand === "adult" &&
          computed.evaluated.ageAssuranceStatus === "verified" &&
          computed.effective.allowAdultCapabilities === true;
      }

      if (!verifiedAdult) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "LEADERBOARD_ADULT_AGE_REQUIRED",
          message:
            "Public leaderboard opt-in is only available to verified adult accounts under platform age-assurance policy.",
        });
      }

      if (currentPriv?.profileVisibility !== "public") {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "LEADERBOARD_PUBLIC_PROFILE_REQUIRED",
          message: "Your profile visibility must be set to Public before opting into leaderboards.",
        });
      }
    }

    await this.dbHandle.db
      .insert(privacySettings)
      .values({
        userId,
        progressionVisibility: input.progressionVisibility ?? "public",
        leaderboardOptIn: input.leaderboardOptIn ?? false,
        showAchievementsOnProfile: input.showAchievementsOnProfile ?? true,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: privacySettings.userId,
        set: {
          ...(input.progressionVisibility !== undefined
            ? { progressionVisibility: input.progressionVisibility }
            : {}),
          ...(input.leaderboardOptIn !== undefined
            ? { leaderboardOptIn: input.leaderboardOptIn }
            : {}),
          ...(input.showAchievementsOnProfile !== undefined
            ? { showAchievementsOnProfile: input.showAchievementsOnProfile }
            : {}),
          updatedAt: now,
        },
      });

    if (input.progressionVisibility && input.progressionVisibility !== "public") {
      await this.dbHandle.db
        .update(privacySettings)
        .set({ leaderboardOptIn: false, updatedAt: now })
        .where(eq(privacySettings.userId, userId));
    }

    const [updated] = await this.dbHandle.db
      .select({
        progressionVisibility: privacySettings.progressionVisibility,
        leaderboardOptIn: privacySettings.leaderboardOptIn,
        showAchievementsOnProfile: privacySettings.showAchievementsOnProfile,
      })
      .from(privacySettings)
      .where(eq(privacySettings.userId, userId))
      .limit(1);

    return (
      updated ?? {
        progressionVisibility: "public",
        leaderboardOptIn: false,
        showAchievementsOnProfile: true,
      }
    );
  }
}
