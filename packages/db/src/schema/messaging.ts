import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { appSchema } from "./app-schema.js";
import { communities } from "./communities.js";
import { mediaObjects, moderationItems } from "./moderation.js";
import { users } from "./users.js";

export type ConversationType = "private_mail" | "direct_im" | "group_chat" | "community_chat";
export type ConversationStatus = "active" | "restricted" | "quarantined" | "removed" | "archived";
export type ConversationRequestState = "accepted" | "pending_request" | "declined";
export type ConversationParticipantRole = "owner" | "admin" | "member";
export type ConversationMembershipStatus = "active" | "invited" | "left" | "removed" | "banned";
export type MailFolder = "inbox" | "sent" | "requests" | "archived";
export type MessageStatus =
  "pending_moderation" | "approved" | "rejected" | "quarantined" | "removed";

export const conversations = appSchema.table(
  "conversations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    conversationType: text("conversation_type").$type<ConversationType>().notNull(),
    directPairKey: text("direct_pair_key"),
    communityId: uuid("community_id").references(() => communities.id, { onDelete: "cascade" }),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    subjectCiphertext: text("subject_ciphertext"),
    subjectKeyVersion: text("subject_key_version"),
    subjectModerationItemId: uuid("subject_moderation_item_id").references(
      () => moderationItems.id,
      { onDelete: "set null" },
    ),
    subjectStatus: text("subject_status").$type<MessageStatus>().notNull().default("approved"),
    title: text("title"),
    titleModerationItemId: uuid("title_moderation_item_id").references(() => moderationItems.id, {
      onDelete: "set null",
    }),
    avatarMediaId: uuid("avatar_media_id").references(() => mediaObjects.id, {
      onDelete: "set null",
    }),
    status: text("status").$type<ConversationStatus>().notNull().default("active"),
    requestState: text("request_state")
      .$type<ConversationRequestState>()
      .notNull()
      .default("accepted"),
    lastSeq: bigint("last_seq", { mode: "number" }).notNull().default(0),
    lastApprovedMessageAt: timestamp("last_approved_message_at", { withTimezone: true }),
    historyPolicy: text("history_policy").notNull().default("from_join"),
    maxParticipants: integer("max_participants").notNull().default(25),
    legalHold: boolean("legal_hold").notNull().default(false),
    legalHoldReason: text("legal_hold_reason"),
    legalHoldSetByUserId: uuid("legal_hold_set_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    legalHoldSetAt: timestamp("legal_hold_set_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("conversations_type_activity_idx").on(
      t.conversationType,
      t.status,
      t.lastApprovedMessageAt,
    ),
  ],
);

export const conversationParticipants = appSchema.table(
  "conversation_participants",
  {
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").$type<ConversationParticipantRole>().notNull().default("member"),
    membershipStatus: text("membership_status")
      .$type<ConversationMembershipStatus>()
      .notNull()
      .default("active"),
    folder: text("folder").$type<MailFolder>().notNull().default("inbox"),
    isMuted: boolean("is_muted").notNull().default(false),
    isMarkedUnread: boolean("is_marked_unread").notNull().default(false),
    joinedAtSeq: bigint("joined_at_seq", { mode: "number" }).notNull().default(0),
    historyVisibleFromSeq: bigint("history_visible_from_seq", { mode: "number" })
      .notNull()
      .default(0),
    clearedBeforeSeq: bigint("cleared_before_seq", { mode: "number" }).notNull().default(0),
    lastDeliveredSeq: bigint("last_delivered_seq", { mode: "number" }).notNull().default(0),
    lastReadSeq: bigint("last_read_seq", { mode: "number" }).notNull().default(0),
    mutedUntil: timestamp("muted_until", { withTimezone: true }),
    invitedByUserId: uuid("invited_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
    leftAt: timestamp("left_at", { withTimezone: true }),
    removedByUserId: uuid("removed_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.conversationId, t.userId] }),
    index("conv_participants_user_active_idx").on(
      t.userId,
      t.membershipStatus,
      t.folder,
      t.updatedAt,
    ),
  ],
);

export const groupChatInvitations = appSchema.table(
  "group_chat_invitations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    inviterUserId: uuid("inviter_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    inviteeUserId: uuid("invitee_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("pending"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("group_chat_invitations_invitee_idx").on(t.inviteeUserId, t.status, t.createdAt)],
);

export const messages = appSchema.table(
  "messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    seq: bigint("seq", { mode: "number" }).notNull(),
    clientIdempotencyKey: text("client_idempotency_key").notNull(),
    senderUserId: uuid("sender_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    replyToMessageId: uuid("reply_to_message_id"),
    messageKind: text("message_kind").notNull().default("user_message"),
    status: text("status").$type<MessageStatus>().notNull().default("pending_moderation"),
    moderationItemId: uuid("moderation_item_id").references(() => moderationItems.id, {
      onDelete: "set null",
    }),
    hasAttachments: boolean("has_attachments").notNull().default(false),
    attachmentCount: integer("attachment_count").notNull().default(0),
    contentSha256: text("content_sha256").notNull(),
    editCount: integer("edit_count").notNull().default(0),
    legalHold: boolean("legal_hold").notNull().default(false),
    retentionExpiresAt: timestamp("retention_expires_at", { withTimezone: true }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("messages_conv_seq_uniq").on(t.conversationId, t.seq),
    unique("messages_client_idemp_uniq").on(
      t.conversationId,
      t.senderUserId,
      t.clientIdempotencyKey,
    ),
    index("messages_conv_status_seq_idx").on(t.conversationId, t.status, t.seq),
    index("messages_mod_item_idx").on(t.moderationItemId),
    index("messages_sender_created_idx").on(t.senderUserId, t.createdAt),
  ],
);

export const messageBodies = appSchema.table("message_bodies", {
  messageId: uuid("message_id")
    .primaryKey()
    .references(() => messages.id, { onDelete: "cascade" }),
  encryptionVersion: integer("encryption_version").notNull().default(1),
  keyVersion: text("key_version").notNull(),
  bodyCiphertext: text("body_ciphertext").notNull(),
  bodyFormat: text("body_format").notNull().default("plain_text"),
  charCount: integer("char_count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const messageAttachments = appSchema.table(
  "message_attachments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    messageId: uuid("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    mediaObjectId: uuid("media_object_id")
      .notNull()
      .references(() => mediaObjects.id, { onDelete: "restrict" }),
    captionCiphertext: text("caption_ciphertext"),
    captionKeyVersion: text("caption_key_version"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("message_attachments_msg_media_uniq").on(t.messageId, t.mediaObjectId),
    index("message_attachments_media_idx").on(t.mediaObjectId),
    index("message_attachments_conv_idx").on(t.conversationId, t.messageId),
  ],
);

export const messageParticipantVisibility = appSchema.table(
  "message_participant_visibility",
  {
    messageId: uuid("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    hiddenAt: timestamp("hidden_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.messageId, t.userId] })],
);

export const messageDrafts = appSchema.table(
  "message_drafts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    authorUserId: uuid("author_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").references(() => conversations.id, {
      onDelete: "set null",
    }),
    recipientUserId: uuid("recipient_user_id").references(() => users.id, { onDelete: "set null" }),
    draftKind: text("draft_kind").notNull().default("private_mail"),
    subjectCiphertext: text("subject_ciphertext"),
    bodyCiphertext: text("body_ciphertext").notNull(),
    keyVersion: text("key_version").notNull(),
    mediaIdsJson: jsonb("media_ids_json").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("message_drafts_author_updated_idx").on(t.authorUserId, t.updatedAt)],
);

export const messageSearchTokens = appSchema.table(
  "message_search_tokens",
  {
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    messageId: uuid("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    tokenHmac: text("token_hmac").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.conversationId, t.messageId, t.tokenHmac] }),
    index("message_search_tokens_lookup_idx").on(t.conversationId, t.tokenHmac),
  ],
);

export const realtimeOutboxEvents = appSchema.table(
  "realtime_outbox_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eventId: uuid("event_id").defaultRandom().notNull().unique(),
    eventType: text("event_type").notNull(),
    targetRoom: text("target_room").notNull(),
    payloadJson: jsonb("payload_json").$type<Record<string, unknown>>().notNull().default({}),
    status: text("status").notNull().default("pending"),
    attemptCount: integer("attempt_count").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    leasedBy: text("leased_by"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
  },
  (t) => [index("realtime_outbox_pending_idx").on(t.status, t.nextAttemptAt, t.createdAt)],
);

export const messagingConfig = appSchema.table("messaging_config", {
  id: uuid("id").defaultRandom().primaryKey(),
  version: integer("version").notNull().unique(),
  isActive: boolean("is_active").notNull().default(false),
  maxGroupParticipants: integer("max_group_participants").notNull().default(25),
  maxGroupInvitesPerDay: integer("max_group_invites_per_day").notNull().default(20),
  maxWsConnectionsPerUser: integer("max_ws_connections_per_user").notNull().default(5),
  maxImBodyChars: integer("max_im_body_chars").notNull().default(4000),
  maxMailBodyChars: integer("max_mail_body_chars").notNull().default(16000),
  maxAttachmentsPerMessage: integer("max_attachments_per_message").notNull().default(4),
  defaultRetentionDays: integer("default_retention_days"),
  messageBodyPurgeEnabled: boolean("message_body_purge_enabled").notNull().default(false),
  updatedByUserId: uuid("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
  changeReason: text("change_reason").notNull().default("initial_default"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const messagingAdminActions = appSchema.table(
  "messaging_admin_actions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorUserId: uuid("actor_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    actionType: text("action_type").notNull(),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id"),
    reason: text("reason").notNull(),
    metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("messaging_admin_actions_created_idx").on(t.createdAt)],
);
