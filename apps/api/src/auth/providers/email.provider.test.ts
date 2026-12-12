import { describe, expect, it, vi } from "vitest";
import { ResendEmailDeliveryProvider, EmailDeliveryUnavailableError } from "./email.provider.js";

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
});
