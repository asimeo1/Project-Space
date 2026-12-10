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

      // 2. Revoke all active sandbox render bundles referencing this asset slug
      const assetRefTag = `asset:${asset.slug}`;
      const revokedBundlesRes = await tx.execute(sql`
        UPDATE app.sandbox_render_bundles
        SET revoked_at = ${now.toISOString()}::timestamptz
        WHERE revoked_at IS NULL
          AND (
            asset_refs_json @> ${JSON.stringify([assetRefTag])}::jsonb
            OR asset_refs_json @> ${JSON.stringify([asset.slug])}::jsonb
          )
      `);
      const revokedBundlesCount = Number(revokedBundlesRes.rowCount ?? 0);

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

      // 1. Mark layout & its revisions removed immediately
      await tx
        .update(communityLayouts)
        .set({
          status: "removed",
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
          status: "removed",
          reviewerUserId: actorSession.userId,
          reviewerNotes: cleanReason,
          reviewedAt: now,
          updatedAt: now,
        })
        .where(eq(communityLayoutRevisions.layoutId, layoutId));

      // 2. Immediately revoke all sandbox preview bundles for this layout AND derived user profile bundles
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
          )
      `);
      const revokedBundlesCount = Number(revokedBundlesRes.rowCount ?? 0);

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
