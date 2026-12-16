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

export interface OutboxKeyRingConfig {
  provider: "local_key_ring" | "kms_unconfigured";
  activeKeyVersion: string;
  localKeyRing: Record<string, string>;
}

export interface SealedOutboxEmailPayload {
  version: 1 | 2;
  cipher: "aes-256-gcm";
  /** Present on v2 envelopes (key-separated, rotation-capable key ring). */
  keyVersion?: string;
  template: AuthOutboxEmailTemplate;
  /** Base64url-encoded `iv.authTag.ciphertext` — never stores raw tokens or plaintext email addresses in DB. */
  sealedEnvelope: string;
  [key: string]: unknown;
}

const ENVELOPE_DOMAIN_PREFIX_V1 = "ps-outbox-email-v1";
const ENVELOPE_DOMAIN_PREFIX_V2 = "ps-outbox-email-v2";

function deriveLegacyV1EnvelopeKey(sessionSecret: string): Buffer {
  if (!sessionSecret || sessionSecret.length < 32) {
    throw new Error(
      "SESSION_SECRET (>= 32 chars) is required to seal/unseal legacy v1 outbox email payloads",
    );
  }
  return createHmac("sha256", sessionSecret)
    .update(`${ENVELOPE_DOMAIN_PREFIX_V1}:aes-256-gcm-key`, "utf8")
    .digest();
}

function resolveV2Key(
  keyRingConfig: OutboxKeyRingConfig,
  keyVersion: string,
  fallbackSessionSecret?: string,
): Buffer {
  if (keyRingConfig.provider !== "local_key_ring") {
    throw new Error(
      "Outbox encryption KMS provider is unconfigured (fail-closed; production KMS pending owner approval)",
    );
  }
  const hexKey = keyRingConfig.localKeyRing[keyVersion];
  if (hexKey) {
    if (!/^[0-9a-fA-F]{64}$/.test(hexKey)) {
      throw new Error(`Invalid outbox encryption key hex format for version "${keyVersion}"`);
    }
    return Buffer.from(hexKey, "hex");
  }
  // If no explicit OUTBOX_ENCRYPTION_KEYS ring is configured in local dev, derive a dedicated
  // version-bound local key separated from v1/session contexts (explicit ring always takes precedence).
  if (
    Object.keys(keyRingConfig.localKeyRing).length === 0 &&
    fallbackSessionSecret &&
    fallbackSessionSecret.length >= 32
  ) {
    return createHmac("sha256", fallbackSessionSecret)
      .update(`${ENVELOPE_DOMAIN_PREFIX_V2}:local-fallback:${keyVersion}`, "utf8")
      .digest();
  }
  throw new Error(`Unknown outbox encryption keyVersion "${keyVersion}"`);
}

function buildV1Aad(eventType: AuthOutboxEmailEventType, idempotencyKey: string): Buffer {
  return Buffer.from(`${ENVELOPE_DOMAIN_PREFIX_V1}:${eventType}:${idempotencyKey}`, "utf8");
}

function buildV2Aad(
  eventType: AuthOutboxEmailEventType,
  idempotencyKey: string,
  keyVersion: string,
): Buffer {
  return Buffer.from(
    `${ENVELOPE_DOMAIN_PREFIX_V2}:${eventType}:${idempotencyKey}:${keyVersion}`,
    "utf8",
  );
}

/**
 * Encrypts a transactional email payload with AES-256-GCM + unique 96-bit CSPRNG nonce + AAD.
 * - Uses v2 key-separated, versioned key ring whenever `outboxKeyRing` is provided.
 * - Falls back to legacy v1 domain-separated derivation only for callers omitting `outboxKeyRing`.
 */
export function sealAuthOutboxEmailPayload(input: {
  eventType: AuthOutboxEmailEventType;
  idempotencyKey: string;
  content: AuthOutboxEmailContent;
  sessionSecret?: string;
  outboxKeyRing?: OutboxKeyRingConfig;
}): SealedOutboxEmailPayload {
  const iv = randomBytes(12);
  const plaintext = Buffer.from(JSON.stringify(input.content), "utf8");

  if (input.outboxKeyRing) {
    const keyVersion = input.outboxKeyRing.activeKeyVersion;
    const key = resolveV2Key(input.outboxKeyRing, keyVersion, input.sessionSecret);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(buildV2Aad(input.eventType, input.idempotencyKey, keyVersion));
    const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return {
      version: 2,
      cipher: "aes-256-gcm",
      keyVersion,
      template: input.content.template,
      sealedEnvelope: [
        iv.toString("base64url"),
        authTag.toString("base64url"),
        encrypted.toString("base64url"),
      ].join("."),
    };
  }

  const key = deriveLegacyV1EnvelopeKey(input.sessionSecret ?? "");
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(buildV1Aad(input.eventType, input.idempotencyKey));
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    version: 1,
    cipher: "aes-256-gcm",
    template: input.content.template,
    sealedEnvelope: [
      iv.toString("base64url"),
      authTag.toString("base64url"),
      encrypted.toString("base64url"),
    ].join("."),
  };
}

/**
 * Decrypts and authenticates an outbox email payload created by `sealAuthOutboxEmailPayload`.
 * Supports versioned v2 key rotation (via `outboxKeyRing`) and backwards-compatible v1 envelopes.
 */
export function unsealAuthOutboxEmailPayload(input: {
  eventType: AuthOutboxEmailEventType;
  idempotencyKey: string;
  payload: Record<string, unknown>;
  sessionSecret?: string;
  outboxKeyRing?: OutboxKeyRingConfig;
}): AuthOutboxEmailContent {
  const version = input.payload.version;
  if (
    (version !== 1 && version !== 2) ||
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

  let key: Buffer;
  let aad: Buffer;
  if (version === 2) {
    if (typeof input.payload.keyVersion !== "string" || !input.payload.keyVersion) {
      throw new Error("Missing keyVersion on v2 sealed outbox email payload");
    }
    if (!input.outboxKeyRing) {
      throw new Error("outboxKeyRing is required to unseal v2 outbox email payloads");
    }
    key = resolveV2Key(input.outboxKeyRing, input.payload.keyVersion, input.sessionSecret);
    aad = buildV2Aad(input.eventType, input.idempotencyKey, input.payload.keyVersion);
  } else {
    key = deriveLegacyV1EnvelopeKey(input.sessionSecret ?? "");
    aad = buildV1Aad(input.eventType, input.idempotencyKey);
  }

  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(aad);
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

function publicBrandName(): string {
  if (typeof process === "undefined") return "Weblune";
  const raw = (
    process.env.BRAND_DISPLAY_NAME ||
    process.env.NEXT_PUBLIC_BRAND_DISPLAY_NAME ||
    ""
  ).trim();
  return raw || "Weblune";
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
    subject: `Confirm your email address — ${publicBrandName()}`,
    textBody: [
      `Welcome to ${publicBrandName()}! Please confirm your email address to activate your account.`,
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
    subject: `Password recovery request — ${publicBrandName()}`,
    textBody: [
      `We received a request to reset the password for your ${publicBrandName()} account.`,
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
    subject: `Confirm your new email address — ${publicBrandName()}`,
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
    subject: `${publicBrandName()} security notice: ${input.eventTitle}`,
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
    subject: `${publicBrandName()}: ${heading} [${input.decisionRef}]`,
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
    subject: `${publicBrandName()} appeal ${outcomeLabel.toLowerCase()} [${input.decisionRef}]`,
    textBody: lines.join("\n"),
  };
}
