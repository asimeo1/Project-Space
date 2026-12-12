import { createHmac } from "node:crypto";

/** Deterministic local/CI Svix secret (whsec_ + base64). Never a production secret. */
export const RESEND_WEBHOOK_TEST_SECRET =
  "whsec_" + Buffer.from("phase13-resend-webhook-secret").toString("base64");

export function signResendWebhookPayload(params: {
  payload: string;
  svixId: string;
  svixTimestamp: string;
  secret?: string;
}): string {
  const secret = params.secret ?? RESEND_WEBHOOK_TEST_SECRET;
  const key = secret.startsWith("whsec_")
    ? Buffer.from(secret.slice("whsec_".length), "base64")
    : Buffer.from(secret, "utf8");
  const digest = createHmac("sha256", key)
    .update(`${params.svixId}.${params.svixTimestamp}.${params.payload}`, "utf8")
    .digest("base64");
  return `v1,${digest}`;
}

export function buildResendWebhookHeaders(params: {
  payload: string;
  svixId: string;
  svixTimestamp?: string;
  secret?: string;
}): Record<string, string> {
  const svixTimestamp = params.svixTimestamp ?? String(Math.floor(Date.now() / 1000));
  return {
    "svix-id": params.svixId,
    "svix-timestamp": svixTimestamp,
    "svix-signature": signResendWebhookPayload({
      payload: params.payload,
      svixId: params.svixId,
      svixTimestamp,
      secret: params.secret,
    }),
    "content-type": "application/json",
  };
}

export function bounceEventFixture() {
  return {
    type: "email.bounced" as const,
    created_at: "2024-01-15T12:00:00.000Z",
    data: {
      email_id: "ae2014de-c168-4c61-8267-70d2662a1ce1",
      from: "Acme <noreply@acme.com>",
      to: ["bounce@example.com"],
      subject: "Welcome to Acme",
      bounce: { type: "Permanent", subType: "General", message: "smtp; 550 user unknown" },
    },
  };
}

export function complaintEventFixture() {
  return {
    type: "email.complained" as const,
    created_at: "2024-01-15T12:05:00.000Z",
    data: {
      email_id: "be2014de-c168-4c61-8267-70d2662a1ce2",
      to: ["complaint@example.com"],
      subject: "Security notice",
    },
  };
}

export function deliveredEventFixture() {
  return {
    type: "email.delivered" as const,
    created_at: "2024-01-15T12:00:00.000Z",
    data: {
      email_id: "ae2014de-c168-4c61-8267-70d2662a1ce1",
      from: "Acme <noreply@acme.com>",
      to: ["delivered@resend.dev"],
      subject: "Welcome to Acme",
    },
  };
}

export function suppressionAddedFixture() {
  return {
    type: "suppression.added" as const,
    created_at: "2024-01-15T12:10:00.000Z",
    data: {
      id: "sup_1",
      email: "suppressed@example.com",
      origin: "bounce" as const,
      source_id: "ae2014de-c168-4c61-8267-70d2662a1ce1",
      created_at: "2024-01-15T12:10:00.000Z",
    },
  };
}
