import { HttpStatus } from "@nestjs/common";
import {
  achievementArtworkAssets,
  achievementDefinitions,
  communityConfig,
  featureUnlockRules,
  leaderboardDefinitions,
  leaderboardSnapshots,
  progressionAdminActions,
  progressionFraudSignals,
  progressionLevelConfigs,
  progressionRankConfigs,
  userAchievements,
  userProgressionState,
  users,
  xpEventRules,
  xpLedger,
  xpRuleVersions,
} from "@retro-social/db";
import {
  and,
  asc,
  desc,
  eq,
  recordAuditLog,
  sql,
  withTransaction,
  type DbHandle,
  type Tx,
} from "@retro-social/db/client";
import { AuthApiError } from "../auth/auth.errors.js";
import { RbacService, type RbacRequestContext } from "../rbac/rbac.service.js";
import { AchievementsService } from "./achievements.service.js";
import { LeaderboardsService } from "./leaderboards.service.js";
import { ProgressionLedgerService } from "./progression-ledger.service.js";

export interface ProgressionAdminActor {
  userId: string;
  sessionId: string;
  privilegeTier: string;
  mfaVerifiedAt: Date | null;
  lastStepUpAt?: Date | null;
  requestId: string;
}

const MAX_MANUAL_XP_ADJUSTMENT_ABS = 5_000;

/**
 * Rank names MUST strictly represent community progression and NEVER impersonate staff,
 * moderators, official platform roles, or age-verification badges.
 */
const FORBIDDEN_RANK_NAME_PATTERNS: readonly RegExp[] = [
  /\b(admin|administrator|super[\s_-]*admin|staff|moderator|mod|owner|founder|official|support|trust\s*&?\s*safety)\b/i,
  /\b(verified|age[\s_-]*verified|adult[\s_-]*verified|18\+|21\+|id[\s_-]*verified|kyc)\b/i,
];

function validateRankDisplayName(name: string): string {
  const clean = name.trim();
  if (clean.length < 2 || clean.length > 48) {
    throw new AuthApiError({
      statusCode: HttpStatus.BAD_REQUEST,
      code: "INVALID_RANK_NAME",
      message: "Rank name must be between 2 and 48 characters.",
    });
  }
  for (const re of FORBIDDEN_RANK_NAME_PATTERNS) {
    if (re.test(clean)) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "RANK_NAME_IMPERSONATION_FORBIDDEN",
        message: "Rank names cannot impersonate staff roles or age-verification indicators.",
      });
    }
  }
  return clean;
}

function requireReason(reason: unknown): string {
  const clean = typeof reason === "string" ? reason.trim() : "";
  if (clean.length < 5 || clean.length > 500) {
    throw new AuthApiError({
      statusCode: HttpStatus.BAD_REQUEST,
      code: "PROGRESSION_ADMIN_REASON_REQUIRED",
      message: "A documented reason between 5 and 500 characters is required.",
    });
  }
  return clean;
}

export class ProgressionAdminService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly rbacService: RbacService,
    private readonly ledgerService: ProgressionLedgerService,
    private readonly achievementsService: AchievementsService,
    private readonly leaderboardsService: LeaderboardsService,
  ) {}

  private async requireAuth(
    actor: ProgressionAdminActor,
    requirement: {
      permission: string;
      requireStepUp?: boolean;
      targetUserId?: string;
    },
  ) {
    const sessionLike = {
      userId: actor.userId,
      sessionId: actor.sessionId,
      sessionPrivilegeTier: actor.privilegeTier,
      privilegeTier: actor.privilegeTier,
      mfaVerifiedAt: actor.mfaVerifiedAt,
      lastStepUpAt: actor.lastStepUpAt ?? null,
    } as unknown as Parameters<RbacService["assertAuthorized"]>[0];

    const ctx: RbacRequestContext = {
      requestId: actor.requestId,
      ip: "internal",
      countryApprox: null,
    };

    return this.rbacService.assertAuthorized(
      sessionLike,
      requirement as Parameters<RbacService["assertAuthorized"]>[1],
      ctx,
    );
  }

  private async logAdminActionInTx(
    tx: Tx,
    actor: ProgressionAdminActor,
    params: {
      actionType: string;
      targetUserId?: string | null;
      targetEntityType: string;
      targetEntityId?: string | null;
      beforeJson?: Record<string, unknown>;
      afterJson?: Record<string, unknown>;
      reason: string;
      now: Date;
    },
  ): Promise<string> {
    const auditRow = await recordAuditLog(tx, {
      actorUserId: actor.userId,
      targetUserId: params.targetUserId ?? undefined,
      category: `progression.admin.${params.actionType}`,
      outcome: "success",
      requestId: actor.requestId,
      sourceContext: "admin:progression",
      meta: {
        targetEntityType: params.targetEntityType,
        targetEntityId: params.targetEntityId ?? null,
        reason: params.reason,
      },
    });
    const auditId = auditRow?.id ?? null;

    await tx.insert(progressionAdminActions).values({
      actorUserId: actor.userId,
      actionType: params.actionType,
      targetUserId: params.targetUserId ?? null,
      targetEntityType: params.targetEntityType,
      targetEntityId: params.targetEntityId ?? null,
      beforeJson: params.beforeJson ?? {},
      afterJson: params.afterJson ?? {},
      reason: params.reason,
      auditLogId: auditId,
      createdAt: params.now,
    });

    return auditId ?? "";
  }

  // View 1: Overview (real DB metrics only, zero fabricated numbers)
  async getOverview(actor: ProgressionAdminActor) {
    await this.requireAuth(actor, { permission: "progression.overview.read" });
    await this.ledgerService.ensureSeeded();

    const statsRes = await this.dbHandle.pool.query<{
      tracked_users: number;
      total_posted_xp: string;
      total_pending_xp: string;
      ledger_entries_total: number;
      achievements_catalog: number;
      achievements_earned_total: number;
      open_fraud_signals: number;
      pending_events: number;
      dead_letter_events: number;
      excluded_users: number;
    }>(`
      SELECT
        (SELECT count(*)::int FROM app.user_progression_state) AS tracked_users,
        (SELECT COALESCE(SUM(total_xp), 0)::text FROM app.user_progression_state) AS total_posted_xp,
        (SELECT COALESCE(SUM(pending_xp), 0)::text FROM app.user_progression_state) AS total_pending_xp,
        (SELECT count(*)::int FROM app.xp_ledger) AS ledger_entries_total,
        (SELECT count(*)::int FROM app.achievement_definitions WHERE status = 'active') AS achievements_catalog,
        (SELECT count(*)::int FROM app.user_achievements WHERE status = 'earned' AND revoked_at IS NULL) AS achievements_earned_total,
        (SELECT count(*)::int FROM app.progression_fraud_signals WHERE status = 'open') AS open_fraud_signals,
        (SELECT count(*)::int FROM app.progression_events WHERE status = 'pending') AS pending_events,
        (SELECT count(*)::int FROM app.progression_events WHERE status = 'dead_letter') AS dead_letter_events,
        (SELECT count(*)::int FROM app.user_progression_state WHERE leaderboard_excluded = true) AS excluded_users
    `);

    const [activeRuleVer] = await this.dbHandle.db
      .select()
      .from(xpRuleVersions)
      .where(eq(xpRuleVersions.isActive, true))
      .orderBy(desc(xpRuleVersions.version))
      .limit(1);

    const [commUnlock] = await this.dbHandle.db
      .select()
      .from(featureUnlockRules)
      .where(eq(featureUnlockRules.unlockKey, "community.create"))
      .limit(1);

    const s = statsRes.rows[0];
    return {
      metrics: {
        trackedUsers: s?.tracked_users ?? 0,
        totalPostedXp: Number(s?.total_posted_xp ?? 0),
        totalPendingXp: Number(s?.total_pending_xp ?? 0),
        ledgerEntriesTotal: s?.ledger_entries_total ?? 0,
        achievementsCatalogCount: s?.achievements_catalog ?? 0,
        achievementsEarnedTotal: s?.achievements_earned_total ?? 0,
        openFraudSignals: s?.open_fraud_signals ?? 0,
        pendingEvents: s?.pending_events ?? 0,
        deadLetterEvents: s?.dead_letter_events ?? 0,
        leaderboardExcludedUsers: s?.excluded_users ?? 0,
      },
      activeRuleVersion: activeRuleVer ?? null,
      communityCreateRule: commUnlock ?? null,
    };
  }

  // View 2: User Progression Lookup
  async listUsers(actor: ProgressionAdminActor, query: { q?: string; limit?: number } = {}) {
    await this.requireAuth(actor, { permission: "progression.ledger.read" });
    await this.ledgerService.ensureSeeded();
    const limit = Math.min(Math.max(query.limit ?? 40, 1), 100);
    const term = query.q?.trim();

    const rows = await this.dbHandle.pool.query<{
      user_id: string;
      username: string;
      display_name: string | null;
      account_status: string;
      total_xp: number;
      pending_xp: number;
      current_level: number;
      grandfathered_min_level: number;
      current_rank_key: string;
      achievements_earned_count: number;
      leaderboard_excluded: boolean;
      fraud_restricted_until: Date | null;
    }>(
      `SELECT u.id AS user_id, u.username, u.display_name, u.account_status,
              COALESCE(ups.total_xp, 0)::int AS total_xp,
              COALESCE(ups.pending_xp, 0)::int AS pending_xp,
              COALESCE(ups.current_level, 1)::int AS current_level,
              COALESCE(ups.grandfathered_min_level, 1)::int AS grandfathered_min_level,
              COALESCE(ups.current_rank_key, 'guestbook_signer') AS current_rank_key,
              COALESCE(ups.achievements_earned_count, 0)::int AS achievements_earned_count,
              COALESCE(ups.leaderboard_excluded, false) AS leaderboard_excluded,
              ups.fraud_restricted_until
       FROM app.users u
       LEFT JOIN app.user_progression_state ups ON ups.user_id = u.id
       ${term ? `WHERE u.username ILIKE $2 OR u.display_name ILIKE $2 OR u.id::text = $3` : ""}
       ORDER BY COALESCE(ups.total_xp, 0) DESC, u.created_at DESC
       LIMIT $1`,
      term ? [limit, `%${term}%`, term] : [limit],
    );

    return { items: rows.rows };
  }

  // View 3: XP Ledger Explorer
  async listLedger(
    actor: ProgressionAdminActor,
    query: { userId?: string; entryType?: string; limit?: number } = {},
  ) {
    await this.requireAuth(actor, { permission: "progression.ledger.read" });
    await this.ledgerService.ensureSeeded();
    const limit = Math.min(Math.max(query.limit ?? 60, 1), 200);

    const conditions = [];
    if (query.userId) conditions.push(eq(xpLedger.recipientUserId, query.userId));
    if (query.entryType) conditions.push(eq(xpLedger.entryType, query.entryType));

    const rows = await this.dbHandle.db
      .select({
        id: xpLedger.id,
        entryType: xpLedger.entryType,
        sourceEventType: xpLedger.sourceEventType,
        sourceEntityType: xpLedger.sourceEntityType,
        sourceEntityId: xpLedger.sourceEntityId,
        recipientUserId: xpLedger.recipientUserId,
        username: users.username,
        ruleVersion: xpLedger.ruleVersion,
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
      .innerJoin(users, eq(users.id, xpLedger.recipientUserId))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(xpLedger.createdAt))
      .limit(limit);

    return {
      items: rows.map((r) => ({
        ...r,
        holdReleasesAt: r.holdReleasesAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  // View 4: Pending Holds Inspector
  async listPendingHolds(actor: ProgressionAdminActor) {
    await this.requireAuth(actor, { permission: "progression.ledger.read" });
    await this.ledgerService.ensureSeeded();

    const res = await this.dbHandle.pool.query<{
      id: string;
      recipient_user_id: string;
      username: string;
      source_event_type: string;
      source_entity_type: string;
      source_entity_id: string;
      pending_xp_delta: number;
      hold_releases_at: Date;
      created_at: Date;
    }>(`
      SELECT h.id, h.recipient_user_id, u.username, h.source_event_type,
             h.source_entity_type, h.source_entity_id, h.pending_xp_delta,
             h.hold_releases_at, h.created_at
      FROM app.xp_ledger h
      INNER JOIN app.users u ON u.id = h.recipient_user_id
      WHERE h.entry_type = 'pending_hold'
        AND NOT EXISTS (
          SELECT 1 FROM app.xp_ledger c
          WHERE c.releases_ledger_id = h.id OR c.reverses_ledger_id = h.id
        )
      ORDER BY h.hold_releases_at ASC
      LIMIT 100
    `);

    return { items: res.rows };
  }

  // View 5: XP Rule Versions & Event Rules
  async listRules(actor: ProgressionAdminActor) {
    await this.requireAuth(actor, { permission: "progression.overview.read" });
    await this.ledgerService.ensureSeeded();

    const [versions, rules] = await Promise.all([
      this.dbHandle.db.select().from(xpRuleVersions).orderBy(desc(xpRuleVersions.version)),
      this.dbHandle.db
        .select()
        .from(xpEventRules)
        .orderBy(
          desc(xpEventRules.ruleVersion),
          asc(xpEventRules.category),
          asc(xpEventRules.ruleKey),
        ),
    ]);

    return { versions, rules };
  }

  async publishRuleVersion(
    actor: ProgressionAdminActor,
    input: {
      dailyRepeatableCap: number;
      approvedForProduction?: boolean;
      ruleOverrides?: Array<{
        ruleKey: string;
        xpAmount?: number;
        isEnabled?: boolean;
        cooldownSeconds?: number;
        dailyCap?: number | null;
        holdSeconds?: number;
      }>;
      reason: string;
    },
    now: Date = new Date(),
  ) {
    await this.requireAuth(actor, { permission: "progression.config.manage", requireStepUp: true });
    if (input.approvedForProduction === true) {
      // Production rule approval requires owner-level `platform.config` authority + MFA step-up.
      await this.requireAuth(actor, { permission: "platform.config", requireStepUp: true });
    }
    const reason = requireReason(input.reason);
    await this.ledgerService.ensureSeeded();

    const cap = Math.max(20, Math.min(2_000, Math.floor(input.dailyRepeatableCap)));

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [latest] = await tx
        .select()
        .from(xpRuleVersions)
        .orderBy(desc(xpRuleVersions.version))
        .limit(1);

      const prevVer = latest?.version ?? 1;
      const nextVer = prevVer + 1;

      const prevRules = await tx
        .select()
        .from(xpEventRules)
        .where(eq(xpEventRules.ruleVersion, prevVer));

      const overrideMap = new Map((input.ruleOverrides ?? []).map((o) => [o.ruleKey, o]));

      await tx.update(xpRuleVersions).set({ isActive: false, status: "superseded" });

      const [createdVer] = await tx
        .insert(xpRuleVersions)
        .values({
          version: nextVer,
          status: "active",
          isActive: true,
          dailyRepeatableCap: cap,
          approvedForProduction:
            input.approvedForProduction ?? latest?.approvedForProduction ?? false,
          changeReason: reason,
          createdByUserId: actor.userId,
          approvedByUserId: input.approvedForProduction ? actor.userId : null,
          createdAt: now,
        })
        .returning();

      for (const pr of prevRules) {
        const ov = overrideMap.get(pr.ruleKey);
        await tx.insert(xpEventRules).values({
          ruleVersion: nextVer,
          ruleKey: pr.ruleKey,
          category: pr.category,
          description: pr.description,
          xpAmount:
            ov?.xpAmount !== undefined ? Math.max(0, Math.min(500, ov.xpAmount)) : pr.xpAmount,
          isOneTime: pr.isOneTime,
          isEnabled: ov?.isEnabled !== undefined ? ov.isEnabled : pr.isEnabled,
          cooldownSeconds:
            ov?.cooldownSeconds !== undefined
              ? Math.max(0, ov.cooldownSeconds)
              : pr.cooldownSeconds,
          dailyCap: ov?.dailyCap !== undefined ? ov.dailyCap : pr.dailyCap,
          weeklyCap: pr.weeklyCap,
          holdSeconds: ov?.holdSeconds !== undefined ? Math.max(0, ov.holdSeconds) : pr.holdSeconds,
          minAccountAgeDays: pr.minAccountAgeDays,
          criteriaJson: pr.criteriaJson,
          createdAt: now,
          updatedAt: now,
        });
      }

      await this.logAdminActionInTx(tx, actor, {
        actionType: "publish_rule_version",
        targetEntityType: "xp_rule_version",
        targetEntityId: String(nextVer),
        beforeJson: { version: prevVer, dailyRepeatableCap: latest?.dailyRepeatableCap },
        afterJson: {
          version: nextVer,
          dailyRepeatableCap: cap,
          approvedForProduction: createdVer?.approvedForProduction,
          overridesCount: overrideMap.size,
        },
        reason,
        now,
      });

      return { version: createdVer };
    });
  }

  // View 6: Level Curve Manager (NON-REGRESSIVE grandfathering!)
  async listLevelCurve(actor: ProgressionAdminActor) {
    await this.requireAuth(actor, { permission: "progression.overview.read" });
    await this.ledgerService.ensureSeeded();
    const rows = await this.dbHandle.db
      .select()
      .from(progressionLevelConfigs)
      .where(eq(progressionLevelConfigs.isActive, true))
      .orderBy(asc(progressionLevelConfigs.level));
    return { curveVersion: rows[0]?.curveVersion ?? 1, levels: rows };
  }

  async publishLevelCurveVersion(
    actor: ProgressionAdminActor,
    input: {
      levels: Array<{ level: number; cumulativeXp: number; xpToNext: number }>;
      reason: string;
    },
    now: Date = new Date(),
  ) {
    await this.requireAuth(actor, { permission: "progression.config.manage", requireStepUp: true });
    const reason = requireReason(input.reason);
    await this.ledgerService.ensureSeeded();

    if (!Array.isArray(input.levels) || input.levels.length < 5) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_LEVEL_CURVE",
        message: "Level curve must define at least 5 monotonic levels starting at level 1.",
      });
    }

    const sorted = [...input.levels].sort((a, b) => a.level - b.level);
    if (sorted[0]!.level !== 1 || sorted[0]!.cumulativeXp !== 0) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_LEVEL_CURVE_START",
        message: "Level 1 must start at cumulativeXp = 0.",
      });
    }
    for (let i = 1; i < sorted.length; i += 1) {
      if (
        sorted[i]!.level !== sorted[i - 1]!.level + 1 ||
        sorted[i]!.cumulativeXp <= sorted[i - 1]!.cumulativeXp
      ) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "INVALID_LEVEL_CURVE_MONOTONIC",
          message: "Levels must be consecutive and cumulativeXp strictly increasing.",
        });
      }
    }

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [maxVerRow] = await tx
        .select({ maxVer: sql<number>`COALESCE(MAX(curve_version), 1)::int` })
        .from(progressionLevelConfigs);
      const prevVer = maxVerRow?.maxVer ?? 1;
      const nextVer = prevVer + 1;

      // NON-REGRESSIVE GUARANTEE (§29.10): grandfather ONLY active accounts in good standing
      // (never fraud-restricted accounts or accounts with open high/critical fraud signals).
      await tx.execute(sql`
        UPDATE app.user_progression_state ups
        SET grandfathered_min_level = GREATEST(ups.grandfathered_min_level, ups.current_level),
            curve_version = ${nextVer},
            updated_at = ${now}
        FROM app.users u
        WHERE u.id = ups.user_id
          AND u.account_status = 'active'
          AND (ups.fraud_restricted_until IS NULL OR ups.fraud_restricted_until <= ${now})
          AND NOT EXISTS (
            SELECT 1 FROM app.progression_fraud_signals pfs
            WHERE pfs.user_id = ups.user_id
              AND pfs.status = 'open'
              AND pfs.severity IN ('high','critical')
          )
      `);

      await tx.update(progressionLevelConfigs).set({ isActive: false });

      for (const lvl of sorted) {
        await tx.insert(progressionLevelConfigs).values({
          curveVersion: nextVer,
          level: lvl.level,
          cumulativeXp: lvl.cumulativeXp,
          xpToNext: Math.max(10, lvl.xpToNext),
          isActive: true,
          createdByUserId: actor.userId,
          createdAt: now,
        });
      }

      await this.logAdminActionInTx(tx, actor, {
        actionType: "publish_level_curve_version",
        targetEntityType: "progression_level_curve",
        targetEntityId: String(nextVer),
        beforeJson: { curveVersion: prevVer },
        afterJson: {
          curveVersion: nextVer,
          levelsCount: sorted.length,
          grandfatheredExistingUsers: true,
        },
        reason,
        now,
      });

      return { curveVersion: nextVer, levelsCount: sorted.length };
    });
  }

  // View 7: Ranks Manager
  async listRanks(actor: ProgressionAdminActor) {
    await this.requireAuth(actor, { permission: "progression.overview.read" });
    await this.ledgerService.ensureSeeded();
    const rows = await this.dbHandle.db
      .select()
      .from(progressionRankConfigs)
      .where(eq(progressionRankConfigs.isActive, true))
      .orderBy(asc(progressionRankConfigs.minLevel));
    return {
      items: rows.map((r) => ({
        ...r,
        artworkUrl: `/v1/progression/artwork/${r.badgeArtworkSlug}`,
      })),
    };
  }

  async updateRank(
    actor: ProgressionAdminActor,
    rankId: string,
    input: {
      name?: string;
      unlockSummary?: string;
      featuredBadgeSlots?: number;
      reason: string;
    },
    now: Date = new Date(),
  ) {
    await this.requireAuth(actor, { permission: "progression.config.manage", requireStepUp: true });
    const reason = requireReason(input.reason);
    await this.ledgerService.ensureSeeded();

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [existing] = await tx
        .select()
        .from(progressionRankConfigs)
        .where(eq(progressionRankConfigs.id, rankId))
        .limit(1);
      if (!existing) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "RANK_NOT_FOUND",
          message: "Rank configuration not found.",
        });
      }

      const nextName =
        input.name !== undefined ? validateRankDisplayName(input.name) : existing.name;
      const nextSlots =
        input.featuredBadgeSlots !== undefined
          ? Math.max(1, Math.min(8, Math.floor(input.featuredBadgeSlots)))
          : existing.featuredBadgeSlots;

      const [updated] = await tx
        .update(progressionRankConfigs)
        .set({
          name: nextName,
          unlockSummary:
            input.unlockSummary !== undefined ? input.unlockSummary.trim() : existing.unlockSummary,
          featuredBadgeSlots: nextSlots,
        })
        .where(eq(progressionRankConfigs.id, rankId))
        .returning();

      await this.logAdminActionInTx(tx, actor, {
        actionType: "update_rank",
        targetEntityType: "progression_rank",
        targetEntityId: rankId,
        beforeJson: {
          name: existing.name,
          featuredBadgeSlots: existing.featuredBadgeSlots,
        },
        afterJson: {
          name: updated?.name,
          featuredBadgeSlots: updated?.featuredBadgeSlots,
        },
        reason,
        now,
      });

      return { rank: updated };
    });
  }

  // View 8: Feature Unlock Rules
  async listUnlocks(actor: ProgressionAdminActor) {
    await this.requireAuth(actor, { permission: "progression.overview.read" });
    await this.ledgerService.ensureSeeded();
    const items = await this.dbHandle.db
      .select()
      .from(featureUnlockRules)
      .orderBy(asc(featureUnlockRules.minLevel));
    return { items };
  }

  async updateUnlockRule(
    actor: ProgressionAdminActor,
    unlockKey: string,
    input: {
      minLevel?: number;
      minAccountAgeDays?: number;
      isEnabled?: boolean;
      approvedForProduction?: boolean;
      reason: string;
    },
    now: Date = new Date(),
  ) {
    await this.requireAuth(actor, { permission: "progression.config.manage", requireStepUp: true });
    if (input.approvedForProduction === true) {
      // Production feature-unlock approval requires owner-level `platform.config` authority + MFA step-up.
      await this.requireAuth(actor, { permission: "platform.config", requireStepUp: true });
    }
    const reason = requireReason(input.reason);
    await this.ledgerService.ensureSeeded();

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [existing] = await tx
        .select()
        .from(featureUnlockRules)
        .where(eq(featureUnlockRules.unlockKey, unlockKey))
        .limit(1);
      if (!existing) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "UNLOCK_RULE_NOT_FOUND",
          message: "Feature unlock rule not found.",
        });
      }

      const nextMinLevel =
        input.minLevel !== undefined
          ? Math.max(1, Math.min(100, input.minLevel))
          : existing.minLevel;
      const nextAgeDays =
        input.minAccountAgeDays !== undefined
          ? Math.max(0, Math.min(365, input.minAccountAgeDays))
          : existing.minAccountAgeDays;
      const nextApproved =
        input.approvedForProduction !== undefined
          ? input.approvedForProduction
          : existing.approvedForProduction;
      const nextEnabled = input.isEnabled !== undefined ? input.isEnabled : existing.isEnabled;

      const [updated] = await tx
        .update(featureUnlockRules)
        .set({
          minLevel: nextMinLevel,
          minAccountAgeDays: nextAgeDays,
          isEnabled: nextEnabled,
          approvedForProduction: nextApproved,
          configVersion: existing.configVersion + 1,
          updatedByUserId: actor.userId,
          updatedAt: now,
        })
        .where(eq(featureUnlockRules.unlockKey, unlockKey))
        .returning();

      if (unlockKey === "community.create") {
        await tx
          .update(communityConfig)
          .set({
            minCreationLevel: nextMinLevel,
            minAccountAgeDays: nextAgeDays,
            progressionApprovedForProduction: nextApproved,
          })
          .where(eq(communityConfig.isActive, true));
      }

      await this.logAdminActionInTx(tx, actor, {
        actionType: "update_feature_unlock_rule",
        targetEntityType: "feature_unlock_rule",
        targetEntityId: unlockKey,
        beforeJson: {
          minLevel: existing.minLevel,
          minAccountAgeDays: existing.minAccountAgeDays,
          approvedForProduction: existing.approvedForProduction,
        },
        afterJson: {
          minLevel: nextMinLevel,
          minAccountAgeDays: nextAgeDays,
          approvedForProduction: nextApproved,
        },
        reason,
        now,
      });

      return { unlock: updated };
    });
  }

  // View 9: Achievements Catalogue Manager
  async listAchievementsAdmin(actor: ProgressionAdminActor) {
    await this.requireAuth(actor, { permission: "progression.overview.read" });
    await this.ledgerService.ensureSeeded();
    const items = await this.dbHandle.db
      .select()
      .from(achievementDefinitions)
      .orderBy(asc(achievementDefinitions.sortOrder), asc(achievementDefinitions.slug));
    return {
      items: items.map((a) => ({
        ...a,
        artworkUrl: `/v1/progression/artwork/${a.artworkSlug}`,
      })),
    };
  }

  async updateAchievementStatus(
    actor: ProgressionAdminActor,
    achievementId: string,
    input: { status?: "active" | "disabled" | "retired"; xpBonus?: number; reason: string },
    now: Date = new Date(),
  ) {
    await this.requireAuth(actor, {
      permission: "progression.achievements.manage",
      requireStepUp: true,
    });
    const reason = requireReason(input.reason);

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [existing] = await tx
        .select()
        .from(achievementDefinitions)
        .where(eq(achievementDefinitions.id, achievementId))
        .limit(1);
      if (!existing) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "ACHIEVEMENT_NOT_FOUND",
          message: "Achievement not found.",
        });
      }

      const [updated] = await tx
        .update(achievementDefinitions)
        .set({
          status: input.status ?? existing.status,
          xpBonus:
            input.xpBonus !== undefined
              ? Math.max(0, Math.min(500, Math.floor(input.xpBonus)))
              : existing.xpBonus,
          updatedAt: now,
        })
        .where(eq(achievementDefinitions.id, achievementId))
        .returning();

      await this.logAdminActionInTx(tx, actor, {
        actionType: "update_achievement_definition",
        targetEntityType: "achievement_definition",
        targetEntityId: achievementId,
        beforeJson: { status: existing.status, xpBonus: existing.xpBonus },
        afterJson: { status: updated?.status, xpBonus: updated?.xpBonus },
        reason,
        now,
      });

      return { achievement: updated };
    });
  }

  // View 10: Manual Achievement Grant / Revoke (STRICT ANTI-SELF-GRANT!)
  async grantAchievement(
    actor: ProgressionAdminActor,
    input: { targetUserId: string; achievementSlug: string; reason: string },
    now: Date = new Date(),
  ) {
    await this.requireAuth(actor, {
      permission: "progression.achievements.grant",
      requireStepUp: true,
      targetUserId: input.targetUserId,
    });
    const reason = requireReason(input.reason);
    await this.ledgerService.ensureSeeded();

    if (actor.userId === input.targetUserId) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "SELF_GRANT_FORBIDDEN",
        message: "Staff cannot grant achievements to their own account.",
      });
    }

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [def] = await tx
        .select()
        .from(achievementDefinitions)
        .where(eq(achievementDefinitions.slug, input.achievementSlug))
        .limit(1);
      if (!def) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "ACHIEVEMENT_NOT_FOUND",
          message: "Achievement slug not found.",
        });
      }

      const auditId = await this.logAdminActionInTx(tx, actor, {
        actionType: "grant_achievement",
        targetUserId: input.targetUserId,
        targetEntityType: "user_achievement",
        targetEntityId: def.id,
        afterJson: { achievementSlug: def.slug, xpBonus: def.xpBonus },
        reason,
        now,
      });

      const [ua] = await tx
        .insert(userAchievements)
        .values({
          userId: input.targetUserId,
          achievementId: def.id,
          status: "earned",
          earnedAt: now,
          grantedByUserId: actor.userId,
          auditLogId: auditId || null,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [userAchievements.userId, userAchievements.achievementId],
          set: {
            status: "earned",
            revokedAt: null,
            revokeReason: null,
            grantedByUserId: actor.userId,
            auditLogId: auditId || null,
            updatedAt: now,
          },
        })
        .returning();

      if (def.xpBonus > 0) {
        await this.ledgerService.appendDirectLedgerEntryInTx(tx, {
          userId: input.targetUserId,
          entryType: "award",
          sourceEventType: "achievement.unlocked_bonus",
          sourceEntityType: "achievement",
          sourceEntityId: def.id,
          xpDelta: def.xpBonus,
          idempotencyKey: `ach:${input.targetUserId}:${def.slug}`,
          reasonCode: "admin_achievement_grant",
          reasonText: `Achievement granted by staff: ${def.name}`,
          auditLogId: auditId || null,
          now,
        });
      } else {
        await this.ledgerService.recomputeProjectionFromLedgerInTx(tx, input.targetUserId, now);
      }

      return { userAchievement: ua };
    });
  }

  async revokeAchievement(
    actor: ProgressionAdminActor,
    input: { targetUserId: string; achievementSlug: string; reason: string },
    now: Date = new Date(),
  ) {
    await this.requireAuth(actor, {
      permission: "progression.achievements.grant",
      requireStepUp: true,
      targetUserId: input.targetUserId,
    });
    const reason = requireReason(input.reason);
    await this.ledgerService.ensureSeeded();

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [def] = await tx
        .select()
        .from(achievementDefinitions)
        .where(eq(achievementDefinitions.slug, input.achievementSlug))
        .limit(1);
      if (!def) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "ACHIEVEMENT_NOT_FOUND",
          message: "Achievement slug not found.",
        });
      }

      const [existing] = await tx
        .select()
        .from(userAchievements)
        .where(
          and(
            eq(userAchievements.userId, input.targetUserId),
            eq(userAchievements.achievementId, def.id),
          ),
        )
        .limit(1);
      if (!existing || existing.revokedAt) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "USER_ACHIEVEMENT_NOT_ACTIVE",
          message: "User does not currently hold this active achievement.",
        });
      }

      const auditId = await this.logAdminActionInTx(tx, actor, {
        actionType: "revoke_achievement",
        targetUserId: input.targetUserId,
        targetEntityType: "user_achievement",
        targetEntityId: def.id,
        beforeJson: { status: existing.status },
        afterJson: { status: "revoked" },
        reason,
        now,
      });

      await tx
        .update(userAchievements)
        .set({
          status: "revoked",
          revokedAt: now,
          revokeReason: reason,
          auditLogId: auditId || null,
          updatedAt: now,
        })
        .where(eq(userAchievements.id, existing.id));

      // Reverse any bonus XP associated with this achievement
      const [origLedger] = await tx
        .select()
        .from(xpLedger)
        .where(
          and(
            eq(xpLedger.recipientUserId, input.targetUserId),
            eq(xpLedger.sourceEntityType, "achievement"),
            eq(xpLedger.sourceEntityId, def.id),
            eq(xpLedger.entryType, "award"),
          ),
        )
        .limit(1);

      if (origLedger) {
        await tx
          .insert(xpLedger)
          .values({
            idempotencyKey: `rev:ach:${origLedger.id}`,
            entryType: "reversal",
            sourceEventType: origLedger.sourceEventType,
            sourceEntityType: origLedger.sourceEntityType,
            sourceEntityId: origLedger.sourceEntityId,
            recipientUserId: input.targetUserId,
            ruleVersion: origLedger.ruleVersion,
            xpDelta: -Math.abs(origLedger.xpDelta),
            pendingXpDelta: 0,
            awardState: "reversed",
            reversesLedgerId: origLedger.id,
            auditLogId: auditId || null,
            reasonCode: "achievement_revoked",
            metadataJson: { reasonText: `Achievement revoked: ${def.name} (${reason})` },
            createdAt: now,
          })
          .onConflictDoNothing({ target: xpLedger.idempotencyKey });
      }

      await this.ledgerService.recomputeProjectionFromLedgerInTx(tx, input.targetUserId, now, {
        emitNotifications: false,
      });

      return { revoked: true, achievementSlug: def.slug };
    });
  }

  // View 11: Artwork Assets Library
  async listArtworkAssets(actor: ProgressionAdminActor) {
    await this.requireAuth(actor, { permission: "progression.overview.read" });
    await this.ledgerService.ensureSeeded();
    const items = await this.dbHandle.db
      .select()
      .from(achievementArtworkAssets)
      .orderBy(asc(achievementArtworkAssets.kind), asc(achievementArtworkAssets.slug));
    return {
      items: items.map((a) => ({
        ...a,
        artworkUrl: `/v1/progression/artwork/${a.slug}`,
      })),
    };
  }

  // View 12: Leaderboards & Snapshots Manager
  async listLeaderboardsAdmin(actor: ProgressionAdminActor) {
    await this.requireAuth(actor, { permission: "progression.overview.read" });
    await this.ledgerService.ensureSeeded();
    const [defs, recentSnaps] = await Promise.all([
      this.dbHandle.db
        .select()
        .from(leaderboardDefinitions)
        .orderBy(asc(leaderboardDefinitions.sortOrder)),
      this.dbHandle.db
        .select()
        .from(leaderboardSnapshots)
        .orderBy(desc(leaderboardSnapshots.generatedAt))
        .limit(30),
    ]);
    return { definitions: defs, recentSnapshots: recentSnaps };
  }

  async refreshLeaderboardAdmin(
    actor: ProgressionAdminActor,
    boardKey: string,
    reason: string,
    now: Date = new Date(),
  ) {
    await this.requireAuth(actor, {
      permission: "progression.leaderboards.manage",
      requireStepUp: true,
    });
    const cleanReason = requireReason(reason);
    const snap =
      boardKey === "all"
        ? await this.leaderboardsService.refreshAllSnapshots(now)
        : await this.leaderboardsService.refreshBoardSnapshot(boardKey, now);

    await withTransaction(this.dbHandle.db, async (tx) => {
      await this.logAdminActionInTx(tx, actor, {
        actionType: "refresh_leaderboard_snapshot",
        targetEntityType: "leaderboard",
        targetEntityId: boardKey,
        afterJson: { refreshed: snap },
        reason: cleanReason,
        now,
      });
    });

    return { refreshed: snap };
  }

  async setUserLeaderboardExclusion(
    actor: ProgressionAdminActor,
    input: { targetUserId: string; excluded: boolean; reason: string },
    now: Date = new Date(),
  ) {
    await this.requireAuth(actor, {
      permission: "progression.leaderboards.manage",
      requireStepUp: true,
      targetUserId: input.targetUserId,
    });
    const reason = requireReason(input.reason);
    await this.ledgerService.ensureSeeded();

    if (actor.userId === input.targetUserId && !input.excluded) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "SELF_LEADERBOARD_RESTORE_FORBIDDEN",
        message: "Staff cannot restore their own account to public leaderboards.",
      });
    }

    return withTransaction(this.dbHandle.db, async (tx) => {
      const prev = await this.ledgerService.lockOrCreateUserStateInTx(tx, input.targetUserId, now);
      await tx
        .update(userProgressionState)
        .set({
          leaderboardExcluded: input.excluded,
          leaderboardExcludedReason: input.excluded ? reason : null,
          updatedAt: now,
        })
        .where(eq(userProgressionState.userId, input.targetUserId));

      await this.logAdminActionInTx(tx, actor, {
        actionType: input.excluded ? "exclude_user_leaderboard" : "restore_user_leaderboard",
        targetUserId: input.targetUserId,
        targetEntityType: "user_progression_state",
        targetEntityId: input.targetUserId,
        beforeJson: { leaderboardExcluded: prev.leaderboard_excluded },
        afterJson: { leaderboardExcluded: input.excluded },
        reason,
        now,
      });

      return { targetUserId: input.targetUserId, excluded: input.excluded };
    });
  }

  // View 13: Fraud & Anti-Abuse Review Queue
  async listFraudSignals(actor: ProgressionAdminActor, query: { status?: string } = {}) {
    await this.requireAuth(actor, { permission: "progression.fraud.review" });
    await this.ledgerService.ensureSeeded();
    const statusFilter = query.status || "open";

    const rows = await this.dbHandle.db
      .select({
        id: progressionFraudSignals.id,
        userId: progressionFraudSignals.userId,
        username: users.username,
        signalType: progressionFraudSignals.signalType,
        severity: progressionFraudSignals.severity,
        confidenceScore: progressionFraudSignals.confidenceScore,
        ledgerId: progressionFraudSignals.ledgerId,
        sourceEntityType: progressionFraudSignals.sourceEntityType,
        sourceEntityId: progressionFraudSignals.sourceEntityId,
        evidenceSummaryJson: progressionFraudSignals.evidenceSummaryJson,
        status: progressionFraudSignals.status,
        reviewReason: progressionFraudSignals.reviewReason,
        createdAt: progressionFraudSignals.createdAt,
        resolvedAt: progressionFraudSignals.resolvedAt,
      })
      .from(progressionFraudSignals)
      .innerJoin(users, eq(users.id, progressionFraudSignals.userId))
      .where(statusFilter === "all" ? undefined : eq(progressionFraudSignals.status, statusFilter))
      .orderBy(desc(progressionFraudSignals.createdAt))
      .limit(100);

    return {
      items: rows.map((r) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
        resolvedAt: r.resolvedAt?.toISOString() ?? null,
      })),
    };
  }

  async resolveFraudSignal(
    actor: ProgressionAdminActor,
    signalId: string,
    input: {
      disposition: "dismissed" | "confirmed_warn" | "confirmed_invalidate_xp" | "confirmed_freeze";
      freezeHours?: number;
      reason: string;
    },
    now: Date = new Date(),
  ) {
    await this.requireAuth(actor, { permission: "progression.fraud.review", requireStepUp: true });
    const reason = requireReason(input.reason);

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [sig] = await tx
        .select()
        .from(progressionFraudSignals)
        .where(eq(progressionFraudSignals.id, signalId))
        .limit(1);
      if (!sig) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "FRAUD_SIGNAL_NOT_FOUND",
          message: "Fraud signal not found.",
        });
      }

      if (actor.userId === sig.userId) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "SELF_REVIEW_FORBIDDEN",
          message: "Staff cannot resolve fraud signals targeting their own account.",
        });
      }

      const nextStatus = input.disposition === "dismissed" ? "dismissed" : "confirmed_actioned";
      await tx
        .update(progressionFraudSignals)
        .set({
          status: nextStatus,
          reviewedByUserId: actor.userId,
          reviewReason: reason,
          resolvedAt: now,
        })
        .where(eq(progressionFraudSignals.id, signalId));

      const auditId = await this.logAdminActionInTx(tx, actor, {
        actionType: `fraud_${input.disposition}`,
        targetUserId: sig.userId,
        targetEntityType: "progression_fraud_signal",
        targetEntityId: signalId,
        beforeJson: { status: sig.status, severity: sig.severity },
        afterJson: { status: nextStatus, disposition: input.disposition },
        reason,
        now,
      });

      if (input.disposition === "confirmed_invalidate_xp" && sig.ledgerId) {
        const [orig] = await tx
          .select()
          .from(xpLedger)
          .where(eq(xpLedger.id, sig.ledgerId))
          .limit(1);
        if (orig && orig.xpDelta > 0) {
          await tx
            .insert(xpLedger)
            .values({
              idempotencyKey: `fraudinv:${orig.id}`,
              entryType: "fraud_invalidation",
              sourceEventType: orig.sourceEventType,
              sourceEntityType: orig.sourceEntityType,
              sourceEntityId: orig.sourceEntityId,
              recipientUserId: sig.userId,
              ruleVersion: orig.ruleVersion,
              xpDelta: -Math.abs(orig.xpDelta),
              pendingXpDelta: 0,
              awardState: "invalidated",
              reversesLedgerId: orig.id,
              auditLogId: auditId || null,
              reasonCode: "fraud_invalidation",
              metadataJson: { reasonText: `XP invalidated after fraud review: ${reason}` },
              createdAt: now,
            })
            .onConflictDoNothing({ target: xpLedger.idempotencyKey });
          await this.ledgerService.recomputeProjectionFromLedgerInTx(tx, sig.userId, now, {
            emitNotifications: false,
          });
        }
      }

      if (input.disposition === "confirmed_freeze") {
        const hours = Math.max(24, Math.min(720, input.freezeHours ?? 168));
        const until = new Date(now.getTime() + hours * 3_600_000);
        await this.ledgerService.lockOrCreateUserStateInTx(tx, sig.userId, now);
        await tx
          .update(userProgressionState)
          .set({
            fraudRestrictedUntil: until,
            leaderboardExcluded: true,
            leaderboardExcludedReason: reason,
            updatedAt: now,
          })
          .where(eq(userProgressionState.userId, sig.userId));
      }

      return { signalId, status: nextStatus, disposition: input.disposition };
    });
  }

  // View 14: Manual Bounded XP Adjustment (STRICT ANTI-SELF-AWARD & BOUNDED CAP!)
  async createManualXpAdjustment(
    actor: ProgressionAdminActor,
    input: { targetUserId: string; xpDelta: number; reason: string; idempotencyKey?: string },
    now: Date = new Date(),
  ) {
    await this.requireAuth(actor, {
      permission: "progression.adjustments.create",
      requireStepUp: true,
      targetUserId: input.targetUserId,
    });
    const reason = requireReason(input.reason);
    await this.ledgerService.ensureSeeded();

    if (actor.userId === input.targetUserId) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "SELF_XP_ADJUSTMENT_FORBIDDEN",
        message: "Staff cannot adjust XP on their own account.",
      });
    }

    const delta = Math.trunc(input.xpDelta);
    if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > MAX_MANUAL_XP_ADJUSTMENT_ABS) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "XP_ADJUSTMENT_OUT_OF_BOUNDS",
        message: `Manual XP adjustments must be non-zero and within +/-${MAX_MANUAL_XP_ADJUSTMENT_ABS} XP.`,
      });
    }

    return withTransaction(this.dbHandle.db, async (tx) => {
      const prev = await this.ledgerService.lockOrCreateUserStateInTx(tx, input.targetUserId, now);
      const auditId = await this.logAdminActionInTx(tx, actor, {
        actionType: "manual_xp_adjustment",
        targetUserId: input.targetUserId,
        targetEntityType: "xp_ledger",
        targetEntityId: input.targetUserId,
        beforeJson: { totalXp: prev.total_xp, currentLevel: prev.current_level },
        afterJson: { requestedDelta: delta },
        reason,
        now,
      });

      const key =
        input.idempotencyKey?.trim() ||
        `adm_adj:${actor.userId}:${input.targetUserId}:${now.getTime()}`;

      const res = await this.ledgerService.appendDirectLedgerEntryInTx(tx, {
        userId: input.targetUserId,
        entryType: "admin_adjustment",
        sourceEventType: "admin.manual_adjustment",
        sourceEntityType: "admin_adjustment",
        sourceEntityId: auditId || key,
        xpDelta: delta,
        idempotencyKey: key,
        reasonCode: "admin_manual_adjustment",
        reasonText: `Staff adjustment: ${reason}`,
        auditLogId: auditId || null,
        now,
        emitNotifications: false,
      });

      return {
        ledgerEntryId: res.ledgerEntryId,
        projection: res.projection,
      };
    });
  }

  // View 15: Reconciliation & Worker Health
  async getReconciliationStatus(actor: ProgressionAdminActor) {
    await this.requireAuth(actor, { permission: "progression.ledger.read" });
    await this.ledgerService.ensureSeeded();

    const driftRes = await this.dbHandle.pool.query<{
      user_id: string;
      username: string;
      stored_total: number;
      calc_total: number;
      stored_pending: number;
      calc_pending: number;
    }>(`
      SELECT ups.user_id, u.username,
             ups.total_xp AS stored_total,
             GREATEST(0, COALESCE(l.calc_total, 0))::int AS calc_total,
             ups.pending_xp AS stored_pending,
             GREATEST(0, COALESCE(l.calc_pending, 0))::int AS calc_pending
      FROM app.user_progression_state ups
      INNER JOIN app.users u ON u.id = ups.user_id
      LEFT JOIN (
        SELECT recipient_user_id,
               COALESCE(SUM(xp_delta), 0)::int AS calc_total,
               COALESCE(SUM(pending_xp_delta), 0)::int AS calc_pending
        FROM app.xp_ledger
        GROUP BY recipient_user_id
      ) l ON l.recipient_user_id = ups.user_id
      WHERE ups.total_xp <> GREATEST(0, COALESCE(l.calc_total, 0))
         OR ups.pending_xp <> GREATEST(0, COALESCE(l.calc_pending, 0))
      LIMIT 50
    `);

    const eventStats = await this.dbHandle.pool.query<{ status: string; cnt: number }>(`
      SELECT status, count(*)::int AS cnt FROM app.progression_events GROUP BY status
    `);

    return {
      driftedUsers: driftRes.rows,
      eventQueueByStatus: Object.fromEntries(eventStats.rows.map((r) => [r.status, r.cnt])),
    };
  }

  async runReconciliationAdmin(
    actor: ProgressionAdminActor,
    reason: string,
    now: Date = new Date(),
  ) {
    await this.requireAuth(actor, { permission: "progression.config.manage", requireStepUp: true });
    const cleanReason = requireReason(reason);

    const status = await this.getReconciliationStatus(actor);
    let repaired = 0;
    for (const d of status.driftedUsers) {
      const r = await this.ledgerService.reconcileUserProjection(d.user_id, now);
      if (r.drifted) repaired += 1;
    }

    const rates = await this.achievementsService.refreshObservedCompletionRates(now);

    await withTransaction(this.dbHandle.db, async (tx) => {
      await this.logAdminActionInTx(tx, actor, {
        actionType: "run_reconciliation",
        targetEntityType: "progression_system",
        afterJson: { repairedUsers: repaired, ...rates },
        reason: cleanReason,
        now,
      });
    });

    return { repairedUsers: repaired, ...rates };
  }

  // View 16: Immutable Progression Admin Audit Trail
  async listAuditActions(actor: ProgressionAdminActor, limit = 80) {
    await this.requireAuth(actor, { permission: "progression.audit.read" });
    await this.ledgerService.ensureSeeded();
    const safeLimit = Math.min(Math.max(limit, 1), 200);

    const rows = await this.dbHandle.pool.query<{
      id: string;
      actor_user_id: string;
      actor_username: string;
      action_type: string;
      target_user_id: string | null;
      target_username: string | null;
      target_entity_type: string;
      target_entity_id: string | null;
      before_json: Record<string, unknown>;
      after_json: Record<string, unknown>;
      reason: string;
      audit_log_id: string | null;
      created_at: Date;
    }>(
      `SELECT pa.id, pa.actor_user_id, au.username AS actor_username,
              pa.action_type, pa.target_user_id, tu.username AS target_username,
              pa.target_entity_type, pa.target_entity_id,
              pa.before_json, pa.after_json, pa.reason, pa.audit_log_id, pa.created_at
       FROM app.progression_admin_actions pa
       INNER JOIN app.users au ON au.id = pa.actor_user_id
       LEFT JOIN app.users tu ON tu.id = pa.target_user_id
       ORDER BY pa.created_at DESC
       LIMIT $1`,
      [safeLimit],
    );

    return {
      items: rows.rows.map((r) => ({
        ...r,
        created_at: new Date(r.created_at).toISOString(),
      })),
    };
  }
}
