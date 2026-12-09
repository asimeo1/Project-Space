import { profileLayoutRevisions, profileLayouts } from "@retro-social/db";
import { eq, sql } from "@retro-social/db/client";
import type { ModerationLifecycleState } from "@retro-social/moderation";

// Drizzle transaction handle compatible with `withTransaction` callback parameter
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type TxHandle = any;

/**
 * Atomically applies a moderation outcome (`approved`, `rejected`, `quarantined`, `removed`)
 * to any linked `app.profile_layout_revisions` row and promotes/quarantines `app.profile_layouts`.
 *
 * Security invariants:
 * - Monotonic `published_revision_number` lock (`FOR UPDATE`) prevents stale delayed approvals
 *   from overwriting a newer published layout revision.
 * - Rejected/quarantined/removed revisions NEVER overwrite an existing approved live layout,
 *   unless the quarantined/removed revision IS the currently active live revision (in which case
 *   custom layout is immediately deactivated so visitors fail-safe to Standard Profile).
 */
export async function applyStudioLayoutModerationOutcomeInTx(
  tx: TxHandle,
  params: {
    moderationItemId: string;
    targetState: ModerationLifecycleState;
    now: Date;
  },
): Promise<{ promoted: boolean; deactivated: boolean }> {
  const revRes = await tx.execute(sql`
    SELECT id, user_id, revision_number, status
    FROM app.profile_layout_revisions
    WHERE moderation_item_id = ${params.moderationItemId}::uuid
    ORDER BY revision_number DESC
    LIMIT 1
    FOR UPDATE
  `);
  const rev = revRes.rows[0] as
    { id: string; user_id: string; revision_number: number; status: string } | undefined;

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
      return { promoted: false, deactivated: true };
    }
  }

  return { promoted: false, deactivated: false };
}
