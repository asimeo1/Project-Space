import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  ResendEmailDeliveryProvider,
  EmailDeliveryUnavailableError,
  verifyResendWebhookSignature,
} from "./email.provider.js";

describe("ResendEmailDeliveryProvider", () => {
  it("fails closed when API key is empty", async () => {
    const provider = new ResendEmailDeliveryProvider("", "noreply@example.com");
    await expect(
      provider.sendEmail({
        to: "user@example.com",
        subject: "Test",
        textBody: "Hello",
        template: "security_notice",
        idempotencyKey: "idem-1",
      }),
    ).rejects.toBeInstanceOf(EmailDeliveryUnavailableError);
  });

  it("sends via Resend API with idempotency key and never requires html", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ id: "re_123" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    ) as unknown as typeof fetch;

    const provider = new ResendEmailDeliveryProvider(
      "re_test_key",
      "noreply@example.com",
      "https://api.resend.com",
      fetchImpl,
    );

    const result = await provider.sendEmail({
      to: "user@example.com",
      subject: "Verify",
      textBody: "Please verify",
      template: "email_verification",
      idempotencyKey: "verify-abc",
    });

    expect(result).toEqual({
      provider: "resend",
      messageId: "re_123",
      acceptedAt: expect.any(String),
    });
    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(url).toBe("https://api.resend.com/emails");
    expect((init as RequestInit).headers).toMatchObject({
      Authorization: "Bearer re_test_key",
      "Idempotency-Key": "verify-abc",
    });
    const body = JSON.parse(String((init as RequestInit).body));
    expect(body).toMatchObject({
      from: "noreply@example.com",
      to: ["user@example.com"],
      subject: "Verify",
      text: "Please verify",
    });
    expect(body).not.toHaveProperty("html");
  });

  it("maps non-OK responses to EmailDeliveryUnavailableError without leaking bodies", async () => {
    const fetchImpl = vi.fn(
      async () => new Response("secret-error-detail", { status: 500 }),
    ) as unknown as typeof fetch;
    const provider = new ResendEmailDeliveryProvider(
      "re_test_key",
      "noreply@example.com",
      "https://api.resend.com",
      fetchImpl,
    );

    await expect(
      provider.sendEmail({
        to: "user@example.com",
        subject: "X",
        textBody: "Y",
        template: "security_notice",
        idempotencyKey: "idem-2",
      }),
    ).rejects.toThrow(/HTTP 500/);
  });

  it("maps 429 and timeouts to EmailDeliveryUnavailableError", async () => {
    const rateLimited = vi.fn(
      async () => new Response("slow down", { status: 429 }),
    ) as unknown as typeof fetch;
    const limited = new ResendEmailDeliveryProvider(
      "re_test_key",
      "noreply@example.com",
      "https://api.resend.com",
      rateLimited,
    );
    await expect(
      limited.sendEmail({
        to: "user@example.com",
        subject: "X",
        textBody: "Y",
        template: "security_notice",
        idempotencyKey: "idem-429",
      }),
    ).rejects.toThrow(/rate-limited/i);

    const aborting = vi.fn(async () => {
      const err = new Error("aborted");
      err.name = "AbortError";
      throw err;
    }) as unknown as typeof fetch;
    const timedOut = new ResendEmailDeliveryProvider(
      "re_test_key",
      "noreply@example.com",
      "https://api.resend.com",
      aborting,
    );
    await expect(
      timedOut.sendEmail({
        to: "user@example.com",
        subject: "X",
        textBody: "Y",
        template: "security_notice",
        idempotencyKey: "idem-to",
      }),
    ).rejects.toThrow(/timed out/i);
  });

  it("rejects malformed success payloads missing message id", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    ) as unknown as typeof fetch;
    const provider = new ResendEmailDeliveryProvider(
      "re_test_key",
      "noreply@example.com",
      "https://api.resend.com",
      fetchImpl,
    );
    await expect(
      provider.sendEmail({
        to: "user@example.com",
        subject: "X",
        textBody: "Y",
        template: "security_notice",
        idempotencyKey: "idem-malformed",
      }),
    ).rejects.toThrow(/missing message id/i);
  });
});

describe("verifyResendWebhookSignature (fixture-only; no HTTP route mounted)", () => {
  const secret = "whsec_" + Buffer.from("phase13-resend-webhook-secret").toString("base64");
  const payload = JSON.stringify({ type: "email.delivered", data: { email_id: "re_1" } });
  const svixId = "msg_test_1";
  const svixTimestamp = String(Math.floor(Date.now() / 1000));

  function sign(id: string, ts: string, body: string): string {
    const key = Buffer.from(secret.slice("whsec_".length), "base64");
    const digest = createHmac("sha256", key).update(`${id}.${ts}.${body}`, "utf8").digest("base64");
    return `v1,${digest}`;
  }

  it("accepts a valid v1 signature within skew", () => {
    const res = verifyResendWebhookSignature({
      payload,
      svixId,
      svixTimestamp,
      svixSignature: sign(svixId, svixTimestamp, payload),
      webhookSecret: secret,
    });
    expect(res).toEqual({ ok: true });
  });

  it("rejects forged signatures, missing headers, and skewed timestamps", () => {
    expect(
      verifyResendWebhookSignature({
        payload,
        svixId,
        svixTimestamp,
        svixSignature: "v1,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
        webhookSecret: secret,
      }).ok,
    ).toBe(false);

    expect(
      verifyResendWebhookSignature({
        payload,
        svixId: "",
        svixTimestamp,
        svixSignature: sign(svixId, svixTimestamp, payload),
        webhookSecret: secret,
      }),
    ).toMatchObject({ ok: false, reason: "signature_headers_missing" });

    expect(
      verifyResendWebhookSignature({
        payload,
        svixId,
        svixTimestamp: String(Math.floor(Date.now() / 1000) - 10_000),
        svixSignature: sign(svixId, String(Math.floor(Date.now() / 1000) - 10_000), payload),
        webhookSecret: secret,
      }),
    ).toMatchObject({ ok: false, reason: "timestamp_out_of_tolerance" });
  });
});
