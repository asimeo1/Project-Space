import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";

export interface MessageKeyRingConfig {
  provider: "local_key_ring" | "kms_unconfigured";
  activeKeyVersion: string;
  localKeyRing: Record<string, string>;
  searchHmacSecret: string;
}

export interface SealedMessageField {
  keyVersion: string;
  ciphertext: string;
  contentSha256: string;
}

const MSG_DOMAIN_PREFIX = "ps-msg-body-v1";
const SEARCH_DOMAIN_PREFIX = "ps-msg-search-v1";

function resolveMessageKey(config: MessageKeyRingConfig, keyVersion: string): Buffer {
  if (config.provider !== "local_key_ring") {
    throw new Error(
      "Messaging encryption KMS provider is unconfigured (fail-closed; production KMS pending owner approval)",
    );
  }
  const hexKey = config.localKeyRing[keyVersion];
  if (!hexKey) {
    throw new Error(`Unknown messaging encryption keyVersion "${keyVersion}"`);
  }
  if (!/^[0-9a-fA-F]{64}$/.test(hexKey)) {
    throw new Error(`Invalid messaging encryption key hex format for version "${keyVersion}"`);
  }
  return Buffer.from(hexKey, "hex");
}

function buildMessageAad(context: {
  scope: "message_body" | "mail_subject" | "attachment_caption" | "draft_body" | "draft_subject";
  ownerOrConversationId: string;
  recordId: string;
  keyVersion: string;
}): Buffer {
  return Buffer.from(
    `${MSG_DOMAIN_PREFIX}:${context.scope}:${context.ownerOrConversationId}:${context.recordId}:${context.keyVersion}`,
    "utf8",
  );
}

/**
 * Encrypts message content at rest using AES-256-GCM with a unique 96-bit CSPRNG IV and
 * domain-separated AAD bound to the conversation/record/key version.
 *
 * Explicit security stance: server-side application encryption at rest (NOT end-to-end encryption)
 * so authorized server-side safety moderation and case-bound audited investigations remain possible.
 */
export function sealMessageText(input: {
  plaintext: string;
  scope: "message_body" | "mail_subject" | "attachment_caption" | "draft_body" | "draft_subject";
  ownerOrConversationId: string;
  recordId: string;
  keyRing: MessageKeyRingConfig;
}): SealedMessageField {
  const keyVersion = input.keyRing.activeKeyVersion;
  const key = resolveMessageKey(input.keyRing, keyVersion);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(
    buildMessageAad({
      scope: input.scope,
      ownerOrConversationId: input.ownerOrConversationId,
      recordId: input.recordId,
      keyVersion,
    }),
  );
  const plaintextBuf = Buffer.from(input.plaintext, "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintextBuf), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const contentSha256 = createHash("sha256").update(plaintextBuf).digest("hex");

  return {
    keyVersion,
    ciphertext: [
      iv.toString("base64url"),
      authTag.toString("base64url"),
      encrypted.toString("base64url"),
    ].join("."),
    contentSha256,
  };
}

/**
 * Decrypts AES-256-GCM message ciphertext strictly validating AAD context and authentication tag.
 */
export function unsealMessageText(input: {
  ciphertext: string;
  keyVersion: string;
  scope: "message_body" | "mail_subject" | "attachment_caption" | "draft_body" | "draft_subject";
  ownerOrConversationId: string;
  recordId: string;
  keyRing: MessageKeyRingConfig;
}): string {
  const parts = input.ciphertext.split(".");
  if (parts.length !== 3) {
    throw new Error("Malformed sealed message envelope");
  }
  const [ivB64, tagB64, ctB64] = parts;
  const iv = Buffer.from(ivB64!, "base64url");
  const authTag = Buffer.from(tagB64!, "base64url");
  const ciphertext = Buffer.from(ctB64!, "base64url");
  if (iv.length !== 12 || authTag.length !== 16) {
    throw new Error("Invalid sealed message envelope lengths");
  }

  const key = resolveMessageKey(input.keyRing, input.keyVersion);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(
    buildMessageAad({
      scope: input.scope,
      ownerOrConversationId: input.ownerOrConversationId,
      recordId: input.recordId,
      keyVersion: input.keyVersion,
    }),
  );
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString("utf8");
}

/**
 * Computes conversation-scoped keyed HMAC-SHA256 blind-index tokens for authorized search
 * over APPROVED messages only — zero plaintext stored in search indexes.
 */
export function computeMessageSearchTokens(
  conversationId: string,
  plaintext: string,
  searchHmacSecret: string,
): string[] {
  if (!searchHmacSecret || searchHmacSecret.length < 32) {
    throw new Error("MSG_SEARCH_HMAC_SECRET (>= 32 chars) is required for message search indexing");
  }
  const normalized = plaintext.normalize("NFKC").toLowerCase();
  const rawWords = normalized.match(/[a-z0-9_]{2,48}/g) ?? [];
  const uniqueWords = Array.from(new Set(rawWords)).slice(0, 128);
  return uniqueWords.map((word) =>
    createHmac("sha256", searchHmacSecret)
      .update(`${SEARCH_DOMAIN_PREFIX}:${conversationId}:${word}`, "utf8")
      .digest("hex"),
  );
}
