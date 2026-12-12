import { describe, expect, it } from "vitest";
import {
  buildResendWebhookRedactedMetadata,
  extractResendRecipientEmails,
  resendWebhookEnvelopeSchema,
} from "./resend-webhook.service.js";
import {
  bounceEventFixture,
  complaintEventFixture,
  deliveredEventFixture,
  suppressionAddedFixture,
} from "./resend-webhook.fixtures.js";

describe("resendWebhookEnvelopeSchema", () => {
  it("accepts documented bounce, complaint, delivered, and suppression fixtures", () => {
    for (const fixture of [
      bounceEventFixture(),
      complaintEventFixture(),
      deliveredEventFixture(),
      suppressionAddedFixture(),
    ]) {
      const parsed = resendWebhookEnvelopeSchema.safeParse(fixture);
      expect(parsed.success).toBe(true);
    }
  });

  it("rejects unknown event types and non-object envelopes", () => {
    expect(
      resendWebhookEnvelopeSchema.safeParse({
        type: "email.opened",
        created_at: "2024-01-15T12:00:00.000Z",
        data: { email_id: "x" },
      }).success,
    ).toBe(false);

    expect(
      resendWebhookEnvelopeSchema.safeParse({
        type: "email.bounced",
        created_at: "2024-01-15T12:00:00.000Z",
        data: "not-an-object",
      }).success,
    ).toBe(false);

    expect(resendWebhookEnvelopeSchema.safeParse([]).success).toBe(false);
  });
});

describe("resend webhook redaction helpers", () => {
  it("extracts recipients and never puts subject plaintext into metadata", () => {
    const bounce = bounceEventFixture();
    const parsed = resendWebhookEnvelopeSchema.parse(bounce);
    expect(extractResendRecipientEmails(parsed)).toEqual(["bounce@example.com"]);

    const meta = buildResendWebhookRedactedMetadata(parsed);
    expect(meta).not.toHaveProperty("subject");
    expect(JSON.stringify(meta)).not.toContain("Welcome to Acme");
    expect(meta.subjectSha256).toEqual(expect.any(String));
    expect(meta.recipientCount).toBe(1);
  });
});
