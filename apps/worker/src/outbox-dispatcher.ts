import net from "node:net";
import type { AuthConfig, PublicConfig, ServerConfig } from "@retro-social/config";
import { emailSuppressions, formatSafeOutboxError, outboxEvents } from "@retro-social/db";
import {
  and,
  eq,
  unsealAuthOutboxEmailPayload,
  type AuthOutboxEmailContent,
  type AuthOutboxEmailEventType,
  type DbHandle,
} from "@retro-social/db/client";

/** Persist only charset-safe provider message ids (Resend UUIDs; local ids sanitized). */
export function sanitizeProviderMessageId(raw: string): string | null {
  const cleaned = raw
    .trim()
    .replace(/^<|>$/g, "")
    .replace(/[^A-Za-z0-9._:-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 128);
  return cleaned.length >= 1 ? cleaned : null;
}

export const AUTH_EMAIL_OUTBOX_EVENT_TYPES: readonly AuthOutboxEmailEventType[] = [
  "auth.email.verification_requested",
  "auth.email.password_recovery_requested",
  "auth.email.email_change_requested",
  "auth.email.security_notice",
  "auth.email.enforcement_notice",
  "auth.email.appeal_decision",
];

export interface OutboxEmailTransport {
  readonly providerName: string;
  send(message: {
    to: string;
    subject: string;
    textBody: string;
    template: string;
    idempotencyKey: string;
  }): Promise<{ messageId: string }>;
}

export class UnconfiguredOutboxEmailTransport implements OutboxEmailTransport {
  readonly providerName = "unconfigured";

  async send(): Promise<{ messageId: string }> {
    throw new Error(
      "No production email provider configured (Decision Register EMAIL-PROVIDER pending owner approval)",
    );
  }
}

function sanitizeSmtpHeader(value: string): string {
  return value.replaceAll(/[\r\n]+/g, " ").trim();
}

/**
 * Loopback-only SMTP transport for local Mailpit (`127.0.0.1:1025`).
 * Never allowed outside `APP_ENV=local` and rejects non-loopback hosts.
 */
export class LocalMailpitOutboxTransport implements OutboxEmailTransport {
  readonly providerName = "local_mailpit";

  constructor(
    appEnv: PublicConfig["appEnv"],
    private readonly smtpHost: string,
    private readonly smtpPort: number,
    private readonly fromAddress: string,
  ) {
    if (appEnv !== "local") {
      throw new Error(`LocalMailpitOutboxTransport is forbidden when APP_ENV=${appEnv}`);
    }
    if (smtpHost !== "127.0.0.1" && smtpHost !== "localhost" && smtpHost !== "::1") {
      throw new Error(`LocalMailpitOutboxTransport requires loopback host, got ${smtpHost}`);
    }
  }

  async send(message: {
    to: string;
    subject: string;
    textBody: string;
    template: string;
    idempotencyKey: string;
  }): Promise<{ messageId: string }> {
    const from = sanitizeSmtpHeader(this.fromAddress);
    const to = sanitizeSmtpHeader(message.to);
    const subject = sanitizeSmtpHeader(message.subject);
    const messageId = `<${sanitizeSmtpHeader(message.idempotencyKey)}@project-space.local>`;

    const rawMime = [
      `From: ${from}`,
      `To: ${to}`,
      `Subject: ${subject}`,
      `Message-ID: ${messageId}`,
      `X-Project-Space-Template: ${sanitizeSmtpHeader(message.template)}`,
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=utf-8",
      "",
      message.textBody.replaceAll(/\r?\n/g, "\r\n").replaceAll(/^\./gm, ".."),
      "",
    ].join("\r\n");

    await this.deliverViaSmtp(from, to, rawMime);
    return { messageId };
  }

  private deliverViaSmtp(from: string, to: string, body: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = net.createConnection({ host: this.smtpHost, port: this.smtpPort });
      socket.setTimeout(5_000);

      const commands = [
        "EHLO project-space.local",
        `MAIL FROM:<${from}>`,
        `RCPT TO:<${to}>`,
        "DATA",
        `${body}\r\n.`,
        "QUIT",
      ];
      let step = -1;
      let buffer = "";

      const fail = (err: Error) => {
        socket.destroy();
        reject(err);
      };

      socket.on("timeout", () => fail(new Error("Local Mailpit SMTP connection timed out")));
      socket.on("error", (err) => fail(err));

      socket.on("data", (chunk) => {
        buffer += chunk.toString("utf8");
        const lines = buffer.split("\r\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line || line[3] === "-") continue;
          const code = Number(line.slice(0, 3));
          if (Number.isNaN(code) || code >= 400) {
            fail(new Error(`SMTP rejected command at step ${step}: ${line}`));
            return;
          }
          step += 1;
          if (step < commands.length) {
            socket.write(`${commands[step]}\r\n`);
          } else {
            socket.end();
            resolve();
            return;
          }
        }
      });
    });
  }
}

export class InMemoryOutboxEmailTransport implements OutboxEmailTransport {
  readonly providerName = "in_memory_test";
  readonly sent: Array<{
    to: string;
    subject: string;
    textBody: string;
    template: string;
    idempotencyKey: string;
    messageId: string;
  }> = [];

  constructor(appEnv: PublicConfig["appEnv"]) {
    if (appEnv !== "local") {
      throw new Error(`InMemoryOutboxEmailTransport is forbidden when APP_ENV=${appEnv}`);
    }
  }

  async send(message: {
    to: string;
    subject: string;
    textBody: string;
    template: string;
    idempotencyKey: string;
  }): Promise<{ messageId: string }> {
    const messageId = `inmem-${this.sent.length + 1}-${message.idempotencyKey}`;
    this.sent.push({ ...message, messageId });
    return { messageId };
  }
}

/**
 * Resend outbox transport — mirrors API ResendEmailDeliveryProvider.
 * Does not log API keys, tokens, or email bodies.
 */
export class ResendOutboxEmailTransport implements OutboxEmailTransport {
  readonly providerName = "resend";

  constructor(
    private readonly apiKey: string,
    private readonly fromAddress: string,
    private readonly apiBaseUrl: string = "https://api.resend.com",
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async send(message: {
    to: string;
    subject: string;
    textBody: string;
    template: string;
    idempotencyKey: string;
  }): Promise<{ messageId: string }> {
    if (!this.apiKey.trim()) {
      throw new Error(
        "Resend API key is not configured (RESEND_API_KEY required for EMAIL_PROVIDER=resend)",
      );
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await this.fetchImpl(`${this.apiBaseUrl.replace(/\/+$/, "")}/emails`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": message.idempotencyKey.slice(0, 256),
        },
        body: JSON.stringify({
          from: this.fromAddress,
          to: [message.to],
          subject: message.subject,
          text: message.textBody,
          tags: [{ name: "template", value: message.template.slice(0, 64) }],
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`Resend rejected outbox send (HTTP ${res.status})`);
      }
      const payload = (await res.json()) as { id?: string };
      if (!payload.id || typeof payload.id !== "string") {
        throw new Error("Resend response missing message id");
      }
      return { messageId: payload.id };
    } finally {
      clearTimeout(timer);
    }
  }
}

export function createOutboxEmailTransport(
  appEnv: PublicConfig["appEnv"],
  emailCfg: AuthConfig["email"],
): OutboxEmailTransport {
  if (emailCfg.provider === "local_mailpit") {
    return new LocalMailpitOutboxTransport(
      appEnv,
      emailCfg.smtpHost,
      emailCfg.smtpPort,
      emailCfg.fromAddress,
    );
  }
  if (emailCfg.provider === "in_memory_test") {
    return new InMemoryOutboxEmailTransport(appEnv);
  }
  if (emailCfg.provider === "resend") {
    return new ResendOutboxEmailTransport(
      emailCfg.resendApiKey,
      emailCfg.fromAddress,
      emailCfg.resendApiBaseUrl || "https://api.resend.com",
    );
  }
  return new UnconfiguredOutboxEmailTransport();
}

export interface OutboxDispatcherOptions {
  batchSize?: number;
  maxAttempts?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  processingLeaseMs?: number;
}

export interface OutboxDispatchBatchResult {
  claimed: number;
  published: number;
  failed: number;
  deadLettered: number;
}

interface ClaimedOutboxRow {
  id: string;
  event_id: string;
  event_type: AuthOutboxEmailEventType;
  payload: Record<string, unknown>;
  attempt_count: number;
  idempotency_key: string | null;
}

/**
 * Transactional Outbox Email Dispatcher for `apps/worker`.
 *
 * Least-privilege & reliability guarantees:
 * - Operates strictly within `retro_worker_runtime`'s column-level grants on `app.outbox_events`.
 * - Claims pending/due rows with `FOR UPDATE SKIP LOCKED` in a short TX, releasing DB connections
 *   BEFORE performing SMTP network I/O.
 * - Unseals AES-256-GCM envelopes using `SESSION_SECRET` + AAD `(eventType, idempotencyKey)`.
 * - Applies exponential backoff on transient failures and transitions to `dead` after `maxAttempts`.
 */
export class OutboxEmailDispatcher {
  private readonly batchSize: number;
  private readonly maxAttempts: number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly processingLeaseMs: number;

  constructor(
    private readonly dbHandle: DbHandle,
    private readonly config: {
      sessionSecret: string;
      auth?: Pick<ServerConfig["auth"], "outboxEncryption">;
    },
    private readonly transport: OutboxEmailTransport,
    options?: OutboxDispatcherOptions,
  ) {
    this.batchSize = options?.batchSize ?? 20;
    this.maxAttempts = options?.maxAttempts ?? 5;
    this.baseBackoffMs = options?.baseBackoffMs ?? 5_000;
    this.maxBackoffMs = options?.maxBackoffMs ?? 300_000;
    this.processingLeaseMs = options?.processingLeaseMs ?? 60_000;
  }

  computeNextRetryDelayMs(attemptNumber: number): number {
    const exponent = Math.max(0, attemptNumber - 1);
    return Math.min(this.maxBackoffMs, this.baseBackoffMs * 2 ** exponent);
  }

  async processBatch(now: Date = new Date()): Promise<OutboxDispatchBatchResult> {
    // 1. Atomically claim due pending/failed rows (plus crash-orphaned processing rows past lease)
    //    via `FOR UPDATE SKIP LOCKED` on a single connection.
    const client = await this.dbHandle.pool.connect();
    let claimed: ClaimedOutboxRow[];
    try {
      await client.query("BEGIN");
      const selectRes = await client.query<ClaimedOutboxRow>(
        `SELECT id, event_id, event_type, payload, attempt_count, idempotency_key
         FROM app.outbox_events
         WHERE event_type = ANY($1::text[])
           AND (
             status = 'pending'
             OR (status = 'failed' AND (next_attempt_at IS NULL OR next_attempt_at <= $2::timestamptz))
             OR (status = 'processing' AND next_attempt_at IS NOT NULL AND next_attempt_at <= $2::timestamptz)
           )
         ORDER BY created_at ASC
         LIMIT $3
         FOR UPDATE SKIP LOCKED`,
        [AUTH_EMAIL_OUTBOX_EVENT_TYPES, now.toISOString(), this.batchSize],
      );

      if (selectRes.rows.length > 0) {
        const ids = selectRes.rows.map((r) => r.id);
        const leaseUntil = new Date(
          Math.max(now.getTime(), Date.now()) + this.processingLeaseMs,
        ).toISOString();
        await client.query(
          `UPDATE app.outbox_events
           SET status = 'processing',
               next_attempt_at = GREATEST($2::timestamptz, created_at)
           WHERE id = ANY($1::uuid[])`,
          [ids, leaseUntil],
        );
      }

      await client.query("COMMIT");
      claimed = selectRes.rows;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }

    const summary: OutboxDispatchBatchResult = {
      claimed: claimed.length,
      published: 0,
      failed: 0,
      deadLettered: 0,
    };

    // 2. Deliver each claimed row OUTSIDE any DB transaction
    for (const row of claimed) {
      const nextAttempt = row.attempt_count + 1;
      const idempotencyKey = row.idempotency_key ?? row.event_id;

      try {
        const content: AuthOutboxEmailContent = unsealAuthOutboxEmailPayload({
          eventType: row.event_type,
          idempotencyKey,
          payload: row.payload,
          sessionSecret: this.config.sessionSecret,
          outboxKeyRing: this.config.auth?.outboxEncryption,
        });

        const recipientNormalized = content.recipientEmail.trim().toLowerCase();
        const suppressed = await this.dbHandle.db
          .select({ id: emailSuppressions.id })
          .from(emailSuppressions)
          .where(
            and(
              eq(emailSuppressions.emailNormalized, recipientNormalized),
              eq(emailSuppressions.active, true),
            ),
          )
          .limit(1);
        if (suppressed.length > 0) {
          const publishedAt = new Date(Math.max(now.getTime(), Date.now()));
          await this.dbHandle.db
            .update(outboxEvents)
            .set({
              status: "published",
              attemptCount: nextAttempt,
              nextAttemptAt: null,
              lastError: "suppressed_recipient",
              publishedAt,
              deliveryOutcome: "suppressed",
              deliveryOutcomeAt: publishedAt,
            })
            .where(and(eq(outboxEvents.id, row.id), eq(outboxEvents.status, "processing")));
          summary.published += 1;
          continue;
        }

        const sendResult = await this.transport.send({
          to: content.recipientEmail,
          subject: content.subject,
          textBody: content.textBody,
          template: content.template,
          idempotencyKey,
        });

        const publishedAt = new Date(Math.max(now.getTime(), Date.now()));
        await this.dbHandle.db
          .update(outboxEvents)
          .set({
            status: "published",
            attemptCount: nextAttempt,
            nextAttemptAt: null,
            lastError: null,
            publishedAt,
            providerMessageId: sanitizeProviderMessageId(sendResult.messageId),
          })
          .where(and(eq(outboxEvents.id, row.id), eq(outboxEvents.status, "processing")));

        summary.published += 1;
      } catch (err) {
        const safeError = formatSafeOutboxError(err);
        const isDead = nextAttempt >= this.maxAttempts;
        const retryAt = isDead
          ? null
          : new Date(
              Math.max(now.getTime(), Date.now()) + this.computeNextRetryDelayMs(nextAttempt),
            );

        await this.dbHandle.db
          .update(outboxEvents)
          .set({
            status: isDead ? "dead" : "failed",
            attemptCount: nextAttempt,
            nextAttemptAt: retryAt,
            lastError: safeError,
          })
          .where(and(eq(outboxEvents.id, row.id), eq(outboxEvents.status, "processing")));

        if (isDead) {
          summary.deadLettered += 1;
        } else {
          summary.failed += 1;
        }
      }
    }

    return summary;
  }
}
