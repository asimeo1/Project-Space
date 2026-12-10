import { HttpStatus } from "@nestjs/common";
import {
  assetVersions,
  communityLayoutRevisions,
  communityLayouts,
  profileLayoutAssets,
  securityRevocations,
} from "@retro-social/db";
import { eq, recordAuditLog, sql, withTransaction, type DbHandle } from "@retro-social/db/client";
import { AuthApiError } from "../auth/auth.errors.js";
import type { ValidatedSessionContext } from "../auth/session.service.js";
import { reverseProgressionXpForSourceInTx } from "../progression/progression-hooks.js";

export interface RevocationOutcome {
  revocationId: string;
  scope: string;
  targetId: string;
  targetSlug: string | null;
  affectedProfilesCount: number;
  revokedBundlesCount: number;
}

/**
 * Phase 5 Atomic Security Revocation & Fallback Propagation Service (§37 / §52):
 * Immediately revokes an asset, community layout, or outdated policy version across:
 * 1. The target catalogue record (marked revoked/removed with reason + timestamp)
 * 2. Active `app.sandbox_render_bundles` (stamped `revoked_at` so renderer immediately fails closed 410)
 * 3. All affected derived `app.profile_layouts` (graceful Standard Profile fallback: `has_custom_layout = false`,
 *    `fallback_enforced_reason = 'security_revocation'`, preserving user identity/data)
 * 4. Immutable `app.security_revocations` + `app.audit_logs` records.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuid(id: string, code: string): void {
  if (!UUID_RE.test(id)) {
    throw new AuthApiError({
      statusCode: HttpStatus.BAD_REQUEST,
      code,
      message: "Malformed resource identifier.",
    });
  }
}

export class SecurityRevocationService {
  constructor(private readonly dbHandle: DbHandle) {}

  async revokeAsset(
    actorSession: ValidatedSessionContext,
    assetId: string,
    reason: string,
    requestId?: string,
    now: Date = new Date(),
  ): Promise<RevocationOutcome> {
    assertUuid(assetId, "INVALID_ASSET_ID");
    const cleanReason = reason.trim();
    if (cleanReason.length < 5) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "REVOCATION_REASON_REQUIRED",
        message: "A documented reason (at least 5 characters) is required for security revocation.",
      });
    }

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [asset] = await tx
        .select()
        .from(profileLayoutAssets)
        .where(eq(profileLayoutAssets.id, assetId))
        .limit(1);

      if (!asset) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "ASSET_NOT_FOUND",
          message: "Creative asset not found.",
        });
      }

      // 1. Mark asset & its versions revoked immediately
      await tx
        .update(profileLayoutAssets)
        .set({
          availabilityStatus: "revoked",
          moderationStatus: "quarantined",
          revocationReason: cleanReason,
          revokedAt: now,
          updatedAt: now,
        })
        .where(eq(profileLayoutAssets.id, assetId));

      await tx
        .update(assetVersions)
        .set({ revokedAt: now, revocationReason: cleanReason })
        .where(eq(assetVersions.assetId, assetId));

      // 2a. Quarantine community layout revisions & community layouts referencing this revoked asset (P5-CLS-03)
      await tx.execute(sql`
        UPDATE app.community_layout_revisions
        SET status = 'quarantined',
            reviewer_user_id = ${actorSession.userId}::uuid,
            reviewer_notes = ${`Asset revoked (${asset.slug}): ${cleanReason}`},
            reviewed_at = ${now.toISOString()}::timestamptz,
            updated_at = ${now.toISOString()}::timestamptz
        WHERE required_asset_slugs @> ${JSON.stringify([asset.slug])}::jsonb
          AND status <> 'removed'
      `);
      await tx.execute(sql`
        UPDATE app.community_layouts
        SET status = 'quarantined',
            is_featured = false,
            featured_at = NULL,
            featured_by_user_id = NULL,
            revocation_reason = ${`Dependent asset revoked (${asset.slug}): ${cleanReason}`},
            updated_at = ${now.toISOString()}::timestamptz
        WHERE id IN (
          SELECT layout_id FROM app.community_layout_revisions
          WHERE required_asset_slugs @> ${JSON.stringify([asset.slug])}::jsonb
        )
          AND status <> 'removed'
      `);

      // 2b. Quarantine derived profile layout revisions referencing this asset (blocks restoreRevision bypass)
      await tx.execute(sql`
        UPDATE app.profile_layout_revisions
        SET status = 'quarantined',
            updated_at = ${now.toISOString()}::timestamptz
        WHERE asset_refs_json @> ${JSON.stringify([asset.slug])}::jsonb
          AND status NOT IN ('rejected', 'quarantined')
      `);

      // 2c. Revoke all active sandbox render bundles referencing this asset or affected community layouts
      const assetRefTag = `asset:${asset.slug}`;
      const revokedBundlesRes = await tx.execute(sql`
        UPDATE app.sandbox_render_bundles
        SET revoked_at = ${now.toISOString()}::timestamptz
        WHERE revoked_at IS NULL
          AND (
            asset_refs_json @> ${JSON.stringify([assetRefTag])}::jsonb
            OR asset_refs_json @> ${JSON.stringify([asset.slug])}::jsonb
            OR community_layout_id IN (
              SELECT layout_id FROM app.community_layout_revisions
              WHERE required_asset_slugs @> ${JSON.stringify([asset.slug])}::jsonb
            )
            OR revision_id IN (
              SELECT id FROM app.profile_layout_revisions
              WHERE asset_refs_json @> ${JSON.stringify([asset.slug])}::jsonb
            )
            OR (
              source_kind = 'draft_preview'
              AND target_user_id IN (
                SELECT user_id FROM app.profile_layout_drafts
                WHERE canonical_document_json::text LIKE ${`%${asset.slug}%`}
              )
            )
          )
      `);
      const revokedBundlesCount = Number(revokedBundlesRes.rowCount ?? 0);

      // 2d. Scrub revoked asset slug references from active drafts so they cannot be previewed or republished
      await tx.execute(sql`
        UPDATE app.profile_layout_drafts
        SET canonical_document_json = replace(canonical_document_json::text, ${JSON.stringify(asset.slug)}, 'null')::jsonb,
            updated_at = ${now.toISOString()}::timestamptz
        WHERE canonical_document_json::text LIKE ${`%${JSON.stringify(asset.slug)}%`}
      `);

      // 3. Enforce graceful Standard Profile fallback for all live published profile layouts referencing this asset
      const fallbackRes = await tx.execute(sql`
        UPDATE app.profile_layouts pl
        SET has_custom_layout = false,
            fallback_enforced_reason = 'security_revocation',
            updated_at = ${now.toISOString()}::timestamptz
        FROM app.profile_layout_revisions rev
        WHERE pl.published_revision_id = rev.id
          AND pl.has_custom_layout = true
          AND rev.asset_refs_json @> ${JSON.stringify([asset.slug])}::jsonb
      `);
      const affectedProfilesCount = Number(fallbackRes.rowCount ?? 0);

      // 4. Record immutable security revocation & audit log
      const [revRow] = await tx
        .insert(securityRevocations)
        .values({
          scope: "asset",
          targetId: assetId,
          targetSlug: asset.slug,
          reason: cleanReason,
          actorUserId: actorSession.userId,
          affectedProfilesCount,
          revokedBundlesCount,
          processedAt: now,
          createdAt: now,
        })
        .returning({ id: securityRevocations.id });

      await recordAuditLog(tx, {
        actorUserId: actorSession.userId,
        category: "admin.asset.revoked",
        outcome: "success",
        requestId,
        sourceContext: "api:admin:security_revocation",
        meta: {
          assetId,
          assetSlug: asset.slug,
          reason: cleanReason,
          affectedProfilesCount,
          revokedBundlesCount,
          revocationId: revRow!.id,
        },
      });

      return {
        revocationId: revRow!.id,
        scope: "asset",
        targetId: assetId,
        targetSlug: asset.slug,
        affectedProfilesCount,
        revokedBundlesCount,
      };
    });
  }

  async revokeCommunityLayout(
    actorSession: ValidatedSessionContext,
    layoutId: string,
    reason: string,
    requestId?: string,
    now: Date = new Date(),
    targetStatus: "removed" | "quarantined" = "removed",
  ): Promise<RevocationOutcome> {
    assertUuid(layoutId, "INVALID_LAYOUT_ID");
    const cleanReason = reason.trim();
    if (cleanReason.length < 5) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "REVOCATION_REASON_REQUIRED",
        message: "A documented reason (at least 5 characters) is required for security revocation.",
      });
    }

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [layout] = await tx
        .select()
        .from(communityLayouts)
        .where(eq(communityLayouts.id, layoutId))
        .limit(1);

      if (!layout) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "COMMUNITY_LAYOUT_NOT_FOUND",
          message: "Community layout not found.",
        });
      }

      // 1. Mark layout & its revisions removed/quarantined immediately
      await tx
        .update(communityLayouts)
        .set({
          status: targetStatus,
          isFeatured: false,
          featuredAt: null,
          featuredByUserId: null,
          revocationReason: cleanReason,
          revokedAt: now,
          updatedAt: now,
        })
        .where(eq(communityLayouts.id, layoutId));

      await tx
        .update(communityLayoutRevisions)
        .set({
          status: targetStatus,
          reviewerUserId: actorSession.userId,
          reviewerNotes: cleanReason,
          reviewedAt: now,
          updatedAt: now,
        })
        .where(eq(communityLayoutRevisions.layoutId, layoutId));

      await reverseProgressionXpForSourceInTx(tx, {
        sourceEntityType: "community_layout",
        sourceEntityId: layoutId,
        reasonCode: "SECURITY_REVOCATION",
        reasonText: `XP reversed because community layout was revoked: ${cleanReason}`,
        now,
      });

      // 2. Immediately revoke all sandbox preview bundles for this layout, derived profile revisions, AND derived drafts (P5-CLS-02)
      const revokedBundlesRes = await tx.execute(sql`
        UPDATE app.sandbox_render_bundles b
        SET revoked_at = ${now.toISOString()}::timestamptz
        WHERE b.revoked_at IS NULL
          AND (
            b.community_layout_id = ${layoutId}::uuid
            OR b.revision_id IN (
              SELECT id FROM app.profile_layout_revisions
              WHERE derived_from_layout_id = ${layoutId}::uuid
            )
            OR (
              b.source_kind = 'draft_preview'
              AND b.target_user_id IN (
                SELECT user_id FROM app.profile_layout_drafts
                WHERE derived_from_layout_id = ${layoutId}::uuid
              )
            )
          )
      `);
      const revokedBundlesCount = Number(revokedBundlesRes.rowCount ?? 0);

      // 2b. Quarantine derived profile layout revisions so users cannot bypass revocation via restoreRevision()
      await tx.execute(sql`
        UPDATE app.profile_layout_revisions
        SET status = 'quarantined',
            updated_at = ${now.toISOString()}::timestamptz
        WHERE derived_from_layout_id = ${layoutId}::uuid
          AND status NOT IN ('rejected', 'quarantined')
      `);

      // 2c. Reset derived drafts back to clean provenance-free state so revoked template code cannot be re-published
      await tx.execute(sql`
        UPDATE app.profile_layout_drafts
        SET derived_from_layout_id = NULL,
            derived_from_layout_revision_id = NULL,
            html_source = '',
            css_source = '',
            updated_at = ${now.toISOString()}::timestamptz
        WHERE derived_from_layout_id = ${layoutId}::uuid
      `);

      // 3. Enforce graceful Standard Profile fallback on every live profile currently running a derived revision
      const fallbackRes = await tx.execute(sql`
        UPDATE app.profile_layouts pl
        SET has_custom_layout = false,
            fallback_enforced_reason = 'security_revocation',
            updated_at = ${now.toISOString()}::timestamptz
        FROM app.profile_layout_revisions rev
        WHERE pl.published_revision_id = rev.id
          AND pl.has_custom_layout = true
          AND rev.derived_from_layout_id = ${layoutId}::uuid
      `);
      const affectedProfilesCount = Number(fallbackRes.rowCount ?? 0);

      // 4. Record immutable security revocation & audit log
      const [revRow] = await tx
        .insert(securityRevocations)
        .values({
          scope: "community_layout",
          targetId: layoutId,
          targetSlug: layout.slug,
          reason: cleanReason,
          actorUserId: actorSession.userId,
          affectedProfilesCount,
          revokedBundlesCount,
          processedAt: now,
          createdAt: now,
        })
        .returning({ id: securityRevocations.id });

      await recordAuditLog(tx, {
        actorUserId: actorSession.userId,
        category: "admin.community_layout.revoked",
        outcome: "success",
        requestId,
        sourceContext: "api:admin:security_revocation",
        meta: {
          layoutId,
          layoutSlug: layout.slug,
          reason: cleanReason,
          affectedProfilesCount,
          revokedBundlesCount,
          revocationId: revRow!.id,
        },
      });

      return {
        revocationId: revRow!.id,
        scope: "community_layout",
        targetId: layoutId,
        targetSlug: layout.slug,
        affectedProfilesCount,
        revokedBundlesCount,
      };
    });
  }

  async countAffectedProfilesForLayout(layoutId: string): Promise<number> {
    const res = await this.dbHandle.pool.query<{ cnt: number }>(
      `SELECT COUNT(DISTINCT pl.user_id)::int AS cnt
       FROM app.profile_layouts pl
       INNER JOIN app.profile_layout_revisions rev ON rev.id = pl.published_revision_id
       WHERE pl.has_custom_layout = true
         AND rev.derived_from_layout_id = $1::uuid`,
      [layoutId],
    );
    return res.rows[0]?.cnt ?? 0;
  }

  async countAffectedProfilesForAsset(assetSlug: string): Promise<number> {
    const res = await this.dbHandle.pool.query<{ cnt: number }>(
      `SELECT COUNT(DISTINCT pl.user_id)::int AS cnt
       FROM app.profile_layouts pl
       INNER JOIN app.profile_layout_revisions rev ON rev.id = pl.published_revision_id
       WHERE pl.has_custom_layout = true
         AND rev.asset_refs_json @> $1::jsonb`,
      [JSON.stringify([assetSlug])],
    );
    return res.rows[0]?.cnt ?? 0;
  }
}
