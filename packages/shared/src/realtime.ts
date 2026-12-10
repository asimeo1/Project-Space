/**
 * Canonical Phase 8 Real-Time WebSocket Event Contracts (Socket.IO v4).
 *
 * Single source of truth shared between `apps/api` (`RealtimeGateway`) and
 * `apps/web` (`InstantMessengerClient`) to eliminate payload key drift.
 */

export const PRESENCE_MODES = ["online", "away", "invisible"] as const;
export type PresenceMode = (typeof PRESENCE_MODES)[number];

/**
 * Presence status visible to other users.
 * Security invariant: `"invisible"` is NEVER exposed to other users — it is
 * always projected as `"offline"`.
 */
export const OBSERVED_PRESENCE_STATUSES = ["online", "away", "offline"] as const;
export type ObservedPresenceStatus = (typeof OBSERVED_PRESENCE_STATUSES)[number];

export function isPresenceMode(value: unknown): value is PresenceMode {
  return value === "online" || value === "away" || value === "invisible";
}

export function projectPresenceForViewer(
  status: PresenceMode | "offline" | null | undefined,
  canViewOnline: boolean,
): ObservedPresenceStatus {
  if (!canViewOnline || !status || status === "invisible" || status === "offline") {
    return "offline";
  }
  return status;
}

/** Client -> Server: `presence.heartbeat` */
export interface PresenceHeartbeatPayload {
  status: PresenceMode;
}

/** Server ack for `presence.heartbeat` */
export type PresenceHeartbeatAck =
  { ok: true; status: PresenceMode } | { ok: false; error: string };

/** Client -> Server: `presence.subscribe` */
export interface PresenceSubscribePayload {
  userIds: string[];
}

export interface PresenceObservation {
  userId: string;
  status: ObservedPresenceStatus;
}

/** Server ack for `presence.subscribe` */
export type PresenceSubscribeAck =
  { ok: true; presence: PresenceObservation[] } | { ok: false; error: string };

/** Server -> Client: `presence.update` */
export interface PresenceUpdateEvent {
  userId: string;
  status: ObservedPresenceStatus;
  updatedAt: string;
}

/** Server -> Client (own devices only): `presence.self` */
export interface PresenceSelfSyncEvent {
  status: PresenceMode;
  updatedAt: string;
}

/** Client -> Server: `conversation.subscribe` / `conversation.unsubscribe` */
export interface ConversationSubscriptionPayload {
  conversationId: string;
}

/** Server -> Client: `conversation.removed` */
export interface ConversationRemovedEvent {
  conversationId: string;
  reason: string;
}

/** Client -> Server: `typing.start` / `typing.stop` */
export interface TypingIndicatorPayload {
  conversationId: string;
}

/** Server -> Client: `typing.update` */
export interface TypingUpdateEvent {
  conversationId: string;
  userId: string;
  username: string;
  isTyping: boolean;
  expiresAt: string;
}

/** Client -> Server: `message.ack` */
export interface MessageAckPayload {
  conversationId: string;
  deliveredSeq?: number;
  readSeq?: number;
}

/** Server -> Client: `message.new` (metadata-only; zero plaintext) */
export interface MessageNewEvent {
  eventId?: string;
  conversationId: string;
  messageId: string;
  seq: number;
  senderUserId: string;
  createdAt?: string;
}

/** Server -> Client: `message.removed` (metadata-only) */
export interface MessageRemovedEvent {
  eventId?: string;
  conversationId: string;
  messageId: string;
}

/** Server -> Client: `realtime.ready` */
export interface RealtimeReadyEvent {
  userId: string;
  presenceStatus: PresenceMode;
  connectedAt: string;
}
