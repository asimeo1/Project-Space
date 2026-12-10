import {
  communities,
  communityAnnouncements,
  communityJoinRequests,
  communityRevisions,
  computeMessageSearchTokens,
  conversations,
  mediaObjects,
  messageAttachments,
  messageSearchTokens,
  messages,
  moderationItemRevisions,
  moderationItems,
  realtimeOutboxEvents,
} from "@retro-social/db";
import { and, desc, eq, inArray, sql } from "@retro-social/db/client";
import type { ModerationLifecycleState } from "@retro-social/moderation";
import { enqueueProgressionEventSafe } from "../progression/progression-hooks.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type TxDb = any;

/**
 * Atomically applies a moderation outcome (approved / rejected / quarantined / removed / pending_human_review)
 * to any Phase 8 Messaging or Community resource linked to `moderationItemId` inside an active DB transaction.
 *
 * Security invariants:
 * - Only `approved` messages ever receive `message_search_tokens` or `message.approved` outbox events.
 * - Any `rejected`, `quarantined`, or `removed` message immediately deletes all `message_search_tokens`
 *   and emits a `message.removed` outbox event if it was previously visible.
 * - Messages with any non-approved attachment are NOT promoted to `approved` if an attachment was
 *   rejected/quarantined/removed.
 */
export async function applyPhase8ModerationOutcomeInTx(
  tx: TxDb,
  params: {
    moderationItemId: string;
    targetState: ModerationLifecycleState;
    searchHmacSecret: string;
    now: Date;
  },
): Promise<void> {
  const { moderationItemId, targetState, searchHmacSecret, now } = params;

  const mapMsgStatus = (
    state: ModerationLifecycleState,
  ): "approved" | "rejected" | "quarantined" | "removed" | "pending_moderation" => {
    switch (state) {
      case "approved":
        return "approved";
      case "rejected":
        return "rejected";
      case "quarantined":
        return "quarantined";
      case "removed":
        return "removed";
      default:
        return "pending_moderation";
    }
  };

  // 1. Check linked messages (`app.messages.moderation_item_id`)
  const [msg] = await tx
    .select()
    .from(messages)
    .where(eq(messages.moderationItemId, moderationItemId))
    .limit(1);

  if (msg) {
    const nextStatus = mapMsgStatus(targetState);
    const wasApproved = msg.status === "approved";

    if (nextStatus === "approved") {
      // Verify no attached media is rejected/quarantined/removed
      const attLinks = await tx
        .select({
          mediaId: messageAttachments.mediaObjectId,
          modState: moderationItems.lifecycleState,
        })
        .from(messageAttachments)
        .innerJoin(mediaObjects, eq(mediaObjects.id, messageAttachments.mediaObjectId))
        .leftJoin(moderationItems, eq(moderationItems.id, mediaObjects.moderationItemId))
        .where(eq(messageAttachments.messageId, msg.id));

      const blockedAttachment = attLinks.some(
        (a: { modState: string | null }) =>
          a.modState === "rejected" || a.modState === "quarantined" || a.modState === "removed",
      );
      if (blockedAttachment) {
        await tx
          .update(messages)
          .set({ status: "rejected", updatedAt: now })
          .where(eq(messages.id, msg.id));
        await tx.delete(messageSearchTokens).where(eq(messageSearchTokens.messageId, msg.id));
        await tx.insert(realtimeOutboxEvents).values({
          eventType: "message.moderation_status",
          targetRoom: `user:${msg.senderUserId}`,
          payloadJson: {
            conversationId: msg.conversationId,
            messageId: msg.id,
            seq: msg.seq,
            status: "rejected",
          },
          createdAt: now,
        });
        return;
      }

      await tx
        .update(messages)
        .set({
          status: "approved",
          approvedAt: msg.approvedAt ?? now,
          updatedAt: now,
        })
        .where(eq(messages.id, msg.id));

      await tx
        .update(conversations)
        .set({
          lastApprovedMessageAt: now,
          updatedAt: now,
        })
        .where(eq(conversations.id, msg.conversationId));

      // Populate blind-index search tokens from approved moderation revision text
      const [latestRev] = await tx
        .select({ originalText: moderationItemRevisions.originalText })
        .from(moderationItemRevisions)
        .where(eq(moderationItemRevisions.itemId, moderationItemId))
        .orderBy(desc(moderationItemRevisions.revisionNumber))
        .limit(1);

      await tx.delete(messageSearchTokens).where(eq(messageSearchTokens.messageId, msg.id));
      if (latestRev?.originalText && searchHmacSecret.length >= 32) {
        const tokens = computeMessageSearchTokens(
          msg.conversationId,
          latestRev.originalText,
          searchHmacSecret,
        );
        if (tokens.length > 0) {
          await tx
            .insert(messageSearchTokens)
            .values(
              tokens.map((tokenHmac) => ({
                conversationId: msg.conversationId,
                messageId: msg.id,
                tokenHmac,
              })),
            )
            .onConflictDoNothing();
        }
      }

      await tx.insert(realtimeOutboxEvents).values([
        {
          eventType: "message.approved",
          targetRoom: `conv:${msg.conversationId}`,
          payloadJson: {
            conversationId: msg.conversationId,
            messageId: msg.id,
            seq: msg.seq,
            senderUserId: msg.senderUserId,
            approvedAt: now.toISOString(),
          },
          createdAt: now,
        },
        {
          eventType: "message.moderation_status",
          targetRoom: `user:${msg.senderUserId}`,
          payloadJson: {
            conversationId: msg.conversationId,
            messageId: msg.id,
            seq: msg.seq,
            status: "approved",
          },
          createdAt: now,
        },
      ]);
      return;
    }

    // Non-approved state (pending_moderation / rejected / quarantined / removed)
    await tx
      .update(messages)
      .set({
        status: nextStatus,
        removedAt: nextStatus === "removed" ? now : msg.removedAt,
        updatedAt: now,
      })
      .where(eq(messages.id, msg.id));

    await tx.delete(messageSearchTokens).where(eq(messageSearchTokens.messageId, msg.id));

    await tx.insert(realtimeOutboxEvents).values({
      eventType: "message.moderation_status",
      targetRoom: `user:${msg.senderUserId}`,
      payloadJson: {
        conversationId: msg.conversationId,
        messageId: msg.id,
        seq: msg.seq,
        status: nextStatus,
      },
      createdAt: now,
    });

    if (
      wasApproved &&
      (nextStatus === "rejected" || nextStatus === "quarantined" || nextStatus === "removed")
    ) {
      await tx.insert(realtimeOutboxEvents).values({
        eventType: "message.removed",
        targetRoom: `conv:${msg.conversationId}`,
        payloadJson: {
          conversationId: msg.conversationId,
          messageId: msg.id,
          seq: msg.seq,
          status: nextStatus,
        },
        createdAt: now,
      });
    }
    return;
  }

  // 2. Check linked conversation subject/title (`conversations.subject_moderation_item_id`)
  const [conv] = await tx
    .select()
    .from(conversations)
    .where(eq(conversations.subjectModerationItemId, moderationItemId))
    .limit(1);

  if (conv) {
    const nextSubjectStatus = mapMsgStatus(targetState);
    await tx
      .update(conversations)
      .set({
        subjectStatus: nextSubjectStatus,
        updatedAt: now,
      })
      .where(eq(conversations.id, conv.id));
    return;
  }

  // 3. Check linked community revision (`community_revisions.moderation_item_id`)
  const [commRev] = await tx
    .select()
    .from(communityRevisions)
    .where(eq(communityRevisions.moderationItemId, moderationItemId))
    .limit(1);

  if (commRev) {
    if (targetState === "approved") {
      await tx
        .update(communityRevisions)
        .set({ status: "approved", updatedAt: now })
        .where(eq(communityRevisions.id, commRev.id));

      await tx
        .update(communities)
        .set({
          name: commRev.name,
          description: commRev.description,
          rulesText: commRev.rulesText,
          welcomeText: commRev.welcomeText,
          themeConfigJson: commRev.themeConfigJson,
          avatarMediaId: commRev.avatarMediaId ?? sql`${communities.avatarMediaId}`,
          bannerMediaId: commRev.bannerMediaId ?? sql`${communities.bannerMediaId}`,
          publishedRevisionNumber: commRev.revisionNumber,
          status: "active",
          moderationItemId,
          updatedAt: now,
        })
        .where(
          and(
            eq(communities.id, commRev.communityId),
            inArray(communities.status, ["pending_moderation", "active"]),
          ),
        );

      const [commOwner] = await tx
        .select({ ownerUserId: communities.ownerUserId })
        .from(communities)
        .where(eq(communities.id, commRev.communityId))
        .limit(1);
      if (commOwner?.ownerUserId) {
        await enqueueProgressionEventSafe(tx, {
          userId: commOwner.ownerUserId,
          eventType: "community_created",
          sourceEntityType: "community",
          sourceEntityId: commRev.communityId,
          idempotencyKey: `community_created:${commRev.communityId}`,
          occurredAt: now,
        });
      }
    } else if (
      targetState === "rejected" ||
      targetState === "quarantined" ||
      targetState === "removed"
    ) {
      await tx
        .update(communityRevisions)
        .set({ status: targetState === "rejected" ? "rejected" : "quarantined", updatedAt: now })
        .where(eq(communityRevisions.id, commRev.id));

      // Only flip brand-new unpublished communities out of pending_moderation
      await tx
        .update(communities)
        .set({
          status: targetState === "removed" ? "removed" : "quarantined",
          updatedAt: now,
        })
        .where(
          and(eq(communities.id, commRev.communityId), eq(communities.publishedRevisionNumber, 0)),
        );
    }
    return;
  }

  // 4. Check linked community announcement (`community_announcements.moderation_item_id`)
  const [ann] = await tx
    .select()
    .from(communityAnnouncements)
    .where(eq(communityAnnouncements.moderationItemId, moderationItemId))
    .limit(1);

  if (ann) {
    if (targetState === "approved") {
      await tx
        .update(communityAnnouncements)
        .set({
          status: "published",
          publishedAt: ann.publishedAt ?? now,
          updatedAt: now,
        })
        .where(eq(communityAnnouncements.id, ann.id));

      await enqueueProgressionEventSafe(tx, {
        userId: ann.authorUserId,
        eventType: "community_announcement_created",
        sourceEntityType: "community_announcement",
        sourceEntityId: ann.id,
        idempotencyKey: `community_announcement_created:${ann.id}`,
        metadata: { charLength: ann.bodyText.length },
        occurredAt: now,
      });
    } else if (
      targetState === "rejected" ||
      targetState === "quarantined" ||
      targetState === "removed"
    ) {
      await tx
        .update(communityAnnouncements)
        .set({
          status: targetState,
          updatedAt: now,
        })
        .where(eq(communityAnnouncements.id, ann.id));
    }
    return;
  }

  // 5. Check linked community join request note (`community_join_requests.moderation_item_id`)
  const [jr] = await tx
    .select()
    .from(communityJoinRequests)
    .where(eq(communityJoinRequests.moderationItemId, moderationItemId))
    .limit(1);

  if (
    jr &&
    (targetState === "rejected" || targetState === "quarantined" || targetState === "removed")
  ) {
    await tx
      .update(communityJoinRequests)
      .set({ status: "declined", reviewedAt: now })
      .where(and(eq(communityJoinRequests.id, jr.id), eq(communityJoinRequests.status, "pending")));
  }
}
