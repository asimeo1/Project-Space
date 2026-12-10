import {
  profileRevisions,
  profiles,
  profileSections,
  profileSocialHandles,
  users,
} from "@retro-social/db";
import { eq, sql } from "@retro-social/db/client";
import type { ModerationLifecycleState } from "@retro-social/moderation";
import type { ValidatedProfileSnapshot } from "./profile-validation.js";
import { isProfileCompleteForShowcase } from "./profile-validation.js";
import { enqueueProgressionEventSafe } from "../progression/progression-hooks.js";

// Drizzle transaction handle compatible with `withTransaction` callback parameter
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type TxHandle = any;

/**
 * Atomically apply a moderation outcome (`approved`, `rejected`, `quarantined`, `removed`)
 * to any linked `app.profile_revisions` row and/or pending avatar/banner media on `app.profiles`.
 *
 * Security invariants:
 * - Unapproved/rejected/quarantined edits NEVER mutate previously published profile fields!
 * - Approved revisions atomically publish snapshot fields, sections, social handles, and optional display name.
 * - Approved pending avatar/banner media promotes `pending_*_media_id` -> `*_media_id` and recomputes `profile_completed_at`.
 */
export async function applyProfileModerationOutcomeInTx(
  tx: TxHandle,
  params: {
    moderationItemId: string;
    mediaObjectId: string | null;
    targetState: ModerationLifecycleState;
    now: Date;
  },
): Promise<{
  revisionPromoted: boolean;
  mediaPromoted: "avatar" | "banner" | null;
}> {
  let revisionPromoted = false;
  let mediaPromoted: "avatar" | "banner" | null = null;

  // 1. Check for any pending profile revision bound to this moderation item
  const revRes = await tx.execute(sql`
    SELECT id, user_id, revision_number, status, payload_snapshot
    FROM app.profile_revisions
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
        payload_snapshot: ValidatedProfileSnapshot;
      }
    | undefined;

  if (rev) {
    if (params.targetState === "approved") {
      // Ensure profiles row exists, then lock it FOR UPDATE to enforce monotonic revision ordering (P3-REV-01)
      await tx
        .insert(profiles)
        .values({ userId: rev.user_id, createdAt: params.now, updatedAt: params.now })
        .onConflictDoNothing();

      const lockedProfRes = await tx.execute(sql`
        SELECT avatar_media_id, profile_completed_at, published_revision_number
        FROM app.profiles
        WHERE user_id = ${rev.user_id}::uuid
        FOR UPDATE
      `);
      const currentProfile = lockedProfRes.rows[0] as
        | {
            avatar_media_id: string | null;
            profile_completed_at: Date | null;
            published_revision_number: number | null;
          }
        | undefined;

      const publishedRevNum = Number(currentProfile?.published_revision_number ?? 0);
      if (rev.status !== "pending_moderation" || rev.revision_number <= publishedRevNum) {
        if (rev.status === "pending_moderation") {
          await tx
            .update(profileRevisions)
            .set({ status: "superseded", updatedAt: params.now })
            .where(eq(profileRevisions.id, rev.id));
        }
      } else {
        const snap = rev.payload_snapshot;

        // Update display_name on app.users if supplied in snapshot
        if (snap.displayName && snap.displayName.trim().length > 0) {
          await tx
            .update(users)
            .set({ displayName: snap.displayName.trim(), updatedAt: params.now })
            .where(eq(users.id, rev.user_id));
        }

        // Replace approved profile sections atomically
        await tx.delete(profileSections).where(eq(profileSections.userId, rev.user_id));
        if (snap.sections && snap.sections.length > 0) {
          await tx.insert(profileSections).values(
            snap.sections.map((s, idx) => ({
              userId: rev.user_id,
              sectionKey: s.sectionKey,
              sectionKind: "standard",
              title: s.title || s.sectionKey,
              bodyText: s.bodyText,
              displayOrder: s.displayOrder ?? idx,
              isProtected: false,
              moderationItemId: params.moderationItemId,
              updatedAt: params.now,
            })),
          );
        }

        // Replace approved social handles atomically
        await tx.delete(profileSocialHandles).where(eq(profileSocialHandles.userId, rev.user_id));
        if (snap.socialHandles && snap.socialHandles.length > 0) {
          await tx.insert(profileSocialHandles).values(
            snap.socialHandles.map((h) => ({
              userId: rev.user_id,
              platform: h.platform,
              handleValue: h.handleValue,
              canonicalUrl: h.canonicalUrl,
              updatedAt: params.now,
            })),
          );
        }

        const completed = isProfileCompleteForShowcase({
          avatarMediaId: currentProfile?.avatar_media_id ?? null,
          aboutMe: snap.aboutMe ?? null,
          sectionCount: snap.sections?.length ?? 0,
        });

        await tx
          .update(profiles)
          .set({
            headline: snap.headline ?? "",
            mood: snap.mood ?? "",
            personalQuote: snap.personalQuote ?? "",
            aboutMe: snap.aboutMe ?? "",
            whoIdLikeToMeet: snap.whoIdLikeToMeet ?? "",
            publishedRevisionNumber: rev.revision_number,
            profileCompletedAt: completed
              ? (currentProfile?.profile_completed_at ?? params.now)
              : null,
            updatedAt: params.now,
          })
          .where(eq(profiles.userId, rev.user_id));

        // Mark this revision published and strictly older pending revisions superseded
        await tx
          .update(profileRevisions)
          .set({
            status: "approved_published",
            publishedAt: params.now,
            updatedAt: params.now,
          })
          .where(eq(profileRevisions.id, rev.id));

        await tx.execute(sql`
          UPDATE app.profile_revisions
          SET status = 'superseded', updated_at = ${params.now.toISOString()}::timestamptz
          WHERE user_id = ${rev.user_id}::uuid
            AND id <> ${rev.id}::uuid
            AND revision_number < ${rev.revision_number}
            AND status = 'pending_moderation'
        `);

        revisionPromoted = true;
        if (completed) {
          await enqueueProgressionEventSafe(tx, {
            userId: rev.user_id,
            eventType: "profile_completed",
            sourceEntityType: "profile",
            sourceEntityId: rev.user_id,
            idempotencyKey: `profile_completed:${rev.user_id}`,
            occurredAt: params.now,
          });
        }
      }
    } else if (
      params.targetState === "rejected" ||
      params.targetState === "quarantined" ||
      params.targetState === "removed"
    ) {
      const nextStatus = params.targetState === "quarantined" ? "quarantined" : "rejected";
      await tx
        .update(profileRevisions)
        .set({
          status: nextStatus,
          updatedAt: params.now,
        })
        .where(eq(profileRevisions.id, rev.id));
    }
  }

  // 2. Check for pending avatar / banner media bound to this mediaObjectId
  if (params.mediaObjectId) {
    const profRes = await tx.execute(sql`
      SELECT user_id, avatar_media_id, pending_avatar_media_id, banner_media_id, pending_banner_media_id, about_me, profile_completed_at
      FROM app.profiles
      WHERE pending_avatar_media_id = ${params.mediaObjectId}::uuid
         OR pending_banner_media_id = ${params.mediaObjectId}::uuid
         OR avatar_media_id = ${params.mediaObjectId}::uuid
         OR banner_media_id = ${params.mediaObjectId}::uuid
      FOR UPDATE
    `);

    for (const row of profRes.rows as Array<{
      user_id: string;
      avatar_media_id: string | null;
      pending_avatar_media_id: string | null;
      banner_media_id: string | null;
      pending_banner_media_id: string | null;
      about_me: string | null;
      profile_completed_at: Date | null;
    }>) {
      if (params.targetState === "approved") {
        let nextAvatar = row.avatar_media_id;
        let nextPendingAvatar = row.pending_avatar_media_id;
        let nextBanner = row.banner_media_id;
        let nextPendingBanner = row.pending_banner_media_id;

        if (row.pending_avatar_media_id === params.mediaObjectId) {
          if (row.avatar_media_id && row.avatar_media_id !== params.mediaObjectId) {
            // P3-REV-02: immediately downgrade superseded avatar to private so old mediaId cannot leak
            await tx.execute(sql`
              UPDATE app.media_objects
              SET visibility_scope = 'private', updated_at = ${params.now.toISOString()}::timestamptz
              WHERE id = ${row.avatar_media_id}::uuid
            `);
          }
          nextAvatar = params.mediaObjectId;
          nextPendingAvatar = null;
          mediaPromoted = "avatar";
        }
        if (row.pending_banner_media_id === params.mediaObjectId) {
          if (row.banner_media_id && row.banner_media_id !== params.mediaObjectId) {
            await tx.execute(sql`
              UPDATE app.media_objects
              SET visibility_scope = 'private', updated_at = ${params.now.toISOString()}::timestamptz
              WHERE id = ${row.banner_media_id}::uuid
            `);
          }
          nextBanner = params.mediaObjectId;
          nextPendingBanner = null;
          mediaPromoted = "banner";
        }

        const secCountRes = await tx.execute(sql`
          SELECT count(*)::int AS cnt FROM app.profile_sections WHERE user_id = ${row.user_id}::uuid
        `);
        const sectionCount = Number(
          (secCountRes.rows[0] as { cnt?: number } | undefined)?.cnt ?? 0,
        );
        const completed = isProfileCompleteForShowcase({
          avatarMediaId: nextAvatar,
          aboutMe: row.about_me,
          sectionCount,
        });

        await tx
          .update(profiles)
          .set({
            avatarMediaId: nextAvatar,
            pendingAvatarMediaId: nextPendingAvatar,
            bannerMediaId: nextBanner,
            pendingBannerMediaId: nextPendingBanner,
            profileCompletedAt: completed ? (row.profile_completed_at ?? params.now) : null,
            updatedAt: params.now,
          })
          .where(eq(profiles.userId, row.user_id));
      } else if (
        params.targetState === "rejected" ||
        params.targetState === "quarantined" ||
        params.targetState === "removed"
      ) {
        // Clear pending pointer (and if already-published avatar/banner was removed/quarantined, detach it immediately!)
        const nextAvatar =
          row.avatar_media_id === params.mediaObjectId ? null : row.avatar_media_id;
        const nextPendingAvatar =
          row.pending_avatar_media_id === params.mediaObjectId ? null : row.pending_avatar_media_id;
        const nextBanner =
          row.banner_media_id === params.mediaObjectId ? null : row.banner_media_id;
        const nextPendingBanner =
          row.pending_banner_media_id === params.mediaObjectId ? null : row.pending_banner_media_id;

        await tx
          .update(profiles)
          .set({
            avatarMediaId: nextAvatar,
            pendingAvatarMediaId: nextPendingAvatar,
            bannerMediaId: nextBanner,
            pendingBannerMediaId: nextPendingBanner,
            profileCompletedAt: nextAvatar ? row.profile_completed_at : null,
            updatedAt: params.now,
          })
          .where(eq(profiles.userId, row.user_id));
      }
    }
  }

  return { revisionPromoted, mediaPromoted };
}
