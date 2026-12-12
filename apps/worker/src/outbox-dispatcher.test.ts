import { describe, expect, it } from "vitest";
import {
  createOutboxEmailTransport,
  InMemoryOutboxEmailTransport,
  LocalMailpitOutboxTransport,
  OutboxEmailDispatcher,
  UnconfiguredOutboxEmailTransport,
} from "./outbox-dispatcher.js";

describe("OutboxEmailDispatcher and transports", () => {
  it("forbids local Mailpit and in-memory transports outside APP_ENV=local and rejects non-loopback hosts", () => {
    expect(
      () => new LocalMailpitOutboxTransport("production", "127.0.0.1", 1025, "no-reply@local"),
    ).toThrow(/forbidden/i);
    expect(
      () => new LocalMailpitOutboxTransport("staging", "127.0.0.1", 1025, "no-reply@local"),
    ).toThrow(/forbidden/i);
    expect(
      () => new LocalMailpitOutboxTransport("local", "10.0.0.5", 1025, "no-reply@local"),
    ).toThrow(/loopback/i);
    expect(() => new InMemoryOutboxEmailTransport("production")).toThrow(/forbidden/i);
  });

  it("fails closed when email provider is unconfigured", async () => {
    const transport = createOutboxEmailTransport("production", {
      provider: "unconfigured",
      smtpHost: "127.0.0.1",
      smtpPort: 1025,
      fromAddress: "no-reply@project-space.local",
      mailpitApiUrl: "http://127.0.0.1:8025",
      resendApiKey: "",
      resendApiBaseUrl: "https://api.resend.com",
      resendWebhookSecret: "",
    });
    expect(transport).toBeInstanceOf(UnconfiguredOutboxEmailTransport);
    await expect(
      transport.send({
        to: "user@example.com",
        subject: "Test",
        textBody: "Test body",
        template: "security_notice",
        idempotencyKey: "k1",
      }),
    ).rejects.toThrow(/pending owner approval/i);
  });

  it("computes bounded exponential retry backoff delays", () => {
    const dispatcher = new OutboxEmailDispatcher(
      {} as never,
      { sessionSecret: "unit-test-secret-0123456789abcdef0123456789" },
      new InMemoryOutboxEmailTransport("local"),
      { baseBackoffMs: 1_000, maxBackoffMs: 10_000 },
    );

    expect(dispatcher.computeNextRetryDelayMs(1)).toBe(1_000);
    expect(dispatcher.computeNextRetryDelayMs(2)).toBe(2_000);
    expect(dispatcher.computeNextRetryDelayMs(3)).toBe(4_000);
    expect(dispatcher.computeNextRetryDelayMs(4)).toBe(8_000);
    expect(dispatcher.computeNextRetryDelayMs(5)).toBe(10_000);
  });
});
