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
  return new UnconfiguredEmailProvider();
}
