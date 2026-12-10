import { HttpStatus } from "@nestjs/common";
import {
  computeEffectiveAgePermissions,
  leaderboardDefinitions,
  leaderboardSnapshotEntries,
  leaderboardSnapshots,
  privacySettings,
  profiles,
  progressionFraudSignals,
  progressionRankConfigs,
  userAgeState,
  userBlocks,
  userProgressionState,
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
  or,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import { compareLeaderboardEntries, type LeaderboardSortable } from "@retro-social/shared";
import { AuthApiError } from "../auth/auth.errors.js";
import { ProgressionLedgerService } from "./progression-ledger.service.js";

export interface LeaderboardQuery {
  q?: string;
  page?: number;
  limit?: number;
  snapshotId?: string;
}

interface CandidateRow {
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
}

function isVerifiedAdultByPolicy(
  row: {
    dateOfBirth: string;
    ageEligibility: string;
    ageBand: string;
    ageAssuranceStatus: string;
    ageAssuranceConfidence: number | null;
    verifiedAssuranceRecordId: string | null;
    manualAgeLock: boolean;
    ageRestrictions: unknown;
  },
  now: Date,
): boolean {
  const computed = computeEffectiveAgePermissions(
    {
      dateOfBirth: row.dateOfBirth,
      ageEligibility: row.ageEligibility as AgeEligibility,
      ageBand: row.ageBand as AgeBand,
      ageAssuranceStatus: row.ageAssuranceStatus as AgeAssuranceStatus,
      ageAssuranceConfidence:
        row.ageAssuranceConfidence === null ? null : Number(row.ageAssuranceConfidence),
      verifiedAssuranceRecordId: row.verifiedAssuranceRecordId,
      manualAgeLock: row.manualAgeLock,
      ageRestrictions: row.ageRestrictions,
    },
    now,
  );
  return (
    computed.evaluated.ageEligibility === "eligible_16_plus" &&
    computed.evaluated.ageBand === "adult" &&
    computed.evaluated.ageAssuranceStatus === "verified" &&
    computed.effective.allowAdultCapabilities === true
  );
}

export class LeaderboardsService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly ledgerService: ProgressionLedgerService,
  ) {}

  private computePeriodBounds(
    windowType: string,
    now: Date,
  ): { periodKey: string; windowStart: Date; windowEnd: Date | null } {
    if (windowType === "weekly") {
      const day = now.getUTCDay();
      const diffToMonday = day === 0 ? -6 : 1 - day;
      const start = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + diffToMonday, 0, 0, 0),
      );
      const end = new Date(start.getTime() + 7 * 86_400_000);
      return {
        periodKey: `week-${start.toISOString().slice(0, 10)}`,
        windowStart: start,
        windowEnd: end,
      };
    }
    if (windowType === "monthly") {
      const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0));
      const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0));
      return {
        periodKey: `month-${start.toISOString().slice(0, 7)}`,
        windowStart: start,
        windowEnd: end,
      };
    }
    return {
      periodKey: "all-time",
      windowStart: new Date(Date.UTC(2020, 0, 1, 0, 0, 0)),
      windowEnd: null,
    };
  }

  private async queryCandidatesForBoard(
    boardKey: string,
    windowStart: Date,
    windowEnd: Date | null,
    minWindowXp: number,
  ): Promise<CandidateRow[]> {
    const endBound = windowEnd ?? new Date(Date.UTC(2100, 0, 1));

    let scoreSql = `ups.total_xp`;
    let queryParams: string[] = [];
    if (boardKey === "general_weekly" || boardKey === "general_monthly") {
      scoreSql = `COALESCE((
        SELECT SUM(xl.xp_delta)
        FROM app.xp_ledger xl
        WHERE xl.recipient_user_id = u.id
          AND xl.created_at >= $1::timestamptz
          AND xl.created_at < $2::timestamptz
      ), 0)`;
      queryParams = [windowStart.toISOString(), endBound.toISOString()];
    } else if (boardKey === "category_creative_layouts") {
      scoreSql = `COALESCE((
        SELECT SUM(xl.xp_delta)
        FROM app.xp_ledger xl
        WHERE xl.recipient_user_id = u.id
          AND xl.source_event_type IN ('profile.studio_first_publish','profile.studio_meaningful_update','layout.community_published','layout.qualified_adoption','layout.qualified_favorite')
      ), 0)`;
    } else if (boardKey === "category_blogs") {
      scoreSql = `COALESCE((
        SELECT SUM(xl.xp_delta)
        FROM app.xp_ledger xl
        WHERE xl.recipient_user_id = u.id
          AND xl.source_event_type IN ('blog.published_discoverable','blog.qualified_kudos_milestone','blog.meaningful_comment','blog.editorial_featured')
      ), 0)`;
    } else if (boardKey === "category_forums") {
      scoreSql = `COALESCE((
        SELECT SUM(xl.xp_delta)
        FROM app.xp_ledger xl
        WHERE xl.recipient_user_id = u.id
          AND xl.source_event_type IN ('forum.topic_approved','forum.reply_meaningful','forum.helpful_reaction_milestone')
      ), 0)`;
    } else if (boardKey === "category_communities") {
      scoreSql = `COALESCE((
        SELECT SUM(xl.xp_delta)
        FROM app.xp_ledger xl
        WHERE xl.recipient_user_id = u.id
          AND xl.source_event_type IN ('community.first_join','community.discussion_topic_approved','community.discussion_reply_approved','community.stewardship_monthly')
      ), 0)`;
    }

    const now = new Date();
    const res = await this.dbHandle.pool.query<CandidateRow>(
      `SELECT
         u.id AS user_id,
         ups.current_level,
         ups.total_xp,
         ups.current_rank_key,
         ups.level_reached_at,
         GREATEST(0, (${scoreSql}))::text AS score_xp,
         ua.date_of_birth::text AS date_of_birth,
         ua.age_eligibility,
         ua.age_band,
         ua.age_assurance_status,
         ua.age_assurance_confidence,
         ua.verified_assurance_record_id,
         ua.manual_age_lock,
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
           WHERE pfs.user_id = u.id
             AND pfs.status = 'open'
             AND pfs.severity IN ('high','critical')
         )`,
      queryParams,
    );

    const floor = Math.max(1, minWindowXp);
    return res.rows.filter(
      (r) =>
        Number(r.score_xp) >= floor &&
        isVerifiedAdultByPolicy(
          {
            dateOfBirth: r.date_of_birth,
            ageEligibility: r.age_eligibility,
            ageBand: r.age_band,
            ageAssuranceStatus: r.age_assurance_status,
            ageAssuranceConfidence: r.age_assurance_confidence,
            verifiedAssuranceRecordId: r.verified_assurance_record_id,
            manualAgeLock: r.manual_age_lock,
            ageRestrictions: r.age_restrictions,
          },
          now,
        ),
    );
  }

  async refreshBoardSnapshot(boardKey: string, now: Date = new Date()) {
    await this.ledgerService.ensureSeeded();
    const [def] = await this.dbHandle.db
      .select()
      .from(leaderboardDefinitions)
      .where(eq(leaderboardDefinitions.boardKey, boardKey))
      .limit(1);

    if (!def || !def.isEnabled) return null;

    const bounds = this.computePeriodBounds(def.windowType, now);
    const rawCandidates = await this.queryCandidatesForBoard(
      def.boardKey,
      bounds.windowStart,
      bounds.windowEnd,
      def.minWindowXp,
    );

    const isPeriodic = def.boardKey !== "general_overall";
    const sortable: Array<LeaderboardSortable & { raw: CandidateRow }> = rawCandidates.map((r) => ({
      userId: r.user_id,
      windowXp: Number(r.score_xp),
      currentLevel: r.current_level,
      totalXp: r.total_xp,
      levelReachedAtMs: new Date(r.level_reached_at).getTime(),
      raw: r,
    }));

    sortable.sort((a, b) => compareLeaderboardEntries(a, b, isPeriodic));
    const capped = sortable.slice(0, 500);

    return withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .update(leaderboardSnapshots)
        .set({ isCurrent: false })
        .where(eq(leaderboardSnapshots.boardKey, def.boardKey));

      const [snap] = await tx
        .insert(leaderboardSnapshots)
        .values({
          boardKey: def.boardKey,
          periodKey: bounds.periodKey,
          windowStart: bounds.windowStart,
          windowEnd: bounds.windowEnd,
          isCurrent: true,
          totalEligibleCount: capped.length,
          generatedAt: now,
        })
        .onConflictDoUpdate({
          target: [leaderboardSnapshots.boardKey, leaderboardSnapshots.periodKey],
          set: {
            isCurrent: true,
            totalEligibleCount: capped.length,
            generatedAt: now,
          },
        })
        .returning();

      await tx
        .delete(leaderboardSnapshotEntries)
        .where(eq(leaderboardSnapshotEntries.snapshotId, snap!.id));

      for (let i = 0; i < capped.length; i += 1) {
        const entry = capped[i]!;
        await tx.insert(leaderboardSnapshotEntries).values({
          snapshotId: snap!.id,
          rankPosition: i + 1,
          userId: entry.userId,
          scoreXp: entry.windowXp ?? entry.totalXp,
          currentLevel: entry.currentLevel,
          totalXp: entry.totalXp,
          currentRankKey: entry.raw.current_rank_key,
          levelReachedAt: new Date(entry.raw.level_reached_at),
        });
      }

      return {
        snapshotId: snap!.id,
        boardKey: def.boardKey,
        periodKey: bounds.periodKey,
        totalEntries: capped.length,
      };
    });
  }

  async refreshAllSnapshots(now: Date = new Date()) {
    await this.ledgerService.ensureSeeded();
    const defs = await this.dbHandle.db
      .select({ boardKey: leaderboardDefinitions.boardKey })
      .from(leaderboardDefinitions)
      .where(eq(leaderboardDefinitions.isEnabled, true))
      .orderBy(asc(leaderboardDefinitions.sortOrder));

    const results = [];
    for (const d of defs) {
      const r = await this.refreshBoardSnapshot(d.boardKey, now);
      if (r) results.push(r);
    }
    return results;
  }

  async listLeaderboards() {
    await this.ledgerService.ensureSeeded();
    const defs = await this.dbHandle.db
      .select()
      .from(leaderboardDefinitions)
      .where(eq(leaderboardDefinitions.isEnabled, true))
      .orderBy(asc(leaderboardDefinitions.sortOrder));

    const out = [];
    for (const d of defs) {
      const [latest] = await this.dbHandle.db
        .select({
          id: leaderboardSnapshots.id,
          periodKey: leaderboardSnapshots.periodKey,
          totalEligibleCount: leaderboardSnapshots.totalEligibleCount,
          generatedAt: leaderboardSnapshots.generatedAt,
        })
        .from(leaderboardSnapshots)
        .where(
          and(
            eq(leaderboardSnapshots.boardKey, d.boardKey),
            eq(leaderboardSnapshots.isCurrent, true),
          ),
        )
        .orderBy(desc(leaderboardSnapshots.generatedAt))
        .limit(1);

      out.push({
        boardKey: d.boardKey,
        name: d.name,
        description: d.description,
        windowType: d.windowType,
        categoryFilter: d.categoryFilter,
        latestSnapshot: latest
          ? {
              id: latest.id,
              periodKey: latest.periodKey,
              totalEntries: latest.totalEligibleCount,
              generatedAt: latest.generatedAt.toISOString(),
            }
          : null,
      });
    }
    return out;
  }

  async getLeaderboard(
    boardKey: string,
    viewerUserId: string | null,
    query: LeaderboardQuery = {},
  ) {
    await this.ledgerService.ensureSeeded();
    const [def] = await this.dbHandle.db
      .select()
      .from(leaderboardDefinitions)
      .where(
        and(
          eq(leaderboardDefinitions.boardKey, boardKey),
          eq(leaderboardDefinitions.isEnabled, true),
        ),
      )
      .limit(1);

    if (!def) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "LEADERBOARD_NOT_FOUND",
        message: "Leaderboard not found.",
      });
    }

    const snapshotsList = await this.dbHandle.db
      .select({
        id: leaderboardSnapshots.id,
        periodKey: leaderboardSnapshots.periodKey,
        isCurrent: leaderboardSnapshots.isCurrent,
        totalEligibleCount: leaderboardSnapshots.totalEligibleCount,
        generatedAt: leaderboardSnapshots.generatedAt,
      })
      .from(leaderboardSnapshots)
      .where(eq(leaderboardSnapshots.boardKey, def.boardKey))
      .orderBy(desc(leaderboardSnapshots.generatedAt))
      .limit(12);

    let activeSnapshot = query.snapshotId
      ? (snapshotsList.find((s) => s.id === query.snapshotId) ?? null)
      : (snapshotsList.find((s) => s.isCurrent) ?? snapshotsList[0] ?? null);

    if (!activeSnapshot && !query.snapshotId) {
      await this.refreshBoardSnapshot(def.boardKey);
      const refreshed = await this.dbHandle.db
        .select({
          id: leaderboardSnapshots.id,
          periodKey: leaderboardSnapshots.periodKey,
          isCurrent: leaderboardSnapshots.isCurrent,
          totalEligibleCount: leaderboardSnapshots.totalEligibleCount,
          generatedAt: leaderboardSnapshots.generatedAt,
        })
        .from(leaderboardSnapshots)
        .where(eq(leaderboardSnapshots.boardKey, def.boardKey))
        .orderBy(desc(leaderboardSnapshots.generatedAt))
        .limit(1);
      activeSnapshot = refreshed[0] ?? null;
    }

    if (!activeSnapshot) {
      return {
        leaderboard: {
          boardKey: def.boardKey,
          name: def.name,
          description: def.description,
          windowType: def.windowType,
          categoryFilter: def.categoryFilter,
        },
        snapshot: null,
        snapshots: [],
        topThree: [],
        entries: [],
        total: 0,
        page: 1,
        limit: 25,
        viewerEntry: null,
      };
    }

    const blockedIds = new Set<string>();
    if (viewerUserId) {
      const blocks = await this.dbHandle.db
        .select({
          blockerUserId: userBlocks.blockerUserId,
          blockedUserId: userBlocks.blockedUserId,
        })
        .from(userBlocks)
        .where(
          or(
            eq(userBlocks.blockerUserId, viewerUserId),
            eq(userBlocks.blockedUserId, viewerUserId),
          ),
        );
      for (const b of blocks) {
        if (b.blockerUserId !== viewerUserId) blockedIds.add(b.blockerUserId);
        if (b.blockedUserId !== viewerUserId) blockedIds.add(b.blockedUserId);
      }
    }

    const rankRows = await this.dbHandle.db
      .select({
        rankKey: progressionRankConfigs.rankKey,
        name: progressionRankConfigs.name,
        badgeArtworkSlug: progressionRankConfigs.badgeArtworkSlug,
      })
      .from(progressionRankConfigs)
      .where(eq(progressionRankConfigs.isActive, true));
    const rankMap = new Map(rankRows.map((r) => [r.rankKey, r]));

    const now = new Date();
    const rawEntries = await this.dbHandle.db
      .select({
        userId: leaderboardSnapshotEntries.userId,
        snapshotRank: leaderboardSnapshotEntries.rankPosition,
        scoreXp: leaderboardSnapshotEntries.scoreXp,
        currentLevel: leaderboardSnapshotEntries.currentLevel,
        totalXp: leaderboardSnapshotEntries.totalXp,
        currentRankKey: leaderboardSnapshotEntries.currentRankKey,
        username: users.username,
        displayName: users.displayName,
        accountStatus: users.accountStatus,
        avatarMediaId: profiles.avatarMediaId,
        leaderboardExcluded: userProgressionState.leaderboardExcluded,
        fraudRestrictedUntil: userProgressionState.fraudRestrictedUntil,
        achievementsEarnedCount: userProgressionState.achievementsEarnedCount,
        leaderboardOptIn: privacySettings.leaderboardOptIn,
        progressionVisibility: privacySettings.progressionVisibility,
        profileVisibility: privacySettings.profileVisibility,
        dateOfBirth: userAgeState.dateOfBirth,
        ageEligibility: userAgeState.ageEligibility,
        ageBand: userAgeState.ageBand,
        ageAssuranceStatus: userAgeState.ageAssuranceStatus,
        ageAssuranceConfidence: userAgeState.ageAssuranceConfidence,
        verifiedAssuranceRecordId: userAgeState.verifiedAssuranceRecordId,
        manualAgeLock: userAgeState.manualAgeLock,
        ageRestrictions: userAgeState.ageRestrictions,
      })
      .from(leaderboardSnapshotEntries)
      .innerJoin(users, eq(users.id, leaderboardSnapshotEntries.userId))
      .innerJoin(userProgressionState, eq(userProgressionState.userId, users.id))
      .innerJoin(privacySettings, eq(privacySettings.userId, users.id))
      .innerJoin(userAgeState, eq(userAgeState.userId, users.id))
      .leftJoin(profiles, eq(profiles.userId, users.id))
      .where(eq(leaderboardSnapshotEntries.snapshotId, activeSnapshot.id))
      .orderBy(asc(leaderboardSnapshotEntries.rankPosition));

    const entryUserIds = rawEntries.map((r) => r.userId);
    const severeFraudUserIds = new Set<string>();
    if (entryUserIds.length > 0) {
      const fraudRows = await this.dbHandle.db
        .select({ userId: progressionFraudSignals.userId })
        .from(progressionFraudSignals)
        .where(
          and(
            inArray(progressionFraudSignals.userId, entryUserIds),
            eq(progressionFraudSignals.status, "open"),
            inArray(progressionFraudSignals.severity, ["high", "critical"]),
          ),
        );
      for (const f of fraudRows) severeFraudUserIds.add(f.userId);
    }

    const liveSafe = rawEntries
      .filter(
        (r) =>
          !blockedIds.has(r.userId) &&
          !severeFraudUserIds.has(r.userId) &&
          r.accountStatus === "active" &&
          !r.leaderboardExcluded &&
          (!r.fraudRestrictedUntil || r.fraudRestrictedUntil <= now) &&
          r.leaderboardOptIn === true &&
          r.progressionVisibility === "public" &&
          r.profileVisibility === "public" &&
          isVerifiedAdultByPolicy(
            {
              dateOfBirth: r.dateOfBirth,
              ageEligibility: r.ageEligibility,
              ageBand: r.ageBand,
              ageAssuranceStatus: r.ageAssuranceStatus,
              ageAssuranceConfidence:
                r.ageAssuranceConfidence === null ? null : Number(r.ageAssuranceConfidence),
              verifiedAssuranceRecordId: r.verifiedAssuranceRecordId,
              manualAgeLock: r.manualAgeLock,
              ageRestrictions: r.ageRestrictions,
            },
            now,
          ),
      )
      .map((r, idx) => {
        const rankInfo = rankMap.get(r.currentRankKey);
        return {
          rankPosition: idx + 1,
          medal: idx === 0 ? "gold" : idx === 1 ? "silver" : idx === 2 ? "bronze" : null,
          userId: r.userId,
          username: r.username,
          displayName: r.displayName || r.username,
          avatarUrl: r.avatarMediaId ? `/v1/media/${r.avatarMediaId}?variant=thumb` : null,
          scoreXp: r.scoreXp,
          currentLevel: r.currentLevel,
          totalXp: r.totalXp,
          achievementsEarnedCount: r.achievementsEarnedCount,
          rankKey: r.currentRankKey,
          rankName: rankInfo?.name ?? "Guestbook Signer",
          rankArtworkUrl: rankInfo?.badgeArtworkSlug
            ? `/v1/progression/artwork/${rankInfo.badgeArtworkSlug}`
            : null,
        };
      });

    const viewerEntry = viewerUserId
      ? (liveSafe.find((e) => e.userId === viewerUserId) ?? null)
      : null;

    const topThree = liveSafe.slice(0, 3);

    const qLower = query.q?.trim().toLowerCase() ?? "";
    const filtered = qLower
      ? liveSafe.filter(
          (e) =>
            e.username.toLowerCase().includes(qLower) ||
            e.displayName.toLowerCase().includes(qLower),
        )
      : liveSafe;

    const limit = Math.min(Math.max(query.limit ?? 25, 1), 100);
    const page = Math.max(query.page ?? 1, 1);
    const offset = (page - 1) * limit;
    const paged = filtered.slice(offset, offset + limit);

    return {
      leaderboard: {
        boardKey: def.boardKey,
        name: def.name,
        description: def.description,
        windowType: def.windowType,
        categoryFilter: def.categoryFilter,
      },
      snapshot: {
        id: activeSnapshot.id,
        periodKey: activeSnapshot.periodKey,
        isCurrent: activeSnapshot.isCurrent,
        generatedAt: activeSnapshot.generatedAt.toISOString(),
      },
      snapshots: snapshotsList.map((s) => ({
        id: s.id,
        periodKey: s.periodKey,
        isCurrent: s.isCurrent,
        totalEntries: s.totalEligibleCount,
        generatedAt: s.generatedAt.toISOString(),
      })),
      topThree,
      entries: paged,
      total: filtered.length,
      page,
      limit,
      viewerEntry,
    };
  }
}
