import { createHash, randomBytes } from "node:crypto";
import type Redis from "ioredis";
import type { ServerConfig } from "@retro-social/config";
import type { PresenceMode } from "@retro-social/shared";

export const REALTIME_CONTROL_CHANNEL = "ps:rt:control";
export const REALTIME_EVENTS_CHANNEL = "ps:rt:events";

export type RealtimeControlMessage =
  | { type: "session.revoked"; userId: string; sessionId?: string; reason: string }
  | { type: "user.enforced"; userId: string; reason: string }
  | { type: "user.blocked"; blockerUserId: string; blockedUserId: string }
  | { type: "conversation.kicked"; conversationId: string; userId: string; reason: string }
  | {
      type: "privacy.updated";
      userId: string;
      showOnlineStatus?: boolean;
      typingIndicatorsEnabled?: boolean;
    };

export interface RealtimeBusEvent {
  eventId: string;
  eventType: string;
  targetRoom: string;
  payload: Record<string, unknown>;
}

export interface WsTicketPayload {
  userId: string;
  sessionId: string;
  origin: string;
  issuedAtMs: number;
}

export type PresenceStatus = PresenceMode | "offline";

export interface StoredPresenceState {
  status: PresenceMode;
  updatedAtMs: number;
}

interface SocketPresenceEntry {
  sessionId: string;
  status: PresenceMode;
  expiresAtMs: number;
  updatedAtMs: number;
}

const PRESENCE_MODE_TTL_SECONDS = 86_400;
const PRESENCE_WATCHERS_TTL_SECONDS = 180;

/**
 * Redis-backed Real-Time Control Bus, Single-Use WebSocket Handshake Tickets,
 * Cross-Instance Multi-Device Presence Store, and Ephemeral Typing State.
 *
 * Security invariants:
 * - Redis is NEVER the durable message store (PostgreSQL is sole source of truth).
 * - WS tickets are 256-bit CSPRNG, hashed with SHA-256 as the Redis key, TTL <= 30s,
 *   origin-bound, session-bound, and consumed atomically via `GETDEL`.
 * - Multi-device presence & connection caps are tracked in Redis across ALL API
 *   instances so horizontal scaling never relies on a single-instance in-memory map.
 * - Presence/typing keys have short TTLs and never store plaintext message bodies.
 */
export class RealtimeBusService {
  constructor(
    private readonly redis: Redis,
    private readonly config: ServerConfig,
  ) {}

  private async ensureConnected(): Promise<boolean> {
    if (this.redis.status === "ready") return true;
    try {
      if (this.redis.status === "wait") {
        await this.redis.connect();
      }
      return (this.redis.status as string) === "ready";
    } catch {
      return false;
    }
  }

  async issueWsTicket(input: {
    userId: string;
    sessionId: string;
    origin: string;
  }): Promise<{ ticket: string; expiresInSeconds: number }> {
    const rawTicket = randomBytes(32).toString("base64url");
    const hash = createHash("sha256").update(rawTicket, "utf8").digest("hex");
    const ttl = this.config.messaging.realtimeTicketTtlSeconds;
    const payload: WsTicketPayload = {
      userId: input.userId,
      sessionId: input.sessionId,
      origin: input.origin,
      issuedAtMs: Date.now(),
    };
    const ok = await this.ensureConnected();
    if (!ok) {
      throw new Error("Realtime ticket store unavailable");
    }
    await this.redis.set(`ps:ws:ticket:${hash}`, JSON.stringify(payload), "EX", ttl);
    return { ticket: rawTicket, expiresInSeconds: ttl };
  }

  async consumeWsTicket(rawTicket: string): Promise<WsTicketPayload | null> {
    if (!rawTicket || rawTicket.length < 32 || rawTicket.length > 128) return null;
    const ok = await this.ensureConnected();
    if (!ok) return null;
    const hash = createHash("sha256").update(rawTicket, "utf8").digest("hex");
    const key = `ps:ws:ticket:${hash}`;
    const raw = await this.redis.getdel(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as WsTicketPayload;
    } catch {
      return null;
    }
  }

  async publishControl(msg: RealtimeControlMessage): Promise<void> {
    try {
      const ok = await this.ensureConnected();
      if (!ok) return;
      await this.redis.publish(REALTIME_CONTROL_CHANNEL, JSON.stringify(msg));
    } catch {
      // Best-effort control fan-out; live PG session/enforcement guards remain authoritative
    }
  }

  async publishEvent(evt: RealtimeBusEvent): Promise<void> {
    try {
      const ok = await this.ensureConnected();
      if (!ok) return;
      await this.redis.publish(REALTIME_EVENTS_CHANNEL, JSON.stringify(evt));
    } catch {
      // Outbox worker will retry undelivered events
    }
  }

  private socketsKey(userId: string): string {
    return `ps:presence:sockets:${userId}`;
  }

  private modeKey(userId: string): string {
    return `ps:presence:mode:${userId}`;
  }

  private watchersKey(targetUserId: string): string {
    return `ps:presence:watchers:${targetUserId}`;
  }

  async getPreferredPresenceMode(userId: string): Promise<PresenceMode> {
    try {
      const ok = await this.ensureConnected();
      if (!ok) return "online";
      const raw = await this.redis.get(this.modeKey(userId));
      if (raw === "away" || raw === "invisible" || raw === "online") {
        return raw;
      }
      return "online";
    } catch {
      return "online";
    }
  }

  async setPreferredPresenceMode(userId: string, mode: PresenceMode): Promise<void> {
    try {
      const ok = await this.ensureConnected();
      if (!ok) return;
      await this.redis.set(this.modeKey(userId), mode, "EX", PRESENCE_MODE_TTL_SECONDS);
    } catch {
      // Presence mode preference is ephemeral
    }
  }

  private parseAndPruneEntries(
    rawMap: Record<string, string>,
    nowMs: number,
  ): { active: Array<[string, SocketPresenceEntry]>; expiredIds: string[] } {
    const active: Array<[string, SocketPresenceEntry]> = [];
    const expiredIds: string[] = [];
    for (const [socketId, raw] of Object.entries(rawMap)) {
      try {
        const parsed = JSON.parse(raw) as SocketPresenceEntry;
        if (parsed && typeof parsed.expiresAtMs === "number" && parsed.expiresAtMs > nowMs) {
          active.push([socketId, parsed]);
        } else {
          expiredIds.push(socketId);
        }
      } catch {
        expiredIds.push(socketId);
      }
    }
    return { active, expiredIds };
  }

  private computeEffectiveStatus(
    active: Array<[string, SocketPresenceEntry]>,
    preferredMode: PresenceMode | null,
  ): PresenceStatus {
    if (active.length === 0) return "offline";
    if (preferredMode === "invisible" || active.some(([, e]) => e.status === "invisible")) {
      return "invisible";
    }
    if (active.some(([, e]) => e.status === "online")) {
      return "online";
    }
    if (active.some(([, e]) => e.status === "away")) {
      return "away";
    }
    return "offline";
  }

  async countActiveSockets(userId: string, nowMs = Date.now()): Promise<number> {
    try {
      const ok = await this.ensureConnected();
      if (!ok) return 0;
      const key = this.socketsKey(userId);
      const rawMap = await this.redis.hgetall(key);
      const { active, expiredIds } = this.parseAndPruneEntries(rawMap, nowMs);
      if (expiredIds.length > 0) {
        await this.redis.hdel(key, ...expiredIds);
      }
      return active.length;
    } catch {
      return 0;
    }
  }

  async registerSocketPresence(
    userId: string,
    socketId: string,
    sessionId: string,
    status: PresenceMode,
    ttlSeconds = 75,
  ): Promise<{ activeCount: number; effectiveStatus: PresenceStatus }> {
    const nowMs = Date.now();
    try {
      const ok = await this.ensureConnected();
      if (!ok) return { activeCount: 1, effectiveStatus: status };

      const key = this.socketsKey(userId);
      const entry: SocketPresenceEntry = {
        sessionId,
        status,
        expiresAtMs: nowMs + ttlSeconds * 1_000,
        updatedAtMs: nowMs,
      };
      await this.redis.hset(key, socketId, JSON.stringify(entry));
      await this.redis.expire(key, Math.max(ttlSeconds * 2, 120));

      const rawMap = await this.redis.hgetall(key);
      const { active, expiredIds } = this.parseAndPruneEntries(rawMap, nowMs);
      if (expiredIds.length > 0) {
        await this.redis.hdel(key, ...expiredIds);
      }
      const preferred = await this.getPreferredPresenceMode(userId);
      const effectiveStatus = this.computeEffectiveStatus(active, preferred);
      await this.syncLegacyPresenceKey(userId, effectiveStatus, ttlSeconds);
      return { activeCount: active.length, effectiveStatus };
    } catch {
      return { activeCount: 1, effectiveStatus: status };
    }
  }

  async heartbeatSocketPresence(
    userId: string,
    socketId: string,
    sessionId: string,
    status: PresenceMode,
    ttlSeconds = 75,
  ): Promise<PresenceStatus> {
    const nowMs = Date.now();
    try {
      const ok = await this.ensureConnected();
      if (!ok) return status;

      await this.setPreferredPresenceMode(userId, status);
      const key = this.socketsKey(userId);
      const rawMap = await this.redis.hgetall(key);
      const { active, expiredIds } = this.parseAndPruneEntries(rawMap, nowMs);
      if (expiredIds.length > 0) {
        await this.redis.hdel(key, ...expiredIds);
      }

      // Synchronize user's explicit presence mode across all active devices so switching
      // Online <-> Away <-> Invisible takes immediate effect across multi-device sessions.
      const updatedFields: Record<string, string> = {};
      let foundSelf = false;
      for (const [sid, entry] of active) {
        const nextEntry: SocketPresenceEntry = {
          ...entry,
          status,
          updatedAtMs: nowMs,
          expiresAtMs: sid === socketId ? nowMs + ttlSeconds * 1_000 : entry.expiresAtMs,
        };
        updatedFields[sid] = JSON.stringify(nextEntry);
        if (sid === socketId) foundSelf = true;
      }
      if (!foundSelf) {
        updatedFields[socketId] = JSON.stringify({
          sessionId,
          status,
          expiresAtMs: nowMs + ttlSeconds * 1_000,
          updatedAtMs: nowMs,
        } satisfies SocketPresenceEntry);
      }

      await this.redis.hset(key, updatedFields);
      await this.redis.expire(key, Math.max(ttlSeconds * 2, 120));

      await this.syncLegacyPresenceKey(userId, status, ttlSeconds);
      return status;
    } catch {
      return status;
    }
  }

  async unregisterSocketPresence(
    userId: string,
    socketId: string,
  ): Promise<{ remainingCount: number; effectiveStatus: PresenceStatus }> {
    const nowMs = Date.now();
    try {
      const ok = await this.ensureConnected();
      if (!ok) return { remainingCount: 0, effectiveStatus: "offline" };

      const key = this.socketsKey(userId);
      await this.redis.hdel(key, socketId);
      const rawMap = await this.redis.hgetall(key);
      const { active, expiredIds } = this.parseAndPruneEntries(rawMap, nowMs);
      if (expiredIds.length > 0) {
        await this.redis.hdel(key, ...expiredIds);
      }

      if (active.length === 0) {
        await this.redis.del(key, `ps:presence:${userId}`);
        return { remainingCount: 0, effectiveStatus: "offline" };
      }

      const preferred = await this.getPreferredPresenceMode(userId);
      const effectiveStatus = this.computeEffectiveStatus(active, preferred);
      await this.syncLegacyPresenceKey(userId, effectiveStatus, 75);
      return { remainingCount: active.length, effectiveStatus };
    } catch {
      return { remainingCount: 0, effectiveStatus: "offline" };
    }
  }

  async unregisterSessionPresence(
    userId: string,
    sessionId?: string,
  ): Promise<{ remainingCount: number; effectiveStatus: PresenceStatus }> {
    const nowMs = Date.now();
    try {
      const ok = await this.ensureConnected();
      if (!ok) return { remainingCount: 0, effectiveStatus: "offline" };

      const key = this.socketsKey(userId);
      if (!sessionId) {
        await this.redis.del(key, `ps:presence:${userId}`);
        return { remainingCount: 0, effectiveStatus: "offline" };
      }

      const rawMap = await this.redis.hgetall(key);
      const { active, expiredIds } = this.parseAndPruneEntries(rawMap, nowMs);
      const toRemove = [...expiredIds];
      const remaining: Array<[string, SocketPresenceEntry]> = [];
      for (const pair of active) {
        if (pair[1].sessionId === sessionId) {
          toRemove.push(pair[0]);
        } else {
          remaining.push(pair);
        }
      }
      if (toRemove.length > 0) {
        await this.redis.hdel(key, ...toRemove);
      }
      if (remaining.length === 0) {
        await this.redis.del(key, `ps:presence:${userId}`);
        return { remainingCount: 0, effectiveStatus: "offline" };
      }
      const preferred = await this.getPreferredPresenceMode(userId);
      const effectiveStatus = this.computeEffectiveStatus(remaining, preferred);
      await this.syncLegacyPresenceKey(userId, effectiveStatus, 75);
      return { remainingCount: remaining.length, effectiveStatus };
    } catch {
      return { remainingCount: 0, effectiveStatus: "offline" };
    }
  }

  private async syncLegacyPresenceKey(
    userId: string,
    status: PresenceStatus,
    ttlSeconds: number,
  ): Promise<void> {
    if (status === "offline") {
      await this.redis.del(`ps:presence:${userId}`);
      return;
    }
    const val: StoredPresenceState = { status, updatedAtMs: Date.now() };
    await this.redis.set(`ps:presence:${userId}`, JSON.stringify(val), "EX", ttlSeconds);
  }

  async setPresence(userId: string, status: PresenceMode, ttlSeconds = 60): Promise<void> {
    try {
      const ok = await this.ensureConnected();
      if (!ok) return;
      await this.setPreferredPresenceMode(userId, status);
      await this.syncLegacyPresenceKey(userId, status, ttlSeconds);
    } catch {
      // Presence is ephemeral
    }
  }

  async clearPresence(userId: string): Promise<void> {
    try {
      const ok = await this.ensureConnected();
      if (!ok) return;
      await this.redis.del(this.socketsKey(userId), `ps:presence:${userId}`);
    } catch {
      // Ignore ephemeral clear error
    }
  }

  async getEffectivePresence(userId: string): Promise<PresenceStatus> {
    const batch = await this.getPresenceBatch([userId]);
    return batch.get(userId)?.status ?? "offline";
  }

  async getPresenceBatch(userIds: readonly string[]): Promise<Map<string, StoredPresenceState>> {
    const out = new Map<string, StoredPresenceState>();
    if (userIds.length === 0) return out;
    const nowMs = Date.now();
    try {
      const ok = await this.ensureConnected();
      if (!ok) return out;

      const pipeline = this.redis.pipeline();
      for (const id of userIds) {
        pipeline.hgetall(this.socketsKey(id));
        pipeline.get(this.modeKey(id));
        pipeline.get(`ps:presence:${id}`);
      }
      const res = await pipeline.exec();
      if (!res) return out;

      for (let i = 0; i < userIds.length; i += 1) {
        const uid = userIds[i]!;
        const rawMap = (res[i * 3]?.[1] ?? {}) as Record<string, string>;
        const prefRaw = res[i * 3 + 1]?.[1] as string | null | undefined;
        const legacyRaw = res[i * 3 + 2]?.[1] as string | null | undefined;

        const preferred: PresenceMode | null =
          prefRaw === "online" || prefRaw === "away" || prefRaw === "invisible" ? prefRaw : null;

        const { active } = this.parseAndPruneEntries(rawMap, nowMs);
        if (active.length > 0) {
          const effective = this.computeEffectiveStatus(active, preferred);
          if (effective !== "offline") {
            out.set(uid, { status: effective, updatedAtMs: nowMs });
          }
          continue;
        }

        // Backward-compatible fallback if a legacy key was written directly
        if (legacyRaw) {
          try {
            const parsed = JSON.parse(legacyRaw) as StoredPresenceState;
            if (
              parsed &&
              (parsed.status === "online" ||
                parsed.status === "away" ||
                parsed.status === "invisible")
            ) {
              out.set(uid, parsed);
            }
          } catch {
            // Ignore malformed ephemeral value
          }
        }
      }
    } catch {
      // Fail-closed to offline on Redis hiccup
    }
    return out;
  }

  async registerPresenceWatchers(watcherUserId: string, targetUserIds: readonly string[]) {
    if (targetUserIds.length === 0) return;
    try {
      const ok = await this.ensureConnected();
      if (!ok) return;
      const pipe = this.redis.pipeline();
      for (const targetId of targetUserIds) {
        const key = this.watchersKey(targetId);
        pipe.sadd(key, watcherUserId);
        pipe.expire(key, PRESENCE_WATCHERS_TTL_SECONDS);
      }
      await pipe.exec();
    } catch {
      // Best-effort watcher registration
    }
  }

  async getPresenceWatchers(targetUserId: string): Promise<string[]> {
    try {
      const ok = await this.ensureConnected();
      if (!ok) return [];
      return await this.redis.smembers(this.watchersKey(targetUserId));
    } catch {
      return [];
    }
  }

  async setTyping(conversationId: string, userId: string, isTyping: boolean): Promise<void> {
    try {
      const ok = await this.ensureConnected();
      if (!ok) return;
      const key = `ps:typing:${conversationId}:${userId}`;
      if (isTyping) {
        await this.redis.set(key, "1", "EX", 5);
      } else {
        await this.redis.del(key);
      }
    } catch {
      // Typing is ephemeral
    }
  }
}
