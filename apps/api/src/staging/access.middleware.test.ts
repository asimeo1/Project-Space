import { describe, expect, it } from "vitest";
import { SignJWT, exportJWK, generateKeyPair } from "jose";
import type { ServerConfig } from "@retro-social/config";
import {
  assertStagingAccessOnUpgrade,
  evaluateStagingAccess,
  isPublicLivenessPath,
  isSandboxInternalBundlePath,
} from "./access.middleware.js";

async function enabledConfig() {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = await exportJWK(publicKey);
  jwk.kid = "test-key";
  jwk.alg = "RS256";
  jwk.use = "sig";
  const config = {
    public: { appEnv: "staging" },
    stagingAccess: {
      enabled: true,
      teamDomain: "example.cloudflareaccess.com",
      issuer: "https://example.cloudflareaccess.com",
      audience: "aud-staging",
      allowedEmails: ["tester@example.com"],
      serviceTokenIds: ["vercel-proxy.access"],
      jwksJson: JSON.stringify({ keys: [jwk] }),
    },
  } as unknown as ServerConfig;
  return { config, privateKey };
}

async function identityToken(
  privateKey: Awaited<ReturnType<typeof generateKeyPair>>["privateKey"],
) {
  return new SignJWT({ type: "app", email: "tester@example.com", sub: "user-1" })
    .setProtectedHeader({ alg: "RS256", kid: "test-key" })
    .setIssuer("https://example.cloudflareaccess.com")
    .setAudience("aud-staging")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(privateKey);
}

describe("API staging Access gate", () => {
  it("skips only reduced liveness and HMAC sandbox bundle paths", () => {
    expect(isPublicLivenessPath("/v1/health")).toBe(true);
    expect(isPublicLivenessPath("/v1/health/ready")).toBe(false);
    expect(isSandboxInternalBundlePath(`/v1/internal/sandbox/bundles/${"a".repeat(64)}`)).toBe(
      true,
    );
    expect(isSandboxInternalBundlePath("/v1/internal/sandbox/bundles/not-a-hash")).toBe(false);
  });

  it("denies missing or invalid assertions on protected paths", async () => {
    const { config } = await enabledConfig();
    await expect(evaluateStagingAccess("/v1/auth/session", {}, config)).resolves.toEqual({
      ok: false,
      code: "missing_token",
    });
    await expect(
      evaluateStagingAccess("/v1/health/ready", { "cf-access-jwt-assertion": "nope" }, config),
    ).resolves.toMatchObject({ ok: false });
  });

  it("allows allowlisted identity tokens and Socket.IO upgrades", async () => {
    const { config, privateKey } = await enabledConfig();
    const token = await identityToken(privateKey);
    await expect(
      evaluateStagingAccess("/v1/auth/session", { "cf-access-jwt-assertion": token }, config),
    ).resolves.toEqual({ ok: true });
    await expect(
      assertStagingAccessOnUpgrade({ "cf-access-jwt-assertion": token }, config),
    ).resolves.toBeUndefined();
    await expect(assertStagingAccessOnUpgrade({}, config)).rejects.toThrow();
  });

  it("keeps local Access disabled", async () => {
    const config = {
      public: { appEnv: "local" },
      stagingAccess: {
        enabled: false,
        teamDomain: "",
        issuer: "",
        audience: "",
        allowedEmails: [],
        serviceTokenIds: [],
        jwksJson: "",
      },
    } as unknown as ServerConfig;
    await expect(evaluateStagingAccess("/v1/auth/session", {}, config)).resolves.toEqual({
      ok: true,
    });
  });
});
