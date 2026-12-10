import { createHash, randomBytes } from "node:crypto";
import type Redis from "ioredis";
import type { ServerConfig } from "@retro-social/config";

export const REALTIME_CONTROL_CHANNEL = "ps:rt:control";
export const REALTIME_EVENTS_CHANNEL = "ps:rt:events";

export type RealtimeControlMessage =
  | { type: "session.revoked"; userId: string; sessionId?: string; reason: string }
  | { type: "user.enforced"; userId: string; reason: string }
  | { type: "user.blocked"; blockerUserId: string; blockedUserId: string }
  | { type: "conversation.kicked"; conversationId: string; userId: string; reason: string };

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

export type PresenceStatus = "online" | "away" | "invisible" | "offline";

export interface StoredPresenceState {
  status: "online" | "away" | "invisible";
  updatedAtMs: number;
}

/**
 * Redis-backed Real-Time Control Bus, Single-Use WebSocket Handshake Tickets,
 * and Ephemeral Presence / Typing State.
 *
 * Security invariants:
 * - Redis is NEVER the durable message store (PostgreSQL is sole source of truth).
 * - WS tickets are 256-bit CSPRNG, hashed with SHA-256 as the Redis key, TTL <= 30s,
 *   origin-bound, session-bound, and consumed atomically via `GETDEL`.
 * - Presence/typing keys have short TTLs (60s / 5s) and never store plaintext message bodies.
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

  async setPresence(
    userId: string,
    status: "online" | "away" | "invisible",
    ttlSeconds = 60,
  ): Promise<void> {
    try {
      const ok = await this.ensureConnected();
      if (!ok) return;
      const val: StoredPresenceState = { status, updatedAtMs: Date.now() };
      await this.redis.set(`ps:presence:${userId}`, JSON.stringify(val), "EX", ttlSeconds);
    } catch {
      // Presence is ephemeral
    }
  }

  async clearPresence(userId: string): Promise<void> {
    try {
      const ok = await this.ensureConnected();
      if (!ok) return;
      await this.redis.del(`ps:presence:${userId}`);
    } catch {
      // Ignore ephemeral clear error
    }
  }

  async getPresenceBatch(userIds: readonly string[]): Promise<Map<string, StoredPresenceState>> {
    const out = new Map<string, StoredPresenceState>();
    if (userIds.length === 0) return out;
    try {
      const ok = await this.ensureConnected();
      if (!ok) return out;
      const keys = userIds.map((id) => `ps:presence:${id}`);
      const values = await this.redis.mget(...keys);
      for (let i = 0; i < userIds.length; i += 1) {
        const raw = values[i];
        if (!raw) continue;
        try {
          out.set(userIds[i]!, JSON.parse(raw) as StoredPresenceState);
        } catch {
          // Ignore malformed ephemeral value
        }
      }
    } catch {
      // Fail-closed to offline on Redis hiccup
    }
    return out;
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
