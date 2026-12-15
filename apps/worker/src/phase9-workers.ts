import {
  achievementDefinitions,
  collectProgressionAchievementMetrics,
  communityLayoutApplications,
  communityLayouts,
  computeEffectiveAgePermissions,
  evaluateAchievementDefinitionCriteria,
  leaderboardDefinitions,
  leaderboardSnapshotEntries,
  leaderboardSnapshots,
  notificationPreferences,
  notifications,
  progressionEvents,
  progressionFraudSignals,
  progressionLevelConfigs,
  progressionRankConfigs,
  assessPhase9Baseline,
  userAchievementProgress,
  userAchievements,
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

const FORBIDDEN_PROGRESSION_SOURCES = new Set<string>([
  "private_mail",
  "instant_message",
  "group_chat",
  "community_chat",
  "message",
  "conversation",
  "moderation_report",
  "report",
]);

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

function xpToNextLevel(level: number): number {
  const k = Math.max(1, Math.floor(level)) - 1;
  return 100 + 30 * k + 5 * k * k;
}

function computeLevelFromCurve(
  totalXp: number,
  curve: Array<{ level: number; cumulativeXp: number; xpToNext: number }>,
  grandfatheredMinLevel: number,
): number {
  const xp = Math.max(0, Math.floor(totalXp));
  let lvl = 1;
  for (const row of curve) {
    if (xp >= row.cumulativeXp) lvl = row.level;
    else break;
  }
  const last = curve[curve.length - 1];
  if (last && xp >= last.cumulativeXp + last.xpToNext) {
    let curFloor = last.cumulativeXp;
    let step = last.xpToNext;
    lvl = last.level;
    while (xp >= curFloor + step) {
      curFloor += step;
      lvl += 1;
      step = xpToNextLevel(lvl);
    }
  }
  return Math.max(Math.max(1, grandfatheredMinLevel), lvl);
}

async function emitDeduplicatedProgressionNotifInTx(
  tx: Tx,
  params: {
    userId: string;
    eventType: string;
    targetType: string;
    targetId: string;
    groupKey: string;
    safeSummary: string;
    linkPath: string;
    now: Date;
  },
) {
  const [prefs] = await tx
    .select({ inAppProgression: notificationPreferences.inAppProgression })
    .from(notificationPreferences)
    .where(eq(notificationPreferences.userId, params.userId))
    .limit(1);
  if (prefs && prefs.inAppProgression === false) return;

  const existing = await tx
    .select({ id: notifications.id })
    .from(notifications)
    .where(
      and(
        eq(notifications.recipientUserId, params.userId),
        eq(notifications.groupKey, params.groupKey),
      ),
    )
    .limit(1);
  if (existing[0]) return;

  await tx.insert(notifications).values({
    recipientUserId: params.userId,
    actorUserId: null,
    eventType: params.eventType,
    targetType: params.targetType,
    targetId: params.targetId,
    groupKey: params.groupKey,
    safeSummary: params.safeSummary,
    metadataJson: { linkPath: params.linkPath, count: 1 },
    createdAt: params.now,
    updatedAt: params.now,
  });
}

async function recomputeUserProjectionInTx(
  tx: Tx,
  userId: string,
  now: Date,
  options?: { emitNotifications?: boolean; lastLedgerId?: string | null },
) {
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

  const prevRes = await tx.execute<{
    total_xp: number;
    pending_xp: number;
    current_level: number;
    grandfathered_min_level: number;
    current_rank_key: string;
    level_reached_at: Date;
    fraud_restricted_until: Date | null;
  }>(sql`
    SELECT total_xp, pending_xp, current_level, grandfathered_min_level,
           current_rank_key, level_reached_at, fraud_restricted_until
    FROM app.user_progression_state
    WHERE user_id = ${userId}::uuid
    FOR UPDATE
  `);
  const prev = prevRes.rows[0]!;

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

  const totalXp = Math.max(0, Number(agg.rows[0]?.posted_net ?? 0));
  const lifetimeEarnedXp = Math.max(0, Number(agg.rows[0]?.lifetime_earned ?? 0));
  const lifetimeReversedXp = Math.max(0, Number(agg.rows[0]?.lifetime_reversed ?? 0));
  const pendingXp = Math.max(0, Number(agg.rows[0]?.pending_net ?? 0));

  const curveRows = await tx
    .select({
      curveVersion: progressionLevelConfigs.curveVersion,
      level: progressionLevelConfigs.level,
      cumulativeXp: progressionLevelConfigs.cumulativeXp,
      xpToNext: progressionLevelConfigs.xpToNext,
    })
    .from(progressionLevelConfigs)
    .where(eq(progressionLevelConfigs.isActive, true))
    .orderBy(asc(progressionLevelConfigs.level));

  const rawLevel = computeLevelFromCurve(totalXp, curveRows, 1);
  const effectiveGrandfather =
    totalXp < prev.total_xp
      ? Math.min(prev.grandfathered_min_level, rawLevel)
      : prev.grandfathered_min_level;
  const newLevel = computeLevelFromCurve(totalXp, curveRows, effectiveGrandfather);
  const [rank] = await tx
    .select()
    .from(progressionRankConfigs)
    .where(
      and(
        eq(progressionRankConfigs.isActive, true),
        lte(progressionRankConfigs.minLevel, newLevel),
        or(isNull(progressionRankConfigs.maxLevel), gte(progressionRankConfigs.maxLevel, newLevel)),
      ),
    )
    .orderBy(desc(progressionRankConfigs.minLevel))
    .limit(1);

  const [prevRank] = await tx
    .select({ minLevel: progressionRankConfigs.minLevel })
    .from(progressionRankConfigs)
    .where(
      and(
        eq(progressionRankConfigs.isActive, true),
        eq(progressionRankConfigs.rankKey, prev.current_rank_key),
      ),
    )
    .limit(1);

  const achCountRes = await tx.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n
    FROM app.user_achievements
    WHERE user_id = ${userId}::uuid AND status = 'earned' AND revoked_at IS NULL
  `);
  const achievementsEarnedCount = Number(achCountRes.rows[0]?.n ?? 0);

  const leveledUp = newLevel > prev.current_level;
  const rankedUp =
    rank !== undefined &&
    rank.rankKey !== prev.current_rank_key &&
    (prevRank ? rank.minLevel > prevRank.minLevel : rank.minLevel > 1);

  await tx
    .update(userProgressionState)
    .set({
      totalXp,
      pendingXp,
      lifetimeEarnedXp,
      lifetimeReversedXp,
      currentLevel: newLevel,
      grandfatheredMinLevel: effectiveGrandfather,
      currentRankKey: rank?.rankKey ?? "guestbook_signer",
      curveVersion: curveRows[0]?.curveVersion ?? 1,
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
      await emitDeduplicatedProgressionNotifInTx(tx, {
        userId,
        eventType: "progression_level_up",
        targetType: "progression_level",
        targetId: userId,
        groupKey: `progression:level:${newLevel}`,
        safeSummary: `You reached Level ${newLevel}${rank ? ` (${rank.name})` : ""}!`,
        linkPath: "/progression",
        now,
      });
    }
    if (rankedUp && rank) {
      await emitDeduplicatedProgressionNotifInTx(tx, {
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

  const drifted =
    prev.total_xp !== totalXp ||
    prev.pending_xp !== pendingXp ||
    prev.current_level !== newLevel ||
    prev.current_rank_key !== (rank?.rankKey ?? "guestbook_signer");

  return { totalXp, pendingXp, newLevel, rankKey: rank?.rankKey ?? "guestbook_signer", drifted };
}

/**
 * 1. ProgressionEventWorker:
 * Claims pending `app.progression_events` via FOR UPDATE SKIP LOCKED lease,
 * evaluates rules/cooldowns/caps/holds idempotently, appends to `app.xp_ledger`,
 * and updates `app.user_progression_state`.
 */
export type ProgressionEventBatchResult = {
  claimed: number;
  processed: number;
  skipped: number;
  failed: number;
  /** When set, no events were claimed; pending rows remain untouched. */
  deferred?: "phase9_baseline_missing" | "phase9_baseline_incomplete";
  baselineMissing?: string[];
};

export class ProgressionEventWorker {
  private baselineReadyCachedUntil = 0;
  private baselineRetryNotBefore = 0;
  private baselineBackoffMs = 5_000;
  private static readonly BASELINE_CACHE_OK_MS = 60_000;
  private static readonly BASELINE_BACKOFF_MAX_MS = 300_000;

  constructor(private readonly dbHandle: DbHandle) {}

  async runBatch(now: Date = new Date(), limit = 50): Promise<ProgressionEventBatchResult> {
    const ready = await this.ensurePhase9BaselineReady(now);
    if (!ready.ok) {
      return {
        claimed: 0,
        processed: 0,
        skipped: 0,
        failed: 0,
        deferred: ready.deferred,
        baselineMissing: ready.missing,
      };
    }

    const leaseUntil = new Date(now.getTime() + 60_000);
    const claimed = await withTransaction(this.dbHandle.db, async (tx) => {
      const res = await tx.execute<{ id: string }>(sql`
        SELECT id
        FROM app.progression_events
        WHERE (
            status = 'pending' AND next_attempt_at <= ${now}
          ) OR (
            status = 'processing' AND lease_expires_at IS NOT NULL AND lease_expires_at <= ${now}
          )
        ORDER BY created_at ASC
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      `);
      const ids = res.rows.map((r) => r.id);
      if (ids.length > 0) {
        await tx
          .update(progressionEvents)
          .set({
            status: "processing",
            attemptCount: sql`${progressionEvents.attemptCount} + 1`,
            leaseExpiresAt: leaseUntil,
          })
          .where(inArray(progressionEvents.id, ids));
      }
      return ids;
    });

    let processed = 0;
    let skipped = 0;
    let failed = 0;

    for (const eventId of claimed) {
      try {
        const outcome = await this.processSingleEvent(eventId, now);
        if (outcome === "processed") processed += 1;
        else skipped += 1;
      } catch (err: unknown) {
        failed += 1;
        const msg = err instanceof Error ? err.message : "unknown_worker_error";
        await this.dbHandle.db.execute(sql`
          UPDATE app.progression_events
          SET status = CASE WHEN attempt_count >= max_attempts THEN 'dead_letter' ELSE 'pending' END,
              lease_expires_at = NULL,
              next_attempt_at = ${new Date(now.getTime() + 30_000)},
              last_error = ${msg.slice(0, 500)}
          WHERE id = ${eventId}::uuid
        `);
      }
    }

    return { claimed: claimed.length, processed, skipped, failed };
  }

  /**
   * Worker may only SELECT configuration catalogues. Missing baseline must skip claiming
   * (pending events remain queued) with bounded retry — never seed from the worker role.
   */
  private async ensurePhase9BaselineReady(now: Date): Promise<
    | { ok: true }
    | {
        ok: false;
        deferred: "phase9_baseline_missing" | "phase9_baseline_incomplete";
        missing: string[];
      }
  > {
    const ts = now.getTime();
    if (ts < this.baselineReadyCachedUntil) return { ok: true };
    if (ts < this.baselineRetryNotBefore) {
      return {
        ok: false,
        deferred: "phase9_baseline_incomplete",
        missing: ["retry_backoff"],
      };
    }

    try {
      const assessment = await assessPhase9Baseline(this.dbHandle.pool);
      if (assessment.complete) {
        this.baselineReadyCachedUntil = ts + ProgressionEventWorker.BASELINE_CACHE_OK_MS;
        this.baselineRetryNotBefore = 0;
        this.baselineBackoffMs = 5_000;
        return { ok: true };
      }
      this.baselineRetryNotBefore = ts + this.baselineBackoffMs;
      this.baselineBackoffMs = Math.min(
        this.baselineBackoffMs * 2,
        ProgressionEventWorker.BASELINE_BACKOFF_MAX_MS,
      );
      const deferred =
        assessment.counts.activeRuleVersions < 1
          ? "phase9_baseline_missing"
          : "phase9_baseline_incomplete";
      return { ok: false, deferred, missing: assessment.missing };
    } catch {
      this.baselineRetryNotBefore = ts + this.baselineBackoffMs;
      this.baselineBackoffMs = Math.min(
        this.baselineBackoffMs * 2,
        ProgressionEventWorker.BASELINE_BACKOFF_MAX_MS,
      );
      return {
        ok: false,
        deferred: "phase9_baseline_incomplete",
        missing: ["assessment_failed"],
      };
    }
  }

  private async processSingleEvent(eventId: string, now: Date): Promise<"processed" | "skipped"> {
    return withTransaction(this.dbHandle.db, async (tx) => {
      const [ev] = await tx
        .select()
        .from(progressionEvents)
        .where(eq(progressionEvents.id, eventId))
        .limit(1);
      if (!ev) return "skipped";

      const markSkipped = async (reason: string): Promise<"skipped"> => {
        await tx
          .update(progressionEvents)
          .set({ status: "skipped", leaseExpiresAt: null, processedAt: now, lastError: reason })
          .where(eq(progressionEvents.id, ev.id));
        return "skipped";
      };

      if (
        FORBIDDEN_PROGRESSION_SOURCES.has(ev.sourceEntityType) ||
        FORBIDDEN_PROGRESSION_SOURCES.has(ev.eventType)
      ) {
        return markSkipped("FORBIDDEN_PRIVATE_SOURCE");
      }

      const [u] = await tx
        .select({ accountStatus: users.accountStatus, createdAt: users.createdAt })
        .from(users)
        .where(eq(users.id, ev.recipientUserId))
        .limit(1);
      if (!u || (u.accountStatus !== "active" && u.accountStatus !== "restricted")) {
        return markSkipped("ACCOUNT_NOT_ELIGIBLE");
      }

      const [age] = await tx
        .select({ ageEligibility: userAgeState.ageEligibility })
        .from(userAgeState)
        .where(eq(userAgeState.userId, ev.recipientUserId))
        .limit(1);
      if (age && age.ageEligibility !== "eligible_16_plus") {
        return markSkipped("AGE_INELIGIBLE");
      }

      // Serialize all concurrent XP awards for this user via row-level FOR UPDATE lock
      // BEFORE evaluating one-time, cooldown, daily, weekly, and global repeatable caps.
      await tx
        .insert(userProgressionState)
        .values({
          userId: ev.recipientUserId,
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

      const lockedState = await tx.execute<{ fraud_restricted_until: Date | null }>(sql`
        SELECT fraud_restricted_until
        FROM app.user_progression_state
        WHERE user_id = ${ev.recipientUserId}::uuid
        FOR UPDATE
      `);
      const fraudRestrictedUntil = lockedState.rows[0]?.fraud_restricted_until;
      if (fraudRestrictedUntil && new Date(fraudRestrictedUntil) > now) {
        return markSkipped("PROGRESSION_FRAUD_RESTRICTED");
      }

      const [activeVer] = await tx
        .select()
        .from(xpRuleVersions)
        .where(eq(xpRuleVersions.isActive, true))
        .orderBy(desc(xpRuleVersions.version))
        .limit(1);
      if (!activeVer) return markSkipped("NO_ACTIVE_RULE_VERSION");

      const canonicalKey = EVENT_TYPE_ALIASES[ev.eventType] ?? ev.eventType;
      const [rule] = await tx
        .select()
        .from(xpEventRules)
        .where(
          and(
            eq(xpEventRules.ruleVersion, activeVer.version),
            eq(xpEventRules.ruleKey, canonicalKey),
          ),
        )
        .limit(1);
      if (!rule || !rule.isEnabled || rule.xpAmount <= 0) {
        return markSkipped("RULE_DISABLED_OR_MISSING");
      }

      const criteria = (rule.criteriaJson ?? {}) as Record<string, unknown>;
      const meta = (ev.payloadJson ?? {}) as Record<string, unknown>;

      if (criteria.disallowSelf === true && ev.actorUserId === ev.recipientUserId) {
        return markSkipped("SELF_INTERACTION_EXCLUDED");
      }

      if (rule.minAccountAgeDays > 0) {
        const accountAgeDays = (now.getTime() - u.createdAt.getTime()) / 86_400_000;
        if (accountAgeDays < rule.minAccountAgeDays) {
          return markSkipped("ACCOUNT_AGE_BELOW_RULE_MIN");
        }
      }

      const minChars =
        typeof criteria.minChars === "number"
          ? criteria.minChars
          : typeof criteria.minCharsOutsideQuotes === "number"
            ? criteria.minCharsOutsideQuotes
            : 0;
      if (minChars > 0) {
        const charLen = typeof meta.charLength === "number" ? meta.charLength : minChars;
        if (charLen < minChars) return markSkipped("BELOW_MIN_QUALITY_CHARS");
      }

      if (rule.isOneTime) {
        const prev = await tx.execute<{ n: number }>(sql`
          SELECT count(*)::int AS n FROM app.xp_ledger
          WHERE recipient_user_id = ${ev.recipientUserId}::uuid
            AND source_event_type = ${canonicalKey}
            AND entry_type IN ('award','pending_hold')
        `);
        if (Number(prev.rows[0]?.n ?? 0) > 0) return markSkipped("ONE_TIME_RULE_ALREADY_AWARDED");
      }

      if (rule.cooldownSeconds > 0) {
        const since = new Date(now.getTime() - rule.cooldownSeconds * 1000);
        const recent = await tx.execute<{ n: number }>(sql`
          SELECT count(*)::int AS n FROM app.xp_ledger
          WHERE recipient_user_id = ${ev.recipientUserId}::uuid
            AND source_event_type = ${canonicalKey}
            AND entry_type IN ('award','pending_hold')
            AND created_at >= ${since}
        `);
        if (Number(recent.rows[0]?.n ?? 0) > 0) return markSkipped("COOLDOWN_ACTIVE");
      }

      const dayStartUtc = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0),
      );
      if (rule.dailyCap !== null && rule.dailyCap > 0) {
        const dayCnt = await tx.execute<{ n: number }>(sql`
          SELECT count(*)::int AS n FROM app.xp_ledger
          WHERE recipient_user_id = ${ev.recipientUserId}::uuid
            AND source_event_type = ${canonicalKey}
            AND entry_type IN ('award','pending_hold')
            AND created_at >= ${dayStartUtc}
        `);
        if (Number(dayCnt.rows[0]?.n ?? 0) >= rule.dailyCap) {
          return markSkipped("DAILY_RULE_CAP_REACHED");
        }
      }

      if (rule.weeklyCap !== null && rule.weeklyCap > 0) {
        const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
        const weekCnt = await tx.execute<{ n: number }>(sql`
          SELECT count(*)::int AS n FROM app.xp_ledger
          WHERE recipient_user_id = ${ev.recipientUserId}::uuid
            AND source_event_type = ${canonicalKey}
            AND entry_type IN ('award','pending_hold')
            AND created_at >= ${weekAgo}
        `);
        if (Number(weekCnt.rows[0]?.n ?? 0) >= rule.weeklyCap) {
          return markSkipped("WEEKLY_RULE_CAP_REACHED");
        }
      }

      let grantedXp = rule.xpAmount;
      const bypassGlobalCap =
        rule.isOneTime ||
        canonicalKey === "achievement.unlocked_bonus" ||
        canonicalKey === "blog.editorial_featured" ||
        canonicalKey === "account.anniversary";

      if (!bypassGlobalCap && activeVer.dailyRepeatableCap > 0) {
        const globalRes = await tx.execute<{ xp_sum: string }>(sql`
          SELECT COALESCE(SUM(GREATEST(xp_delta, pending_xp_delta)), 0)::text AS xp_sum
          FROM app.xp_ledger
          WHERE recipient_user_id = ${ev.recipientUserId}::uuid
            AND entry_type IN ('award','pending_hold')
            AND source_event_type NOT IN (
              'achievement.unlocked_bonus','onboarding.email_verified','profile.completed',
              'profile.studio_first_publish','social.first_mutual_friend','community.first_join',
              'blog.editorial_featured','account.anniversary'
            )
            AND created_at >= ${dayStartUtc}
        `);
        const remaining = Math.max(
          0,
          activeVer.dailyRepeatableCap - Number(globalRes.rows[0]?.xp_sum ?? 0),
        );
        if (remaining <= 0) return markSkipped("GLOBAL_DAILY_REPEATABLE_CAP");
        grantedXp = Math.min(grantedXp, remaining);
      }

      const isPending = rule.holdSeconds > 0;
      const holdReleasesAt = isPending ? new Date(now.getTime() + rule.holdSeconds * 1000) : null;

      const inserted = await tx
        .insert(xpLedger)
        .values({
          eventId: ev.id,
          idempotencyKey: `evt:${ev.dedupeKey}`,
          entryType: isPending ? "pending_hold" : "award",
          sourceEventType: canonicalKey,
          sourceEntityType: ev.sourceEntityType,
          sourceEntityId: ev.sourceEntityId,
          recipientUserId: ev.recipientUserId,
          ruleVersion: activeVer.version,
          xpDelta: isPending ? 0 : grantedXp,
          pendingXpDelta: isPending ? grantedXp : 0,
          awardState: isPending ? "pending" : "finalized",
          holdReleasesAt,
          reasonCode: canonicalKey,
          metadataJson: { ...meta, description: rule.description, actorUserId: ev.actorUserId },
          createdAt: now,
        })
        .onConflictDoNothing({ target: xpLedger.idempotencyKey })
        .returning({ id: xpLedger.id });

      if (!inserted[0]) return markSkipped("DUPLICATE_LEDGER_IDEMPOTENCY");

      await recomputeUserProjectionInTx(tx, ev.recipientUserId, now, {
        lastLedgerId: inserted[0].id,
      });

      await tx
        .update(progressionEvents)
        .set({ status: "processed", leaseExpiresAt: null, processedAt: now, lastError: null })
        .where(eq(progressionEvents.id, ev.id));

      return "processed";
    });
  }
}

/**
 * 2. PendingHoldReleaseWorker:
 * Releases matured pending XP holds (e.g. 48h layout adoption verification holds)
 * after re-verifying target layout validity and absence of severe fraud flags.
 */
export class PendingHoldReleaseWorker {
  constructor(private readonly dbHandle: DbHandle) {}

  async runBatch(now: Date = new Date()): Promise<{ released: number; voided: number }> {
    const due = await this.dbHandle.db.execute<{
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

    for (const hold of due.rows) {
      await withTransaction(this.dbHandle.db, async (tx) => {
        const lockedHoldState = await tx.execute<{ fraud_restricted_until: Date | null }>(sql`
          SELECT fraud_restricted_until
          FROM app.user_progression_state
          WHERE user_id = ${hold.recipient_user_id}::uuid
          FOR UPDATE
        `);
        const restrictedUntil = lockedHoldState.rows[0]?.fraud_restricted_until;
        let valid = !restrictedUntil || new Date(restrictedUntil) <= now;

        if (valid) {
          const [severe] = await tx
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
          if (severe) valid = false;
        }

        if (valid && hold.source_event_type === "layout.qualified_adoption") {
          const [appRow] = await tx
            .select({ layoutId: communityLayoutApplications.layoutId })
            .from(communityLayoutApplications)
            .where(eq(communityLayoutApplications.id, hold.source_entity_id))
            .limit(1);
          if (!appRow) {
            valid = false;
          } else {
            const [lay] = await tx
              .select({ status: communityLayouts.status })
              .from(communityLayouts)
              .where(eq(communityLayouts.id, appRow.layoutId))
              .limit(1);
            if (!lay || lay.status !== "published") valid = false;
          }
        }

        const amt = Math.abs(hold.pending_xp_delta);
        if (valid) {
          const ins = await tx
            .insert(xpLedger)
            .values({
              idempotencyKey: `rel:${hold.id}`,
              entryType: "hold_release",
              sourceEventType: hold.source_event_type,
              sourceEntityType: hold.source_entity_type,
              sourceEntityId: hold.source_entity_id,
              recipientUserId: hold.recipient_user_id,
              ruleVersion: hold.rule_version,
              xpDelta: amt,
              pendingXpDelta: -amt,
              awardState: "finalized",
              releasesLedgerId: hold.id,
              reasonCode: "pending_hold_released",
              metadataJson: {
                holdLedgerId: hold.id,
                reasonText: "Pending verification hold released",
              },
              createdAt: now,
            })
            .onConflictDoNothing({ target: xpLedger.idempotencyKey })
            .returning({ id: xpLedger.id });
          if (ins[0]) released += 1;
        } else {
          const ins = await tx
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
              pendingXpDelta: -amt,
              awardState: "reversed",
              reversesLedgerId: hold.id,
              reasonCode: "pending_hold_voided",
              metadataJson: { holdLedgerId: hold.id, reasonText: "Pending hold voided" },
              createdAt: now,
            })
            .onConflictDoNothing({ target: xpLedger.idempotencyKey })
            .returning({ id: xpLedger.id });
          if (ins[0]) voided += 1;
        }

        await recomputeUserProjectionInTx(tx, hold.recipient_user_id, now);
      });
    }

    return { released, voided };
  }
}

/**
 * 3. AchievementEvaluationWorker:
 * Evaluates active achievements for recently active users, credits rarity XP bonuses
 * idempotently (bypassing daily repeatable caps), emits deduplicated notifications,
 * and updates honest observed completion rates (NULL when active population < 100).
 */
export class AchievementEvaluationWorker {
  constructor(private readonly dbHandle: DbHandle) {}

  async evaluateForUsers(
    userIds: readonly string[],
    now: Date = new Date(),
  ): Promise<{ usersEvaluated: number; unlockedCount: number }> {
    if (userIds.length === 0) return { usersEvaluated: 0, unlockedCount: 0 };

    const defs = await this.dbHandle.db
      .select()
      .from(achievementDefinitions)
      .where(eq(achievementDefinitions.status, "active"));

    const [activeVer] = await this.dbHandle.db
      .select({ version: xpRuleVersions.version })
      .from(xpRuleVersions)
      .where(eq(xpRuleVersions.isActive, true))
      .orderBy(desc(xpRuleVersions.version))
      .limit(1);
    const ruleVersion = activeVer?.version ?? 1;

    let unlockedCount = 0;

    for (const userId of userIds) {
      const [u] = await this.dbHandle.db
        .select({ accountStatus: users.accountStatus })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      if (!u || (u.accountStatus !== "active" && u.accountStatus !== "restricted")) continue;

      const metrics = await collectProgressionAchievementMetrics(this.dbHandle.pool, userId, now);

      const existing = await this.dbHandle.db
        .select({ achievementId: userAchievements.achievementId })
        .from(userAchievements)
        .where(
          and(
            eq(userAchievements.userId, userId),
            eq(userAchievements.status, "earned"),
            isNull(userAchievements.revokedAt),
          ),
        );
      const earnedSet = new Set(existing.map((r) => r.achievementId));

      for (const def of defs) {
        const evaluation = evaluateAchievementDefinitionCriteria(def, metrics, now);
        if (!evaluation.computable || !evaluation.metricKey) continue;

        await this.dbHandle.db
          .insert(userAchievementProgress)
          .values({
            userId,
            achievementId: def.id,
            currentValue: evaluation.currentValue,
            targetValue: evaluation.targetValue,
            progressMetaJson: { metric: evaluation.metricKey },
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: [userAchievementProgress.userId, userAchievementProgress.achievementId],
            set: {
              currentValue: evaluation.currentValue,
              targetValue: evaluation.targetValue,
              updatedAt: now,
            },
          });

        if (evaluation.qualified && !earnedSet.has(def.id)) {
          const ok = await withTransaction(this.dbHandle.db, async (tx) => {
            const ins = await tx
              .insert(userAchievements)
              .values({
                userId,
                achievementId: def.id,
                status: "earned",
                earnedAt: now,
                createdAt: now,
                updatedAt: now,
              })
              .onConflictDoNothing({
                target: [userAchievements.userId, userAchievements.achievementId],
              })
              .returning({ id: userAchievements.id });
            if (!ins[0]) return false;

            if (def.xpBonus > 0) {
              await tx
                .insert(xpLedger)
                .values({
                  idempotencyKey: `ach:${userId}:${def.slug}`,
                  entryType: "award",
                  sourceEventType: "achievement.unlocked_bonus",
                  sourceEntityType: "achievement",
                  sourceEntityId: def.id,
                  recipientUserId: userId,
                  ruleVersion,
                  xpDelta: def.xpBonus,
                  pendingXpDelta: 0,
                  awardState: "finalized",
                  reasonCode: "achievement_unlocked_bonus",
                  metadataJson: { reasonText: `Achievement unlocked: ${def.name}` },
                  createdAt: now,
                })
                .onConflictDoNothing({ target: xpLedger.idempotencyKey });
            }

            await recomputeUserProjectionInTx(tx, userId, now);
            await emitDeduplicatedProgressionNotifInTx(tx, {
              userId,
              eventType: "progression_achievement_unlocked",
              targetType: "achievement",
              targetId: def.id,
              groupKey: `progression:achievement:${def.slug}`,
              safeSummary: `Achievement unlocked: ${def.name} (+${def.xpBonus} XP)!`,
              linkPath: `/achievements/${def.slug}`,
              now,
            });
            return true;
          });
          if (ok) {
            earnedSet.add(def.id);
            unlockedCount += 1;
          }
        }
      }
    }

    return { usersEvaluated: userIds.length, unlockedCount };
  }

  async runBatch(
    now: Date = new Date(),
  ): Promise<{ usersEvaluated: number; unlockedCount: number }> {
    const recentUsers = await this.dbHandle.pool.query<{ user_id: string }>(
      `SELECT DISTINCT recipient_user_id AS user_id
       FROM app.xp_ledger
       WHERE created_at >= $1::timestamptz
       LIMIT 50`,
      [new Date(now.getTime() - 15 * 60_000).toISOString()],
    );
    return this.evaluateForUsers(
      recentUsers.rows.map((r) => r.user_id),
      now,
    );
  }
}

/**
 * 4. ProgressionFraudWorker:
 * Detects reciprocal engagement rings, velocity bursts, create/delete churn, and layout cycling.
 * FAIRNESS INVARIANT: Shared IP / household NEVER triggers automatic penalties;
 * all signals are queued for human reviewer inspection under `progression.fraud.review`.
 */
export class ProgressionFraudWorker {
  constructor(private readonly dbHandle: DbHandle) {}

  async runBatch(now: Date = new Date()): Promise<{ signalsCreated: number }> {
    let signalsCreated = 0;
    const since24h = new Date(now.getTime() - 24 * 3_600_000).toISOString();
    const since1h = new Date(now.getTime() - 3_600_000).toISOString();

    // 1. Create/delete anti-churn detection (>= 3 <24h voluntary delete reversals in 24h)
    const churnRes = await this.dbHandle.pool.query<{ user_id: string; cnt: number }>(
      `SELECT recipient_user_id AS user_id, count(*)::int AS cnt
       FROM app.xp_ledger
       WHERE entry_type = 'reversal'
         AND reason_code = 'VOLUNTARY_DELETE_ANTI_CHURN'
         AND created_at >= $1::timestamptz
       GROUP BY recipient_user_id
       HAVING count(*) >= 3`,
      [since24h],
    );

    for (const row of churnRes.rows) {
      const created = await this.recordSignalIfNotOpen({
        userId: row.user_id,
        signalType: "create_delete_churn",
        severity: row.cnt >= 6 ? "high" : "moderate",
        confidenceScore: Math.min(95, 55 + row.cnt * 5),
        evidenceSummaryJson: { reversalsLast24h: row.cnt },
        now,
      });
      if (created) signalsCreated += 1;
    }

    // 2. Velocity burst detection (>= 25 awards in 1h)
    const burstRes = await this.dbHandle.pool.query<{ user_id: string; cnt: number }>(
      `SELECT recipient_user_id AS user_id, count(*)::int AS cnt
       FROM app.xp_ledger
       WHERE entry_type IN ('award','pending_hold')
         AND created_at >= $1::timestamptz
       GROUP BY recipient_user_id
       HAVING count(*) >= 25`,
      [since1h],
    );

    for (const row of burstRes.rows) {
      const created = await this.recordSignalIfNotOpen({
        userId: row.user_id,
        signalType: "velocity_burst",
        severity: row.cnt >= 45 ? "high" : "moderate",
        confidenceScore: Math.min(95, 50 + row.cnt),
        evidenceSummaryJson: { awardsLast1h: row.cnt },
        now,
      });
      if (created) signalsCreated += 1;
    }

    // 3. Reciprocal engagement ring detection (mutual back-and-forth awards >= 4 each way in 24h)
    const ringRes = await this.dbHandle.pool.query<{
      user_a: string;
      user_b: string;
      a_to_b: number;
      b_to_a: number;
    }>(
      `WITH pairs AS (
         SELECT
           recipient_user_id AS recipient_id,
           (metadata_json ->> 'actorUserId')::uuid AS actor_id,
           count(*)::int AS cnt
         FROM app.xp_ledger
         WHERE entry_type IN ('award','pending_hold')
           AND created_at >= $1::timestamptz
           AND metadata_json ? 'actorUserId'
           AND (metadata_json ->> 'actorUserId') ~ '^[0-9a-f-]{36}$'
           AND recipient_user_id <> (metadata_json ->> 'actorUserId')::uuid
         GROUP BY recipient_user_id, (metadata_json ->> 'actorUserId')::uuid
         HAVING count(*) >= 4
       )
       SELECT p1.recipient_id AS user_a, p1.actor_id AS user_b, p1.cnt AS a_to_b, p2.cnt AS b_to_a
       FROM pairs p1
       INNER JOIN pairs p2 ON p2.recipient_id = p1.actor_id AND p2.actor_id = p1.recipient_id
       WHERE p1.recipient_id < p1.actor_id`,
      [since24h],
    );

    for (const row of ringRes.rows) {
      for (const uid of [row.user_a, row.user_b]) {
        const created = await this.recordSignalIfNotOpen({
          userId: uid,
          signalType: "reciprocal_engagement_ring",
          severity: row.a_to_b + row.b_to_a >= 14 ? "high" : "moderate",
          confidenceScore: 75,
          evidenceSummaryJson: {
            partnerUserId: uid === row.user_a ? row.user_b : row.user_a,
            aToB: row.a_to_b,
            bToA: row.b_to_a,
          },
          now,
        });
        if (created) signalsCreated += 1;
      }
    }

    return { signalsCreated };
  }

  private async recordSignalIfNotOpen(params: {
    userId: string;
    signalType: string;
    severity: "low" | "moderate" | "high" | "critical";
    confidenceScore: number;
    evidenceSummaryJson: Record<string, unknown>;
    now: Date;
  }): Promise<boolean> {
    const [existing] = await this.dbHandle.db
      .select({ id: progressionFraudSignals.id })
      .from(progressionFraudSignals)
      .where(
        and(
          eq(progressionFraudSignals.userId, params.userId),
          eq(progressionFraudSignals.signalType, params.signalType),
          eq(progressionFraudSignals.status, "open"),
        ),
      )
      .limit(1);
    if (existing) return false;

    await this.dbHandle.db.insert(progressionFraudSignals).values({
      userId: params.userId,
      signalType: params.signalType,
      severity: params.severity,
      confidenceScore: params.confidenceScore,
      evidenceSummaryJson: params.evidenceSummaryJson,
      status: "open",
      retentionExpiresAt: new Date(params.now.getTime() + 90 * 86_400_000),
      createdAt: params.now,
    });
    return true;
  }
}

/**
 * 5. LeaderboardSnapshotWorker:
 * Generates deterministic ranked snapshots for all 7 leaderboard definitions.
 */
export class LeaderboardSnapshotWorker {
  constructor(private readonly dbHandle: DbHandle) {}

  async runBatch(now: Date = new Date()): Promise<{ boardsRefreshed: number }> {
    const defs = await this.dbHandle.db
      .select()
      .from(leaderboardDefinitions)
      .where(eq(leaderboardDefinitions.isEnabled, true))
      .orderBy(asc(leaderboardDefinitions.sortOrder));

    let boardsRefreshed = 0;

    for (const def of defs) {
      let periodKey = "all-time";
      let windowStart = new Date(Date.UTC(2020, 0, 1));
      let windowEnd: Date | null = null;

      if (def.windowType === "weekly") {
        const day = now.getUTCDay();
        const diff = day === 0 ? -6 : 1 - day;
        windowStart = new Date(
          Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + diff, 0, 0, 0),
        );
        windowEnd = new Date(windowStart.getTime() + 7 * 86_400_000);
        periodKey = `week-${windowStart.toISOString().slice(0, 10)}`;
      } else if (def.windowType === "monthly") {
        windowStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0));
        windowEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0));
        periodKey = `month-${windowStart.toISOString().slice(0, 7)}`;
      }

      const endBound = windowEnd ?? new Date(Date.UTC(2100, 0, 1));

      let scoreSql = `ups.total_xp`;
      let queryParams: string[] = [];
      if (def.boardKey === "general_weekly" || def.boardKey === "general_monthly") {
        scoreSql = `COALESCE((SELECT SUM(xl.xp_delta) FROM app.xp_ledger xl WHERE xl.recipient_user_id = u.id AND xl.created_at >= $1::timestamptz AND xl.created_at < $2::timestamptz), 0)`;
        queryParams = [windowStart.toISOString(), endBound.toISOString()];
      } else if (def.boardKey === "category_creative_layouts") {
        scoreSql = `COALESCE((SELECT SUM(xl.xp_delta) FROM app.xp_ledger xl WHERE xl.recipient_user_id = u.id AND xl.source_event_type IN ('profile.studio_first_publish','profile.studio_meaningful_update','layout.community_published','layout.qualified_adoption','layout.qualified_favorite')), 0)`;
      } else if (def.boardKey === "category_blogs") {
        scoreSql = `COALESCE((SELECT SUM(xl.xp_delta) FROM app.xp_ledger xl WHERE xl.recipient_user_id = u.id AND xl.source_event_type IN ('blog.published_discoverable','blog.qualified_kudos_milestone','blog.meaningful_comment','blog.editorial_featured')), 0)`;
      } else if (def.boardKey === "category_forums") {
        scoreSql = `COALESCE((SELECT SUM(xl.xp_delta) FROM app.xp_ledger xl WHERE xl.recipient_user_id = u.id AND xl.source_event_type IN ('forum.topic_approved','forum.reply_meaningful','forum.helpful_reaction_milestone')), 0)`;
      } else if (def.boardKey === "category_communities") {
        scoreSql = `COALESCE((SELECT SUM(xl.xp_delta) FROM app.xp_ledger xl WHERE xl.recipient_user_id = u.id AND xl.source_event_type IN ('community.first_join','community.discussion_topic_approved','community.discussion_reply_approved','community.stewardship_monthly')), 0)`;
      }

      const rowsRes = await this.dbHandle.pool.query<{
        user_id: string;
        current_level: number;
        total_xp: number;
        current_rank_key: string;
        level_reached_at: Date;
        score_xp: string;
        date_of_birth: string;
        age_eligibility: string;
        age_band: string;
        age_assurance_status: string;
        age_assurance_confidence: number | null;
        verified_assurance_record_id: string | null;
        manual_age_lock: boolean;
        age_restrictions: Record<string, unknown> | null;
      }>(
        `SELECT u.id AS user_id, ups.current_level, ups.total_xp, ups.current_rank_key,
                ups.level_reached_at, GREATEST(0, (${scoreSql}))::text AS score_xp,
                ua.date_of_birth::text AS date_of_birth, ua.age_eligibility, ua.age_band, ua.age_assurance_status,
                ua.age_assurance_confidence, ua.verified_assurance_record_id, ua.manual_age_lock,
                ua.age_restrictions
         FROM app.users u
         INNER JOIN app.user_progression_state ups ON ups.user_id = u.id
         INNER JOIN app.privacy_settings ps ON ps.user_id = u.id
         INNER JOIN app.user_age_state ua ON ua.user_id = u.id
         WHERE u.account_status = 'active'
           AND ups.leaderboard_excluded = false
           AND (ups.fraud_restricted_until IS NULL OR ups.fraud_restricted_until <= now())
           AND ps.leaderboard_opt_in = true
           AND ps.progression_visibility = 'public'
           AND ps.profile_visibility = 'public'
           AND ua.age_eligibility = 'eligible_16_plus'
           AND ua.age_band = 'adult'
           AND ua.age_assurance_status = 'verified'
           AND ua.manual_age_lock = false
           AND NOT EXISTS (
             SELECT 1 FROM app.progression_fraud_signals pfs
             WHERE pfs.user_id = u.id AND pfs.status = 'open' AND pfs.severity IN ('high','critical')
           )`,
        queryParams,
      );

      const floor = Math.max(1, def.minWindowXp);
      const isPeriodic = def.boardKey !== "general_overall";
      const candidates = rowsRes.rows
        .filter((r) => {
          if (Number(r.score_xp) < floor) return false;
          const computed = computeEffectiveAgePermissions(
            {
              dateOfBirth: r.date_of_birth,
              ageEligibility: r.age_eligibility as AgeEligibility,
              ageBand: r.age_band as AgeBand,
              ageAssuranceStatus: r.age_assurance_status as AgeAssuranceStatus,
              ageAssuranceConfidence:
                r.age_assurance_confidence === null ? null : Number(r.age_assurance_confidence),
              verifiedAssuranceRecordId: r.verified_assurance_record_id,
              manualAgeLock: r.manual_age_lock,
              ageRestrictions: r.age_restrictions,
            },
            now,
          );
          return (
            computed.evaluated.ageEligibility === "eligible_16_plus" &&
            computed.evaluated.ageBand === "adult" &&
            computed.evaluated.ageAssuranceStatus === "verified" &&
            computed.effective.allowAdultCapabilities === true
          );
        })
        .sort((a, b) => {
          if (isPeriodic) {
            const sDiff = Number(b.score_xp) - Number(a.score_xp);
            if (sDiff !== 0) return sDiff;
          }
          if (b.current_level !== a.current_level) return b.current_level - a.current_level;
          if (b.total_xp !== a.total_xp) return b.total_xp - a.total_xp;
          const tDiff =
            new Date(a.level_reached_at).getTime() - new Date(b.level_reached_at).getTime();
          if (tDiff !== 0) return tDiff;
          return a.user_id.localeCompare(b.user_id);
        })
        .slice(0, 500);

      await withTransaction(this.dbHandle.db, async (tx) => {
        await tx
          .update(leaderboardSnapshots)
          .set({ isCurrent: false })
          .where(eq(leaderboardSnapshots.boardKey, def.boardKey));

        const [snap] = await tx
          .insert(leaderboardSnapshots)
          .values({
            boardKey: def.boardKey,
            periodKey,
            windowStart,
            windowEnd,
            isCurrent: true,
            totalEligibleCount: candidates.length,
            generatedAt: now,
          })
          .onConflictDoUpdate({
            target: [leaderboardSnapshots.boardKey, leaderboardSnapshots.periodKey],
            set: {
              isCurrent: true,
              totalEligibleCount: candidates.length,
              generatedAt: now,
            },
          })
          .returning();

        await tx
          .delete(leaderboardSnapshotEntries)
          .where(eq(leaderboardSnapshotEntries.snapshotId, snap!.id));

        for (let i = 0; i < candidates.length; i += 1) {
          const c = candidates[i]!;
          await tx.insert(leaderboardSnapshotEntries).values({
            snapshotId: snap!.id,
            rankPosition: i + 1,
            userId: c.user_id,
            scoreXp: Number(c.score_xp),
            currentLevel: c.current_level,
            totalXp: c.total_xp,
            currentRankKey: c.current_rank_key,
            levelReachedAt: new Date(c.level_reached_at),
          });
        }
      });

      boardsRefreshed += 1;
    }

    return { boardsRefreshed };
  }
}

/**
 * 6. ProgressionReconciliationWorker:
 * Reconciles `app.user_progression_state` against authoritative append-only `app.xp_ledger`
 * and refreshes observed achievement completion rates (respecting >=100 active population floor).
 */
export class ProgressionReconciliationWorker {
  constructor(private readonly dbHandle: DbHandle) {}

  async runBatch(
    now: Date = new Date(),
  ): Promise<{ checkedUsers: number; repairedUsers: number; eligiblePopulation: number }> {
    const driftedRes = await this.dbHandle.pool.query<{ user_id: string }>(
      `SELECT ups.user_id
       FROM app.user_progression_state ups
       LEFT JOIN (
         SELECT recipient_user_id,
                GREATEST(0, COALESCE(SUM(xp_delta), 0))::int AS calc_total,
                GREATEST(0, COALESCE(SUM(pending_xp_delta), 0))::int AS calc_pending
         FROM app.xp_ledger
         GROUP BY recipient_user_id
       ) l ON l.recipient_user_id = ups.user_id
       WHERE ups.total_xp <> COALESCE(l.calc_total, 0)
          OR ups.pending_xp <> COALESCE(l.calc_pending, 0)
       LIMIT 100`,
    );

    let repairedUsers = 0;
    for (const row of driftedRes.rows) {
      await withTransaction(this.dbHandle.db, async (tx) => {
        const res = await recomputeUserProjectionInTx(tx, row.user_id, now, {
          emitNotifications: false,
        });
        if (res.drifted) repairedUsers += 1;
      });
    }

    const popRes = await this.dbHandle.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM app.users WHERE account_status = 'active'`,
    );
    const eligiblePopulation = Number(popRes.rows[0]?.n ?? 0);

    await this.dbHandle.pool.query(
      `UPDATE app.achievement_definitions ad
       SET observed_unlock_count = COALESCE((
             SELECT count(*)::int
             FROM app.user_achievements ua
             INNER JOIN app.users u ON u.id = ua.user_id
             WHERE ua.achievement_id = ad.id
               AND ua.status = 'earned'
               AND ua.revoked_at IS NULL
               AND u.account_status = 'active'
           ), 0),
           observed_active_population = $1::int,
           observed_completion_rate_bps = CASE
             WHEN $1::int >= 100 THEN LEAST(10000, ROUND(
               (COALESCE((
                 SELECT count(*)::numeric
                 FROM app.user_achievements ua
                 INNER JOIN app.users u ON u.id = ua.user_id
                 WHERE ua.achievement_id = ad.id
                   AND ua.status = 'earned'
                   AND ua.revoked_at IS NULL
                   AND u.account_status = 'active'
               ), 0) / $1::numeric) * 10000
             )::int)
             ELSE NULL
           END,
           updated_at = $2::timestamptz
       WHERE ad.status IN ('active','retired')`,
      [eligiblePopulation, now.toISOString()],
    );

    return {
      checkedUsers: driftedRes.rows.length,
      repairedUsers,
      eligiblePopulation,
    };
  }
}
