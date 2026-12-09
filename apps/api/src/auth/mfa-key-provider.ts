import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import type { ServerConfig } from "@retro-social/config";

export class MfaEncryptionError extends Error {
  constructor(
    public readonly code:
      "KMS_UNCONFIGURED" | "KEY_VERSION_NOT_FOUND" | "INVALID_KEY_MATERIAL" | "DECRYPTION_FAILED",
    message: string,
  ) {
    super(message);
    this.name = "MfaEncryptionError";
  }
}

export interface MfaSecretCiphertext {
  /** Base64url-encoded `v1.iv.authTag.ciphertext` */
  secretEncrypted: string;
  keyVersion: string;
}

export interface MfaEncryptionAad {
  userId: string;
  factorId: string;
}

/**
 * Isolated provider boundary for encrypting/decrypting TOTP secrets at rest.
 * - Local/CI development uses `LocalVersionedMfaKeyProvider` (AES-256-GCM + versioned key ring).
 * - Production/staging KMS provider selection remains pending owner approval in Decision Register
 *   (`MFA-KMS-PROVIDER`) and fails closed via `UnconfiguredKmsMfaKeyProvider`.
 */
export interface MfaEncryptionKeyProvider {
  readonly providerName: string;
  readonly activeKeyVersion: string;
  encryptSecret(plaintextSecret: string, aad: MfaEncryptionAad): MfaSecretCiphertext;
  decryptSecret(secretEncrypted: string, keyVersion: string, aad: MfaEncryptionAad): string;
}

const DOMAIN_PREFIX = "ps-mfa-totp-secret-v1";

function buildAadBuffer(aad: MfaEncryptionAad, keyVersion: string): Buffer {
  return Buffer.from(`${DOMAIN_PREFIX}:${aad.userId}:${aad.factorId}:${keyVersion}`, "utf8");
}

export class UnconfiguredKmsMfaKeyProvider implements MfaEncryptionKeyProvider {
  readonly providerName = "kms_unconfigured";
  readonly activeKeyVersion = "unconfigured";

  encryptSecret(_plaintextSecret: string, _aad: MfaEncryptionAad): MfaSecretCiphertext {
    throw new MfaEncryptionError(
      "KMS_UNCONFIGURED",
      "Production MFA KMS encryption provider is not configured (pending owner approval).",
    );
  }

  decryptSecret(_secretEncrypted: string, _keyVersion: string, _aad: MfaEncryptionAad): string {
    throw new MfaEncryptionError(
      "KMS_UNCONFIGURED",
      "Production MFA KMS encryption provider is not configured (pending owner approval).",
    );
  }
}

export class LocalVersionedMfaKeyProvider implements MfaEncryptionKeyProvider {
  readonly providerName = "local_key_ring";
  readonly activeKeyVersion: string;
  private readonly keysByVersion: Map<string, Buffer>;

  constructor(options: {
    appEnv: ServerConfig["public"]["appEnv"];
    activeKeyVersion: string;
    keyRingHex: Record<string, string>;
    fallbackLocalSecret?: string;
  }) {
    if (options.appEnv !== "local") {
      throw new MfaEncryptionError(
        "KMS_UNCONFIGURED",
        `LocalVersionedMfaKeyProvider is forbidden when APP_ENV=${options.appEnv}`,
      );
    }

    this.keysByVersion = new Map<string, Buffer>();
    for (const [ver, hex] of Object.entries(options.keyRingHex)) {
      if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
        throw new MfaEncryptionError(
          "INVALID_KEY_MATERIAL",
          `Invalid 256-bit hex key for MFA key version "${ver}"`,
        );
      }
      this.keysByVersion.set(ver, Buffer.from(hex, "hex"));
    }

    if (this.keysByVersion.size === 0) {
      if (!options.fallbackLocalSecret || options.fallbackLocalSecret.length < 32) {
        throw new MfaEncryptionError(
          "INVALID_KEY_MATERIAL",
          "Local MFA key ring is empty and no valid fallback local secret was supplied.",
        );
      }
      // Isolated local-dev fallback key derived with strict domain separation; NEVER allowed outside APP_ENV=local.
      const derived = createHmac("sha256", options.fallbackLocalSecret)
        .update(`${DOMAIN_PREFIX}:local-dev-key:${options.activeKeyVersion}`, "utf8")
        .digest();
      this.keysByVersion.set(options.activeKeyVersion, derived);
    }

    if (!this.keysByVersion.has(options.activeKeyVersion)) {
      throw new MfaEncryptionError(
        "KEY_VERSION_NOT_FOUND",
        `Active MFA key version "${options.activeKeyVersion}" is not present in MFA key ring.`,
      );
    }
    this.activeKeyVersion = options.activeKeyVersion;
  }

  encryptSecret(plaintextSecret: string, aad: MfaEncryptionAad): MfaSecretCiphertext {
    const key = this.keysByVersion.get(this.activeKeyVersion);
    if (!key || key.length !== 32) {
      throw new MfaEncryptionError(
        "KEY_VERSION_NOT_FOUND",
        `Active MFA key version "${this.activeKeyVersion}" is unavailable.`,
      );
    }

    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(buildAadBuffer(aad, this.activeKeyVersion));

    const ciphertext = Buffer.concat([
      cipher.update(Buffer.from(plaintextSecret, "utf8")),
      cipher.final(),
    ]);
    const authTag = cipher.getAuthTag();

    const secretEncrypted = [
      "v1",
      iv.toString("base64url"),
      authTag.toString("base64url"),
      ciphertext.toString("base64url"),
    ].join(".");

    return {
      secretEncrypted,
      keyVersion: this.activeKeyVersion,
    };
  }

  decryptSecret(secretEncrypted: string, keyVersion: string, aad: MfaEncryptionAad): string {
    const key = this.keysByVersion.get(keyVersion);
    if (!key || key.length !== 32) {
      throw new MfaEncryptionError(
        "KEY_VERSION_NOT_FOUND",
        `MFA encryption key version "${keyVersion}" is not available for decryption.`,
      );
    }

    const parts = secretEncrypted.split(".");
    if (parts.length !== 4 || parts[0] !== "v1") {
      throw new MfaEncryptionError(
        "DECRYPTION_FAILED",
        "Malformed MFA secret ciphertext envelope.",
      );
    }

    const iv = Buffer.from(parts[1]!, "base64url");
    const authTag = Buffer.from(parts[2]!, "base64url");
    const ciphertext = Buffer.from(parts[3]!, "base64url");
    if (iv.length !== 12 || authTag.length !== 16 || ciphertext.length === 0) {
      throw new MfaEncryptionError("DECRYPTION_FAILED", "Corrupted MFA secret ciphertext lengths.");
    }

    try {
      const decipher = createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAAD(buildAadBuffer(aad, keyVersion));
      decipher.setAuthTag(authTag);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
    } catch {
      throw new MfaEncryptionError(
        "DECRYPTION_FAILED",
        "Unable to authenticate or decrypt stored MFA secret.",
      );
    }
  }
}

export function createMfaEncryptionKeyProvider(config: ServerConfig): MfaEncryptionKeyProvider {
  if (config.auth.mfa.encryptionProvider === "local_key_ring") {
    return new LocalVersionedMfaKeyProvider({
      appEnv: config.public.appEnv,
      activeKeyVersion: config.auth.mfa.activeKeyVersion,
      keyRingHex: config.auth.mfa.localKeyRing,
      fallbackLocalSecret: config.sessionSecret,
    });
  }
  return new UnconfiguredKmsMfaKeyProvider();
}
