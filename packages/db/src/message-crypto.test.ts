import { describe, expect, it } from "vitest";
import {
  computeMessageSearchTokens,
  sealMessageText,
  unsealMessageText,
  type MessageKeyRingConfig,
} from "./message-crypto.js";

const TEST_KEY_RING: MessageKeyRingConfig = {
  provider: "local_key_ring",
  activeKeyVersion: "msg-v2",
  localKeyRing: {
    "msg-v1": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    "msg-v2": "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210",
  },
  searchHmacSecret: "test_only_msg_search_hmac_secret_0123456789abcdef",
};

describe("Phase 8 AES-256-GCM message crypto & blind-index search", () => {
  it("seals and unseals message text with versioned keys and rejects AAD tampering", () => {
    const sealed = sealMessageText({
      plaintext: "Hello retro friend! Meet at the arcade?",
      scope: "message_body",
      ownerOrConversationId: "conv-1",
      recordId: "msg-1",
      keyRing: TEST_KEY_RING,
    });
    expect(sealed.keyVersion).toBe("msg-v2");
    expect(sealed.ciphertext).not.toContain("Hello");
    expect(sealed.contentSha256).toMatch(/^[0-9a-f]{64}$/);

    const decrypted = unsealMessageText({
      ciphertext: sealed.ciphertext,
      keyVersion: sealed.keyVersion,
      scope: "message_body",
      ownerOrConversationId: "conv-1",
      recordId: "msg-1",
      keyRing: TEST_KEY_RING,
    });
    expect(decrypted).toBe("Hello retro friend! Meet at the arcade?");

    // Cross-conversation replay must fail AAD auth tag verification
    expect(() =>
      unsealMessageText({
        ciphertext: sealed.ciphertext,
        keyVersion: sealed.keyVersion,
        scope: "message_body",
        ownerOrConversationId: "conv-2",
        recordId: "msg-1",
        keyRing: TEST_KEY_RING,
      }),
    ).toThrow();
  });

  it("supports decrypting legacy key versions during key rotation", () => {
    const v1Ring: MessageKeyRingConfig = { ...TEST_KEY_RING, activeKeyVersion: "msg-v1" };
    const sealedV1 = sealMessageText({
      plaintext: "Rotated envelope payload",
      scope: "mail_subject",
      ownerOrConversationId: "conv-rot",
      recordId: "conv-rot",
      keyRing: v1Ring,
    });
    expect(sealedV1.keyVersion).toBe("msg-v1");

    const unsealedWithV2Active = unsealMessageText({
      ciphertext: sealedV1.ciphertext,
      keyVersion: "msg-v1",
      scope: "mail_subject",
      ownerOrConversationId: "conv-rot",
      recordId: "conv-rot",
      keyRing: TEST_KEY_RING,
    });
    expect(unsealedWithV2Active).toBe("Rotated envelope payload");
  });

  it("fails closed when KMS provider is unconfigured", () => {
    const unconfigured: MessageKeyRingConfig = {
      ...TEST_KEY_RING,
      provider: "kms_unconfigured",
    };
    expect(() =>
      sealMessageText({
        plaintext: "Secret",
        scope: "message_body",
        ownerOrConversationId: "conv-1",
        recordId: "msg-1",
        keyRing: unconfigured,
      }),
    ).toThrow(/unconfigured/i);
  });

  it("produces conversation-scoped HMAC blind-index tokens with zero plaintext leakage", () => {
    const t1 = computeMessageSearchTokens(
      "conv-A",
      "Retro Web HTML!",
      TEST_KEY_RING.searchHmacSecret,
    );
    const t2 = computeMessageSearchTokens(
      "conv-B",
      "Retro Web HTML!",
      TEST_KEY_RING.searchHmacSecret,
    );
    expect(t1).toHaveLength(3);
    expect(t1[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(t1).not.toEqual(t2);
  });
});
