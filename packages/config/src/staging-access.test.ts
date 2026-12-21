import { describe, expect, it } from "vitest";
import { SignJWT, exportJWK, generateKeyPair } from "jose";
import {
  AccessJwtError,
  assertStagingAccessConfig,
  loadStagingAccessConfig,
  verifyAccessJwt,
  type StagingAccessConfig,
} from "./staging-access.js";

async function makeKeys() {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = await exportJWK(publicKey);
  jwk.kid = "test-key";
  jwk.alg = "RS256";
  jwk.use = "sig";
  return { privateKey, jwksJson: JSON.stringify({ keys: [jwk] }) };
}

function baseCfg(jwksJson: string): StagingAccessConfig {
  return {
    enabled: true,
    teamDomain: "example.cloudflareaccess.com",
    issuer: "https://example.cloudflareaccess.com",
    audience: "aud-staging",
    allowedEmails: ["tester@example.com"],
    serviceTokenIds: ["vercel-proxy.access"],
    jwksJson,
  };
}

async function signToken(
  privateKey: Awaited<ReturnType<typeof generateKeyPair>>["privateKey"],
  claims: Record<string, unknown>,
  opts?: { audience?: string; issuer?: string; exp?: string | number },
) {
  const jwt = new SignJWT(claims)
    .setProtectedHeader({ alg: "RS256", kid: "test-key" })
    .setIssuer(opts?.issuer ?? "https://example.cloudflareaccess.com")
    .setAudience(opts?.audience ?? "aud-staging")
    .setIssuedAt()
    .setExpirationTime(opts?.exp ?? "5m");
  return jwt.sign(privateKey);
}

describe("staging Access JWT verification", () => {
  it("accepts an allowlisted identity token", async () => {
    const { privateKey, jwksJson } = await makeKeys();
    const token = await signToken(privateKey, {
      type: "app",
      email: "Tester@Example.com",
      sub: "user-1",
    });
    const identity = await verifyAccessJwt(token, baseCfg(jwksJson));
    expect(identity).toEqual({ kind: "user", email: "tester@example.com", subject: "user-1" });
  });

  it("accepts a permitted service token", async () => {
    const { privateKey, jwksJson } = await makeKeys();
    const token = await signToken(privateKey, {
      type: "app",
      common_name: "vercel-proxy.access",
      sub: "",
    });
    const identity = await verifyAccessJwt(token, baseCfg(jwksJson));
    expect(identity).toEqual({ kind: "service", commonName: "vercel-proxy.access" });
  });

  it("rejects a service token when tester identity is required", async () => {
    const { privateKey, jwksJson } = await makeKeys();
    const token = await signToken(privateKey, {
      type: "app",
      common_name: "vercel-proxy.access",
      sub: "",
    });
    await expect(
      verifyAccessJwt(token, baseCfg(jwksJson), { requireUser: true }),
    ).rejects.toMatchObject({ code: "service_token_not_tester" });
  });

  it("rejects missing, invalid, expired, wrong-audience, and unauthorized identity tokens", async () => {
    const { privateKey, jwksJson } = await makeKeys();
    const cfg = baseCfg(jwksJson);

    await expect(verifyAccessJwt(undefined, cfg)).rejects.toBeInstanceOf(AccessJwtError);
    await expect(verifyAccessJwt("not-a-jwt", cfg)).rejects.toMatchObject({
      code: "invalid_signature",
    });

    const expired = await signToken(
      privateKey,
      { type: "app", email: "tester@example.com", sub: "user-1" },
      { exp: Math.floor(Date.now() / 1000) - 30 },
    );
    await expect(verifyAccessJwt(expired, cfg)).rejects.toMatchObject({ code: "expired_token" });

    const wrongAud = await signToken(
      privateKey,
      { type: "app", email: "tester@example.com", sub: "user-1" },
      { audience: "other-aud" },
    );
    await expect(verifyAccessJwt(wrongAud, cfg)).rejects.toMatchObject({ code: "wrong_audience" });

    const outsider = await signToken(privateKey, {
      type: "app",
      email: "outsider@example.com",
      sub: "user-2",
    });
    await expect(verifyAccessJwt(outsider, cfg)).rejects.toMatchObject({
      code: "unauthorized_identity",
    });

    const untrustedIssuer = await signToken(
      privateKey,
      { type: "app", email: "tester@example.com", sub: "user-1" },
      { issuer: "https://evil.cloudflareaccess.com" },
    );
    await expect(verifyAccessJwt(untrustedIssuer, cfg)).rejects.toMatchObject({
      code: "untrusted_issuer",
    });

    const { privateKey: otherKey } = await makeKeys();
    const wrongKey = await signToken(otherKey, {
      type: "app",
      email: "tester@example.com",
      sub: "user-1",
    });
    await expect(verifyAccessJwt(wrongKey, cfg)).rejects.toMatchObject({
      code: "invalid_signature",
    });

    const unauthorizedService = await signToken(privateKey, {
      type: "app",
      common_name: "unknown-service.access",
      sub: "",
    });
    await expect(verifyAccessJwt(unauthorizedService, cfg)).rejects.toMatchObject({
      code: "unauthorized_service",
    });
  });

  it("fails closed when staging Access config is incomplete and forbids production enablement", () => {
    const incomplete = loadStagingAccessConfig({}, "staging");
    expect(assertStagingAccessConfig(incomplete, "staging").length).toBeGreaterThan(0);

    const disabled = loadStagingAccessConfig(
      { STAGING_ACCESS_PROTECTION_ENABLED: "false" },
      "staging",
    );
    expect(assertStagingAccessConfig(disabled, "staging")).toContain(
      "STAGING_ACCESS_PROTECTION_ENABLED cannot be disabled in staging",
    );

    const prodEnabled = loadStagingAccessConfig(
      { STAGING_ACCESS_PROTECTION_ENABLED: "true" },
      "production",
    );
    expect(assertStagingAccessConfig(prodEnabled, "production")[0]).toMatch(
      /forbidden in production/i,
    );

    const localJwks = loadStagingAccessConfig({ STAGING_ACCESS_JWKS_JSON: '{"keys":[]}' }, "local");
    expect(assertStagingAccessConfig(localJwks, "local")[0]).toMatch(/isolated staging tests/i);
  });
});
