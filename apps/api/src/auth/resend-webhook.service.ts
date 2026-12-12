import { createHash } from "node:crypto";
import { HttpStatus, Injectable } from "@nestjs/common";
import { emailSuppressions, emailWebhookEvents, outboxEvents } from "@retro-social/db";
import { and, eq, type DbHandle } from "@retro-social/db/client";
import { z } from "zod";
import { AuthApiError } from "./auth.errors.js";
import { verifyResendWebhookSignature } from "./providers/email.provider.js";

const RESEND_PROVIDER = "resend";

/** Handled email + suppression event types from official Resend webhook event catalogue. */
export const RESEND_HANDLED_EVENT_TYPES = [
  "email.sent",
  "email.delivered",
  "email.delivery_delayed",
  "email.bounced",
  "email.complained",
  "email.failed",
  "email.suppressed",
  "suppression.added",
  "suppression.removed",
] as const;

export type ResendHandledEventType = (typeof RESEND_HANDLED_EVENT_TYPES)[number];

type DeliveryOutcome =
  "sent" | "delivered" | "delivery_delayed" | "bounced" | "complained" | "failed" | "suppressed";

const OUTCOME_BY_EVENT: Partial<Record<ResendHandledEventType, DeliveryOutcome>> = {
  "email.sent": "sent",
  "email.delivered": "delivered",
  "email.delivery_delayed": "delivery_delayed",
  "email.bounced": "bounced",
  "email.complained": "complained",
  "email.failed": "failed",
  "email.suppressed": "suppressed",
};

const SUPPRESS_REASON_BY_EVENT: Partial<
  Record<ResendHandledEventType, "bounce" | "complaint" | "suppressed" | "suppression_added">
> = {
  "email.bounced": "bounce",
  "email.complained": "complaint",
  "email.suppressed": "suppressed",
  "suppression.added": "suppression_added",
};

/**
 * Strict envelope + data schema derived from Resend SDK webhook-event interfaces
 * and documented payload examples (type / created_at / data.email_id|email / to[]).
 * Unknown event types and non-object envelopes fail closed after signature verification.
 */
export const resendWebhookEnvelopeSchema = z
  .object({
    type: z.enum(RESEND_HANDLED_EVENT_TYPES),
    created_at: z.string().min(1).max(64),
    data: z
      .object({
        email_id: z.string().min(1).max(128).optional(),
        message_id: z.string().min(1).max(256).optional(),
        from: z.string().max(512).optional(),
        to: z.array(z.string().email().max(320)).max(50).optional(),
        email: z.string().email().max(320).optional(),
        subject: z.string().max(998).optional(),
        created_at: z.string().min(1).max(64).optional(),
        bounce: z
          .object({
            message: z.string().max(2000).optional(),
            subType: z.string().max(128).optional(),
            type: z.string().max(128).optional(),
          })
          .passthrough()
          .optional(),
        failed: z
          .object({
            reason: z.string().max(2000).optional(),
          })
          .passthrough()
          .optional(),
        suppressed: z
          .object({
            message: z.string().max(2000).optional(),
            type: z.string().max(128).optional(),
          })
          .passthrough()
          .optional(),
        origin: z.enum(["bounce", "complaint", "manual"]).optional(),
        id: z.string().max(128).optional(),
        source_id: z.string().max(128).nullable().optional(),
      })
      .passthrough(),
  })
  .strict();

export type ResendWebhookEnvelope = z.infer<typeof resendWebhookEnvelopeSchema>;

export function normalizeEmailAddress(raw: string): string {
  return raw.trim().toLowerCase();
}

export function extractResendRecipientEmails(envelope: ResendWebhookEnvelope): string[] {
  const out = new Set<string>();
  if (envelope.data.email) out.add(normalizeEmailAddress(envelope.data.email));
  for (const addr of envelope.data.to ?? []) {
    out.add(normalizeEmailAddress(addr));
  }
  return [...out];
}

/** Redacted metadata: never persist subject, from, body, or HTML. */
export function buildResendWebhookRedactedMetadata(
  envelope: ResendWebhookEnvelope,
): Record<string, unknown> {
  return {
    eventType: envelope.type,
    createdAt: envelope.created_at,
    hasBounce: Boolean(envelope.data.bounce),
    hasFailed: Boolean(envelope.data.failed),
    hasSuppressed: Boolean(envelope.data.suppressed),
    recipientCount: extractResendRecipientEmails(envelope).length,
    bounceType: envelope.data.bounce?.type ?? null,
    bounceSubType: envelope.data.bounce?.subType ?? null,
    failedReasonPresent: Boolean(envelope.data.failed?.reason),
    suppressionOrigin: envelope.data.origin ?? null,
    subjectSha256: envelope.data.subject
      ? createHash("sha256").update(envelope.data.subject, "utf8").digest("hex")
      : null,
  };
}

export interface ResendWebhookProcessResult {
  status: "processed" | "duplicate";
  eventType: string;
  svixId: string;
}

@Injectable()
export class ResendWebhookService {
  constructor(private readonly dbHandle: DbHandle) {}

  /**
   * Authenticate + ingest a Resend webhook.
   * Signature verification uses the exact raw body bytes before any business processing.
   * Never mutates users/sessions/credentials from webhook payloads.
   */
  async handleSignedWebhook(params: {
    rawBody: string;
    headers: Record<string, string | string[] | undefined>;
    webhookSecret: string;
    nowMs?: number;
  }): Promise<ResendWebhookProcessResult> {
    const secret = params.webhookSecret.trim();
    if (!secret) {
      throw new AuthApiError({
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        code: "EMAIL_WEBHOOK_INACTIVE",
        message: "Resend webhook ingestion is inactive (RESEND_WEBHOOK_SECRET not configured).",
      });
    }

    const svixId = headerSingle(params.headers, "svix-id");
    const svixTimestamp = headerSingle(params.headers, "svix-timestamp");
    const svixSignature = headerSingle(params.headers, "svix-signature");

    const verified = verifyResendWebhookSignature({
      payload: params.rawBody,
      svixId: svixId ?? "",
      svixTimestamp: svixTimestamp ?? "",
      svixSignature: svixSignature ?? "",
      webhookSecret: secret,
      nowMs: params.nowMs,
    });
    if (!verified.ok) {
      throw new AuthApiError({
        statusCode: HttpStatus.UNAUTHORIZED,
        code:
          verified.reason === "timestamp_out_of_tolerance"
            ? "EMAIL_WEBHOOK_REPLAY_REJECTED"
            : "EMAIL_WEBHOOK_SIGNATURE_INVALID",
        message: "Webhook signature verification failed.",
      });
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(params.rawBody) as unknown;
    } catch {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "EMAIL_WEBHOOK_MALFORMED",
        message: "Webhook body is not valid JSON.",
      });
    }

    const schema = resendWebhookEnvelopeSchema.safeParse(parsedJson);
    if (!schema.success) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "EMAIL_WEBHOOK_SCHEMA_INVALID",
        message: "Webhook event failed strict schema validation.",
      });
    }

    const envelope = schema.data;
    const providerMessageId = envelope.data.email_id?.trim() || null;
    const recipients = extractResendRecipientEmails(envelope);
    const primaryEmail = recipients[0] ?? null;
    const metadata = buildResendWebhookRedactedMetadata(envelope);
    const now = new Date(params.nowMs ?? Date.now());

    return this.dbHandle.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(emailWebhookEvents)
        .values({
          provider: RESEND_PROVIDER,
          svixId: svixId!,
          eventType: envelope.type,
          providerMessageId,
          emailNormalized: primaryEmail,
          processingStatus: "processed",
          receivedAt: now,
          processedAt: now,
          metadataJson: metadata,
        })
        .onConflictDoNothing({
          target: [emailWebhookEvents.provider, emailWebhookEvents.svixId],
        })
        .returning({ id: emailWebhookEvents.id });

      if (inserted.length === 0) {
        return { status: "duplicate" as const, eventType: envelope.type, svixId: svixId! };
      }

      const suppressReason = SUPPRESS_REASON_BY_EVENT[envelope.type];
      if (suppressReason) {
        for (const email of recipients) {
          await tx
            .update(emailSuppressions)
            .set({
              active: false,
              deactivatedAt: now,
            })
            .where(
              and(eq(emailSuppressions.emailNormalized, email), eq(emailSuppressions.active, true)),
            );

          await tx.insert(emailSuppressions).values({
            emailNormalized: email,
            reason: suppressReason,
            sourceSvixId: svixId!,
            providerMessageId,
            active: true,
            createdAt: now,
            deactivatedAt: null,
          });
        }
      }

      if (envelope.type === "suppression.removed") {
        for (const email of recipients) {
          await tx
            .update(emailSuppressions)
            .set({
              active: false,
              deactivatedAt: now,
            })
            .where(
              and(eq(emailSuppressions.emailNormalized, email), eq(emailSuppressions.active, true)),
            );
        }
      }

      const outcome = OUTCOME_BY_EVENT[envelope.type];
      if (outcome && providerMessageId) {
        await tx
          .update(outboxEvents)
          .set({
            deliveryOutcome: outcome,
            deliveryOutcomeAt: now,
          })
          .where(
            and(
              eq(outboxEvents.providerMessageId, providerMessageId),
              eq(outboxEvents.status, "published"),
            ),
          );
      }

      return { status: "processed" as const, eventType: envelope.type, svixId: svixId! };
    });
  }
}

function headerSingle(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === name.toLowerCase()) {
      return Array.isArray(value) ? value[0] : value;
    }
  }
  return undefined;
}

/** Exported for worker suppression checks without importing Nest. */
export async function isEmailSuppressed(
  db: DbHandle["db"],
  emailNormalized: string,
): Promise<boolean> {
  const rows = await db
    .select({ id: emailSuppressions.id })
    .from(emailSuppressions)
    .where(
      and(
        eq(emailSuppressions.emailNormalized, emailNormalized),
        eq(emailSuppressions.active, true),
      ),
    )
    .limit(1);
  return rows.length > 0;
}
