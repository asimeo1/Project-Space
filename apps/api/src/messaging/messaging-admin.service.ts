import { randomUUID } from "node:crypto";
import { HttpStatus } from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import {
  conversationParticipants,
  conversations,
  evidenceAccessHistory,
  groupChatInvitations,
  investigationAccessGrants,
  messageBodies,
  messages,
  messagingAdminActions,
  messagingConfig,
  moderationCases,
  moderationItems,
  moderationReports,
  realtimeOutboxEvents,
  unsealMessageText,
  users,
  type MessageKeyRingConfig,
} from "@retro-social/db";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lte,
  recordAuditLog,
  sql,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import { AuthApiError } from "../auth/auth.errors.js";
import { RbacService, type RbacRequestContext } from "../rbac/rbac.service.js";
import { RemovalPropagationService } from "../social/removal-propagation.service.js";

export interface Phase8AdminActor {
  userId: string;
  sessionId: string;
  privilegeTier: string;
  mfaVerifiedAt: Date | null;
  lastStepUpAt?: Date | null;
  requestId: string;
}

/**
 * Isolated Messaging Admin Service (12 admin views under `/v1/admin/messaging/*`).
 */
export class MessagingAdminService {
  private readonly keyRingConfig: MessageKeyRingConfig;

  constructor(
    private readonly dbHandle: DbHandle,
    config: ServerConfig,
    private readonly rbacService: RbacService,
    private readonly removalService: RemovalPropagationService,
  ) {
    this.keyRingConfig = {
      provider: config.messaging.encryption.provider,
      activeKeyVersion: config.messaging.encryption.activeKeyVersion,
      localKeyRing: config.messaging.encryption.localKeyRing,
      searchHmacSecret: config.messaging.searchHmacSecret,
    };
  }

  private async requireAuth(
    actor: Phase8AdminActor,
    requirement: {
      permission: string;
      requireStepUp?: boolean;
      investigationScope?: string;
      targetUserId?: string;
    },
  ) {
    const sessionLike = {
      userId: actor.userId,
      sessionId: actor.sessionId,
      sessionPrivilegeTier: actor.privilegeTier,
      privilegeTier: actor.privilegeTier,
      mfaVerifiedAt: actor.mfaVerifiedAt,
      lastStepUpAt: actor.lastStepUpAt ?? null,
    } as unknown as Parameters<RbacService["assertAuthorized"]>[0];

    const ctx: RbacRequestContext = {
      requestId: actor.requestId,
      ip: "internal",
      countryApprox: null,
    };

    return this.rbacService.assertAuthorized(
      sessionLike,
      requirement as Parameters<RbacService["assertAuthorized"]>[1],
      ctx,
    );
  }

  async getOverview(actor: Phase8AdminActor) {
    await this.requireAuth(actor, { permission: "messaging.overview.read" });
    const since24h = new Date(Date.now() - 86_400_000);

    const [convCounts, msg24h, pendingModMsgs, openReports, outboxStats, legalHoldCount] =
      await Promise.all([
        this.dbHandle.db
          .select({
            type: conversations.conversationType,
            count: sql<number>`count(*)::int`,
          })
          .from(conversations)
          .groupBy(conversations.conversationType),
        this.dbHandle.db
          .select({ count: sql<number>`count(*)::int` })
          .from(messages)
          .where(gte(messages.createdAt, since24h)),
        this.dbHandle.db
          .select({ count: sql<number>`count(*)::int` })
          .from(messages)
          .where(eq(messages.status, "pending_moderation")),
        this.dbHandle.db
          .select({ count: sql<number>`count(*)::int` })
          .from(moderationReports)
          .where(
            and(
              inArray(moderationReports.targetResourceType, [
                "message",
                "conversation",
                "group_chat",
              ]),
              eq(moderationReports.status, "submitted"),
            ),
          ),
        this.dbHandle.db
          .select({
            status: realtimeOutboxEvents.status,
            count: sql<number>`count(*)::int`,
          })
          .from(realtimeOutboxEvents)
          .groupBy(realtimeOutboxEvents.status),
        this.dbHandle.db
          .select({ count: sql<number>`count(*)::int` })
          .from(messages)
          .where(eq(messages.legalHold, true)),
      ]);

    return {
      conversationsByType: Object.fromEntries(convCounts.map((r) => [r.type, r.count])),
      messagesLast24h: msg24h[0]?.count ?? 0,
      pendingModerationMessages: pendingModMsgs[0]?.count ?? 0,
      openMessagingReports: openReports[0]?.count ?? 0,
      outboxByStatus: Object.fromEntries(outboxStats.map((r) => [r.status, r.count])),
      legalHoldMessages: legalHoldCount[0]?.count ?? 0,
    };
  }

  async listReports(
    actor: Phase8AdminActor,
    resourceType: "message" | "conversation" | "group_chat",
    statusFilter?: string,
  ) {
    await this.requireAuth(actor, { permission: "messaging.reports.read" });
    const conditions = [eq(moderationReports.targetResourceType, resourceType)];
    if (statusFilter) {
      conditions.push(eq(moderationReports.status, statusFilter));
    }

    const rows = await this.dbHandle.db
      .select({
        id: moderationReports.id,
        resourceType: moderationReports.targetResourceType,
        resourceId: moderationReports.targetResourceId,
        targetUserId: moderationReports.targetUserId,
        category: moderationReports.category,
        severity: moderationReports.severityHint,
        reasonText: moderationReports.safeSummary,
        status: moderationReports.status,
        caseId: moderationReports.caseId,
        caseRef: moderationCases.caseRef,
        createdAt: moderationReports.createdAt,
      })
      .from(moderationReports)
      .leftJoin(moderationCases, eq(moderationCases.id, moderationReports.caseId))
      .where(and(...conditions))
      .orderBy(desc(moderationReports.createdAt))
      .limit(100);

    return { resourceType, items: rows };
  }

  async listModerationQueue(actor: Phase8AdminActor) {
    await this.requireAuth(actor, { permission: "messaging.moderation.review" });

    const rows = await this.dbHandle.db
      .select({
        id: moderationItems.id,
        contentType: moderationItems.contentType,
        externalRefId: moderationItems.externalRefId,
        authorUserId: moderationItems.authorUserId,
        authorUsername: users.username,
        lifecycleState: moderationItems.lifecycleState,
        priority: moderationItems.priority,
        highestSeverity: moderationItems.highestSeverity,
        createdAt: moderationItems.createdAt,
      })
      .from(moderationItems)
      .innerJoin(users, eq(users.id, moderationItems.authorUserId))
      .where(
        and(
          inArray(moderationItems.contentType, [
            "private_message",
            "private_mail_subject",
            "group_message",
            "group_chat_name",
          ]),
          inArray(moderationItems.lifecycleState, [
            "pending_automated_scan",
            "pending_human_review",
            "quarantined",
          ]),
        ),
      )
      .orderBy(desc(moderationItems.createdAt))
      .limit(100);

    return { items: rows };
  }

  async inspectConversationContext(
    actor: Phase8AdminActor,
    input: {
      conversationId: string;
      anchorMessageId?: string;
      grantId: string;
      reason: string;
    },
    now: Date = new Date(),
  ) {
    // Verify staff status & fresh step-up first, then bind targetUserId from the active grant for RbacService investigation boundary check
    const [grant] = await this.dbHandle.db
      .select()
      .from(investigationAccessGrants)
      .where(
        and(
          eq(investigationAccessGrants.id, input.grantId),
          eq(investigationAccessGrants.granteeUserId, actor.userId),
          eq(investigationAccessGrants.resourceScope, "private_messages"),
          isNull(investigationAccessGrants.revokedAt),
          gt(investigationAccessGrants.expiresAt, now),
        ),
      )
      .limit(1);

    await this.requireAuth(actor, {
      permission: "investigations.conversation",
      requireStepUp: true,
      investigationScope: "private_messages",
      targetUserId: grant?.targetUserId ?? undefined,
    });

    const cleanReason = input.reason.trim();
    if (cleanReason.length < 10) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVESTIGATION_REASON_REQUIRED",
        message: "Provide a clear justification (at least 10 characters) for evidence access.",
      });
    }

    if (!grant) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "INVESTIGATION_GRANT_REQUIRED",
        message:
          "Active, unexpired target-bound investigation_access_grant with scope private_messages is required.",
      });
    }

    const [conv] = await this.dbHandle.db
      .select()
      .from(conversations)
      .where(eq(conversations.id, input.conversationId))
      .limit(1);
    if (!conv) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "CONVERSATION_NOT_FOUND",
        message: "Conversation not found.",
      });
    }

    const participants = await this.dbHandle.db
      .select({
        userId: conversationParticipants.userId,
        username: users.username,
        role: conversationParticipants.role,
        membershipStatus: conversationParticipants.membershipStatus,
      })
      .from(conversationParticipants)
      .innerJoin(users, eq(users.id, conversationParticipants.userId))
      .where(eq(conversationParticipants.conversationId, input.conversationId));

    if (grant.targetUserId && !participants.some((p) => p.userId === grant.targetUserId)) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "GRANT_TARGET_MISMATCH",
        message: "Investigation grant does not cover participants of this conversation.",
      });
    }

    let minSeq = 1;
    let maxSeq = conv.lastSeq;
    if (input.anchorMessageId) {
      const [anchor] = await this.dbHandle.db
        .select({ seq: messages.seq })
        .from(messages)
        .where(
          and(
            eq(messages.id, input.anchorMessageId),
            eq(messages.conversationId, input.conversationId),
          ),
        )
        .limit(1);
      if (!anchor) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "ANCHOR_MESSAGE_NOT_FOUND",
          message: "Anchor message not found in conversation.",
        });
      }
      minSeq = Math.max(1, anchor.seq - 10);
      maxSeq = anchor.seq + 10;
    } else {
      minSeq = Math.max(1, conv.lastSeq - 19);
      maxSeq = conv.lastSeq;
    }

    const msgRows = await this.dbHandle.db
      .select({
        id: messages.id,
        seq: messages.seq,
        senderUserId: messages.senderUserId,
        senderUsername: users.username,
        status: messages.status,
        legalHold: messages.legalHold,
        createdAt: messages.createdAt,
        bodyCiphertext: messageBodies.bodyCiphertext,
        keyVersion: messageBodies.keyVersion,
      })
      .from(messages)
      .innerJoin(users, eq(users.id, messages.senderUserId))
      .leftJoin(messageBodies, eq(messageBodies.messageId, messages.id))
      .where(
        and(
          eq(messages.conversationId, input.conversationId),
          gte(messages.seq, minSeq),
          lte(messages.seq, maxSeq),
        ),
      )
      .orderBy(asc(messages.seq))
      .limit(21);

    await withTransaction(this.dbHandle.db, async (tx) => {
      const [caseRow] = await tx
        .select({ id: moderationCases.id })
        .from(moderationCases)
        .where(eq(moderationCases.caseRef, grant.caseRef))
        .limit(1);

      await tx.insert(evidenceAccessHistory).values({
        id: randomUUID(),
        caseId: caseRow?.id ?? null,
        targetUserId: grant.targetUserId ?? null,
        actorUserId: actor.userId,
        grantId: grant.id,
        action: "view",
        resourceScope: "private_messages",
        reason: cleanReason,
        requestId: actor.requestId,
        createdAt: now,
      });

      await tx.insert(messagingAdminActions).values({
        id: randomUUID(),
        actorUserId: actor.userId,
        actionType: "investigation_context_read",
        targetType: "conversation",
        targetId: input.conversationId,
        reason: cleanReason,
        metadataJson: {
          grantId: grant.id,
          caseRef: grant.caseRef,
          anchorMessageId: input.anchorMessageId ?? null,
          minSeq,
          maxSeq,
          returnedCount: msgRows.length,
        },
        createdAt: now,
      });

      await recordAuditLog(tx, {
        category: "admin.messaging.investigation_access",
        actorUserId: actor.userId,
        targetUserId: grant.targetUserId ?? undefined,
        outcome: "success",
        requestId: actor.requestId,
        sourceContext: "admin_messaging_investigation",
        meta: {
          grantId: grant.id,
          caseRef: grant.caseRef,
          conversationId: input.conversationId,
          minSeq,
          maxSeq,
        },
      });
    });

    return {
      conversation: {
        id: conv.id,
        type: conv.conversationType,
        status: conv.status,
        title: conv.title,
        participants,
      },
      window: { minSeq, maxSeq },
      grant: { id: grant.id, caseRef: grant.caseRef, expiresAt: grant.expiresAt },
      messages: msgRows.map((m) => {
        let body = "";
        if (m.bodyCiphertext && m.keyVersion) {
          try {
            body = unsealMessageText({
              ciphertext: m.bodyCiphertext,
              keyVersion: m.keyVersion,
              scope: "message_body",
              ownerOrConversationId: input.conversationId,
              recordId: m.id,
              keyRing: this.keyRingConfig,
            });
          } catch {
            body = "[DECRYPTION_FAILED]";
          }
        }
        return {
          id: m.id,
          seq: m.seq,
          senderUserId: m.senderUserId,
          senderUsername: m.senderUsername,
          status: m.status,
          legalHold: m.legalHold,
          body,
          createdAt: m.createdAt,
        };
      }),
    };
  }

  async getDeliveryHealth(actor: Phase8AdminActor) {
    await this.requireAuth(actor, { permission: "messaging.health.read" });
    const statusRows = await this.dbHandle.db
      .select({
        status: realtimeOutboxEvents.status,
        count: sql<number>`count(*)::int`,
      })
      .from(realtimeOutboxEvents)
      .groupBy(realtimeOutboxEvents.status);

    const [oldestPending] = await this.dbHandle.db
      .select({ createdAt: realtimeOutboxEvents.createdAt })
      .from(realtimeOutboxEvents)
      .where(eq(realtimeOutboxEvents.status, "pending"))
      .orderBy(asc(realtimeOutboxEvents.createdAt))
      .limit(1);

    const recentDead = await this.dbHandle.db
      .select({
        id: realtimeOutboxEvents.id,
        eventType: realtimeOutboxEvents.eventType,
        targetRoom: realtimeOutboxEvents.targetRoom,
        attemptCount: realtimeOutboxEvents.attemptCount,
        lastError: realtimeOutboxEvents.lastError,
        createdAt: realtimeOutboxEvents.createdAt,
      })
      .from(realtimeOutboxEvents)
      .where(eq(realtimeOutboxEvents.status, "dead"))
      .orderBy(desc(realtimeOutboxEvents.createdAt))
      .limit(25);

    return {
      byStatus: Object.fromEntries(statusRows.map((r) => [r.status, r.count])),
      oldestPendingAt: oldestPending?.createdAt ?? null,
      recentDeadLetters: recentDead,
    };
  }

  async getAbuseSignals(actor: Phase8AdminActor) {
    await this.requireAuth(actor, { permission: "messaging.abuse.read" });
    const since24h = new Date(Date.now() - 86_400_000);

    const [highReportTargets, declinedInvites] = await Promise.all([
      this.dbHandle.db
        .select({
          targetUserId: moderationReports.targetUserId,
          reportCount: sql<number>`count(*)::int`,
        })
        .from(moderationReports)
        .where(
          and(
            inArray(moderationReports.targetResourceType, [
              "message",
              "conversation",
              "group_chat",
            ]),
            gte(moderationReports.createdAt, since24h),
          ),
        )
        .groupBy(moderationReports.targetUserId)
        .having(sql`count(*) >= 2`)
        .orderBy(desc(sql`count(*)`))
        .limit(50),
      this.dbHandle.db
        .select({
          inviterUserId: groupChatInvitations.inviterUserId,
          declinedCount: sql<number>`count(*)::int`,
        })
        .from(groupChatInvitations)
        .where(
          and(
            inArray(groupChatInvitations.status, ["declined", "revoked"]),
            gte(groupChatInvitations.createdAt, since24h),
          ),
        )
        .groupBy(groupChatInvitations.inviterUserId)
        .having(sql`count(*) >= 3`)
        .limit(50),
    ]);

    return {
      reportedAccounts24h: highReportTargets,
      declinedGroupInviters24h: declinedInvites,
    };
  }

  async applyRestriction(
    actor: Phase8AdminActor,
    input: {
      targetType: "message" | "conversation";
      targetId: string;
      action: "lock" | "quarantine" | "remove" | "restore";
      reason: string;
      caseRef?: string;
    },
    now: Date = new Date(),
  ) {
    await this.requireAuth(actor, {
      permission: "messaging.restrictions.apply",
      requireStepUp: true,
    });
    const cleanReason = input.reason.trim();
    if (cleanReason.length < 5) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "REASON_REQUIRED",
        message: "Provide a reason for this messaging action.",
      });
    }

    await withTransaction(this.dbHandle.db, async (tx) => {
      if (input.targetType === "message") {
        if (input.action === "remove" || input.action === "quarantine") {
          await this.removalService.propagateRemovalInTx(tx, {
            targetType: "message",
            targetId: input.targetId,
            newStatus: input.action === "quarantine" ? "quarantined" : "removed",
            now,
          });
        } else if (input.action === "restore") {
          await tx
            .update(messages)
            .set({ status: "approved", removedAt: null, updatedAt: now })
            .where(eq(messages.id, input.targetId));
        }
      } else {
        if (input.action === "remove" || input.action === "quarantine") {
          await this.removalService.propagateRemovalInTx(tx, {
            targetType: "conversation",
            targetId: input.targetId,
            newStatus: input.action === "quarantine" ? "quarantined" : "removed",
            now,
          });
        } else if (input.action === "lock") {
          await tx
            .update(conversations)
            .set({ status: "restricted", updatedAt: now })
            .where(eq(conversations.id, input.targetId));
        } else if (input.action === "restore") {
          await tx
            .update(conversations)
            .set({ status: "active", updatedAt: now })
            .where(eq(conversations.id, input.targetId));
        }
      }

      await tx.insert(messagingAdminActions).values({
        id: randomUUID(),
        actorUserId: actor.userId,
        actionType: `restriction_${input.action}`,
        targetType: input.targetType,
        targetId: input.targetId,
        reason: cleanReason,
        metadataJson: { action: input.action, caseRef: input.caseRef ?? null },
        createdAt: now,
      });

      await recordAuditLog(tx, {
        category: "admin.messaging.restriction_applied",
        actorUserId: actor.userId,
        outcome: "success",
        requestId: actor.requestId,
        sourceContext: "admin_messaging",
        meta: {
          targetType: input.targetType,
          targetId: input.targetId,
          action: input.action,
        },
      });
    });

    return {
      applied: true,
      targetType: input.targetType,
      targetId: input.targetId,
      action: input.action,
    };
  }

  async getConfig(actor: Phase8AdminActor) {
    await this.requireAuth(actor, { permission: "messaging.overview.read" });
    const [active] = await this.dbHandle.db
      .select()
      .from(messagingConfig)
      .where(eq(messagingConfig.isActive, true))
      .orderBy(desc(messagingConfig.version))
      .limit(1);
    return { config: active ?? null };
  }

  async updateConfig(
    actor: Phase8AdminActor,
    input: {
      maxImBodyChars?: number;
      maxMailBodyChars?: number;
      maxGroupParticipants?: number;
      maxGroupInvitesPerDay?: number;
      maxWsConnectionsPerUser?: number;
      maxAttachmentsPerMessage?: number;
      defaultRetentionDays?: number;
      reason: string;
    },
    now: Date = new Date(),
  ) {
    await this.requireAuth(actor, {
      permission: "messaging.config.manage",
      requireStepUp: true,
    });
    const cleanReason = input.reason.trim();
    if (cleanReason.length < 5) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "REASON_REQUIRED",
        message: "Provide a change reason.",
      });
    }

    const created = await withTransaction(this.dbHandle.db, async (tx) => {
      const [prev] = await tx
        .select()
        .from(messagingConfig)
        .where(eq(messagingConfig.isActive, true))
        .orderBy(desc(messagingConfig.version))
        .limit(1);

      const nextVersion = (prev?.version ?? 0) + 1;
      await tx
        .update(messagingConfig)
        .set({ isActive: false })
        .where(eq(messagingConfig.isActive, true));

      const [nextRow] = await tx
        .insert(messagingConfig)
        .values({
          id: randomUUID(),
          version: nextVersion,
          isActive: true,
          maxImBodyChars: input.maxImBodyChars ?? prev?.maxImBodyChars ?? 4000,
          maxMailBodyChars: input.maxMailBodyChars ?? prev?.maxMailBodyChars ?? 16000,
          maxGroupParticipants: input.maxGroupParticipants ?? prev?.maxGroupParticipants ?? 25,
          maxGroupInvitesPerDay: input.maxGroupInvitesPerDay ?? prev?.maxGroupInvitesPerDay ?? 20,
          maxWsConnectionsPerUser:
            input.maxWsConnectionsPerUser ?? prev?.maxWsConnectionsPerUser ?? 5,
          maxAttachmentsPerMessage:
            input.maxAttachmentsPerMessage ?? prev?.maxAttachmentsPerMessage ?? 4,
          defaultRetentionDays: input.defaultRetentionDays ?? prev?.defaultRetentionDays ?? 90,
          updatedByUserId: actor.userId,
          changeReason: cleanReason,
          createdAt: now,
        })
        .returning();

      await tx.insert(messagingAdminActions).values({
        id: randomUUID(),
        actorUserId: actor.userId,
        actionType: "config_updated",
        targetType: "messaging_config",
        targetId: nextRow!.id,
        reason: cleanReason,
        metadataJson: { version: nextVersion },
        createdAt: now,
      });

      return nextRow!;
    });

    return { config: created };
  }

  async listLegalHolds(actor: Phase8AdminActor) {
    await this.requireAuth(actor, { permission: "messaging.retention.manage" });
    const rows = await this.dbHandle.db
      .select({
        id: messages.id,
        conversationId: messages.conversationId,
        seq: messages.seq,
        senderUserId: messages.senderUserId,
        status: messages.status,
        legalHold: messages.legalHold,
        retentionExpiresAt: messages.retentionExpiresAt,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .where(eq(messages.legalHold, true))
      .orderBy(desc(messages.createdAt))
      .limit(100);
    return { items: rows };
  }

  async setLegalHold(
    actor: Phase8AdminActor,
    input: {
      targetType: "message" | "conversation";
      targetId: string;
      legalHold: boolean;
      reason: string;
      caseRef?: string;
    },
    now: Date = new Date(),
  ) {
    await this.requireAuth(actor, {
      permission: "messaging.retention.manage",
      requireStepUp: true,
    });
    const cleanReason = input.reason.trim();
    if (cleanReason.length < 5) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "REASON_REQUIRED",
        message: "Provide a reason for legal hold updates.",
      });
    }

    await withTransaction(this.dbHandle.db, async (tx) => {
      if (input.targetType === "message") {
        await tx
          .update(messages)
          .set({ legalHold: input.legalHold, updatedAt: now })
          .where(eq(messages.id, input.targetId));
      } else {
        await tx
          .update(conversations)
          .set({
            legalHold: input.legalHold,
            legalHoldReason: input.legalHold ? cleanReason : null,
            legalHoldSetByUserId: input.legalHold ? actor.userId : null,
            legalHoldSetAt: input.legalHold ? now : null,
            updatedAt: now,
          })
          .where(eq(conversations.id, input.targetId));
        await tx
          .update(messages)
          .set({ legalHold: input.legalHold, updatedAt: now })
          .where(eq(messages.conversationId, input.targetId));
      }

      await tx.insert(messagingAdminActions).values({
        id: randomUUID(),
        actorUserId: actor.userId,
        actionType: input.legalHold ? "legal_hold_applied" : "legal_hold_released",
        targetType: input.targetType,
        targetId: input.targetId,
        reason: cleanReason,
        metadataJson: { legalHold: input.legalHold, caseRef: input.caseRef ?? null },
        createdAt: now,
      });
    });

    return { updated: true, legalHold: input.legalHold };
  }

  async listAuditLogs(actor: Phase8AdminActor) {
    await this.requireAuth(actor, { permission: "messaging.audit.read" });
    const rows = await this.dbHandle.db
      .select({
        id: messagingAdminActions.id,
        actorUserId: messagingAdminActions.actorUserId,
        actorUsername: users.username,
        targetType: messagingAdminActions.targetType,
        targetId: messagingAdminActions.targetId,
        actionType: messagingAdminActions.actionType,
        reason: messagingAdminActions.reason,
        metadataJson: messagingAdminActions.metadataJson,
        createdAt: messagingAdminActions.createdAt,
      })
      .from(messagingAdminActions)
      .innerJoin(users, eq(users.id, messagingAdminActions.actorUserId))
      .orderBy(desc(messagingAdminActions.createdAt))
      .limit(100);
    return { items: rows };
  }
}
