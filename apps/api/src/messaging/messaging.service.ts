import { randomUUID } from "node:crypto";
import { HttpStatus } from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import {
  computeMessageSearchTokens,
  conversationParticipants,
  conversations,
  groupChatInvitations,
  mediaObjects,
  messageAttachments,
  messageBodies,
  messageDrafts,
  messageParticipantVisibility,
  messageSearchTokens,
  messages,
  messagingConfig,
  moderationCases,
  moderationItems,
  moderationReports,
  privacySettings,
  profiles,
  realtimeOutboxEvents,
  sealMessageText,
  unsealMessageText,
  userBlocks,
  users,
  type ConversationParticipantRole,
  type MailFolder,
  type MessageKeyRingConfig,
} from "@retro-social/db";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  lt,
  ne,
  or,
  recordAuditLog,
  sql,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import { AuthApiError } from "../auth/auth.errors.js";
import type { ValidatedSessionContext } from "../auth/session.service.js";
import { ModerationGatewayService } from "../moderation/moderation-gateway.service.js";
import { ProfileVisibilityPolicyService } from "../profiles/profile-visibility.service.js";
import { MessagingPolicyService } from "./messaging-policy.service.js";
import { applyPhase8ModerationOutcomeInTx } from "./phase8-promotion.js";
import { RealtimeBusService } from "./realtime-bus.service.js";

export interface ActiveMessagingLimits {
  maxImBodyChars: number;
  maxMailBodyChars: number;
  maxGroupParticipants: number;
  maxAttachmentsPerMessage: number;
  defaultRetentionDays: number | null;
  messageBodyPurgeEnabled: boolean;
}

function buildDirectPairKey(userA: string, userB: string): string {
  return userA < userB ? `${userA}:${userB}` : `${userB}:${userA}`;
}

function sanitizePlainText(raw: string): string {
  return raw.replace(/\r\n/g, "\n").replace(/\0/g, "").trim();
}

/**
 * Canonical Phase 8 Private Mail, Instant Messenger & Group Chat Service.
 */
export class MessagingService {
  private readonly keyRingConfig: MessageKeyRingConfig;

  constructor(
    private readonly dbHandle: DbHandle,
    private readonly config: ServerConfig,
    private readonly policyService: MessagingPolicyService,
    private readonly profileVisibility: ProfileVisibilityPolicyService,
    private readonly moderationGateway: ModerationGatewayService,
    private readonly realtimeBus: RealtimeBusService,
  ) {
    this.keyRingConfig = {
      provider: config.messaging.encryption.provider,
      activeKeyVersion: config.messaging.encryption.activeKeyVersion,
      localKeyRing: config.messaging.encryption.localKeyRing,
      searchHmacSecret: config.messaging.searchHmacSecret,
    };
  }

  private async getActiveLimits(): Promise<ActiveMessagingLimits> {
    const [cfg] = await this.dbHandle.db
      .select()
      .from(messagingConfig)
      .where(eq(messagingConfig.isActive, true))
      .orderBy(desc(messagingConfig.version))
      .limit(1);

    return {
      maxImBodyChars: cfg?.maxImBodyChars ?? 4000,
      maxMailBodyChars: cfg?.maxMailBodyChars ?? 16000,
      maxGroupParticipants: cfg?.maxGroupParticipants ?? 25,
      maxAttachmentsPerMessage: cfg?.maxAttachmentsPerMessage ?? 4,
      defaultRetentionDays: cfg?.defaultRetentionDays ?? null,
      messageBodyPurgeEnabled: cfg?.messageBodyPurgeEnabled ?? false,
    };
  }

  private sealSubject(conversationId: string, text: string) {
    return sealMessageText({
      plaintext: text,
      scope: "mail_subject",
      ownerOrConversationId: conversationId,
      recordId: conversationId,
      keyRing: this.keyRingConfig,
    });
  }

  private unsealSubject(
    conversationId: string,
    row: { subjectCiphertext: string | null; subjectKeyVersion: string | null },
  ): string | null {
    if (!row.subjectCiphertext || !row.subjectKeyVersion) return null;
    try {
      return unsealMessageText({
        ciphertext: row.subjectCiphertext,
        keyVersion: row.subjectKeyVersion,
        scope: "mail_subject",
        ownerOrConversationId: conversationId,
        recordId: conversationId,
        keyRing: this.keyRingConfig,
      });
    } catch {
      return null;
    }
  }

  private sealBody(conversationId: string, messageId: string, text: string) {
    return sealMessageText({
      plaintext: text,
      scope: "message_body",
      ownerOrConversationId: conversationId,
      recordId: messageId,
      keyRing: this.keyRingConfig,
    });
  }

  private unsealBody(
    conversationId: string,
    messageId: string,
    body: { bodyCiphertext: string | null; keyVersion: string | null } | null | undefined,
  ): string | null {
    if (!body?.bodyCiphertext || !body?.keyVersion) return null;
    try {
      return unsealMessageText({
        ciphertext: body.bodyCiphertext,
        keyVersion: body.keyVersion,
        scope: "message_body",
        ownerOrConversationId: conversationId,
        recordId: messageId,
        keyRing: this.keyRingConfig,
      });
    } catch {
      return null;
    }
  }

  private async resolveRecipientByIdentifier(identifier: {
    recipientUserId?: string;
    recipientUsername?: string;
  }) {
    if (identifier.recipientUserId) {
      const [u] = await this.dbHandle.db
        .select({ id: users.id, username: users.username, accountStatus: users.accountStatus })
        .from(users)
        .where(eq(users.id, identifier.recipientUserId))
        .limit(1);
      return u ?? null;
    }
    if (identifier.recipientUsername) {
      const [u] = await this.dbHandle.db
        .select({ id: users.id, username: users.username, accountStatus: users.accountStatus })
        .from(users)
        .where(eq(users.usernameNormalized, identifier.recipientUsername.trim().toLowerCase()))
        .limit(1);
      return u ?? null;
    }
    return null;
  }

  private async getBlockedPeerSet(userId: string): Promise<Set<string>> {
    const rows = await this.dbHandle.db
      .select({ blocker: userBlocks.blockerUserId, blocked: userBlocks.blockedUserId })
      .from(userBlocks)
      .where(or(eq(userBlocks.blockerUserId, userId), eq(userBlocks.blockedUserId, userId)));
    const set = new Set<string>();
    for (const r of rows) {
      set.add(r.blocker === userId ? r.blocked : r.blocker);
    }
    return set;
  }

  private async validateAttachmentMediaIds(
    ownerUserId: string,
    attachmentMediaIds: readonly string[] | undefined,
    limits: ActiveMessagingLimits,
  ): Promise<string[]> {
    if (!attachmentMediaIds || attachmentMediaIds.length === 0) return [];
    const deduped = [...new Set(attachmentMediaIds)];
    if (deduped.length > limits.maxAttachmentsPerMessage) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "TOO_MANY_ATTACHMENTS",
        message: `At most ${limits.maxAttachmentsPerMessage} attachments are permitted per message.`,
      });
    }
    const rows = await this.dbHandle.db
      .select({
        id: mediaObjects.id,
        ownerUserId: mediaObjects.ownerUserId,
        modState: moderationItems.lifecycleState,
      })
      .from(mediaObjects)
      .leftJoin(moderationItems, eq(moderationItems.id, mediaObjects.moderationItemId))
      .where(inArray(mediaObjects.id, deduped));

    if (rows.length !== deduped.length) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "ATTACHMENT_NOT_FOUND",
        message: "One or more attached media items could not be found.",
      });
    }
    for (const row of rows) {
      if (row.ownerUserId !== ownerUserId) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "ATTACHMENT_OWNERSHIP_DENIED",
          message: "You may only attach your own uploaded media.",
        });
      }
      if (
        row.modState === "rejected" ||
        row.modState === "quarantined" ||
        row.modState === "removed"
      ) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "ATTACHMENT_REJECTED",
          message: "Rejected or quarantined media cannot be attached.",
        });
      }
    }
    return deduped;
  }

  private async assertActiveParticipant(
    userId: string,
    conversationId: string,
  ): Promise<{
    conversation: typeof conversations.$inferSelect;
    participant: typeof conversationParticipants.$inferSelect;
  }> {
    const [conv] = await this.dbHandle.db
      .select()
      .from(conversations)
      .where(eq(conversations.id, conversationId))
      .limit(1);
    if (!conv || conv.status === "removed") {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "CONVERSATION_NOT_FOUND",
        message: "Conversation not found.",
      });
    }
    const [part] = await this.dbHandle.db
      .select()
      .from(conversationParticipants)
      .where(
        and(
          eq(conversationParticipants.conversationId, conversationId),
          eq(conversationParticipants.userId, userId),
          eq(conversationParticipants.membershipStatus, "active"),
        ),
      )
      .limit(1);

    if (!part) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "CONVERSATION_NOT_FOUND",
        message: "Conversation not found.",
      });
    }
    return { conversation: conv, participant: part };
  }

  async issueRealtimeTicket(
    actorSession: ValidatedSessionContext,
    origin: string,
    now: Date = new Date(),
  ) {
    await this.policyService.assertMessagingAccountEligible(
      actorSession.userId,
      "realtime_connections",
      now,
    );
    const allowedOrigins = this.config.corsOrigins;
    const normalizedOrigin = origin.trim();
    if (!normalizedOrigin || !allowedOrigins.includes(normalizedOrigin)) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "REALTIME_ORIGIN_DENIED",
        message: "WebSocket ticket origin is not permitted.",
      });
    }
    const ticketRes = await this.realtimeBus.issueWsTicket({
      userId: actorSession.userId,
      sessionId: actorSession.sessionId,
      origin: normalizedOrigin,
    });
    return {
      ...ticketRes,
      expiresAt: new Date(now.getTime() + ticketRes.expiresInSeconds * 1000).toISOString(),
      wsOrigin:
        process.env.API_PUBLIC_ORIGIN ?? `http://127.0.0.1:${process.env.API_PORT ?? "3001"}`,
      wsPath: "/socket.io",
    };
  }

  async getUnreadCounts(userId: string) {
    const myParts = await this.dbHandle.db
      .select({
        conversationId: conversationParticipants.conversationId,
        folder: conversationParticipants.folder,
        isMarkedUnread: conversationParticipants.isMarkedUnread,
        lastReadSeq: conversationParticipants.lastReadSeq,
        clearedBeforeSeq: conversationParticipants.clearedBeforeSeq,
        conversationType: conversations.conversationType,
      })
      .from(conversationParticipants)
      .innerJoin(conversations, eq(conversations.id, conversationParticipants.conversationId))
      .where(
        and(
          eq(conversationParticipants.userId, userId),
          eq(conversationParticipants.membershipStatus, "active"),
          eq(conversations.status, "active"),
        ),
      );

    let unreadPrivateMail = 0;
    let unreadRequests = 0;
    let unreadInstantMessages = 0;

    if (myParts.length > 0) {
      const convIds = myParts.map((p) => p.conversationId);
      const maxSeqRows = await this.dbHandle.db
        .select({
          conversationId: messages.conversationId,
          maxApprovedSeq: sql<number>`coalesce(max(${messages.seq}), 0)::int`,
        })
        .from(messages)
        .where(
          and(
            inArray(messages.conversationId, convIds),
            eq(messages.status, "approved"),
            ne(messages.senderUserId, userId),
          ),
        )
        .groupBy(messages.conversationId);

      const maxByConv = new Map(maxSeqRows.map((r) => [r.conversationId, r.maxApprovedSeq]));

      for (const p of myParts) {
        const latestOtherSeq = maxByConv.get(p.conversationId) ?? 0;
        const floor = Math.max(p.lastReadSeq, p.clearedBeforeSeq);
        if (latestOtherSeq > floor || p.isMarkedUnread) {
          if (p.folder === "requests") {
            unreadRequests += 1;
          } else if (p.folder === "inbox") {
            if (p.conversationType === "private_mail") unreadPrivateMail += 1;
            else unreadInstantMessages += 1;
          }
        }
      }
    }

    const [invRow] = await this.dbHandle.db
      .select({ count: sql<number>`count(*)::int` })
      .from(groupChatInvitations)
      .where(
        and(
          eq(groupChatInvitations.inviteeUserId, userId),
          eq(groupChatInvitations.status, "pending"),
        ),
      );

    return {
      unreadPrivateMail,
      unreadRequests,
      unreadInstantMessages,
      pendingGroupInvitations: invRow?.count ?? 0,
      totalUnread: unreadPrivateMail + unreadRequests + unreadInstantMessages,
    };
  }

  async listMailFolder(
    userId: string,
    folder: "inbox" | "sent" | "requests" | "archived",
    page = 1,
    pageSize = 20,
  ) {
    const safePage = Math.max(1, Math.min(page, 200));
    const safeSize = Math.max(1, Math.min(pageSize, 50));
    const offset = (safePage - 1) * safeSize;

    const folderFilter =
      folder === "requests"
        ? eq(conversationParticipants.folder, "requests")
        : folder === "archived"
          ? eq(conversationParticipants.folder, "archived")
          : eq(conversationParticipants.folder, "inbox");

    const rows = await this.dbHandle.db
      .select({
        conversation: conversations,
        participant: conversationParticipants,
      })
      .from(conversationParticipants)
      .innerJoin(conversations, eq(conversations.id, conversationParticipants.conversationId))
      .where(
        and(
          eq(conversationParticipants.userId, userId),
          eq(conversationParticipants.membershipStatus, "active"),
          eq(conversations.conversationType, "private_mail"),
          ne(conversations.status, "removed"),
          folderFilter,
        ),
      )
      .orderBy(desc(conversations.updatedAt), desc(conversations.createdAt))
      .limit(safeSize)
      .offset(offset);

    const items = await this.hydrateConversationSummaries(userId, rows, folder === "sent");
    return { folder, page: safePage, pageSize: safeSize, items };
  }

  async listImConversations(
    userId: string,
    filter: "inbox" | "requests" | "archived" = "inbox",
    limit = 50,
  ) {
    const safeLimit = Math.max(1, Math.min(limit, 100));
    const folderState: MailFolder =
      filter === "requests" ? "requests" : filter === "archived" ? "archived" : "inbox";

    const rows = await this.dbHandle.db
      .select({
        conversation: conversations,
        participant: conversationParticipants,
      })
      .from(conversationParticipants)
      .innerJoin(conversations, eq(conversations.id, conversationParticipants.conversationId))
      .where(
        and(
          eq(conversationParticipants.userId, userId),
          eq(conversationParticipants.membershipStatus, "active"),
          inArray(conversations.conversationType, ["direct_im", "group_chat", "community_chat"]),
          ne(conversations.status, "removed"),
          eq(conversationParticipants.folder, folderState),
        ),
      )
      .orderBy(desc(conversations.updatedAt), desc(conversations.createdAt))
      .limit(safeLimit);

    const items = await this.hydrateConversationSummaries(userId, rows, false);
    return { filter, items };
  }

  private async hydrateConversationSummaries(
    viewerUserId: string,
    rows: Array<{
      conversation: typeof conversations.$inferSelect;
      participant: typeof conversationParticipants.$inferSelect;
    }>,
    sentOnly: boolean,
  ) {
    if (rows.length === 0) return [];
    const convIds = rows.map((r) => r.conversation.id);
    const blockedPeers = await this.getBlockedPeerSet(viewerUserId);

    const allParts = await this.dbHandle.db
      .select({
        conversationId: conversationParticipants.conversationId,
        userId: conversationParticipants.userId,
        role: conversationParticipants.role,
        username: users.username,
        displayName: users.displayName,
      })
      .from(conversationParticipants)
      .innerJoin(users, eq(users.id, conversationParticipants.userId))
      .leftJoin(profiles, eq(profiles.userId, users.id))
      .where(
        and(
          inArray(conversationParticipants.conversationId, convIds),
          eq(conversationParticipants.membershipStatus, "active"),
        ),
      );

    const partsByConv = new Map<string, typeof allParts>();
    for (const p of allParts) {
      const list = partsByConv.get(p.conversationId) ?? [];
      list.push(p);
      partsByConv.set(p.conversationId, list);
    }

    const latestMsgs = await this.dbHandle.db
      .select({
        id: messages.id,
        conversationId: messages.conversationId,
        seq: messages.seq,
        senderUserId: messages.senderUserId,
        status: messages.status,
        createdAt: messages.createdAt,
        bodyCiphertext: messageBodies.bodyCiphertext,
        keyVersion: messageBodies.keyVersion,
      })
      .from(messages)
      .leftJoin(messageBodies, eq(messageBodies.messageId, messages.id))
      .where(inArray(messages.conversationId, convIds))
      .orderBy(desc(messages.seq));

    const results = [];
    for (const row of rows) {
      const cid = row.conversation.id;
      const myPart = row.participant;
      const participants = partsByConv.get(cid) ?? [];

      const convMsgs = latestMsgs.filter(
        (m) =>
          m.conversationId === cid &&
          m.seq > myPart.clearedBeforeSeq &&
          (m.status === "approved" || m.senderUserId === viewerUserId),
      );

      if (sentOnly && !convMsgs.some((m) => m.senderUserId === viewerUserId)) {
        continue;
      }

      const newest = convMsgs[0] ?? null;
      const unreadCount = convMsgs.filter(
        (m) =>
          m.status === "approved" && m.senderUserId !== viewerUserId && m.seq > myPart.lastReadSeq,
      ).length;

      let previewText = "";
      if (newest) {
        if (
          blockedPeers.has(newest.senderUserId) &&
          row.conversation.conversationType !== "private_mail"
        ) {
          previewText = "[Blocked user message hidden]";
        } else if (newest.status !== "approved") {
          previewText =
            newest.status === "pending_moderation"
              ? "[Pending Safety Check]"
              : `[Message ${newest.status}]`;
        } else {
          const decrypted = this.unsealBody(cid, newest.id, {
            bodyCiphertext: newest.bodyCiphertext,
            keyVersion: newest.keyVersion,
          });
          previewText = decrypted ? decrypted.slice(0, 120) : "";
        }
      }

      const subject =
        row.conversation.subjectStatus === "approved" ||
        row.conversation.createdByUserId === viewerUserId
          ? this.unsealSubject(cid, row.conversation)
          : row.conversation.subjectStatus === "pending_moderation"
            ? "[Pending Safety Check]"
            : "[Subject Removed]";

      results.push({
        id: cid,
        type: row.conversation.conversationType,
        status: row.conversation.status,
        title: row.conversation.title,
        subject,
        subjectStatus: row.conversation.subjectStatus,
        communityId: row.conversation.communityId,
        folder: myPart.folder,
        myRole: myPart.role,
        unreadCount: myPart.isMarkedUnread ? Math.max(1, unreadCount) : unreadCount,
        lastReadSeq: myPart.lastReadSeq,
        lastMessageAt: row.conversation.updatedAt,
        lastApprovedMessageAt: row.conversation.lastApprovedMessageAt,
        previewText,
        participants: participants.map((p) => ({
          userId: p.userId,
          username: p.username,
          displayName: p.displayName ?? p.username,
          role: p.role,
          isBlocked: blockedPeers.has(p.userId),
        })),
      });
    }
    return results;
  }

  async composePrivateMail(
    actorSession: ValidatedSessionContext,
    input: {
      recipientUserId?: string;
      recipientUsername?: string;
      subject: string;
      body: string;
      attachmentMediaIds?: string[];
      clientIdempotencyKey?: string;
    },
    now: Date = new Date(),
  ) {
    await this.policyService.assertMessagingAccountEligible(actorSession.userId, "messaging", now);
    const limits = await this.getActiveLimits();

    const recipient = await this.resolveRecipientByIdentifier(input);
    if (!recipient) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "RECIPIENT_NOT_FOUND",
        message: "Recipient could not be found.",
      });
    }

    const decision = await this.policyService.evaluateDirectContact(
      actorSession.userId,
      recipient.id,
      "private_mail",
      now,
    );
    if (!decision.allowed) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: `MESSAGING_${decision.reasonCode.toUpperCase()}`,
        message: decision.message,
      });
    }

    const subjectText = sanitizePlainText(input.subject);
    const bodyText = sanitizePlainText(input.body);
    if (!subjectText || subjectText.length > 160) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_SUBJECT",
        message: "Subject must be between 1 and 160 characters.",
      });
    }
    if (!bodyText || bodyText.length > limits.maxMailBodyChars) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_MESSAGE_BODY",
        message: `Message body must be between 1 and ${limits.maxMailBodyChars} characters.`,
      });
    }

    const attachmentIds = await this.validateAttachmentMediaIds(
      actorSession.userId,
      input.attachmentMediaIds,
      limits,
    );

    const conversationId = randomUUID();
    const sealedSubject = this.sealSubject(conversationId, subjectText);

    const subjectMod = await this.moderationGateway.submitContentForModeration(
      actorSession,
      {
        contentType: "private_mail_subject",
        externalRefId: `mail_subject:${conversationId}`,
        text: subjectText,
        visibilityScope: "private",
        recipientUserId: recipient.id,
        assessSynchronously: true,
      },
      now,
    );

    const subjectStatus =
      subjectMod.lifecycleState === "approved"
        ? "approved"
        : subjectMod.lifecycleState === "rejected"
          ? "rejected"
          : subjectMod.lifecycleState === "quarantined"
            ? "quarantined"
            : "pending_moderation";

    if (subjectStatus === "rejected" || subjectStatus === "quarantined") {
      throw new AuthApiError({
        statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
        code: "SUBJECT_MODERATION_BLOCKED",
        message: "Message subject did not pass safety checks.",
      });
    }

    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx.insert(conversations).values({
        id: conversationId,
        conversationType: "private_mail",
        status: "active",
        requestState: decision.requiresRequest ? "pending_request" : "accepted",
        subjectCiphertext: sealedSubject.ciphertext,
        subjectKeyVersion: sealedSubject.keyVersion,
        subjectModerationItemId: subjectMod.itemId,
        subjectStatus,
        createdByUserId: actorSession.userId,
        createdAt: now,
        updatedAt: now,
      });

      await tx.insert(conversationParticipants).values([
        {
          conversationId,
          userId: actorSession.userId,
          role: "owner",
          membershipStatus: "active",
          folder: "inbox",
          joinedAt: now,
          updatedAt: now,
        },
        {
          conversationId,
          userId: recipient.id,
          role: "member",
          membershipStatus: "active",
          folder: decision.requiresRequest ? "requests" : "inbox",
          joinedAt: now,
          updatedAt: now,
        },
      ]);
    });

    const sent = await this.sendMessage(
      actorSession,
      conversationId,
      {
        body: bodyText,
        attachmentMediaIds: attachmentIds,
        clientIdempotencyKey: input.clientIdempotencyKey,
      },
      now,
    );

    return {
      conversationId,
      requiresRequest: decision.requiresRequest,
      subjectStatus,
      message: sent,
    };
  }

  async openDirectConversation(
    actorSession: ValidatedSessionContext,
    input: { targetUserId?: string; targetUsername?: string },
    now: Date = new Date(),
  ) {
    await this.policyService.assertMessagingAccountEligible(actorSession.userId, "messaging", now);

    const target = await this.resolveRecipientByIdentifier({
      recipientUserId: input.targetUserId,
      recipientUsername: input.targetUsername,
    });
    if (!target) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "RECIPIENT_NOT_FOUND",
        message: "Member could not be found.",
      });
    }

    const decision = await this.policyService.evaluateDirectContact(
      actorSession.userId,
      target.id,
      "direct_im",
      now,
    );
    if (!decision.allowed) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: `MESSAGING_${decision.reasonCode.toUpperCase()}`,
        message: decision.message,
      });
    }

    const pairKey = buildDirectPairKey(actorSession.userId, target.id);
    const existing = await this.dbHandle.db
      .select()
      .from(conversations)
      .where(eq(conversations.directPairKey, pairKey))
      .limit(1);

    if (existing[0]) {
      await this.dbHandle.db
        .update(conversationParticipants)
        .set({ folder: "inbox", updatedAt: now })
        .where(
          and(
            eq(conversationParticipants.conversationId, existing[0].id),
            eq(conversationParticipants.userId, actorSession.userId),
            eq(conversationParticipants.folder, "archived"),
          ),
        );
      return {
        conversationId: existing[0].id,
        created: false,
        requiresRequest: decision.requiresRequest,
      };
    }

    const conversationId = randomUUID();
    await withTransaction(this.dbHandle.db, async (tx) => {
      const inserted = await tx
        .insert(conversations)
        .values({
          id: conversationId,
          conversationType: "direct_im",
          directPairKey: pairKey,
          status: "active",
          requestState: decision.requiresRequest ? "pending_request" : "accepted",
          createdByUserId: actorSession.userId,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing()
        .returning({ id: conversations.id });

      if (inserted.length > 0) {
        await tx.insert(conversationParticipants).values([
          {
            conversationId,
            userId: actorSession.userId,
            role: "owner",
            membershipStatus: "active",
            folder: "inbox",
            joinedAt: now,
            updatedAt: now,
          },
          {
            conversationId,
            userId: target.id,
            role: "member",
            membershipStatus: "active",
            folder: decision.requiresRequest ? "requests" : "inbox",
            joinedAt: now,
            updatedAt: now,
          },
        ]);
      }
    });

    const [finalRow] = await this.dbHandle.db
      .select({ id: conversations.id })
      .from(conversations)
      .where(eq(conversations.directPairKey, pairKey))
      .limit(1);

    return {
      conversationId: finalRow?.id ?? conversationId,
      created: true,
      requiresRequest: decision.requiresRequest,
    };
  }

  async sendMessage(
    actorSession: ValidatedSessionContext,
    conversationId: string,
    input: {
      body: string;
      attachmentMediaIds?: string[];
      clientIdempotencyKey?: string;
    },
    now: Date = new Date(),
  ) {
    await this.policyService.assertMessagingAccountEligible(actorSession.userId, "messaging", now);
    const limits = await this.getActiveLimits();
    const { conversation, participant } = await this.assertActiveParticipant(
      actorSession.userId,
      conversationId,
    );

    if (conversation.status !== "active") {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "CONVERSATION_LOCKED",
        message: "This conversation cannot accept new messages.",
      });
    }

    let recipientForModeration: string | undefined;
    if (
      conversation.conversationType === "private_mail" ||
      conversation.conversationType === "direct_im"
    ) {
      const peers = await this.dbHandle.db
        .select({ userId: conversationParticipants.userId })
        .from(conversationParticipants)
        .where(
          and(
            eq(conversationParticipants.conversationId, conversationId),
            eq(conversationParticipants.membershipStatus, "active"),
            ne(conversationParticipants.userId, actorSession.userId),
          ),
        );
      if (peers[0]) {
        recipientForModeration = peers[0].userId;
        if (await this.profileVisibility.isBlockedBetween(actorSession.userId, peers[0].userId)) {
          throw new AuthApiError({
            statusCode: HttpStatus.FORBIDDEN,
            code: "MESSAGING_BLOCKED",
            message: "You cannot send messages to this account.",
          });
        }
        const directCheck = await this.policyService.evaluateDirectContact(
          actorSession.userId,
          peers[0].userId,
          conversation.conversationType === "private_mail" ? "private_mail" : "direct_im",
          now,
        );
        if (
          !directCheck.allowed &&
          (directCheck.reasonCode === "minor_communication_restricted" ||
            directCheck.reasonCode === "blocked" ||
            directCheck.reasonCode === "sender_ineligible" ||
            directCheck.reasonCode === "target_unavailable")
        ) {
          throw new AuthApiError({
            statusCode: HttpStatus.FORBIDDEN,
            code: `MESSAGING_${directCheck.reasonCode.toUpperCase()}`,
            message: directCheck.message,
          });
        }
      }
    }

    const idemKey = input.clientIdempotencyKey?.trim() || `srv-${randomUUID()}`;
    const [existing] = await this.dbHandle.db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, conversationId),
          eq(messages.senderUserId, actorSession.userId),
          eq(messages.clientIdempotencyKey, idemKey),
        ),
      )
      .limit(1);
    if (existing) {
      return {
        id: existing.id,
        conversationId,
        seq: existing.seq,
        status: existing.status,
        createdAt: existing.createdAt,
        deduplicated: true,
      };
    }

    const maxBodyLen =
      conversation.conversationType === "private_mail"
        ? limits.maxMailBodyChars
        : limits.maxImBodyChars;
    const bodyText = sanitizePlainText(input.body);
    if (!bodyText || bodyText.length > maxBodyLen) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_MESSAGE_BODY",
        message: `Message body must be between 1 and ${maxBodyLen} characters.`,
      });
    }

    const attachmentIds = await this.validateAttachmentMediaIds(
      actorSession.userId,
      input.attachmentMediaIds,
      limits,
    );

    const messageId = randomUUID();
    const sealed = this.sealBody(conversationId, messageId, bodyText);
    const modContentType =
      conversation.conversationType === "group_chat" ||
      conversation.conversationType === "community_chat"
        ? "group_message"
        : "private_message";

    const modResult = await this.moderationGateway.submitContentForModeration(
      actorSession,
      {
        contentType: modContentType,
        externalRefId: `message:${messageId}`,
        text: bodyText,
        visibilityScope:
          conversation.conversationType === "group_chat" ||
          conversation.conversationType === "community_chat"
            ? "group_member"
            : "private",
        recipientUserId: recipientForModeration,
        assessSynchronously: true,
      },
      now,
    );

    // Fail-closed retention: ordinary active conversations do NOT receive an automatic
    // 90-day expiry timestamp unless an owner-approved retention schedule is explicitly
    // enabled (`messageBodyPurgeEnabled = true` AND `defaultRetentionDays !== null`).
    const retentionExpiresAt =
      limits.messageBodyPurgeEnabled && limits.defaultRetentionDays !== null
        ? new Date(now.getTime() + limits.defaultRetentionDays * 86_400_000)
        : null;

    const inserted = await withTransaction(this.dbHandle.db, async (tx) => {
      const convRows = await tx.execute(
        sql`SELECT id, last_seq FROM app.conversations WHERE id = ${conversationId}::uuid FOR UPDATE`,
      );
      const locked = convRows.rows[0] as { id: string; last_seq: number } | undefined;
      if (!locked) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "CONVERSATION_NOT_FOUND",
          message: "Conversation not found.",
        });
      }
      const nextSeq = Number(locked.last_seq) + 1;

      await tx
        .update(conversations)
        .set({ lastSeq: nextSeq, updatedAt: now })
        .where(eq(conversations.id, conversationId));

      await tx.insert(messages).values({
        id: messageId,
        conversationId,
        seq: nextSeq,
        clientIdempotencyKey: idemKey,
        senderUserId: actorSession.userId,
        status: "pending_moderation",
        moderationItemId: modResult.itemId,
        hasAttachments: attachmentIds.length > 0,
        attachmentCount: attachmentIds.length,
        contentSha256: sealed.contentSha256,
        retentionExpiresAt,
        createdAt: now,
        updatedAt: now,
      });

      await tx.insert(messageBodies).values({
        messageId,
        encryptionVersion: 1,
        keyVersion: sealed.keyVersion,
        bodyCiphertext: sealed.ciphertext,
        bodyFormat: "plain_text",
        charCount: bodyText.length,
        createdAt: now,
        updatedAt: now,
      });

      if (attachmentIds.length > 0) {
        await tx.insert(messageAttachments).values(
          attachmentIds.map((mediaObjectId, idx) => ({
            id: randomUUID(),
            messageId,
            conversationId,
            mediaObjectId,
            sortOrder: idx,
            createdAt: now,
          })),
        );
      }

      if (nextSeq > participant.lastReadSeq) {
        await tx
          .update(conversationParticipants)
          .set({
            lastReadSeq: nextSeq,
            lastDeliveredSeq: Math.max(participant.lastDeliveredSeq, nextSeq),
            isMarkedUnread: false,
            updatedAt: now,
          })
          .where(
            and(
              eq(conversationParticipants.conversationId, conversationId),
              eq(conversationParticipants.userId, actorSession.userId),
            ),
          );
      }

      if (
        modResult.lifecycleState !== "pending_automated_assessment" &&
        modResult.lifecycleState !== "pending_human_review"
      ) {
        await applyPhase8ModerationOutcomeInTx(tx, {
          moderationItemId: modResult.itemId,
          targetState: modResult.lifecycleState,
          searchHmacSecret: this.keyRingConfig.searchHmacSecret,
          now,
        });
      }

      const [finalMsg] = await tx
        .select()
        .from(messages)
        .where(eq(messages.id, messageId))
        .limit(1);

      return finalMsg!;
    });

    return {
      id: inserted.id,
      conversationId,
      seq: inserted.seq,
      senderUserId: actorSession.userId,
      status: inserted.status,
      body: bodyText,
      hasAttachments: inserted.hasAttachments,
      createdAt: inserted.createdAt,
      approvedAt: inserted.approvedAt,
      deduplicated: false,
    };
  }

  async getConversationDetail(userId: string, conversationId: string) {
    const { conversation, participant } = await this.assertActiveParticipant(
      userId,
      conversationId,
    );
    const blockedPeers = await this.getBlockedPeerSet(userId);

    const members = await this.dbHandle.db
      .select({
        userId: conversationParticipants.userId,
        role: conversationParticipants.role,
        joinedAt: conversationParticipants.joinedAt,
        lastDeliveredSeq: conversationParticipants.lastDeliveredSeq,
        lastReadSeq: conversationParticipants.lastReadSeq,
        username: users.username,
        displayName: users.displayName,
        readReceiptsEnabled: privacySettings.readReceiptsEnabled,
      })
      .from(conversationParticipants)
      .innerJoin(users, eq(users.id, conversationParticipants.userId))
      .leftJoin(profiles, eq(profiles.userId, users.id))
      .leftJoin(privacySettings, eq(privacySettings.userId, users.id))
      .where(
        and(
          eq(conversationParticipants.conversationId, conversationId),
          eq(conversationParticipants.membershipStatus, "active"),
        ),
      )
      .orderBy(asc(conversationParticipants.joinedAt));

    const subject =
      conversation.subjectStatus === "approved" || conversation.createdByUserId === userId
        ? this.unsealSubject(conversationId, conversation)
        : conversation.subjectStatus === "pending_moderation"
          ? "[Pending Safety Check]"
          : "[Subject Removed]";

    return {
      id: conversation.id,
      type: conversation.conversationType,
      status: conversation.status,
      title: conversation.title,
      subject,
      subjectStatus: conversation.subjectStatus,
      communityId: conversation.communityId,
      myRole: participant.role,
      folder: participant.folder,
      lastSeq: conversation.lastSeq,
      lastReadSeq: participant.lastReadSeq,
      lastDeliveredSeq: participant.lastDeliveredSeq,
      participants: members.map((m) => ({
        userId: m.userId,
        username: m.username,
        displayName: m.displayName ?? m.username,
        role: m.role,
        joinedAt: m.joinedAt,
        isBlocked: blockedPeers.has(m.userId),
        lastDeliveredSeq: blockedPeers.has(m.userId) ? 0 : m.lastDeliveredSeq,
        lastReadSeq:
          !blockedPeers.has(m.userId) && (m.userId === userId || m.readReceiptsEnabled)
            ? m.lastReadSeq
            : 0,
      })),
    };
  }

  async getConversationMessages(
    userId: string,
    conversationId: string,
    options: { beforeSeq?: number; afterSeq?: number; limit?: number } = {},
  ) {
    const { conversation, participant } = await this.assertActiveParticipant(
      userId,
      conversationId,
    );
    const limit = Math.max(1, Math.min(options.limit ?? 50, 100));
    const blockedPeers = await this.getBlockedPeerSet(userId);
    const floorSeq = Math.max(participant.clearedBeforeSeq, participant.historyVisibleFromSeq);

    const conditions = [eq(messages.conversationId, conversationId), gt(messages.seq, floorSeq)];
    if (options.beforeSeq !== undefined && Number.isInteger(options.beforeSeq)) {
      conditions.push(lt(messages.seq, options.beforeSeq));
    }
    if (options.afterSeq !== undefined && Number.isInteger(options.afterSeq)) {
      conditions.push(gt(messages.seq, options.afterSeq));
    }

    const rawRows = await this.dbHandle.db
      .select({
        id: messages.id,
        seq: messages.seq,
        senderUserId: messages.senderUserId,
        senderUsername: users.username,
        senderDisplayName: users.displayName,
        status: messages.status,
        hasAttachments: messages.hasAttachments,
        createdAt: messages.createdAt,
        approvedAt: messages.approvedAt,
        bodyCiphertext: messageBodies.bodyCiphertext,
        keyVersion: messageBodies.keyVersion,
        hiddenForMe: messageParticipantVisibility.hiddenAt,
      })
      .from(messages)
      .innerJoin(users, eq(users.id, messages.senderUserId))
      .leftJoin(profiles, eq(profiles.userId, users.id))
      .leftJoin(messageBodies, eq(messageBodies.messageId, messages.id))
      .leftJoin(
        messageParticipantVisibility,
        and(
          eq(messageParticipantVisibility.messageId, messages.id),
          eq(messageParticipantVisibility.userId, userId),
        ),
      )
      .where(and(...conditions))
      .orderBy(options.afterSeq !== undefined ? asc(messages.seq) : desc(messages.seq))
      .limit(limit);

    const ordered = options.afterSeq !== undefined ? rawRows : [...rawRows].reverse();

    const visibleMsgIds = ordered
      .filter((r) => !r.hiddenForMe && (r.status === "approved" || r.senderUserId === userId))
      .map((r) => r.id);

    const attRows =
      visibleMsgIds.length > 0
        ? await this.dbHandle.db
            .select({
              messageId: messageAttachments.messageId,
              mediaObjectId: messageAttachments.mediaObjectId,
              sortOrder: messageAttachments.sortOrder,
              modState: moderationItems.lifecycleState,
            })
            .from(messageAttachments)
            .innerJoin(mediaObjects, eq(mediaObjects.id, messageAttachments.mediaObjectId))
            .leftJoin(moderationItems, eq(moderationItems.id, mediaObjects.moderationItemId))
            .where(inArray(messageAttachments.messageId, visibleMsgIds))
            .orderBy(asc(messageAttachments.sortOrder))
        : [];

    const attByMsg = new Map<string, Array<{ mediaObjectId: string; status: string }>>();
    for (const a of attRows) {
      const list = attByMsg.get(a.messageId) ?? [];
      list.push({
        mediaObjectId: a.mediaObjectId,
        status: a.modState ?? "pending_automated_scan",
      });
      attByMsg.set(a.messageId, list);
    }

    const items = [];
    for (const r of ordered) {
      if (r.hiddenForMe) continue;

      const isSender = r.senderUserId === userId;
      if (!isSender && r.status !== "approved") {
        if (r.status === "removed") {
          items.push({
            id: r.id,
            seq: r.seq,
            senderUserId: r.senderUserId,
            senderUsername: r.senderUsername,
            senderDisplayName: r.senderDisplayName ?? r.senderUsername,
            status: "removed",
            body: "[Message removed by moderation]",
            redacted: true,
            attachments: [],
            createdAt: r.createdAt,
            approvedAt: r.approvedAt,
          });
        }
        continue;
      }

      if (
        !isSender &&
        blockedPeers.has(r.senderUserId) &&
        (conversation.conversationType === "group_chat" ||
          conversation.conversationType === "community_chat")
      ) {
        items.push({
          id: r.id,
          seq: r.seq,
          senderUserId: r.senderUserId,
          senderUsername: r.senderUsername,
          senderDisplayName: r.senderDisplayName ?? r.senderUsername,
          status: r.status,
          body: "[Blocked user message hidden]",
          redacted: true,
          attachments: [],
          createdAt: r.createdAt,
          approvedAt: r.approvedAt,
        });
        continue;
      }

      const body = this.unsealBody(conversationId, r.id, {
        bodyCiphertext: r.bodyCiphertext,
        keyVersion: r.keyVersion,
      });

      const attachments = (attByMsg.get(r.id) ?? []).filter(
        (a) => a.status === "approved" || isSender,
      );

      items.push({
        id: r.id,
        seq: r.seq,
        senderUserId: r.senderUserId,
        senderUsername: r.senderUsername,
        senderDisplayName: r.senderDisplayName ?? r.senderUsername,
        status: r.status,
        body: body ?? "",
        redacted: false,
        attachments,
        createdAt: r.createdAt,
        approvedAt: r.approvedAt,
      });
    }

    return {
      conversationId,
      items,
      hasMore: rawRows.length === limit,
      oldestSeq: ordered[0]?.seq ?? null,
      newestSeq: ordered[ordered.length - 1]?.seq ?? null,
    };
  }

  async searchConversationMessages(userId: string, conversationId: string, query: string) {
    const { participant } = await this.assertActiveParticipant(userId, conversationId);
    const tokens = computeMessageSearchTokens(
      conversationId,
      query,
      this.keyRingConfig.searchHmacSecret,
    );
    if (tokens.length === 0) {
      return { conversationId, query, items: [] };
    }

    const blockedPeers = await this.getBlockedPeerSet(userId);
    const floorSeq = Math.max(participant.clearedBeforeSeq, participant.historyVisibleFromSeq);

    const matchedIds = await this.dbHandle.db
      .select({ messageId: messageSearchTokens.messageId })
      .from(messageSearchTokens)
      .where(
        and(
          eq(messageSearchTokens.conversationId, conversationId),
          inArray(messageSearchTokens.tokenHmac, tokens),
        ),
      )
      .groupBy(messageSearchTokens.messageId)
      .having(sql`count(distinct ${messageSearchTokens.tokenHmac}) = ${tokens.length}`)
      .limit(50);

    if (matchedIds.length === 0) {
      return { conversationId, query, items: [] };
    }

    const rows = await this.dbHandle.db
      .select({
        id: messages.id,
        seq: messages.seq,
        senderUserId: messages.senderUserId,
        senderUsername: users.username,
        status: messages.status,
        createdAt: messages.createdAt,
        bodyCiphertext: messageBodies.bodyCiphertext,
        keyVersion: messageBodies.keyVersion,
        hiddenForMe: messageParticipantVisibility.hiddenAt,
      })
      .from(messages)
      .innerJoin(users, eq(users.id, messages.senderUserId))
      .leftJoin(messageBodies, eq(messageBodies.messageId, messages.id))
      .leftJoin(
        messageParticipantVisibility,
        and(
          eq(messageParticipantVisibility.messageId, messages.id),
          eq(messageParticipantVisibility.userId, userId),
        ),
      )
      .where(
        and(
          inArray(
            messages.id,
            matchedIds.map((m) => m.messageId),
          ),
          eq(messages.status, "approved"),
          gt(messages.seq, floorSeq),
        ),
      )
      .orderBy(desc(messages.seq))
      .limit(50);

    return {
      conversationId,
      query,
      items: rows
        .filter((r) => !r.hiddenForMe && !blockedPeers.has(r.senderUserId))
        .map((r) => ({
          id: r.id,
          seq: r.seq,
          senderUserId: r.senderUserId,
          senderUsername: r.senderUsername,
          body:
            this.unsealBody(conversationId, r.id, {
              bodyCiphertext: r.bodyCiphertext,
              keyVersion: r.keyVersion,
            }) ?? "",
          createdAt: r.createdAt,
        })),
    };
  }

  async acknowledgeConversation(
    userId: string,
    conversationId: string,
    input: { deliveredSeq?: number; readSeq?: number; markUnread?: boolean },
    now: Date = new Date(),
  ) {
    const { conversation, participant } = await this.assertActiveParticipant(
      userId,
      conversationId,
    );

    if (input.markUnread) {
      await this.dbHandle.db
        .update(conversationParticipants)
        .set({ isMarkedUnread: true, updatedAt: now })
        .where(
          and(
            eq(conversationParticipants.conversationId, conversationId),
            eq(conversationParticipants.userId, userId),
          ),
        );
      return {
        conversationId,
        lastDeliveredSeq: participant.lastDeliveredSeq,
        lastReadSeq: participant.lastReadSeq,
        isMarkedUnread: true,
      };
    }

    const boundedDelivered =
      input.deliveredSeq !== undefined
        ? Math.min(conversation.lastSeq, Math.max(participant.lastDeliveredSeq, input.deliveredSeq))
        : participant.lastDeliveredSeq;
    const boundedRead =
      input.readSeq !== undefined
        ? Math.min(conversation.lastSeq, Math.max(participant.lastReadSeq, input.readSeq))
        : participant.lastReadSeq;
    const finalDelivered = Math.max(boundedDelivered, boundedRead);

    await this.dbHandle.db
      .update(conversationParticipants)
      .set({
        lastDeliveredSeq: finalDelivered,
        lastReadSeq: boundedRead,
        isMarkedUnread: false,
        updatedAt: now,
      })
      .where(
        and(
          eq(conversationParticipants.conversationId, conversationId),
          eq(conversationParticipants.userId, userId),
        ),
      );

    const [priv] = await this.dbHandle.db
      .select({ readReceiptsEnabled: privacySettings.readReceiptsEnabled })
      .from(privacySettings)
      .where(eq(privacySettings.userId, userId))
      .limit(1);

    await this.dbHandle.db.insert(realtimeOutboxEvents).values({
      eventType: "message.receipt",
      targetRoom: `conv:${conversationId}`,
      payloadJson: {
        conversationId,
        userId,
        deliveredSeq: finalDelivered,
        readSeq: priv?.readReceiptsEnabled ? boundedRead : null,
      },
      createdAt: now,
    });

    return {
      conversationId,
      lastDeliveredSeq: finalDelivered,
      lastReadSeq: boundedRead,
    };
  }

  async updateFolderState(
    userId: string,
    conversationId: string,
    action: "archive" | "unarchive" | "accept_request" | "decline_request",
    now: Date = new Date(),
  ) {
    const { conversation, participant } = await this.assertActiveParticipant(
      userId,
      conversationId,
    );

    if (action === "accept_request") {
      await this.dbHandle.db
        .update(conversationParticipants)
        .set({ folder: "inbox", updatedAt: now })
        .where(
          and(
            eq(conversationParticipants.conversationId, conversationId),
            eq(conversationParticipants.userId, userId),
          ),
        );
      await this.dbHandle.db
        .update(conversations)
        .set({ requestState: "accepted", updatedAt: now })
        .where(eq(conversations.id, conversationId));
      return { conversationId, folder: "inbox" };
    }

    if (action === "decline_request") {
      await this.dbHandle.db
        .update(conversationParticipants)
        .set({
          folder: "archived",
          membershipStatus: "left",
          clearedBeforeSeq: conversation.lastSeq,
          leftAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(conversationParticipants.conversationId, conversationId),
            eq(conversationParticipants.userId, userId),
          ),
        );
      await this.dbHandle.db
        .update(conversations)
        .set({ requestState: "declined", updatedAt: now })
        .where(eq(conversations.id, conversationId));
      return { conversationId, folder: "archived", declined: true };
    }

    const nextFolder: MailFolder = action === "archive" ? "archived" : "inbox";
    if (participant.folder !== nextFolder) {
      await this.dbHandle.db
        .update(conversationParticipants)
        .set({ folder: nextFolder, updatedAt: now })
        .where(
          and(
            eq(conversationParticipants.conversationId, conversationId),
            eq(conversationParticipants.userId, userId),
          ),
        );
    }
    return { conversationId, folder: nextFolder };
  }

  async deleteMyCopy(
    userId: string,
    conversationId: string,
    messageId?: string,
    now: Date = new Date(),
  ) {
    const { conversation } = await this.assertActiveParticipant(userId, conversationId);

    if (messageId) {
      const [msg] = await this.dbHandle.db
        .select({ id: messages.id })
        .from(messages)
        .where(and(eq(messages.id, messageId), eq(messages.conversationId, conversationId)))
        .limit(1);
      if (!msg) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "MESSAGE_NOT_FOUND",
          message: "Message not found.",
        });
      }
      await this.dbHandle.db
        .insert(messageParticipantVisibility)
        .values({
          messageId,
          userId,
          hiddenAt: now,
        })
        .onConflictDoNothing();
      return {
        scope: "single_message",
        conversationId,
        messageId,
        note: "Removed from your copy only. Other participants retain their copies.",
      };
    }

    await this.dbHandle.db
      .update(conversationParticipants)
      .set({
        clearedBeforeSeq: conversation.lastSeq,
        folder: "archived",
        updatedAt: now,
      })
      .where(
        and(
          eq(conversationParticipants.conversationId, conversationId),
          eq(conversationParticipants.userId, userId),
        ),
      );

    return {
      scope: "conversation",
      conversationId,
      clearedBeforeSeq: conversation.lastSeq,
      note: "Cleared from your copy only. Other participants retain their copies.",
    };
  }

  async listDrafts(userId: string) {
    const rows = await this.dbHandle.db
      .select()
      .from(messageDrafts)
      .where(eq(messageDrafts.authorUserId, userId))
      .orderBy(desc(messageDrafts.updatedAt))
      .limit(50);

    return rows.map((d) => {
      let subject = "";
      let body = "";
      try {
        if (d.subjectCiphertext) {
          subject = unsealMessageText({
            ciphertext: d.subjectCiphertext,
            keyVersion: d.keyVersion,
            scope: "draft_subject",
            ownerOrConversationId: userId,
            recordId: d.id,
            keyRing: this.keyRingConfig,
          });
        }
        body = unsealMessageText({
          ciphertext: d.bodyCiphertext,
          keyVersion: d.keyVersion,
          scope: "draft_body",
          ownerOrConversationId: userId,
          recordId: d.id,
          keyRing: this.keyRingConfig,
        });
      } catch {
        // Ignore undecryptable draft
      }
      return {
        id: d.id,
        recipientUserId: d.recipientUserId,
        conversationId: d.conversationId,
        subject,
        body,
        updatedAt: d.updatedAt,
      };
    });
  }

  async saveDraft(
    userId: string,
    input: {
      draftId?: string;
      recipientUserId?: string;
      conversationId?: string;
      subject?: string;
      body: string;
    },
    now: Date = new Date(),
  ) {
    const draftId = input.draftId ?? randomUUID();
    const subjectText = sanitizePlainText(input.subject ?? "");
    const bodyText = sanitizePlainText(input.body);

    const sealedBody = sealMessageText({
      plaintext: bodyText,
      scope: "draft_body",
      ownerOrConversationId: userId,
      recordId: draftId,
      keyRing: this.keyRingConfig,
    });
    const sealedSubject = subjectText
      ? sealMessageText({
          plaintext: subjectText,
          scope: "draft_subject",
          ownerOrConversationId: userId,
          recordId: draftId,
          keyRing: this.keyRingConfig,
        })
      : null;

    if (input.draftId) {
      const updated = await this.dbHandle.db
        .update(messageDrafts)
        .set({
          recipientUserId: input.recipientUserId ?? null,
          conversationId: input.conversationId ?? null,
          subjectCiphertext: sealedSubject?.ciphertext ?? null,
          bodyCiphertext: sealedBody.ciphertext,
          keyVersion: sealedBody.keyVersion,
          updatedAt: now,
        })
        .where(and(eq(messageDrafts.id, input.draftId), eq(messageDrafts.authorUserId, userId)))
        .returning({ id: messageDrafts.id });
      if (updated.length > 0) {
        return { id: draftId, updatedAt: now };
      }
    }

    await this.dbHandle.db.insert(messageDrafts).values({
      id: draftId,
      authorUserId: userId,
      recipientUserId: input.recipientUserId ?? null,
      conversationId: input.conversationId ?? null,
      draftKind: "private_mail",
      subjectCiphertext: sealedSubject?.ciphertext ?? null,
      bodyCiphertext: sealedBody.ciphertext,
      keyVersion: sealedBody.keyVersion,
      createdAt: now,
      updatedAt: now,
    });

    return { id: draftId, updatedAt: now };
  }

  async deleteDraft(userId: string, draftId: string) {
    await this.dbHandle.db
      .delete(messageDrafts)
      .where(and(eq(messageDrafts.id, draftId), eq(messageDrafts.authorUserId, userId)));
    return { deleted: true };
  }

  async createGroupChat(
    actorSession: ValidatedSessionContext,
    input: { title: string; inviteUserIds?: string[]; inviteUsernames?: string[] },
    now: Date = new Date(),
  ) {
    await this.policyService.assertMessagingAccountEligible(actorSession.userId, "messaging", now);
    const limits = await this.getActiveLimits();

    const title = sanitizePlainText(input.title);
    if (!title || title.length > 100) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_GROUP_TITLE",
        message: "Group chat title must be between 1 and 100 characters.",
      });
    }

    const conversationId = randomUUID();
    const titleMod = await this.moderationGateway.submitContentForModeration(
      actorSession,
      {
        contentType: "group_chat_name",
        externalRefId: `group_chat_name:${conversationId}`,
        text: title,
        visibilityScope: "group_member",
        assessSynchronously: true,
      },
      now,
    );

    const subjectStatus =
      titleMod.lifecycleState === "approved"
        ? "approved"
        : titleMod.lifecycleState === "rejected"
          ? "rejected"
          : titleMod.lifecycleState === "quarantined"
            ? "quarantined"
            : "pending_moderation";

    if (subjectStatus === "rejected" || subjectStatus === "quarantined") {
      throw new AuthApiError({
        statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
        code: "GROUP_TITLE_MODERATION_BLOCKED",
        message: "Group chat title did not pass safety checks.",
      });
    }

    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx.insert(conversations).values({
        id: conversationId,
        conversationType: "group_chat",
        status: "active",
        title,
        titleModerationItemId: titleMod.itemId,
        subjectModerationItemId: titleMod.itemId,
        subjectStatus,
        maxParticipants: limits.maxGroupParticipants,
        createdByUserId: actorSession.userId,
        createdAt: now,
        updatedAt: now,
      });

      await tx.insert(conversationParticipants).values({
        conversationId,
        userId: actorSession.userId,
        role: "owner",
        membershipStatus: "active",
        folder: "inbox",
        joinedAt: now,
        updatedAt: now,
      });
    });

    const targetIds = new Set<string>(input.inviteUserIds ?? []);
    if (input.inviteUsernames && input.inviteUsernames.length > 0) {
      const lowered = input.inviteUsernames.map((u) => u.trim().toLowerCase()).filter(Boolean);
      if (lowered.length > 0) {
        const found = await this.dbHandle.db
          .select({ id: users.id })
          .from(users)
          .where(inArray(users.usernameNormalized, lowered));
        for (const f of found) targetIds.add(f.id);
      }
    }

    const inviteResults: Array<{ userId: string; status: string; reason?: string }> = [];
    for (const targetId of targetIds) {
      if (targetId === actorSession.userId) continue;
      try {
        await this.inviteToGroupChat(
          actorSession,
          conversationId,
          { inviteeUserId: targetId },
          now,
        );
        inviteResults.push({ userId: targetId, status: "invited" });
      } catch (err) {
        inviteResults.push({
          userId: targetId,
          status: "skipped",
          reason: err instanceof AuthApiError ? err.code : "INVITE_FAILED",
        });
      }
    }

    return { conversationId, title, subjectStatus, invitations: inviteResults };
  }

  async updateGroupChatSettings(
    actorSession: ValidatedSessionContext,
    conversationId: string,
    input: { title?: string },
    now: Date = new Date(),
  ) {
    const { conversation, participant } = await this.assertActiveParticipant(
      actorSession.userId,
      conversationId,
    );
    if (conversation.conversationType !== "group_chat") {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "NOT_A_GROUP_CHAT",
        message: "Only group chats support group settings.",
      });
    }
    if (participant.role !== "owner" && participant.role !== "admin") {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "GROUP_ROLE_REQUIRED",
        message: "Only the group owner or an admin can update group settings.",
      });
    }

    if (input.title !== undefined) {
      const title = sanitizePlainText(input.title);
      if (!title || title.length > 100) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "INVALID_GROUP_TITLE",
          message: "Group chat title must be between 1 and 100 characters.",
        });
      }
      const mod = await this.moderationGateway.submitContentForModeration(
        actorSession,
        {
          contentType: "group_chat_name",
          externalRefId: `group_chat_name:${conversationId}`,
          text: title,
          visibilityScope: "group_member",
          assessSynchronously: true,
        },
        now,
      );
      if (mod.lifecycleState === "rejected" || mod.lifecycleState === "quarantined") {
        throw new AuthApiError({
          statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
          code: "GROUP_TITLE_MODERATION_BLOCKED",
          message: "Group chat title did not pass safety checks.",
        });
      }
      await this.dbHandle.db
        .update(conversations)
        .set({
          title,
          titleModerationItemId: mod.itemId,
          subjectModerationItemId: mod.itemId,
          subjectStatus: mod.lifecycleState === "approved" ? "approved" : "pending_moderation",
          updatedAt: now,
        })
        .where(eq(conversations.id, conversationId));
    }

    return { conversationId, updated: true };
  }

  async inviteToGroupChat(
    actorSession: ValidatedSessionContext,
    conversationId: string,
    input: { inviteeUserId?: string; inviteeUsername?: string },
    now: Date = new Date(),
  ) {
    await this.policyService.assertMessagingAccountEligible(actorSession.userId, "messaging", now);
    const { conversation, participant } = await this.assertActiveParticipant(
      actorSession.userId,
      conversationId,
    );
    if (conversation.conversationType !== "group_chat") {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "NOT_A_GROUP_CHAT",
        message: "Invitations are only valid for group chats.",
      });
    }
    if (participant.role !== "owner" && participant.role !== "admin") {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "GROUP_ROLE_REQUIRED",
        message: "Only group owners or admins can invite members.",
      });
    }

    const invitee = await this.resolveRecipientByIdentifier({
      recipientUserId: input.inviteeUserId,
      recipientUsername: input.inviteeUsername,
    });
    if (!invitee) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "USER_NOT_FOUND",
        message: "Invited user could not be found.",
      });
    }

    const activeMembers = await this.dbHandle.db
      .select({ userId: conversationParticipants.userId })
      .from(conversationParticipants)
      .where(
        and(
          eq(conversationParticipants.conversationId, conversationId),
          eq(conversationParticipants.membershipStatus, "active"),
        ),
      );

    if (activeMembers.some((m) => m.userId === invitee.id)) {
      throw new AuthApiError({
        statusCode: HttpStatus.CONFLICT,
        code: "ALREADY_MEMBER",
        message: "User is already a member of this group chat.",
      });
    }
    if (activeMembers.length >= conversation.maxParticipants) {
      throw new AuthApiError({
        statusCode: HttpStatus.CONFLICT,
        code: "GROUP_FULL",
        message: `Group chat cannot exceed ${conversation.maxParticipants} members.`,
      });
    }

    const decision = await this.policyService.evaluateInviteEligibility(
      actorSession.userId,
      invitee.id,
      "group_chat",
      { existingMemberIds: activeMembers.map((m) => m.userId) },
      now,
    );
    if (!decision.allowed) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: `GROUP_INVITE_${decision.reasonCode.toUpperCase()}`,
        message: decision.message,
      });
    }

    const inviteId = randomUUID();
    const expiresAt = new Date(now.getTime() + 7 * 86_400_000);

    await this.dbHandle.db.insert(groupChatInvitations).values({
      id: inviteId,
      conversationId,
      inviterUserId: actorSession.userId,
      inviteeUserId: invitee.id,
      status: "pending",
      expiresAt,
      createdAt: now,
    });

    await this.dbHandle.db.insert(realtimeOutboxEvents).values({
      eventType: "group.invitation",
      targetRoom: `user:${invitee.id}`,
      payloadJson: {
        invitationId: inviteId,
        conversationId,
        inviterUserId: actorSession.userId,
      },
      createdAt: now,
    });

    return { id: inviteId, conversationId, inviteeUserId: invitee.id, status: "pending" };
  }

  async listMyGroupInvitations(userId: string) {
    const rows = await this.dbHandle.db
      .select({
        id: groupChatInvitations.id,
        conversationId: groupChatInvitations.conversationId,
        inviterUserId: groupChatInvitations.inviterUserId,
        inviterUsername: users.username,
        status: groupChatInvitations.status,
        createdAt: groupChatInvitations.createdAt,
        expiresAt: groupChatInvitations.expiresAt,
        conversationTitle: conversations.title,
      })
      .from(groupChatInvitations)
      .innerJoin(conversations, eq(conversations.id, groupChatInvitations.conversationId))
      .innerJoin(users, eq(users.id, groupChatInvitations.inviterUserId))
      .where(
        and(
          eq(groupChatInvitations.inviteeUserId, userId),
          eq(groupChatInvitations.status, "pending"),
        ),
      )
      .orderBy(desc(groupChatInvitations.createdAt));

    return { items: rows };
  }

  async respondGroupInvitation(
    actorSession: ValidatedSessionContext,
    invitationId: string,
    decision: "accept" | "decline",
    now: Date = new Date(),
  ) {
    const [inv] = await this.dbHandle.db
      .select()
      .from(groupChatInvitations)
      .where(
        and(
          eq(groupChatInvitations.id, invitationId),
          eq(groupChatInvitations.inviteeUserId, actorSession.userId),
          eq(groupChatInvitations.status, "pending"),
        ),
      )
      .limit(1);

    if (!inv) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "INVITATION_NOT_FOUND",
        message: "Group invitation not found or already handled.",
      });
    }

    if (decision === "decline") {
      await this.dbHandle.db
        .update(groupChatInvitations)
        .set({ status: "declined", respondedAt: now })
        .where(eq(groupChatInvitations.id, invitationId));
      return { invitationId, status: "declined" };
    }

    await this.policyService.assertMessagingAccountEligible(actorSession.userId, "messaging", now);
    const [conv] = await this.dbHandle.db
      .select()
      .from(conversations)
      .where(eq(conversations.id, inv.conversationId))
      .limit(1);
    if (!conv || conv.status !== "active") {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "CONVERSATION_NOT_FOUND",
        message: "Group chat is no longer active.",
      });
    }

    const activeMembers = await this.dbHandle.db
      .select({ userId: conversationParticipants.userId })
      .from(conversationParticipants)
      .where(
        and(
          eq(conversationParticipants.conversationId, inv.conversationId),
          eq(conversationParticipants.membershipStatus, "active"),
        ),
      );

    if (activeMembers.length >= conv.maxParticipants) {
      throw new AuthApiError({
        statusCode: HttpStatus.CONFLICT,
        code: "GROUP_FULL",
        message: "This group chat has reached its maximum member limit.",
      });
    }

    const check = await this.policyService.evaluateInviteEligibility(
      inv.inviterUserId,
      actorSession.userId,
      "group_chat",
      { existingMemberIds: activeMembers.map((m) => m.userId) },
      now,
    );
    if (!check.allowed) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: `GROUP_JOIN_${check.reasonCode.toUpperCase()}`,
        message: check.message,
      });
    }

    const historyFromSeq = conv.historyPolicy === "from_join" ? conv.lastSeq : 0;

    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .update(groupChatInvitations)
        .set({ status: "accepted", respondedAt: now })
        .where(eq(groupChatInvitations.id, invitationId));

      await tx
        .insert(conversationParticipants)
        .values({
          conversationId: inv.conversationId,
          userId: actorSession.userId,
          role: "member",
          membershipStatus: "active",
          folder: "inbox",
          joinedAtSeq: conv.lastSeq,
          historyVisibleFromSeq: historyFromSeq,
          invitedByUserId: inv.inviterUserId,
          joinedAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [conversationParticipants.conversationId, conversationParticipants.userId],
          set: {
            membershipStatus: "active",
            role: "member",
            folder: "inbox",
            historyVisibleFromSeq: historyFromSeq,
            leftAt: null,
            removedByUserId: null,
            updatedAt: now,
          },
        });
    });

    return { invitationId, conversationId: inv.conversationId, status: "accepted" };
  }

  async setGroupMemberRole(
    actorSession: ValidatedSessionContext,
    conversationId: string,
    targetUserId: string,
    role: "admin" | "member",
    now: Date = new Date(),
  ) {
    const { conversation, participant } = await this.assertActiveParticipant(
      actorSession.userId,
      conversationId,
    );
    if (conversation.conversationType !== "group_chat") {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "NOT_A_GROUP_CHAT",
        message: "Only group chats support member roles.",
      });
    }
    if (participant.role !== "owner") {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "GROUP_OWNER_REQUIRED",
        message: "Only the group chat owner can change member roles.",
      });
    }
    if (targetUserId === actorSession.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "USE_OWNERSHIP_TRANSFER",
        message: "Use ownership transfer to step down as owner.",
      });
    }

    const updated = await this.dbHandle.db
      .update(conversationParticipants)
      .set({ role, updatedAt: now })
      .where(
        and(
          eq(conversationParticipants.conversationId, conversationId),
          eq(conversationParticipants.userId, targetUserId),
          eq(conversationParticipants.membershipStatus, "active"),
        ),
      )
      .returning({ userId: conversationParticipants.userId });

    if (updated.length === 0) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "MEMBER_NOT_FOUND",
        message: "Target member is not active in this group chat.",
      });
    }

    return { conversationId, userId: targetUserId, role };
  }

  async removeOrLeaveGroupMember(
    actorSession: ValidatedSessionContext,
    conversationId: string,
    targetUserId: string,
    now: Date = new Date(),
  ) {
    const { conversation, participant } = await this.assertActiveParticipant(
      actorSession.userId,
      conversationId,
    );
    if (conversation.conversationType !== "group_chat") {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "NOT_A_GROUP_CHAT",
        message: "Only group chats support member removal or leaving.",
      });
    }

    const isSelf = targetUserId === actorSession.userId;

    await withTransaction(this.dbHandle.db, async (tx) => {
      const rows = await tx.execute(
        sql`SELECT user_id, role FROM app.conversation_participants
            WHERE conversation_id = ${conversationId}::uuid AND membership_status = 'active'
            FOR UPDATE`,
      );
      const active = rows.rows as Array<{ user_id: string; role: ConversationParticipantRole }>;
      const targetRow = active.find((r) => r.user_id === targetUserId);
      if (!targetRow) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "MEMBER_NOT_FOUND",
          message: "Member not found in group chat.",
        });
      }

      if (!isSelf) {
        if (participant.role === "member") {
          throw new AuthApiError({
            statusCode: HttpStatus.FORBIDDEN,
            code: "GROUP_ROLE_REQUIRED",
            message: "Only group owners or admins can remove members.",
          });
        }
        if (participant.role === "admin" && targetRow.role !== "member") {
          throw new AuthApiError({
            statusCode: HttpStatus.FORBIDDEN,
            code: "GROUP_ANTI_ESCALATION",
            message: "Admins cannot remove the owner or other admins.",
          });
        }
      } else if (targetRow.role === "owner") {
        const otherOwners = active.filter((r) => r.role === "owner" && r.user_id !== targetUserId);
        if (otherOwners.length === 0 && active.length > 1) {
          throw new AuthApiError({
            statusCode: HttpStatus.CONFLICT,
            code: "LAST_OWNER_TRANSFER_REQUIRED",
            message: "Transfer group ownership to another member before leaving.",
          });
        }
      }

      await tx
        .update(conversationParticipants)
        .set({
          membershipStatus: isSelf ? "left" : "removed",
          leftAt: now,
          removedByUserId: isSelf ? null : actorSession.userId,
          updatedAt: now,
        })
        .where(
          and(
            eq(conversationParticipants.conversationId, conversationId),
            eq(conversationParticipants.userId, targetUserId),
          ),
        );
    });

    await this.realtimeBus.publishControl({
      type: "conversation.kicked",
      conversationId,
      userId: targetUserId,
      reason: isSelf ? "left_group" : "removed_from_group",
    });

    return { conversationId, userId: targetUserId, status: isSelf ? "left" : "removed" };
  }

  async transferGroupOwnership(
    actorSession: ValidatedSessionContext,
    conversationId: string,
    newOwnerUserId: string,
    now: Date = new Date(),
  ) {
    const { conversation, participant } = await this.assertActiveParticipant(
      actorSession.userId,
      conversationId,
    );
    if (conversation.conversationType !== "group_chat") {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "NOT_A_GROUP_CHAT",
        message: "Only group chats support ownership transfer.",
      });
    }
    if (participant.role !== "owner") {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "GROUP_OWNER_REQUIRED",
        message: "Only the current group owner can transfer ownership.",
      });
    }
    if (newOwnerUserId === actorSession.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_TRANSFER_TARGET",
        message: "You are already the owner.",
      });
    }

    await withTransaction(this.dbHandle.db, async (tx) => {
      const rows = await tx.execute(
        sql`SELECT user_id FROM app.conversation_participants
            WHERE conversation_id = ${conversationId}::uuid AND membership_status = 'active'
            FOR UPDATE`,
      );
      const active = rows.rows as Array<{ user_id: string }>;
      if (!active.some((r) => r.user_id === newOwnerUserId)) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "MEMBER_NOT_FOUND",
          message: "New owner must be an active member of this group chat.",
        });
      }

      await tx
        .update(conversationParticipants)
        .set({ role: "owner", updatedAt: now })
        .where(
          and(
            eq(conversationParticipants.conversationId, conversationId),
            eq(conversationParticipants.userId, newOwnerUserId),
          ),
        );

      await tx
        .update(conversationParticipants)
        .set({ role: "admin", updatedAt: now })
        .where(
          and(
            eq(conversationParticipants.conversationId, conversationId),
            eq(conversationParticipants.userId, actorSession.userId),
          ),
        );
    });

    return { conversationId, newOwnerUserId, previousOwnerNewRole: "admin" };
  }

  async reportMessagingResource(
    actorSession: ValidatedSessionContext,
    input: {
      resourceType: "message" | "conversation" | "group_chat";
      conversationId: string;
      messageId?: string;
      category: string;
      reasonText: string;
    },
    ctx: { requestId?: string },
    now: Date = new Date(),
  ) {
    const { conversation } = await this.assertActiveParticipant(
      actorSession.userId,
      input.conversationId,
    );

    let targetUserId: string = conversation.createdByUserId;
    let resourceId = input.conversationId;

    if (input.resourceType === "message") {
      if (!input.messageId) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "MESSAGE_ID_REQUIRED",
          message: "messageId is required when reporting a message.",
        });
      }
      const [msg] = await this.dbHandle.db
        .select({ id: messages.id, senderUserId: messages.senderUserId })
        .from(messages)
        .where(
          and(eq(messages.id, input.messageId), eq(messages.conversationId, input.conversationId)),
        )
        .limit(1);
      if (!msg) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "MESSAGE_NOT_FOUND",
          message: "Message not found.",
        });
      }
      targetUserId = msg.senderUserId;
      resourceId = msg.id;
    }

    const reasonText = sanitizePlainText(input.reasonText).slice(0, 2000);
    if (reasonText.length < 5) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "REASON_TOO_SHORT",
        message: "Please provide a brief description of the issue (at least 5 characters).",
      });
    }

    const validCategories = new Set([
      "targeted_abuse",
      "bullying",
      "harassment",
      "spam_abuse",
      "evasion",
      "sexual_exploitation_grooming",
      "prohibited_nsfw",
      "hate_speech_discrimination",
      "sexual_harassment",
      "doxxing",
      "extortion",
      "threats",
      "illegal_drug_distribution",
      "criminal_recruitment",
      "child_exploitation",
      "other_policy",
    ]);
    const category = validCategories.has(input.category) ? input.category : "other_policy";
    const severityClass =
      category === "child_exploitation" ||
      category === "sexual_exploitation_grooming" ||
      category === "threats" ||
      category === "extortion"
        ? "critical"
        : "moderate";
    const priority = severityClass === "critical" ? "critical" : "normal";

    const reportId = randomUUID();
    const caseId = randomUUID();
    const caseRef = `MSG-${now.getUTCFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`;

    await withTransaction(this.dbHandle.db, async (tx) => {
      await tx.insert(moderationCases).values({
        id: caseId,
        caseRef,
        subjectUserId: targetUserId,
        source: "user_report",
        violationCategory: category,
        severityClass,
        priority,
        status: "open",
        summary: `User report on ${input.resourceType} (${resourceId})`,
        createdByUserId: actorSession.userId,
        createdAt: now,
        updatedAt: now,
      });

      await tx.insert(moderationReports).values({
        id: reportId,
        caseId,
        reporterUserId: actorSession.userId,
        targetUserId,
        targetResourceType: input.resourceType,
        targetResourceId: resourceId,
        category,
        severityHint: severityClass,
        safeSummary: reasonText,
        status: "submitted",
        createdAt: now,
      });

      await recordAuditLog(tx, {
        category: "messaging.report.submitted",
        actorUserId: actorSession.userId,
        targetUserId,
        outcome: "success",
        requestId: ctx.requestId,
        sourceContext: "messaging_report",
        meta: {
          reportId,
          caseId,
          resourceType: input.resourceType,
          resourceId,
          category,
        },
      });
    });

    return { reportId, caseRef, status: "submitted" };
  }
}
