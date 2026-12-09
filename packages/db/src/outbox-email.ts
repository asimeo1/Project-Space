import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

export type AuthOutboxEmailEventType =
  | "auth.email.verification_requested"
  | "auth.email.password_recovery_requested"
  | "auth.email.email_change_requested"
  | "auth.email.security_notice"
  | "auth.email.enforcement_notice"
  | "auth.email.appeal_decision";

export type AuthOutboxEmailTemplate =
  | "email_verification"
  | "password_recovery"
  | "email_change_verification"
  | "security_notice"
  | "enforcement_notice"
  | "appeal_decision";

export interface AuthOutboxEmailContent {
  template: AuthOutboxEmailTemplate;
  recipientEmail: string;
  subject: string;
  textBody: string;
}

export interface SealedOutboxEmailPayload {
  version: 1;
  cipher: "aes-256-gcm";
  template: AuthOutboxEmailTemplate;
  /** Base64url-encoded `iv.authTag.ciphertext` — never stores raw tokens or plaintext email addresses in DB. */
  sealedEnvelope: string;
  [key: string]: unknown;
}

const ENVELOPE_DOMAIN_PREFIX = "ps-outbox-email-v1";

function deriveEnvelopeKey(sessionSecret: string): Buffer {
  if (!sessionSecret || sessionSecret.length < 32) {
    throw new Error(
      "SESSION_SECRET (>= 32 chars) is required to seal/unseal outbox email payloads",
    );
  }
  return createHmac("sha256", sessionSecret)
    .update(`${ENVELOPE_DOMAIN_PREFIX}:aes-256-gcm-key`, "utf8")
    .digest();
}

function buildAad(eventType: AuthOutboxEmailEventType, idempotencyKey: string): Buffer {
  return Buffer.from(`${ENVELOPE_DOMAIN_PREFIX}:${eventType}:${idempotencyKey}`, "utf8");
}

/**
 * Encrypts a transactional email payload with AES-256-GCM + AAD bound to `(eventType, idempotencyKey)`
 * so raw verification/recovery tokens and plaintext addresses are NEVER stored in `app.outbox_events`.
 */
export function sealAuthOutboxEmailPayload(input: {
  eventType: AuthOutboxEmailEventType;
  idempotencyKey: string;
  content: AuthOutboxEmailContent;
  sessionSecret: string;
}): SealedOutboxEmailPayload {
  const key = deriveEnvelopeKey(input.sessionSecret);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(buildAad(input.eventType, input.idempotencyKey));

  const plaintext = Buffer.from(JSON.stringify(input.content), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const sealedEnvelope = [
    iv.toString("base64url"),
    authTag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(".");

  return {
    version: 1,
    cipher: "aes-256-gcm",
    template: input.content.template,
    sealedEnvelope,
  };
}

/**
 * Decrypts and authenticates an outbox email payload created by `sealAuthOutboxEmailPayload`.
 */
export function unsealAuthOutboxEmailPayload(input: {
  eventType: AuthOutboxEmailEventType;
  idempotencyKey: string;
  payload: Record<string, unknown>;
  sessionSecret: string;
}): AuthOutboxEmailContent {
  if (
    input.payload.version !== 1 ||
    input.payload.cipher !== "aes-256-gcm" ||
    typeof input.payload.sealedEnvelope !== "string"
  ) {
    throw new Error("Invalid sealed outbox email payload format");
  }

  const parts = input.payload.sealedEnvelope.split(".");
  if (parts.length !== 3) {
    throw new Error("Malformed sealed outbox email envelope");
  }

  const iv = Buffer.from(parts[0]!, "base64url");
  const authTag = Buffer.from(parts[1]!, "base64url");
  const ciphertext = Buffer.from(parts[2]!, "base64url");
  if (iv.length !== 12 || authTag.length !== 16 || ciphertext.length === 0) {
    throw new Error("Corrupted sealed outbox email envelope lengths");
  }

  const key = deriveEnvelopeKey(input.sessionSecret);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(buildAad(input.eventType, input.idempotencyKey));
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  const parsed = JSON.parse(decrypted) as Partial<AuthOutboxEmailContent>;

  if (
    typeof parsed.recipientEmail !== "string" ||
    typeof parsed.subject !== "string" ||
    typeof parsed.textBody !== "string" ||
    typeof parsed.template !== "string"
  ) {
    throw new Error("Decrypted outbox email content missing required fields");
  }

  return parsed as AuthOutboxEmailContent;
}

/**
 * Masks an email address for safe UI/overview display (e.g. `alice@example.com` -> `a***e@example.com`).
 */
export function maskEmailAddress(email: string): string {
  const trimmed = email.trim();
  const atIndex = trimmed.indexOf("@");
  if (atIndex <= 0) return "***";
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  if (local.length <= 2) {
    return `${local[0] ?? "*"}***@${domain}`;
  }
  return `${local[0]}***${local[local.length - 1]}@${domain}`;
}

export function buildVerificationEmailContent(input: {
  recipientEmail: string;
  publicOrigin: string;
  rawToken: string;
  expiresHours: number;
}): AuthOutboxEmailContent {
  const baseUrl = input.publicOrigin.replace(/\/+$/, "");
  const verifyUrl = `${baseUrl}/verify-email?token=${encodeURIComponent(input.rawToken)}`;
  return {
    template: "email_verification",
    recipientEmail: input.recipientEmail,
    subject: "Confirm your email address",
    textBody: [
      "Welcome! Please confirm your email address to activate your account.",
      "",
      `Open this link and confirm on the page (expires in ${input.expiresHours} hours):`,
      verifyUrl,
      "",
      "If you did not request this account, you can safely ignore this message.",
    ].join("\n"),
  };
}

export function buildPasswordRecoveryEmailContent(input: {
  recipientEmail: string;
  publicOrigin: string;
  rawToken: string;
  expiresMinutes: number;
}): AuthOutboxEmailContent {
  const baseUrl = input.publicOrigin.replace(/\/+$/, "");
  const resetUrl = `${baseUrl}/reset-password?token=${encodeURIComponent(input.rawToken)}`;
  return {
    template: "password_recovery",
    recipientEmail: input.recipientEmail,
    subject: "Password recovery request",
    textBody: [
      "We received a request to reset the password for your account.",
      "",
      `Open this link to choose a new password (expires in ${input.expiresMinutes} minutes, single-use):`,
      resetUrl,
      "",
      "All active sessions will be signed out once your password is reset.",
      "If you did not request a password reset, you can safely ignore this email.",
    ].join("\n"),
  };
}

export function buildEmailChangeConfirmContent(input: {
  recipientEmail: string;
  publicOrigin: string;
  rawToken: string;
  expiresHours: number;
}): AuthOutboxEmailContent {
  const baseUrl = input.publicOrigin.replace(/\/+$/, "");
  const confirmUrl = `${baseUrl}/account/security?confirmEmailToken=${encodeURIComponent(input.rawToken)}`;
  return {
    template: "email_change_verification",
    recipientEmail: input.recipientEmail,
    subject: "Confirm your new email address",
    textBody: [
      "A request was made to change your account email address to this address.",
      "",
      `Open this link and confirm the change (expires in ${input.expiresHours} hours, single-use):`,
      confirmUrl,
      "",
      "If you did not initiate this change, ignore this message — your current email will remain unchanged.",
    ].join("\n"),
  };
}

export function buildSecurityNoticeEmailContent(input: {
  recipientEmail: string;
  eventTitle: string;
  summary: string;
}): AuthOutboxEmailContent {
  return {
    template: "security_notice",
    recipientEmail: input.recipientEmail,
    subject: `Security notice: ${input.eventTitle}`,
    textBody: [
      input.summary,
      "",
      "If you did not perform this action, change your password immediately and revoke all active sessions from your Account Security page.",
    ].join("\n"),
  };
}

/**
 * Safe account enforcement notification email.
 * NEVER includes reporter identities, prohibited sensitive material, or confidential investigation notes.
 */
export function buildEnforcementNoticeEmailContent(input: {
  recipientEmail: string;
  action: "applied" | "reversed";
  enforcementType: string;
  policyReason: string;
  effectiveDurationLabel: string;
  appealEligible: boolean;
  safeEvidenceSummary: string | null;
  decisionRef: string;
  publicOrigin: string;
}): AuthOutboxEmailContent {
  const baseUrl = input.publicOrigin.replace(/\/+$/, "");
  const appealsUrl = `${baseUrl}/appeals`;
  const heading =
    input.action === "applied"
      ? `Account enforcement action: ${input.enforcementType}`
      : `Account enforcement reversed: ${input.enforcementType}`;

  const lines = [
    heading,
    `Decision reference: ${input.decisionRef}`,
    `Policy reason: ${input.policyReason}`,
    `Effective duration: ${input.effectiveDurationLabel}`,
    `Appeal eligible: ${input.appealEligible ? "Yes" : "No"}`,
  ];

  if (input.safeEvidenceSummary) {
    lines.push(`Summary: ${input.safeEvidenceSummary}`);
  }

  lines.push("");
  if (input.action === "applied" && input.appealEligible) {
    lines.push(
      `Next steps: If you believe this decision was made in error, you may submit an appeal via the restricted appeals portal at ${appealsUrl} referencing ${input.decisionRef}.`,
    );
  } else if (input.action === "reversed") {
    lines.push(
      "Next steps: This specific enforcement action has been reversed. Any other unrelated active restrictions remain subject to their own duration and status.",
    );
  } else {
    lines.push("Next steps: Please review our platform safety guidelines.");
  }

  return {
    template: "enforcement_notice",
    recipientEmail: input.recipientEmail,
    subject: `${heading} [${input.decisionRef}]`,
    textBody: lines.join("\n"),
  };
}

/**
 * Safe appeal decision notification email.
 * NEVER exposes internal reviewer notes, reporter identities, or private investigation evidence.
 */
export function buildAppealDecisionEmailContent(input: {
  recipientEmail: string;
  outcome: "accepted" | "rejected";
  decisionRef: string;
  enforcementType: string;
  decisionReason: string;
  remainingActiveRestrictions: number;
}): AuthOutboxEmailContent {
  const outcomeLabel = input.outcome === "accepted" ? "Accepted" : "Rejected";
  const lines = [
    `Appeal decision: ${outcomeLabel}`,
    `Decision reference: ${input.decisionRef}`,
    `Reviewed enforcement: ${input.enforcementType}`,
    `Reason: ${input.decisionReason}`,
    "",
  ];
  if (input.outcome === "accepted") {
    lines.push(
      input.remainingActiveRestrictions > 0
        ? `This enforcement action has been reversed. Note that ${input.remainingActiveRestrictions} other active restriction(s) remain on your account.`
        : "This enforcement action has been reversed and eligible account capabilities have been restored.",
    );
  } else {
    lines.push("The enforcement action remains in effect.");
  }

  return {
    template: "appeal_decision",
    recipientEmail: input.recipientEmail,
    subject: `Appeal ${outcomeLabel.toLowerCase()} [${input.decisionRef}]`,
    textBody: lines.join("\n"),
  };
}
