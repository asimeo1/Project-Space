import { profileLayoutRevisions, profileLayouts } from "@retro-social/db";
import { eq, sql } from "@retro-social/db/client";
import { enqueueProgressionEventSafe } from "../progression/progression-hooks.js";
import type { ModerationLifecycleState } from "@retro-social/moderation";
import { CURRENT_SECURITY_POLICY_VERSION } from "@retro-social/shared";

// Drizzle transaction handle compatible with `withTransaction` callback parameter
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type TxHandle = any;

/**
 * Atomically applies a moderation outcome (`approved`, `rejected`, `quarantined`, `removed`)
 * to any linked `app.profile_layout_revisions` row and promotes/quarantines `app.profile_layouts`.
 *
 * Security invariants (Phase 4 + P4-REV-06):
 * - Monotonic `published_revision_number` lock (`FOR UPDATE`) prevents stale delayed approvals
 *   from overwriting a newer published layout revision.
 * - Before promoting on `approved`, re-verifies:
 *   1. `moderation_items.lifecycle_state = 'approved'`
 *   2. Revision's `security_policy_version === CURRENT_SECURITY_POLICY_VERSION`
 *   3. Author account is `active` with no active `profile_editing` enforcement restriction
 *   4. All referenced starter assets & custom media are still active and approved
 * - Immediately revokes any superseded or quarantined `app.sandbox_render_bundles` for the user.
 */
export async function applyStudioLayoutModerationOutcomeInTx(
  tx: TxHandle,
  params: {
    moderationItemId: string;
    targetState: ModerationLifecycleState;
    now: Date;
  },
): Promise<{ promoted: boolean; deactivated: boolean; skippedReason?: string }> {
  const revRes = await tx.execute(sql`
    SELECT id, user_id, revision_number, status, security_policy_version, canonical_document_json
    FROM app.profile_layout_revisions
    WHERE moderation_item_id = ${params.moderationItemId}::uuid
    ORDER BY revision_number DESC
    LIMIT 1
    FOR UPDATE
  `);
  const rev = revRes.rows[0] as
    | {
        id: string;
        user_id: string;
        revision_number: number;
        status: string;
        security_policy_version: string;
        canonical_document_json: Record<string, unknown>;
      }
    | undefined;

  if (!rev) {
    return { promoted: false, deactivated: false };
  }

  // Ensure pointer row exists and lock it FOR UPDATE for monotonic ordering
  await tx
    .insert(profileLayouts)
    .values({
      userId: rev.user_id,
      hasCustomLayout: false,
      publishedRevisionNumber: 0,
      latestRevisionNumber: rev.revision_number,
      createdAt: params.now,
      updatedAt: params.now,
    })
    .onConflictDoNothing();

  const layoutRes = await tx.execute(sql`
    SELECT user_id, published_revision_id, published_revision_number, has_custom_layout
    FROM app.profile_layouts
    WHERE user_id = ${rev.user_id}::uuid
    FOR UPDATE
  `);
  const currentLayout = layoutRes.rows[0] as
    | {
        user_id: string;
        published_revision_id: string | null;
        published_revision_number: number;
        has_custom_layout: boolean;
      }
    | undefined;

  const currentRevNum = Number(currentLayout?.published_revision_number ?? 0);

  if (params.targetState === "approved") {
    if (rev.status === "pending_moderation" && rev.revision_number > currentRevNum) {
      // P4-REV-06 check 1: security policy version must match current hardened policy
      if (rev.security_policy_version !== CURRENT_SECURITY_POLICY_VERSION) {
        return { promoted: false, deactivated: false, skippedReason: "stale_security_policy" };
      }

      // P4-REV-06 check 2: moderation_items.lifecycle_state must be 'approved'
      const modItemRes = await tx.execute(sql`
        SELECT lifecycle_state
        FROM app.moderation_items
        WHERE id = ${params.moderationItemId}::uuid
        LIMIT 1
      `);
      if (modItemRes.rows[0]?.lifecycle_state !== "approved") {
        return { promoted: false, deactivated: false, skippedReason: "moderation_not_approved" };
      }

      // P4-REV-06 check 3: author must be active & not restricted from profile_editing
      const authorRes = await tx.execute(sql`
        SELECT account_status
        FROM app.users
        WHERE id = ${rev.user_id}::uuid
        LIMIT 1
      `);
      if (authorRes.rows[0]?.account_status !== "active") {
        return { promoted: false, deactivated: false, skippedReason: "author_inactive" };
      }

      const enfRes = await tx.execute(sql`
        SELECT 1
        FROM app.account_enforcements
        WHERE user_id = ${rev.user_id}::uuid
          AND status = 'active'
          AND (ends_at IS NULL OR ends_at > ${params.now.toISOString()}::timestamptz)
          AND (
            enforcement_type IN ('suspend', 'terminate', 'temporary_suspension', 'permanent_termination')
            OR COALESCE(capability_restrictions->>'profile_editing', 'false') = 'true'
          )
        LIMIT 1
      `);
      if (enfRes.rows.length > 0) {
        return { promoted: false, deactivated: false, skippedReason: "author_restricted" };
      }

      // P4-REV-06 check 4: referenced assets & media must still be active and approved
      const refs = extractRefsFromDocumentJson(rev.canonical_document_json);
      if (refs.assetSlugs.length > 0) {
        const assetRes = await tx.execute(sql`
          SELECT slug
          FROM app.profile_layout_assets
          WHERE slug IN (${sql.join(
            refs.assetSlugs.map((s) => sql`${s}`),
            sql`, `,
          )})
            AND availability_status = 'active'
            AND moderation_status = 'approved'
        `);
        if (assetRes.rows.length !== refs.assetSlugs.length) {
          return { promoted: false, deactivated: false, skippedReason: "asset_revoked" };
        }
      }
      if (refs.mediaIds.length > 0) {
        const mediaRes = await tx.execute(sql`
          SELECT m.id
          FROM app.media_objects m
          INNER JOIN app.moderation_items mi ON mi.id = m.moderation_item_id
          WHERE m.id IN (${sql.join(
            refs.mediaIds.map((id) => sql`${id}::uuid`),
            sql`, `,
          )})
            AND m.owner_user_id = ${rev.user_id}::uuid
            AND m.upload_state = 'approved'
            AND mi.lifecycle_state = 'approved'
        `);
        if (mediaRes.rows.length !== refs.mediaIds.length) {
          return { promoted: false, deactivated: false, skippedReason: "media_revoked" };
        }
      }

      await tx
        .update(profileLayoutRevisions)
        .set({
          status: "approved_published",
          publishedAt: params.now,
          updatedAt: params.now,
        })
        .where(eq(profileLayoutRevisions.id, rev.id));

      await tx
        .update(profileLayouts)
        .set({
          publishedRevisionId: rev.id,
          publishedRevisionNumber: rev.revision_number,
          hasCustomLayout: true,
          fallbackEnforcedReason: null,
          updatedAt: params.now,
        })
        .where(eq(profileLayouts.userId, rev.user_id));

      // Revoke older published render bundles so visitors immediately receive the new revision
      await tx.execute(sql`
        UPDATE app.sandbox_render_bundles
        SET revoked_at = ${params.now.toISOString()}::timestamptz
        WHERE target_user_id = ${rev.user_id}::uuid
          AND source_kind = 'published'
          AND revoked_at IS NULL
      `);

      await enqueueProgressionEventSafe(tx, {
        userId: rev.user_id,
        eventType: "studio_first_publish",
        sourceEntityType: "profile_layout",
        sourceEntityId: rev.user_id,
        idempotencyKey: `studio_first_publish:${rev.user_id}`,
        occurredAt: params.now,
      });

      return { promoted: true, deactivated: false };
    }

    if (rev.status === "pending_moderation") {
      await tx
        .update(profileLayoutRevisions)
        .set({ status: "superseded", updatedAt: params.now })
        .where(eq(profileLayoutRevisions.id, rev.id));
    }
    return { promoted: false, deactivated: false };
  }

  if (
    params.targetState === "rejected" ||
    params.targetState === "quarantined" ||
    params.targetState === "removed"
  ) {
    const nextStatus = params.targetState === "rejected" ? "rejected" : "quarantined";

    await tx
      .update(profileLayoutRevisions)
      .set({ status: nextStatus, updatedAt: params.now })
      .where(eq(profileLayoutRevisions.id, rev.id));

    if (currentLayout?.published_revision_id === rev.id) {
      await tx
        .update(profileLayouts)
        .set({
          publishedRevisionId: null,
          hasCustomLayout: false,
          fallbackEnforcedReason: `moderation_${params.targetState}`,
          updatedAt: params.now,
        })
        .where(eq(profileLayouts.userId, rev.user_id));

      // P4-REV-03: Immediately revoke live render bundles for quarantined/removed layout
      await tx.execute(sql`
        UPDATE app.sandbox_render_bundles
        SET revoked_at = ${params.now.toISOString()}::timestamptz
        WHERE target_user_id = ${rev.user_id}::uuid
          AND revoked_at IS NULL
      `);
      return { promoted: false, deactivated: true };
    }
  }

  return { promoted: false, deactivated: false };
}

function extractRefsFromDocumentJson(doc: Record<string, unknown> | null | undefined): {
  assetSlugs: string[];
  mediaIds: string[];
} {
  const assetSlugs = new Set<string>();
  const mediaIds = new Set<string>();
  if (!doc || typeof doc !== "object") return { assetSlugs: [], mediaIds: [] };

  const theme = doc.theme as Record<string, unknown> | undefined;
  if (typeof theme?.pageBackgroundAssetSlug === "string" && theme.pageBackgroundAssetSlug) {
    assetSlugs.add(theme.pageBackgroundAssetSlug);
  }
  if (typeof theme?.paletteSlug === "string" && theme.paletteSlug) {
    assetSlugs.add(theme.paletteSlug);
  }
  if (typeof theme?.pageBackgroundMediaId === "string" && theme.pageBackgroundMediaId) {
    mediaIds.add(theme.pageBackgroundMediaId);
  }
  const collectBlocks = (blocksVal: unknown) => {
    const blocks = Array.isArray(blocksVal) ? blocksVal : [];
    for (const b of blocks) {
      if (!b || typeof b !== "object") continue;
      const obj = b as Record<string, unknown>;
      if (typeof obj.assetSlug === "string" && obj.assetSlug) assetSlugs.add(obj.assetSlug);
      if (typeof obj.mediaId === "string" && obj.mediaId) mediaIds.add(obj.mediaId);
    }
  };
  const sections = Array.isArray(doc.sections) ? doc.sections : [];
  for (const s of sections) {
    if (!s || typeof s !== "object") continue;
    const secObj = s as Record<string, unknown>;
    const style = secObj.style as Record<string, unknown> | undefined;
    if (typeof style?.backgroundAssetSlug === "string" && style.backgroundAssetSlug) {
      assetSlugs.add(style.backgroundAssetSlug);
    }
    if (typeof style?.backgroundMediaId === "string" && style.backgroundMediaId) {
      mediaIds.add(style.backgroundMediaId);
    }
    collectBlocks(secObj.blocks);
    const subsections = Array.isArray(secObj.subsections) ? secObj.subsections : [];
    for (const sub of subsections) {
      if (!sub || typeof sub !== "object") continue;
      collectBlocks((sub as Record<string, unknown>).blocks);
    }
  }
  const decorations = Array.isArray(doc.decorations) ? doc.decorations : [];
  for (const d of decorations) {
    if (!d || typeof d !== "object") continue;
    const decObj = d as Record<string, unknown>;
    if (typeof decObj.assetSlug === "string" && decObj.assetSlug) {
      assetSlugs.add(decObj.assetSlug);
    }
    if (typeof decObj.mediaId === "string" && decObj.mediaId) {
      mediaIds.add(decObj.mediaId);
    }
  }
  return { assetSlugs: [...assetSlugs], mediaIds: [...mediaIds] };
}
