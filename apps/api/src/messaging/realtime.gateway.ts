import { Inject, type OnApplicationShutdown, type OnModuleDestroy } from "@nestjs/common";
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from "@nestjs/websockets";
import { createAdapter } from "@socket.io/redis-adapter";
import Redis from "ioredis";
import type { Server, Socket } from "socket.io";
import type { ServerConfig } from "@retro-social/config";
import {
  communities,
  communityMembers,
  conversationParticipants,
  conversations,
  privacySettings,
  users,
} from "@retro-social/db";
import { and, eq, inArray, type DbHandle } from "@retro-social/db/client";
import {
  isPresenceMode,
  projectPresenceForViewer,
  type ConversationRemovedEvent,
  type ConversationSubscriptionPayload,
  type MessageAckPayload,
  type PresenceHeartbeatAck,
  type PresenceHeartbeatPayload,
  type PresenceMode,
  type PresenceObservation,
  type PresenceSelfSyncEvent,
  type PresenceSubscribeAck,
  type PresenceSubscribePayload,
  type PresenceUpdateEvent,
  type RealtimeReadyEvent,
  type TypingIndicatorPayload,
  type TypingUpdateEvent,
} from "@retro-social/shared";
import { AUTH_DB_HANDLE, AUTH_SESSION_SERVICE } from "../auth/auth.tokens.js";
import { assertStagingAccessOnUpgrade } from "../staging/access.middleware.js";
import { SessionService } from "../auth/session.service.js";
import { AccountEnforcementService } from "../safety/account-enforcement.service.js";
import { SAFETY_ACCOUNT_ENFORCEMENT_SERVICE } from "../safety/safety.tokens.js";
import { MessagingPolicyService } from "./messaging-policy.service.js";
import { MessagingService } from "./messaging.service.js";
import {
  MESSAGING_POLICY_SERVICE,
  MESSAGING_SERVICE,
  REALTIME_BUS_SERVICE,
  REALTIME_CONFIG,
} from "./messaging.tokens.js";
import {
  REALTIME_CONTROL_CHANNEL,
  REALTIME_EVENTS_CHANNEL,
  RealtimeBusService,
  type PresenceStatus,
  type RealtimeBusEvent,
  type RealtimeControlMessage,
} from "./realtime-bus.service.js";

interface SocketUserData {
  userId: string;
  username: string;
  sessionId: string;
  origin: string;
  lastTypingAtMs: number;
  presenceStatus: PresenceMode;
  activeTypingConversations: Set<string>;
}

const TYPING_TTL_MS = 5_000;
const PRESENCE_TTL_SECONDS = 75;

/**
 * Phase 8 Real-Time WebSocket Gateway (Socket.IO v4 + Redis Adapter + Live Revocation Control Plane).
 *
 * Security invariants:
 * - WebSocket-only transport (`transports: ["websocket"]`), `maxHttpBufferSize: 16_384`.
 * - Strict `Origin` validation against `config.corsOrigins`.
 * - Single-use 256-bit WS handshake ticket (`POST /v1/realtime/ticket`), atomically consumed via `GETDEL`,
 *   origin-bound, and re-verified against live PostgreSQL `sessions` + `account_enforcements`.
 * - Cross-instance per-user concurrent socket cap tracked in Redis (`config.messaging.maxConnectionsPerUser`).
 * - Live authorization revalidation on EVERY sensitive Socket.IO event AND every outbox delivery
 *   (active session, account enforcement, active conversation/community membership, bidirectional blocks,
 *   and privacy preferences). Stale socket-room membership NEVER preserves access.
 * - Cross-instance immediate revocation via Redis `ps:rt:control` on session revocation,
 *   account suspension/restriction, bidirectional block, group/community removal, and privacy updates.
 * - Zero unapproved message bodies are ever pushed; all approved message notifications come from
 *   `realtime_outbox_events` -> `ps:rt:events` and are delivered locally per gateway instance.
 */
@WebSocketGateway({
  path: "/socket.io",
  transports: ["websocket"],
  maxHttpBufferSize: 16_384,
  cors: {
    origin: true,
    credentials: true,
  },
})
export class RealtimeGateway
  implements
    OnGatewayInit,
    OnGatewayConnection,
    OnGatewayDisconnect,
    OnModuleDestroy,
    OnApplicationShutdown
{
  @WebSocketServer()
  private server!: Server;

  private adapterPub: Redis | null = null;
  private adapterSub: Redis | null = null;
  private controlSub: Redis | null = null;
  private readonly userSockets = new Map<string, Set<Socket>>();

  constructor(
    @Inject(REALTIME_CONFIG) private readonly config: ServerConfig,
    @Inject(AUTH_DB_HANDLE) private readonly dbHandle: DbHandle,
    @Inject(AUTH_SESSION_SERVICE) private readonly sessionService: SessionService,
    @Inject(SAFETY_ACCOUNT_ENFORCEMENT_SERVICE)
    private readonly enforcementService: AccountEnforcementService,
    @Inject(REALTIME_BUS_SERVICE) private readonly realtimeBus: RealtimeBusService,
    @Inject(MESSAGING_POLICY_SERVICE) private readonly policyService: MessagingPolicyService,
    @Inject(MESSAGING_SERVICE) private readonly messagingService: MessagingService,
  ) {}

  async afterInit(server: Server): Promise<void> {
    this.server = server;

    // Strict Origin allow-request check at Engine.IO handshake layer
    const allowedOrigins = new Set(this.config.corsOrigins);
    server.engine.opts.allowRequest = (req, callback) => {
      const origin = req.headers.origin;
      if (!origin || !allowedOrigins.has(origin)) {
        callback("ORIGIN_NOT_ALLOWED", false);
        return;
      }
      void assertStagingAccessOnUpgrade(req.headers, this.config)
        .then(() => callback(null, true))
        .catch(() => callback("STAGING_ACCESS_DENIED", false));
    };

    // Pre-connection authentication middleware: rejects invalid/replayed tickets BEFORE connect
    server.use((client, next) => {
      void this.authenticateHandshake(client)
        .then((userData) => {
          client.data = userData;
          next();
        })
        .catch((err) => {
          next(err instanceof Error ? err : new Error("AUTH_FAILED"));
        });
    });

    // Mount Socket.IO Redis adapter + subscribe to ps:rt:control & ps:rt:events
    try {
      this.adapterPub = new Redis(this.config.redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
      });
      this.adapterSub = this.adapterPub.duplicate();
      this.controlSub = new Redis(this.config.redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
      });

      this.adapterPub.on("error", () => {});
      this.adapterSub.on("error", () => {});
      this.controlSub.on("error", () => {});

      await Promise.all([
        this.adapterPub.connect(),
        this.adapterSub.connect(),
        this.controlSub.connect(),
      ]);

      server.adapter(createAdapter(this.adapterPub, this.adapterSub));

      await this.controlSub.subscribe(REALTIME_CONTROL_CHANNEL, REALTIME_EVENTS_CHANNEL);
      this.controlSub.on("message", (channel, raw) => {
        if (channel === REALTIME_CONTROL_CHANNEL) {
          void this.handleControlMessage(raw);
        } else if (channel === REALTIME_EVENTS_CHANNEL) {
          void this.handleOutboxBusEvent(raw);
        }
      });
    } catch {
      // Single-instance fallback if Redis adapter init fails in isolated unit contexts
    }
  }

  async onModuleDestroy(): Promise<void> {
    try {
      this.server?.disconnectSockets(true);
    } catch {
      // ignore teardown errors
    }
  }

  async onApplicationShutdown(): Promise<void> {
    this.controlSub?.disconnect();
    this.controlSub = null;
    this.adapterSub?.disconnect();
    this.adapterSub = null;
    this.adapterPub?.disconnect();
    this.adapterPub = null;
  }

  private async authenticateHandshake(client: Socket): Promise<SocketUserData> {
    const origin = client.handshake.headers.origin ?? "";
    if (!origin || !this.config.corsOrigins.includes(origin)) {
      throw new Error("ORIGIN_DENIED");
    }

    const rawTicket =
      (typeof client.handshake.auth?.ticket === "string" ? client.handshake.auth.ticket : null) ??
      (typeof client.handshake.query?.ticket === "string" ? client.handshake.query.ticket : null);

    if (!rawTicket) {
      throw new Error("TICKET_REQUIRED");
    }

    const ticket = await this.realtimeBus.consumeWsTicket(rawTicket);
    if (!ticket || ticket.origin !== origin) {
      throw new Error("INVALID_OR_EXPIRED_TICKET");
    }

    const activeSession = await this.sessionService.isSessionActiveById(
      ticket.sessionId,
      ticket.userId,
    );
    if (!activeSession) {
      throw new Error("SESSION_REVOKED");
    }

    try {
      await this.enforcementService.assertCapabilityAllowed(
        ticket.userId,
        "realtime_connections",
        new Date(),
      );
    } catch {
      throw new Error("ACCOUNT_RESTRICTED");
    }

    // Cross-instance connection cap checked against Redis (plus local fallback)
    const remoteCount = await this.realtimeBus.countActiveSockets(ticket.userId);
    const localCount = this.userSockets.get(ticket.userId)?.size ?? 0;
    if (Math.max(remoteCount, localCount) >= this.config.messaging.maxConnectionsPerUser) {
      throw new Error("MAX_CONNECTIONS_EXCEEDED");
    }

    const [userRow] = await this.dbHandle.db
      .select({ username: users.username })
      .from(users)
      .where(eq(users.id, ticket.userId))
      .limit(1);

    // Preserve user's persisted presence mode across reconnects so an Invisible
    // or Away user NEVER flashes Online upon reconnecting!
    const preferredMode = await this.realtimeBus.getPreferredPresenceMode(ticket.userId);

    return {
      userId: ticket.userId,
      username: userRow?.username ?? "member",
      sessionId: ticket.sessionId,
      origin,
      lastTypingAtMs: 0,
      presenceStatus: preferredMode,
      activeTypingConversations: new Set<string>(),
    };
  }

  /**
   * Revalidates live session + account enforcement for an already-connected socket.
   * Disconnects and cleans up immediately if session was revoked or account was restricted/suspended.
   */
  private async revalidateSocketSession(client: Socket): Promise<SocketUserData | null> {
    const data = client.data as SocketUserData | undefined;
    if (!data?.userId || !data.sessionId) {
      client.disconnect(true);
      return null;
    }

    const activeSession = await this.sessionService.isSessionActiveById(
      data.sessionId,
      data.userId,
    );
    if (!activeSession) {
      client.emit("session.revoked", { reason: "session_revoked" });
      client.disconnect(true);
      return null;
    }

    try {
      await this.enforcementService.assertCapabilityAllowed(
        data.userId,
        "realtime_connections",
        new Date(),
      );
    } catch {
      client.emit("account.restricted", { reason: "account_restricted" });
      client.disconnect(true);
      return null;
    }

    return data;
  }

  /**
   * Revalidates live authorization to access `conversationId`:
   * - Active conversation (`status === 'active'`)
   * - Active `conversation_participants` membership
   * - Bidirectional block check for 1:1 conversations
   * - Active `community_members` + active community for `community_chat`
   */
  private async revalidateConversationAccess(
    userId: string,
    conversationId: string,
  ): Promise<
    | {
        allowed: true;
        conversationType: string;
        communityId: string | null;
        activeParticipantIds: string[];
      }
    | { allowed: false; reason: string }
  > {
    const [conv] = await this.dbHandle.db
      .select({
        id: conversations.id,
        conversationType: conversations.conversationType,
        communityId: conversations.communityId,
        status: conversations.status,
      })
      .from(conversations)
      .where(eq(conversations.id, conversationId))
      .limit(1);

    if (!conv || conv.status !== "active") {
      return { allowed: false, reason: "CONVERSATION_UNAVAILABLE" };
    }

    const participants = await this.dbHandle.db
      .select({ userId: conversationParticipants.userId })
      .from(conversationParticipants)
      .where(
        and(
          eq(conversationParticipants.conversationId, conversationId),
          eq(conversationParticipants.membershipStatus, "active"),
        ),
      );

    const activeIds = participants.map((p) => p.userId);
    if (!activeIds.includes(userId)) {
      return { allowed: false, reason: "NOT_A_PARTICIPANT" };
    }

    // For 1:1 conversations, bidirectional block immediately terminates live access
    if (conv.conversationType === "direct_im" || conv.conversationType === "private_mail") {
      const peerId = activeIds.find((id) => id !== userId);
      if (peerId && (await this.policyService.isBlockedBetween(userId, peerId))) {
        return { allowed: false, reason: "BLOCKED" };
      }
    }

    // For community chats, verify active community & active community membership
    if (conv.conversationType === "community_chat" && conv.communityId) {
      const [comm] = await this.dbHandle.db
        .select({ status: communities.status })
        .from(communities)
        .where(eq(communities.id, conv.communityId))
        .limit(1);
      if (!comm || comm.status !== "active") {
        return { allowed: false, reason: "COMMUNITY_UNAVAILABLE" };
      }

      const [member] = await this.dbHandle.db
        .select({ status: communityMembers.status })
        .from(communityMembers)
        .where(
          and(
            eq(communityMembers.communityId, conv.communityId),
            eq(communityMembers.userId, userId),
            eq(communityMembers.status, "active"),
          ),
        )
        .limit(1);
      if (!member) {
        return { allowed: false, reason: "NOT_A_COMMUNITY_MEMBER" };
      }
    }

    return {
      allowed: true,
      conversationType: conv.conversationType,
      communityId: conv.communityId,
      activeParticipantIds: activeIds,
    };
  }

  /**
   * Emits a `presence.update` event to all subscribed watchers across all gateway instances,
   * strictly enforcing `canViewPresence` + privacy settings + `"invisible" -> "offline"` projection.
   */
  private async broadcastPresenceToWatchers(
    targetUserId: string,
    effectiveStatus: PresenceStatus,
  ): Promise<void> {
    if (!this.server) return;
    const watchers = await this.realtimeBus.getPresenceWatchers(targetUserId);
    if (watchers.length === 0) return;

    const updatedAt = new Date().toISOString();
    for (const watcherUserId of watchers) {
      if (watcherUserId === targetUserId) continue;
      const vis = await this.policyService.canViewPresence(watcherUserId, targetUserId);
      const projected = projectPresenceForViewer(effectiveStatus, vis.canViewOnline);
      const evt: PresenceUpdateEvent = {
        userId: targetUserId,
        status: projected,
        updatedAt,
      };
      this.server.to(`user:${watcherUserId}`).emit("presence.update", evt);
    }
  }

  /**
   * Emits a canonical `typing.update` event ONLY to currently authorized, non-blocked active
   * conversation participants (excluding the sender and participants who disabled typing indicators).
   */
  private async broadcastTypingEvent(input: {
    conversationId: string;
    senderUserId: string;
    senderUsername: string;
    activeParticipantIds: string[];
    isTyping: boolean;
  }): Promise<void> {
    if (!this.server) return;
    const recipientIds = input.activeParticipantIds.filter((id) => id !== input.senderUserId);
    if (recipientIds.length === 0) return;

    const privRows = await this.dbHandle.db
      .select({
        userId: privacySettings.userId,
        typingEnabled: privacySettings.typingIndicatorsEnabled,
      })
      .from(privacySettings)
      .where(inArray(privacySettings.userId, recipientIds));
    const privMap = new Map(privRows.map((r) => [r.userId, r.typingEnabled]));

    const expiresAt = input.isTyping
      ? new Date(Date.now() + TYPING_TTL_MS).toISOString()
      : new Date().toISOString();

    const payload: TypingUpdateEvent = {
      conversationId: input.conversationId,
      userId: input.senderUserId,
      username: input.senderUsername,
      isTyping: input.isTyping,
      expiresAt,
    };

    for (const recipientId of recipientIds) {
      if (privMap.get(recipientId) === false) continue;
      if (await this.policyService.isBlockedBetween(input.senderUserId, recipientId)) continue;
      this.server.to(`user:${recipientId}`).emit("typing.update", payload);
    }
  }

  private async stopTypingForSocket(client: Socket, conversationId: string): Promise<void> {
    const data = client.data as SocketUserData | undefined;
    if (!data?.userId) return;
    if (!data.activeTypingConversations.has(conversationId)) return;
    data.activeTypingConversations.delete(conversationId);
    await this.realtimeBus.setTyping(conversationId, data.userId, false);

    const participants = await this.dbHandle.db
      .select({ userId: conversationParticipants.userId })
      .from(conversationParticipants)
      .where(
        and(
          eq(conversationParticipants.conversationId, conversationId),
          eq(conversationParticipants.membershipStatus, "active"),
        ),
      );

    await this.broadcastTypingEvent({
      conversationId,
      senderUserId: data.userId,
      senderUsername: data.username,
      activeParticipantIds: participants.map((p) => p.userId),
      isTyping: false,
    });
  }

  async handleConnection(client: Socket): Promise<void> {
    try {
      const userData = client.data as SocketUserData | undefined;
      if (!userData?.userId) {
        client.disconnect(true);
        return;
      }

      const existing = this.userSockets.get(userData.userId) ?? new Set<Socket>();
      existing.add(client);
      this.userSockets.set(userData.userId, existing);

      await client.join(`user:${userData.userId}`);

      const { effectiveStatus } = await this.realtimeBus.registerSocketPresence(
        userData.userId,
        client.id,
        userData.sessionId,
        userData.presenceStatus,
        PRESENCE_TTL_SECONDS,
      );

      const ready: RealtimeReadyEvent = {
        userId: userData.userId,
        presenceStatus: userData.presenceStatus,
        connectedAt: new Date().toISOString(),
      };
      client.emit("realtime.ready", ready);

      await this.broadcastPresenceToWatchers(userData.userId, effectiveStatus);
    } catch {
      client.disconnect(true);
    }
  }

  async handleDisconnect(client: Socket): Promise<void> {
    const data = client.data as SocketUserData | undefined;
    if (!data?.userId) return;

    // Immediately clear any in-flight typing indicators on disconnect
    for (const convId of [...data.activeTypingConversations]) {
      await this.stopTypingForSocket(client, convId).catch(() => {});
    }

    const set = this.userSockets.get(data.userId);
    if (set) {
      set.delete(client);
      if (set.size === 0) {
        this.userSockets.delete(data.userId);
      }
    }

    // Cross-instance multi-device presence cleanup in Redis (only goes offline when ALL devices disconnect)
    const { effectiveStatus } = await this.realtimeBus.unregisterSocketPresence(
      data.userId,
      client.id,
    );
    await this.broadcastPresenceToWatchers(data.userId, effectiveStatus);
  }

  @SubscribeMessage("conversation.subscribe")
  async handleSubscribeConversation(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: ConversationSubscriptionPayload,
  ) {
    const data = await this.revalidateSocketSession(client);
    if (!data || !payload?.conversationId) {
      return { ok: false, error: "INVALID_REQUEST" };
    }

    const access = await this.revalidateConversationAccess(data.userId, payload.conversationId);
    if (!access.allowed) {
      await client.leave(`conv:${payload.conversationId}`);
      return { ok: false, error: "FORBIDDEN", reason: access.reason };
    }

    await client.join(`conv:${payload.conversationId}`);
    return { ok: true, conversationId: payload.conversationId };
  }

  @SubscribeMessage("conversation.unsubscribe")
  async handleUnsubscribeConversation(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: ConversationSubscriptionPayload,
  ) {
    if (payload?.conversationId) {
      await this.stopTypingForSocket(client, payload.conversationId);
      await client.leave(`conv:${payload.conversationId}`);
    }
    return { ok: true };
  }

  @SubscribeMessage("presence.heartbeat")
  async handlePresenceHeartbeat(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload?: PresenceHeartbeatPayload,
  ): Promise<PresenceHeartbeatAck> {
    const data = await this.revalidateSocketSession(client);
    if (!data) return { ok: false, error: "UNAUTHORIZED" };

    // Strict contract enforcement: never silently coerce missing/malformed payloads to "online"
    if (!payload || !isPresenceMode(payload.status)) {
      return { ok: false, error: "INVALID_PRESENCE_STATUS" };
    }

    const status: PresenceMode = payload.status;
    data.presenceStatus = status;

    // Keep local sockets of the same user in sync
    const localSockets = this.userSockets.get(data.userId);
    if (localSockets) {
      for (const s of localSockets) {
        const d = s.data as SocketUserData | undefined;
        if (d) d.presenceStatus = status;
      }
    }

    const effectiveStatus = await this.realtimeBus.heartbeatSocketPresence(
      data.userId,
      client.id,
      data.sessionId,
      status,
      PRESENCE_TTL_SECONDS,
    );

    const selfSync: PresenceSelfSyncEvent = {
      status,
      updatedAt: new Date().toISOString(),
    };
    this.server?.to(`user:${data.userId}`).emit("presence.self", selfSync);

    await this.broadcastPresenceToWatchers(data.userId, effectiveStatus);
    return { ok: true, status };
  }

  @SubscribeMessage("presence.subscribe")
  async handlePresenceSubscribe(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: PresenceSubscribePayload,
  ): Promise<PresenceSubscribeAck> {
    const data = await this.revalidateSocketSession(client);
    if (!data || !Array.isArray(payload?.userIds)) {
      return { ok: false, error: "INVALID_REQUEST" };
    }

    const capped = [...new Set(payload.userIds.filter((u) => typeof u === "string"))].slice(0, 50);
    await this.realtimeBus.registerPresenceWatchers(data.userId, capped);

    const states = await this.realtimeBus.getPresenceBatch(capped);
    const results: PresenceObservation[] = [];

    for (const targetId of capped) {
      const vis = await this.policyService.canViewPresence(data.userId, targetId);
      const st = states.get(targetId);
      results.push({
        userId: targetId,
        status: projectPresenceForViewer(st?.status ?? "offline", vis.canViewOnline),
      });
    }
    return { ok: true, presence: results };
  }

  @SubscribeMessage("typing.start")
  async handleTypingStart(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: TypingIndicatorPayload,
  ) {
    const data = await this.revalidateSocketSession(client);
    if (!data || !payload?.conversationId) return { ok: false, error: "INVALID_REQUEST" };

    // Always revalidate live membership, blocks, and community status — never trust stale rooms
    const access = await this.revalidateConversationAccess(data.userId, payload.conversationId);
    if (!access.allowed) {
      await client.leave(`conv:${payload.conversationId}`);
      data.activeTypingConversations.delete(payload.conversationId);
      const removedEvt: ConversationRemovedEvent = {
        conversationId: payload.conversationId,
        reason: access.reason,
      };
      client.emit("conversation.removed", removedEvt);
      return { ok: false, error: "FORBIDDEN", reason: access.reason };
    }

    if (!client.rooms.has(`conv:${payload.conversationId}`)) {
      return { ok: false, error: "NOT_SUBSCRIBED" };
    }

    const nowMs = Date.now();
    const alreadyTyping = data.activeTypingConversations.has(payload.conversationId);
    const minIntervalMs = alreadyTyping ? 1_000 : 200;
    if (nowMs - data.lastTypingAtMs < minIntervalMs) {
      return { ok: false, error: "RATE_LIMITED" };
    }
    data.lastTypingAtMs = nowMs;

    // Respect sender's typing indicator preference
    const [priv] = await this.dbHandle.db
      .select({ typingEnabled: privacySettings.typingIndicatorsEnabled })
      .from(privacySettings)
      .where(eq(privacySettings.userId, data.userId))
      .limit(1);
    if (priv && !priv.typingEnabled) {
      return { ok: true, suppressed: true };
    }

    data.activeTypingConversations.add(payload.conversationId);
    await this.realtimeBus.setTyping(payload.conversationId, data.userId, true);
    await this.broadcastTypingEvent({
      conversationId: payload.conversationId,
      senderUserId: data.userId,
      senderUsername: data.username,
      activeParticipantIds: access.activeParticipantIds,
      isTyping: true,
    });
    return { ok: true };
  }

  @SubscribeMessage("typing.stop")
  async handleTypingStop(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: TypingIndicatorPayload,
  ) {
    const data = await this.revalidateSocketSession(client);
    if (!data || !payload?.conversationId) return { ok: false, error: "INVALID_REQUEST" };

    const access = await this.revalidateConversationAccess(data.userId, payload.conversationId);
    if (!access.allowed) {
      await client.leave(`conv:${payload.conversationId}`);
      data.activeTypingConversations.delete(payload.conversationId);
      return { ok: false, error: "FORBIDDEN", reason: access.reason };
    }

    data.activeTypingConversations.delete(payload.conversationId);
    await this.realtimeBus.setTyping(payload.conversationId, data.userId, false);
    await this.broadcastTypingEvent({
      conversationId: payload.conversationId,
      senderUserId: data.userId,
      senderUsername: data.username,
      activeParticipantIds: access.activeParticipantIds,
      isTyping: false,
    });
    return { ok: true };
  }

  @SubscribeMessage("message.ack")
  async handleMessageAck(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: MessageAckPayload,
  ) {
    const data = await this.revalidateSocketSession(client);
    if (!data || !payload?.conversationId) return { ok: false, error: "INVALID_REQUEST" };

    const access = await this.revalidateConversationAccess(data.userId, payload.conversationId);
    if (!access.allowed) {
      await client.leave(`conv:${payload.conversationId}`);
      return { ok: false, error: "FORBIDDEN", reason: access.reason };
    }

    try {
      const res = await this.messagingService.acknowledgeConversation(
        data.userId,
        payload.conversationId,
        {
          deliveredSeq: payload.deliveredSeq,
          readSeq: payload.readSeq,
        },
      );
      return { ok: true, ...res };
    } catch {
      return { ok: false, error: "ACK_FAILED" };
    }
  }

  /**
   * Handles immediate control-plane revocations across ALL gateway instances:
   * - `session.revoked`: disconnect matching local sockets, clean up Redis session presence
   * - `user.enforced`: disconnect all local sockets for userId, clear Redis presence, notify peers offline
   * - `conversation.kicked`: evict user's sockets from `conv:{conversationId}` and clear typing
   * - `user.blocked`: project offline presence to both peers AND evict both from shared 1:1 rooms
   * - `privacy.updated`: immediately project offline presence if `showOnlineStatus` turned off
   */
  private async handleControlMessage(raw: string): Promise<void> {
    let msg: RealtimeControlMessage;
    try {
      msg = JSON.parse(raw) as RealtimeControlMessage;
    } catch {
      return;
    }

    if (msg.type === "session.revoked") {
      const sockets = this.userSockets.get(msg.userId);
      if (sockets) {
        for (const s of [...sockets]) {
          const d = s.data as SocketUserData | undefined;
          if (!msg.sessionId || d?.sessionId === msg.sessionId) {
            for (const convId of [...(d?.activeTypingConversations ?? [])]) {
              await this.stopTypingForSocket(s, convId).catch(() => {});
            }
            s.emit("session.revoked", { reason: msg.reason });
            s.disconnect(true);
          }
        }
      }
      const { effectiveStatus } = await this.realtimeBus.unregisterSessionPresence(
        msg.userId,
        msg.sessionId,
      );
      await this.broadcastPresenceToWatchers(msg.userId, effectiveStatus);
      return;
    }

    if (msg.type === "user.enforced") {
      const sockets = this.userSockets.get(msg.userId);
      if (sockets) {
        for (const s of [...sockets]) {
          const d = s.data as SocketUserData | undefined;
          for (const convId of [...(d?.activeTypingConversations ?? [])]) {
            await this.stopTypingForSocket(s, convId).catch(() => {});
          }
          s.emit("account.restricted", { reason: msg.reason });
          s.disconnect(true);
        }
      }
      await this.realtimeBus.clearPresence(msg.userId);
      await this.broadcastPresenceToWatchers(msg.userId, "offline");
      return;
    }

    if (msg.type === "conversation.kicked") {
      const sockets = this.userSockets.get(msg.userId);
      if (!sockets) return;
      const removedEvt: ConversationRemovedEvent = {
        conversationId: msg.conversationId,
        reason: msg.reason,
      };
      for (const s of [...sockets]) {
        await this.stopTypingForSocket(s, msg.conversationId).catch(() => {});
        await s.leave(`conv:${msg.conversationId}`);
        s.emit("conversation.removed", removedEvt);
      }
      return;
    }

    if (msg.type === "user.blocked") {
      const updatedAt = new Date().toISOString();
      // Emit offline presence locally to whichever peer is connected to this instance
      const emitLocal = (targetUserId: string, offlineUserId: string) => {
        const sockets = this.userSockets.get(targetUserId);
        if (!sockets) return;
        const evt: PresenceUpdateEvent = {
          userId: offlineUserId,
          status: "offline",
          updatedAt,
        };
        for (const s of sockets) {
          s.emit("presence.update", evt);
        }
      };
      emitLocal(msg.blockerUserId, msg.blockedUserId);
      emitLocal(msg.blockedUserId, msg.blockerUserId);

      // Evict both peers from any shared 1:1 conversation rooms on this instance immediately
      const pairKey =
        msg.blockerUserId < msg.blockedUserId
          ? `${msg.blockerUserId}:${msg.blockedUserId}`
          : `${msg.blockedUserId}:${msg.blockerUserId}`;
      const sharedDirect = await this.dbHandle.db
        .select({ id: conversations.id })
        .from(conversations)
        .where(eq(conversations.directPairKey, pairKey));

      for (const conv of sharedDirect) {
        for (const uid of [msg.blockerUserId, msg.blockedUserId]) {
          const sockets = this.userSockets.get(uid);
          if (!sockets) continue;
          for (const s of [...sockets]) {
            await this.stopTypingForSocket(s, conv.id).catch(() => {});
            await s.leave(`conv:${conv.id}`);
          }
        }
      }
      return;
    }

    if (msg.type === "privacy.updated") {
      if (msg.showOnlineStatus === false) {
        await this.broadcastPresenceToWatchers(msg.userId, "offline");
      } else if (msg.showOnlineStatus === true) {
        const eff = await this.realtimeBus.getEffectivePresence(msg.userId);
        await this.broadcastPresenceToWatchers(msg.userId, eff);
      }
    }
  }

  /**
   * Delivers outbox events ONLY to THIS gateway instance's local sockets (avoiding N-way
   * duplicates across multiple instances) AND revalidates live authorization before delivery
   * so stale room membership NEVER leaks private conversation updates.
   */
  private async handleOutboxBusEvent(raw: string): Promise<void> {
    if (!this.server) return;
    let evt: RealtimeBusEvent;
    try {
      evt = JSON.parse(raw) as RealtimeBusEvent;
    } catch {
      return;
    }

    const roomSockets = this.server.sockets.adapter.rooms.get(evt.targetRoom);
    if (!roomSockets || roomSockets.size === 0) return;

    const payloadWithId = {
      ...evt.payload,
      eventId: evt.eventId,
    };
    const isConvRoom = evt.targetRoom.startsWith("conv:");
    const convId = isConvRoom ? evt.targetRoom.slice("conv:".length) : null;
    const senderUserId =
      typeof evt.payload.senderUserId === "string" ? evt.payload.senderUserId : null;

    for (const socketId of [...roomSockets]) {
      const socket = this.server.sockets.sockets.get(socketId);
      if (!socket) continue;

      const data = await this.revalidateSocketSession(socket);
      if (!data) continue;

      if (convId) {
        const access = await this.revalidateConversationAccess(data.userId, convId);
        if (!access.allowed) {
          await socket.leave(evt.targetRoom);
          continue;
        }
        // In group/community chats, never deliver a blocked user's message notification to the blocker/blocked peer
        if (
          senderUserId &&
          senderUserId !== data.userId &&
          (await this.policyService.isBlockedBetween(data.userId, senderUserId))
        ) {
          continue;
        }
      } else if (
        evt.targetRoom.startsWith("user:") &&
        senderUserId &&
        senderUserId !== data.userId &&
        (await this.policyService.isBlockedBetween(data.userId, senderUserId))
      ) {
        continue;
      }

      socket.emit(evt.eventType, payloadWithId);
    }
  }
}
