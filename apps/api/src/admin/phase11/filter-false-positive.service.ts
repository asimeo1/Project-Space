import {
  filterDetectionDailyStats,
  filterFalsePositiveReviews,
  moderationFilterDictionaries,
} from "@retro-social/db";
import {
  and,
  desc,
  eq,
  recordAuditLog,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import type { ValidatedSessionContext } from "../../auth/session.service.js";
import { RbacService, type RbacRequestContext } from "../../rbac/rbac.service.js";
import {
  badRequest,
  clampLimit,
  clampOffset,
  conflict,
  isoOrNull,
  notFound,
} from "./phase11-common.js";

/**
 * Filter false-positive review + detection statistics (Phase 11 filtering depth).
 * Does not invent final dictionaries or punishment policies (`FILTER-DICTS` remains Unset).
 */
export class FilterFalsePositiveService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly rbacService: RbacService,
  ) {}

  async listReviews(
    actor: ValidatedSessionContext,
    filters: { status?: string; limit?: number; offset?: number },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "filters.false_positive.review" },
      ctx,
      now,
    );
    const limit = clampLimit(filters.limit);
    const offset = clampOffset(filters.offset);
    const conditions = [];
    if (filters.status) conditions.push(eq(filterFalsePositiveReviews.status, filters.status));

    const rows = await this.dbHandle.db
      .select()
      .from(filterFalsePositiveReviews)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(filterFalsePositiveReviews.createdAt))
      .limit(limit)
      .offset(offset);

    return {
      items: rows.map((r) => ({
        id: r.id,
        dictionaryId: r.dictionaryId,
        ruleKey: r.ruleKey,
        sampleTextRedacted: r.sampleTextRedacted,
        status: r.status,
        resolutionNotes: r.resolutionNotes,
        createdAt: r.createdAt.toISOString(),
        resolvedAt: isoOrNull(r.resolvedAt),
      })),
      limit,
      offset,
    };
  }

  async createReview(
    actor: ValidatedSessionContext,
    input: { dictionaryId: string; ruleKey: string; sampleTextRedacted: string },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "filters.false_positive.review", requireStepUp: true },
      ctx,
      now,
    );
    const sample = input.sampleTextRedacted.trim().slice(0, 2000);
    if (sample.length < 1) {
      throw badRequest("INVALID_SAMPLE", "Redacted sample text is required.");
    }
    const ruleKey = input.ruleKey.trim().slice(0, 80);
    if (ruleKey.length < 2) {
      throw badRequest("INVALID_RULE_KEY", "A valid rule key is required.");
    }

    const [dict] = await this.dbHandle.db
      .select({ id: moderationFilterDictionaries.id })
      .from(moderationFilterDictionaries)
      .where(eq(moderationFilterDictionaries.id, input.dictionaryId))
      .limit(1);
    if (!dict) {
      throw notFound("DICTIONARY_NOT_FOUND", "Filter dictionary not found.");
    }

    const [row] = await this.dbHandle.db
      .insert(filterFalsePositiveReviews)
      .values({
        dictionaryId: input.dictionaryId,
        ruleKey,
        sampleTextRedacted: sample,
        status: "open",
        createdByUserId: actor.userId,
      })
      .returning();

    await recordAuditLog(this.dbHandle.db, {
      category: "admin.filters.false_positive.created",
      outcome: "success",
      actorUserId: actor.userId,
      requestId: ctx.requestId,
      sourceContext: "admin.phase11.filters",
      meta: { reviewId: row!.id, dictionaryId: input.dictionaryId, ruleKey },
    });

    return { id: row!.id, status: row!.status };
  }

  async resolveReview(
    actor: ValidatedSessionContext,
    reviewId: string,
    input: {
      status: "confirmed_fp" | "confirmed_tp" | "dismissed";
      resolutionNotes: string;
    },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "filters.false_positive.review", requireStepUp: true },
      ctx,
      now,
    );
    const notes = input.resolutionNotes.trim();
    if (notes.length < 5) {
      throw badRequest("RESOLUTION_NOTES_REQUIRED", "Resolution notes are required.");
    }

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [existing] = await tx
        .select()
        .from(filterFalsePositiveReviews)
        .where(eq(filterFalsePositiveReviews.id, reviewId))
        .limit(1);
      if (!existing) {
        throw notFound("REVIEW_NOT_FOUND", "False-positive review not found.");
      }
      if (existing.status !== "open") {
        throw conflict("REVIEW_ALREADY_RESOLVED", "Review is already resolved.");
      }

      const [updated] = await tx
        .update(filterFalsePositiveReviews)
        .set({
          status: input.status,
          resolutionNotes: notes.slice(0, 2000),
          reviewerUserId: actor.userId,
          resolvedAt: now,
        })
        .where(eq(filterFalsePositiveReviews.id, reviewId))
        .returning();

      await recordAuditLog(tx, {
        category: "admin.filters.false_positive.resolved",
        outcome: "success",
        actorUserId: actor.userId,
        requestId: ctx.requestId,
        sourceContext: "admin.phase11.filters",
        meta: { reviewId, status: input.status },
      });

      return {
        id: updated!.id,
        status: updated!.status,
        resolvedAt: isoOrNull(updated!.resolvedAt),
      };
    });
  }

  async detectionStats(
    actor: ValidatedSessionContext,
    filters: { limit?: number },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "filters.false_positive.review" },
      ctx,
      now,
    );
    const limit = clampLimit(filters.limit, 50, 200);
    const rows = await this.dbHandle.db
      .select()
      .from(filterDetectionDailyStats)
      .orderBy(desc(filterDetectionDailyStats.statDate))
      .limit(limit);

    return {
      timezone: "UTC",
      definition: "Daily filter match/block aggregates; empty when no worker stats ingested.",
      items: rows.map((r) => ({
        statDate: String(r.statDate),
        dictionaryId: r.dictionaryId,
        ruleKey: r.ruleKey,
        matchCount: Number(r.matchCount),
        blockCount: Number(r.blockCount),
      })),
      status: rows.length === 0 ? ("insufficient_data" as const) : ("ok" as const),
    };
  }
}
