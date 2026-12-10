import { HttpStatus } from "@nestjs/common";
import {
  achievementArtworkAssets,
  achievementDefinitions,
  collectProgressionAchievementMetrics,
  evaluateAchievementDefinitionCriteria,
  getRenderedProgressionArtworkBySlug,
  privacySettings,
  userAchievementProgress,
  userAchievements,
  userBlocks,
  userFeaturedAchievements,
  users,
} from "@retro-social/db";
import {
  and,
  asc,
  eq,
  inArray,
  isNull,
  or,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import {
  computeObservedCompletionRatePercent,
  MAX_FEATURED_ACHIEVEMENTS,
} from "@retro-social/shared";
import { AuthApiError } from "../auth/auth.errors.js";
import { ProgressionLedgerService } from "./progression-ledger.service.js";

export type AchievementDirectoryTab =
  "all" | "mine" | "recent" | "in_progress" | "locked" | "hidden";

export interface AchievementListQuery {
  tab?: AchievementDirectoryTab;
  category?: string;
  rarity?: string;
  q?: string;
  limit?: number;
  offset?: number;
}

export interface PublicProfileProgressionView {
  visible: boolean;
  totalXp: number;
  currentLevel: number;
  levelFloorXp: number;
  nextLevelXp: number;
  remainingXp: number;
  progressPercent: number;
  achievementsEarnedCount: number;
  rank: {
    rankKey: string;
    name: string;
    unlockSummary: string;
    colorHex: string;
    artworkUrl: string | null;
    featuredBadgeSlots: number;
  } | null;
  featuredAchievements: Array<{
    id: string;
    slug: string;
    name: string;
    description: string;
    rarityTier: string;
    category: string;
    position: number;
    artworkUrl: string | null;
    earnedAt: string;
  }>;
}

export class AchievementsService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly ledgerService: ProgressionLedgerService,
  ) {}

  async getArtworkBinary(slug: string): Promise<{
    buffer: Buffer;
    mimeType: string;
    sha256: string;
    width: number;
    height: number;
  }> {
    await this.ledgerService.ensureSeeded();
    const [asset] = await this.dbHandle.db
      .select()
      .from(achievementArtworkAssets)
      .where(
        and(
          eq(achievementArtworkAssets.slug, slug),
          eq(achievementArtworkAssets.availabilityStatus, "active"),
        ),
      )
      .limit(1);

    if (!asset) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "PROGRESSION_ARTWORK_NOT_FOUND",
        message: "Badge artwork not found.",
      });
    }

    const rendered = getRenderedProgressionArtworkBySlug(asset.slug);
    if (!rendered) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "PROGRESSION_ARTWORK_BINARY_UNAVAILABLE",
        message: "Badge artwork binary is unavailable.",
      });
    }

    if (asset.sha256Hash && rendered.sha256 !== asset.sha256Hash) {
      throw new AuthApiError({
        statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
        code: "PROGRESSION_ARTWORK_CHECKSUM_MISMATCH",
        message: "Badge artwork checksum verification failed.",
      });
    }

    return {
      buffer: rendered.png,
      mimeType: "image/png",
      sha256: rendered.sha256,
      width: rendered.width,
      height: rendered.height,
    };
  }

  /**
   * Computes authoritative user metrics from public/community tables via the canonical
   * shared collector used identically by API and Worker.
   * NEVER reads private messages (`app.messages`, `app.message_bodies`, `app.conversations`)
   * or moderation reports!
   */
  async collectUserMetrics(
    userId: string,
    now: Date = new Date(),
  ): Promise<Record<string, number>> {
    return collectProgressionAchievementMetrics(this.dbHandle.pool, userId, now);
  }

  async evaluateUserAchievements(
    userId: string,
    now: Date = new Date(),
  ): Promise<{ unlockedSlugs: string[] }> {
    await this.ledgerService.ensureSeeded();

    const [u] = await this.dbHandle.db
      .select({ accountStatus: users.accountStatus })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!u || (u.accountStatus !== "active" && u.accountStatus !== "restricted")) {
      return { unlockedSlugs: [] };
    }

    const metrics = await this.collectUserMetrics(userId, now);
    const defs = await this.dbHandle.db
      .select()
      .from(achievementDefinitions)
      .where(eq(achievementDefinitions.status, "active"));

    const existingUnlocked = await this.dbHandle.db
      .select({ achievementId: userAchievements.achievementId })
      .from(userAchievements)
      .where(
        and(
          eq(userAchievements.userId, userId),
          eq(userAchievements.status, "earned"),
          isNull(userAchievements.revokedAt),
        ),
      );
    const existingSet = new Set(existingUnlocked.map((r) => r.achievementId));

    const unlockedSlugs: string[] = [];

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

      if (evaluation.qualified && !existingSet.has(def.id)) {
        const newlyUnlocked = await withTransaction(this.dbHandle.db, async (tx) => {
          const inserted = await tx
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

          if (!inserted[0]) return false;

          if (def.xpBonus > 0) {
            await this.ledgerService.appendDirectLedgerEntryInTx(tx, {
              userId,
              entryType: "award",
              sourceEventType: "achievement.unlocked_bonus",
              sourceEntityType: "achievement",
              sourceEntityId: def.id,
              xpDelta: def.xpBonus,
              idempotencyKey: `ach:${userId}:${def.slug}`,
              reasonCode: "achievement_unlocked_bonus",
              reasonText: `Achievement unlocked: ${def.name}`,
              metadata: { achievementSlug: def.slug, rarityTier: def.rarityTier },
              now,
              emitNotifications: true,
            });
          } else {
            await this.ledgerService.recomputeProjectionFromLedgerInTx(tx, userId, now, {
              emitNotifications: false,
            });
          }

          await this.ledgerService.emitDeduplicatedNotificationInTx(tx, {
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

        if (newlyUnlocked) {
          existingSet.add(def.id);
          unlockedSlugs.push(def.slug);
          metrics.achievements_earned_count = (metrics.achievements_earned_count ?? 0) + 1;
        }
      }
    }

    return { unlockedSlugs };
  }

  async listAchievements(viewerUserId: string | null, query: AchievementListQuery = {}) {
    await this.ledgerService.ensureSeeded();
    const tab: AchievementDirectoryTab = query.tab ?? "all";
    const limit = Math.min(Math.max(query.limit ?? 60, 1), 150);
    const offset = Math.max(query.offset ?? 0, 0);

    const defs = await this.dbHandle.db
      .select()
      .from(achievementDefinitions)
      .where(inArray(achievementDefinitions.status, ["active", "retired"]))
      .orderBy(asc(achievementDefinitions.sortOrder), asc(achievementDefinitions.slug));

    const unlockedMap = new Map<string, { earnedAt: Date }>();
    const progressMap = new Map<string, { currentValue: number; targetValue: number }>();

    if (viewerUserId) {
      const [uaRows, progRows] = await Promise.all([
        this.dbHandle.db
          .select({
            achievementId: userAchievements.achievementId,
            earnedAt: userAchievements.earnedAt,
          })
          .from(userAchievements)
          .where(
            and(
              eq(userAchievements.userId, viewerUserId),
              eq(userAchievements.status, "earned"),
              isNull(userAchievements.revokedAt),
            ),
          ),
        this.dbHandle.db
          .select({
            achievementId: userAchievementProgress.achievementId,
            currentValue: userAchievementProgress.currentValue,
            targetValue: userAchievementProgress.targetValue,
          })
          .from(userAchievementProgress)
          .where(eq(userAchievementProgress.userId, viewerUserId)),
      ]);
      for (const r of uaRows) unlockedMap.set(r.achievementId, { earnedAt: r.earnedAt });
      for (const p of progRows) {
        progressMap.set(p.achievementId, {
          currentValue: p.currentValue,
          targetValue: p.targetValue,
        });
      }
    }

    const qLower = query.q?.trim().toLowerCase() ?? "";

    let items = defs.map((d) => {
      const unlock = unlockedMap.get(d.id) ?? null;
      const isUnlocked = unlock !== null;
      const isMasked = d.isHidden && !isUnlocked;
      const prog = progressMap.get(d.id) ?? null;
      const criteria = (d.criteriaJson ?? {}) as Record<string, unknown>;
      const targetValue =
        prog?.targetValue ?? (typeof criteria.target === "number" ? criteria.target : 1);
      const currentValue = isUnlocked ? targetValue : (prog?.currentValue ?? 0);

      const observedRate = computeObservedCompletionRatePercent(
        d.observedUnlockCount,
        d.observedActivePopulation,
      );

      return {
        id: d.id,
        slug: d.slug,
        name: isMasked ? "Hidden Achievement" : d.name,
        description: isMasked
          ? "Keep exploring and contributing to uncover this secret badge."
          : d.description,
        category: d.category,
        rarityTier: d.rarityTier,
        achievementType: d.achievementType,
        stageGroup: d.stageGroup,
        stageOrder: d.stageOrder,
        xpBonus: isMasked ? null : d.xpBonus,
        isHidden: d.isHidden,
        isMasked,
        isRetired: d.status === "retired",
        artworkSlug: isMasked ? null : d.artworkSlug,
        artworkUrl: isMasked ? null : `/v1/progression/artwork/${d.artworkSlug}`,
        unlocked: isUnlocked,
        earnedAt: unlock?.earnedAt.toISOString() ?? null,
        progress: isMasked
          ? null
          : {
              currentValue,
              targetValue,
              percent:
                targetValue > 0 ? Math.min(100, Math.round((currentValue / targetValue) * 100)) : 0,
            },
        observedCompletionRatePercent: observedRate,
        observedActivePopulation: d.observedActivePopulation,
      };
    });

    if (query.category) items = items.filter((i) => i.category === query.category);
    if (query.rarity) items = items.filter((i) => i.rarityTier === query.rarity);
    if (qLower) {
      items = items.filter(
        (i) =>
          i.name.toLowerCase().includes(qLower) ||
          i.description.toLowerCase().includes(qLower) ||
          i.slug.toLowerCase().includes(qLower),
      );
    }

    if (tab === "mine") {
      items = items.filter((i) => i.unlocked);
    } else if (tab === "recent") {
      items = items
        .filter((i) => i.unlocked && i.earnedAt)
        .sort((a, b) => (b.earnedAt ?? "").localeCompare(a.earnedAt ?? ""));
    } else if (tab === "in_progress") {
      items = items.filter(
        (i) => !i.unlocked && !i.isMasked && (i.progress?.currentValue ?? 0) > 0,
      );
    } else if (tab === "locked") {
      items = items.filter((i) => !i.unlocked);
    } else if (tab === "hidden") {
      items = items.filter((i) => i.isHidden);
    }

    const total = items.length;
    const paged = items.slice(offset, offset + limit);

    return {
      items: paged,
      total,
      unlockedCount: unlockedMap.size,
      totalCatalogCount: defs.length,
      limit,
      offset,
    };
  }

  async getAchievementDetail(slug: string, viewerUserId: string | null) {
    await this.ledgerService.ensureSeeded();
    const [def] = await this.dbHandle.db
      .select()
      .from(achievementDefinitions)
      .where(eq(achievementDefinitions.slug, slug))
      .limit(1);

    if (!def || def.status === "disabled") {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "ACHIEVEMENT_NOT_FOUND",
        message: "Achievement not found.",
      });
    }

    let unlock: { earnedAt: Date } | null = null;
    let progress: { currentValue: number; targetValue: number } | null = null;

    if (viewerUserId) {
      const [[ua], [prog]] = await Promise.all([
        this.dbHandle.db
          .select({ earnedAt: userAchievements.earnedAt })
          .from(userAchievements)
          .where(
            and(
              eq(userAchievements.userId, viewerUserId),
              eq(userAchievements.achievementId, def.id),
              eq(userAchievements.status, "earned"),
              isNull(userAchievements.revokedAt),
            ),
          )
          .limit(1),
        this.dbHandle.db
          .select({
            currentValue: userAchievementProgress.currentValue,
            targetValue: userAchievementProgress.targetValue,
          })
          .from(userAchievementProgress)
          .where(
            and(
              eq(userAchievementProgress.userId, viewerUserId),
              eq(userAchievementProgress.achievementId, def.id),
            ),
          )
          .limit(1),
      ]);
      unlock = ua ?? null;
      progress = prog ?? null;
    }

    const isUnlocked = unlock !== null;
    const isMasked = def.isHidden && !isUnlocked;

    const seriesRows = def.stageGroup
      ? await this.dbHandle.db
          .select({
            slug: achievementDefinitions.slug,
            name: achievementDefinitions.name,
            stageOrder: achievementDefinitions.stageOrder,
            rarityTier: achievementDefinitions.rarityTier,
          })
          .from(achievementDefinitions)
          .where(eq(achievementDefinitions.stageGroup, def.stageGroup))
          .orderBy(asc(achievementDefinitions.stageOrder))
      : [];

    const criteria = (def.criteriaJson ?? {}) as Record<string, unknown>;
    const targetValue =
      progress?.targetValue ?? (typeof criteria.target === "number" ? criteria.target : 1);
    const currentValue = isUnlocked ? targetValue : (progress?.currentValue ?? 0);

    return {
      id: def.id,
      slug: def.slug,
      name: isMasked ? "Hidden Achievement" : def.name,
      description: isMasked
        ? "Keep exploring and contributing to uncover this secret badge."
        : def.description,
      category: def.category,
      rarityTier: def.rarityTier,
      achievementType: def.achievementType,
      stageGroup: def.stageGroup,
      stageOrder: def.stageOrder,
      series: isMasked ? [] : seriesRows,
      xpBonus: isMasked ? null : def.xpBonus,
      rewardCosmeticSlug: isMasked ? null : def.rewardCosmeticSlug,
      isHidden: def.isHidden,
      isMasked,
      isRetired: def.status === "retired",
      artworkSlug: isMasked ? null : def.artworkSlug,
      artworkUrl: isMasked ? null : `/v1/progression/artwork/${def.artworkSlug}`,
      unlocked: isUnlocked,
      earnedAt: unlock?.earnedAt.toISOString() ?? null,
      progress: isMasked
        ? null
        : {
            currentValue,
            targetValue,
            percent:
              targetValue > 0 ? Math.min(100, Math.round((currentValue / targetValue) * 100)) : 0,
          },
      observedCompletionRatePercent: computeObservedCompletionRatePercent(
        def.observedUnlockCount,
        def.observedActivePopulation,
      ),
      observedActivePopulation: def.observedActivePopulation,
    };
  }

  async setFeaturedAchievements(
    userId: string,
    achievementIds: readonly string[],
    now: Date = new Date(),
  ) {
    await this.ledgerService.ensureSeeded();
    const deduped = Array.from(new Set(achievementIds));

    const summary = await this.ledgerService.getMyProgressionSummary(userId);
    const maxSlots = Math.min(MAX_FEATURED_ACHIEVEMENTS, summary.rank?.featuredBadgeSlots ?? 2);

    if (deduped.length > maxSlots) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "FEATURED_ACHIEVEMENT_SLOTS_EXCEEDED",
        message: `Your current rank allows up to ${maxSlots} featured achievements.`,
      });
    }

    if (deduped.length > 0) {
      const owned = await this.dbHandle.db
        .select({ achievementId: userAchievements.achievementId })
        .from(userAchievements)
        .where(
          and(
            eq(userAchievements.userId, userId),
            inArray(userAchievements.achievementId, deduped),
            eq(userAchievements.status, "earned"),
            isNull(userAchievements.revokedAt),
          ),
        );
      if (owned.length !== deduped.length) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "ACHIEVEMENT_NOT_UNLOCKED",
          message: "You can only showcase achievements you have genuinely unlocked.",
        });
      }
    }

    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx.delete(userFeaturedAchievements).where(eq(userFeaturedAchievements.userId, userId));

      for (let i = 0; i < deduped.length; i += 1) {
        await tx.insert(userFeaturedAchievements).values({
          userId,
          position: i + 1,
          achievementId: deduped[i]!,
          updatedAt: now,
        });
      }
    });

    return this.getFeaturedAchievements(userId);
  }

  async getFeaturedAchievements(userId: string) {
    const rows = await this.dbHandle.db
      .select({
        id: achievementDefinitions.id,
        slug: achievementDefinitions.slug,
        name: achievementDefinitions.name,
        description: achievementDefinitions.description,
        rarityTier: achievementDefinitions.rarityTier,
        category: achievementDefinitions.category,
        artworkSlug: achievementDefinitions.artworkSlug,
        position: userFeaturedAchievements.position,
        earnedAt: userAchievements.earnedAt,
      })
      .from(userFeaturedAchievements)
      .innerJoin(
        achievementDefinitions,
        eq(achievementDefinitions.id, userFeaturedAchievements.achievementId),
      )
      .innerJoin(
        userAchievements,
        and(
          eq(userAchievements.userId, userFeaturedAchievements.userId),
          eq(userAchievements.achievementId, userFeaturedAchievements.achievementId),
          eq(userAchievements.status, "earned"),
          isNull(userAchievements.revokedAt),
        ),
      )
      .where(eq(userFeaturedAchievements.userId, userId))
      .orderBy(asc(userFeaturedAchievements.position));

    return rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      name: r.name,
      description: r.description,
      rarityTier: r.rarityTier,
      category: r.category,
      position: r.position,
      artworkUrl: `/v1/progression/artwork/${r.artworkSlug}`,
      earnedAt: r.earnedAt.toISOString(),
    }));
  }

  async getPublicProfileProgression(
    viewerUserId: string | null,
    targetUserId: string,
    isFriendWithViewer: boolean,
  ): Promise<PublicProfileProgressionView | null> {
    await this.ledgerService.ensureSeeded();
    const isSelf = viewerUserId === targetUserId;

    if (!isSelf && viewerUserId) {
      const [block] = await this.dbHandle.db
        .select({ blockerUserId: userBlocks.blockerUserId })
        .from(userBlocks)
        .where(
          or(
            and(
              eq(userBlocks.blockerUserId, viewerUserId),
              eq(userBlocks.blockedUserId, targetUserId),
            ),
            and(
              eq(userBlocks.blockerUserId, targetUserId),
              eq(userBlocks.blockedUserId, viewerUserId),
            ),
          ),
        )
        .limit(1);
      if (block) return null;
    }

    const [priv] = await this.dbHandle.db
      .select({
        progressionVisibility: privacySettings.progressionVisibility,
        showAchievementsOnProfile: privacySettings.showAchievementsOnProfile,
      })
      .from(privacySettings)
      .where(eq(privacySettings.userId, targetUserId))
      .limit(1);

    const vis = priv?.progressionVisibility ?? "public";
    if (!isSelf) {
      if (vis === "private") return null;
      if (vis === "members_only" && !viewerUserId) return null;
      if (vis === "friends_only" && !isFriendWithViewer) return null;
    }

    const summary = await this.ledgerService.getMyProgressionSummary(targetUserId);
    const showAchievements = isSelf || (priv?.showAchievementsOnProfile ?? true);
    const featured = showAchievements ? await this.getFeaturedAchievements(targetUserId) : [];

    return {
      visible: true,
      totalXp: summary.totalXp,
      currentLevel: summary.currentLevel,
      levelFloorXp: summary.levelFloorXp,
      nextLevelXp: summary.nextLevelXp,
      remainingXp: summary.remainingXp,
      progressPercent: summary.progressPercent,
      achievementsEarnedCount: summary.achievementsEarnedCount,
      rank: summary.rank
        ? {
            rankKey: summary.rank.rankKey,
            name: summary.rank.name,
            unlockSummary: summary.rank.unlockSummary,
            colorHex: summary.rank.colorHex,
            artworkUrl: summary.rank.artworkUrl,
            featuredBadgeSlots: summary.rank.featuredBadgeSlots,
          }
        : null,
      featuredAchievements: featured,
    };
  }

  async isUserEntitledToAchievementAsset(userId: string, assetSlug: string): Promise<boolean> {
    const res = await this.dbHandle.pool.query<{ ok: boolean }>(
      `SELECT EXISTS (
        SELECT 1
        FROM app.user_achievements ua
        INNER JOIN app.achievement_definitions ad ON ad.id = ua.achievement_id
        WHERE ua.user_id = $1::uuid
          AND ua.status = 'earned'
          AND ua.revoked_at IS NULL
          AND ad.reward_cosmetic_slug = $2
      ) AS ok`,
      [userId, assetSlug],
    );
    return Boolean(res.rows[0]?.ok);
  }

  async refreshObservedCompletionRates(now: Date = new Date()): Promise<{
    eligiblePopulation: number;
    updatedCount: number;
  }> {
    await this.ledgerService.ensureSeeded();
    const popRes = await this.dbHandle.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM app.users WHERE account_status = 'active'`,
    );
    const eligiblePopulation = Number(popRes.rows[0]?.n ?? 0);

    const updated = await this.dbHandle.pool.query(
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
       WHERE ad.status IN ('active', 'retired')`,
      [eligiblePopulation, now.toISOString()],
    );

    return {
      eligiblePopulation,
      updatedCount: updated.rowCount ?? 0,
    };
  }
}
