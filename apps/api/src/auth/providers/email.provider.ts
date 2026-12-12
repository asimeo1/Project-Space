import { createHmac, timingSafeEqual } from "node:crypto";
import net from "node:net";
import type { AuthConfig, PublicConfig } from "@retro-social/config";

export type AuthEmailTemplate =
  | "email_verification"
  | "password_recovery"
  | "email_change_verification"
  | "security_notice"
  | "enforcement_notice"
  | "appeal_decision";

export interface TransactionalEmailMessage {
  to: string;
  subject: string;
  textBody: string;
  htmlBody?: string;
  template: AuthEmailTemplate;
  idempotencyKey: string;
}

export interface EmailSendResult {
  provider: string;
  messageId: string;
  acceptedAt: string;
}

export interface EmailDeliveryProvider {
  readonly providerName: string;
  sendEmail(message: TransactionalEmailMessage): Promise<EmailSendResult>;
}

export class EmailDeliveryUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmailDeliveryUnavailableError";
  }
}

export class UnconfiguredEmailProvider implements EmailDeliveryProvider {
  readonly providerName = "unconfigured";

  async sendEmail(_message: TransactionalEmailMessage): Promise<EmailSendResult> {
    throw new EmailDeliveryUnavailableError(
      "No production email provider configured (Decision Register EMAIL-PROVIDER pending approval)",
    );
  }
}

/** Isolated in-memory capture adapter for unit tests (never permitted in staging/production). */
export class InMemoryCaptureEmailProvider implements EmailDeliveryProvider {
  readonly providerName = "in_memory_test";
  readonly captured: Array<TransactionalEmailMessage & { messageId: string; sentAt: string }> = [];

  constructor(appEnv: PublicConfig["appEnv"]) {
    if (appEnv !== "local") {
      throw new Error(`InMemoryCaptureEmailProvider is forbidden when APP_ENV=${appEnv}`);
    }
  }

  async sendEmail(message: TransactionalEmailMessage): Promise<EmailSendResult> {
    const messageId = `inmem-${this.captured.length + 1}-${message.idempotencyKey}`;
    const sentAt = new Date().toISOString();
    this.captured.push({ ...message, messageId, sentAt });
    return { provider: this.providerName, messageId, acceptedAt: sentAt };
  }

  clear(): void {
    this.captured.length = 0;
  }
}

function sanitizeHeaderValue(value: string): string {
  return value.replaceAll(/[\r\n]+/g, " ").trim();
}

/**
 * Minimal loopback-only SMTP client targeting local Mailpit (`127.0.0.1:1025`).
 * Zero external SMTP dependencies; strictly rejects non-loopback hosts.
 */
export class LocalMailpitEmailProvider implements EmailDeliveryProvider {
  readonly providerName = "local_mailpit";

  constructor(
    appEnv: PublicConfig["appEnv"],
    private readonly smtpHost: string,
    private readonly smtpPort: number,
    private readonly fromAddress: string,
  ) {
    if (appEnv !== "local") {
      throw new Error(`LocalMailpitEmailProvider is forbidden when APP_ENV=${appEnv}`);
    }
    if (smtpHost !== "127.0.0.1" && smtpHost !== "localhost" && smtpHost !== "::1") {
      throw new Error(`LocalMailpitEmailProvider requires loopback SMTP host, got ${smtpHost}`);
    }
  }

  async sendEmail(message: TransactionalEmailMessage): Promise<EmailSendResult> {
    const from = sanitizeHeaderValue(this.fromAddress);
    const to = sanitizeHeaderValue(message.to);
    const subject = sanitizeHeaderValue(message.subject);
    const messageId = `<${message.idempotencyKey}@project-space.local>`;

    const rawMime = [
      `From: ${from}`,
      `To: ${to}`,
      `Subject: ${subject}`,
      `Message-ID: ${messageId}`,
      `X-Project-Space-Template: ${message.template}`,
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=utf-8",
      "",
      message.textBody.replaceAll(/\r?\n/g, "\r\n").replaceAll(/^\./gm, ".."),
      "",
    ].join("\r\n");

    await this.sendRawSmtp(from, to, rawMime);
    return {
      provider: this.providerName,
      messageId,
      acceptedAt: new Date().toISOString(),
    };
  }

  private sendRawSmtp(from: string, to: string, body: string): Promise<void> {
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
        reject(new EmailDeliveryUnavailableError(err.message));
      };

      socket.on("timeout", () => fail(new Error("Local Mailpit SMTP connection timed out")));
      socket.on("error", (err) => fail(err));

      socket.on("data", (chunk) => {
        buffer += chunk.toString("utf8");
        const lines = buffer.split("\r\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line || line[3] === "-") continue; // multiline SMTP response continuation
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

/**
 * Production-compatible Resend adapter (Decision Register EMAIL-PROVIDER → Proposed Resend).
 * Never logs API keys, reset tokens, verification links, or full email bodies.
 * Without RESEND_API_KEY the adapter fails closed at send time.
 */
export class ResendEmailDeliveryProvider implements EmailDeliveryProvider {
  readonly providerName = "resend";

  constructor(
    private readonly apiKey: string,
    private readonly fromAddress: string,
    private readonly apiBaseUrl: string = "https://api.resend.com",
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async sendEmail(message: TransactionalEmailMessage): Promise<EmailSendResult> {
    if (!this.apiKey.trim()) {
      throw new EmailDeliveryUnavailableError(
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
          ...(message.htmlBody ? { html: message.htmlBody } : {}),
          tags: [{ name: "template", value: message.template.slice(0, 64) }],
        }),
        signal: controller.signal,
      });

      if (res.status === 429) {
        throw new EmailDeliveryUnavailableError("Resend rate-limited the send request");
      }
      if (!res.ok) {
        throw new EmailDeliveryUnavailableError(
          `Resend rejected the send request (HTTP ${res.status})`,
        );
      }
      const payload = (await res.json()) as { id?: string };
      if (!payload.id || typeof payload.id !== "string") {
        throw new EmailDeliveryUnavailableError("Resend response missing message id");
      }
      return {
        provider: this.providerName,
        messageId: payload.id,
        acceptedAt: new Date().toISOString(),
      };
    } catch (err) {
      if (err instanceof EmailDeliveryUnavailableError) throw err;
      const name = err instanceof Error ? err.name : "Error";
      throw new EmailDeliveryUnavailableError(
        name === "AbortError"
          ? "Resend request timed out"
          : "Resend request failed (network or protocol error)",
      );
    } finally {
      clearTimeout(timer);
    }
  }
}

export function createEmailDeliveryProvider(
  appEnv: PublicConfig["appEnv"],
  cfg: AuthConfig["email"],
): EmailDeliveryProvider {
  if (cfg.provider === "in_memory_test") {
    return new InMemoryCaptureEmailProvider(appEnv);
  }
  if (cfg.provider === "local_mailpit") {
    return new LocalMailpitEmailProvider(appEnv, cfg.smtpHost, cfg.smtpPort, cfg.fromAddress);
  }
  if (cfg.provider === "resend") {
    return new ResendEmailDeliveryProvider(
      cfg.resendApiKey,
      cfg.fromAddress,
      cfg.resendApiBaseUrl || "https://api.resend.com",
    );
  }
  return new UnconfiguredEmailProvider();
}

/**
 * Svix-style webhook signature verification for Resend delivery events.
 *
 * Honest scope: this is a **pure verifier** for local/CI fixtures and future wiring.
 * There is **no HTTP webhook controller mounted** in Phase 13 — bounce/complaint handling
 * remains incomplete until an authenticated route is added and activated under the
 * Production Activation Matrix (G07).
 *
 * Expected headers (Resend/Svix naming — confirm against live docs before activation):
 * `svix-id`, `svix-timestamp`, `svix-signature` (`v1,<base64-hmac>` space-separated).
 */
export function verifyResendWebhookSignature(input: {
  payload: string;
  svixId: string;
  svixTimestamp: string;
  svixSignature: string;
  webhookSecret: string;
  nowMs?: number;
  maxSkewSeconds?: number;
}): { ok: true } | { ok: false; reason: string } {
  const secret = input.webhookSecret.trim();
  if (!secret) return { ok: false, reason: "webhook_secret_missing" };
  if (!input.svixId || !input.svixTimestamp || !input.svixSignature) {
    return { ok: false, reason: "signature_headers_missing" };
  }

  const ts = Number(input.svixTimestamp);
  if (!Number.isFinite(ts)) return { ok: false, reason: "timestamp_invalid" };
  const nowSec = Math.floor((input.nowMs ?? Date.now()) / 1000);
  const skew = input.maxSkewSeconds ?? 300;
  if (Math.abs(nowSec - ts) > skew) return { ok: false, reason: "timestamp_out_of_tolerance" };

  // Svix secrets are commonly `whsec_<base64>`; accept raw secret bytes when prefix absent.
  let key: Buffer;
  if (secret.startsWith("whsec_")) {
    key = Buffer.from(secret.slice("whsec_".length), "base64");
  } else {
    key = Buffer.from(secret, "utf8");
  }

  const signed = `${input.svixId}.${input.svixTimestamp}.${input.payload}`;
  const expected = createHmac("sha256", key).update(signed, "utf8").digest("base64");

  const candidates = input.svixSignature
    .split(" ")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => (part.startsWith("v1,") ? part.slice(3) : part));

  for (const candidate of candidates) {
    const a = Buffer.from(candidate);
    const b = Buffer.from(expected);
    if (a.length === b.length && timingSafeEqual(a, b)) {
      return { ok: true };
    }
  }
  return { ok: false, reason: "signature_mismatch" };
}
