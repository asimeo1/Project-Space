import {
  createLocalJWKSet,
  createRemoteJWKSet,
  jwtVerify,
  type JSONWebKeySet,
  type JWTPayload,
} from "jose";

export type StagingAccessConfig = {
  enabled: boolean;
  teamDomain: string;
  issuer: string;
  audience: string;
  allowedEmails: string[];
  serviceTokenIds: string[];
  jwksJson: string;
};

export type VerifiedAccessIdentity =
  { kind: "user"; email: string; subject: string } | { kind: "service"; commonName: string };

export class AccessJwtError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "AccessJwtError";
    this.code = code;
  }
}

const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

export function parseCsvList(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

export function normalizeTeamDomain(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "")
    .toLowerCase();
}

export function loadStagingAccessConfig(
  env: NodeJS.ProcessEnv,
  appEnv: string,
): StagingAccessConfig {
  const enabledFlag = (env.STAGING_ACCESS_PROTECTION_ENABLED ?? "").trim().toLowerCase();
  const enabled =
    appEnv === "staging" ? enabledFlag !== "false" && enabledFlag !== "0" : enabledFlag === "true";
  const teamDomain = normalizeTeamDomain(env.STAGING_ACCESS_TEAM_DOMAIN ?? "");
  return {
    enabled,
    teamDomain,
    issuer: teamDomain ? `https://${teamDomain}` : "",
    audience: (env.STAGING_ACCESS_AUD ?? "").trim(),
    allowedEmails: parseCsvList(env.STAGING_ACCESS_ALLOWED_EMAILS).map((email) =>
      email.toLowerCase(),
    ),
    serviceTokenIds: parseCsvList(env.STAGING_ACCESS_SERVICE_TOKEN_IDS),
    jwksJson: (env.STAGING_ACCESS_JWKS_JSON ?? "").trim(),
  };
}

export function assertStagingAccessConfig(cfg: StagingAccessConfig, appEnv: string): string[] {
  const failures: string[] = [];
  if (appEnv === "production" && cfg.enabled) {
    failures.push(
      "STAGING_ACCESS_PROTECTION_ENABLED is forbidden in production until separately authorized",
    );
  }
  if (appEnv !== "staging") {
    if (cfg.jwksJson) {
      failures.push("STAGING_ACCESS_JWKS_JSON is allowed only for isolated staging tests");
    }
    return failures;
  }
  if (!cfg.enabled) {
    failures.push("STAGING_ACCESS_PROTECTION_ENABLED cannot be disabled in staging");
    return failures;
  }
  if (!cfg.teamDomain) {
    failures.push("STAGING_ACCESS_TEAM_DOMAIN is required in staging");
  } else if (!cfg.teamDomain.endsWith(".cloudflareaccess.com") && !cfg.jwksJson) {
    failures.push("STAGING_ACCESS_TEAM_DOMAIN must be a cloudflareaccess.com team domain");
  }
  if (!cfg.audience) {
    failures.push("STAGING_ACCESS_AUD is required in staging");
  }
  if (cfg.allowedEmails.length === 0) {
    failures.push("STAGING_ACCESS_ALLOWED_EMAILS is required in staging");
  }
  if (cfg.serviceTokenIds.length === 0) {
    failures.push("STAGING_ACCESS_SERVICE_TOKEN_IDS is required in staging");
  }
  return failures;
}

function getJwks(cfg: StagingAccessConfig) {
  if (cfg.jwksJson) {
    const parsed = JSON.parse(cfg.jwksJson) as JSONWebKeySet;
    return createLocalJWKSet(parsed);
  }
  const url = `${cfg.issuer}/cdn-cgi/access/certs`;
  const cached = jwksCache.get(url);
  if (cached) return cached;
  const remote = createRemoteJWKSet(new URL(url));
  jwksCache.set(url, remote);
  return remote;
}

function readStringClaim(payload: JWTPayload, key: string): string {
  const value = payload[key];
  return typeof value === "string" ? value.trim() : "";
}

export async function verifyAccessJwt(
  token: string | undefined,
  cfg: StagingAccessConfig,
  opts?: { requireUser?: boolean },
): Promise<VerifiedAccessIdentity> {
  if (!cfg.enabled) {
    throw new AccessJwtError("access_disabled", "Staging Access protection is not enabled");
  }
  if (!token?.trim()) {
    throw new AccessJwtError("missing_token", "Missing Cloudflare Access assertion");
  }
  let payload: JWTPayload;
  try {
    const verified = await jwtVerify(token.trim(), getJwks(cfg), {
      issuer: cfg.issuer,
      audience: cfg.audience,
      algorithms: ["RS256"],
      clockTolerance: 5,
    });
    payload = verified.payload;
  } catch (err) {
    const message = err instanceof Error ? err.message : "invalid_token";
    const code =
      err && typeof err === "object" && "code" in err
        ? String((err as { code?: unknown }).code)
        : "";
    if (code === "ERR_JWT_EXPIRED" || /"exp"|timestamp check failed|expired/i.test(message)) {
      throw new AccessJwtError("expired_token", "Cloudflare Access assertion expired");
    }
    if (/"aud"|audience/i.test(message)) {
      throw new AccessJwtError("wrong_audience", "Cloudflare Access assertion audience mismatch");
    }
    if (/"iss"|issuer/i.test(message)) {
      throw new AccessJwtError("untrusted_issuer", "Cloudflare Access assertion issuer mismatch");
    }
    throw new AccessJwtError("invalid_signature", "Cloudflare Access assertion is invalid");
  }

  const tokenType = readStringClaim(payload, "type");
  if (tokenType !== "app") {
    throw new AccessJwtError(
      "wrong_token_type",
      "Cloudflare Access token is not an application token",
    );
  }
  if (typeof payload.iat !== "number" || typeof payload.exp !== "number") {
    throw new AccessJwtError(
      "missing_time_claims",
      "Cloudflare Access assertion is missing time claims",
    );
  }
  if (typeof payload.nbf === "number" && payload.nbf > Math.floor(Date.now() / 1000) + 5) {
    throw new AccessJwtError("token_not_yet_valid", "Cloudflare Access assertion is not yet valid");
  }

  const email = readStringClaim(payload, "email").toLowerCase();
  if (email) {
    if (!cfg.allowedEmails.includes(email)) {
      throw new AccessJwtError(
        "unauthorized_identity",
        "Cloudflare Access identity is not allowlisted",
      );
    }
    return { kind: "user", email, subject: String(payload.sub ?? "") };
  }

  const commonName = readStringClaim(payload, "common_name");
  if (commonName) {
    if (!cfg.serviceTokenIds.includes(commonName)) {
      throw new AccessJwtError(
        "unauthorized_service",
        "Cloudflare Access service identity is not permitted",
      );
    }
    if (opts?.requireUser) {
      throw new AccessJwtError(
        "service_token_not_tester",
        "Cloudflare Access service identity is not tester authorization",
      );
    }
    return { kind: "service", commonName };
  }

  throw new AccessJwtError(
    "unauthorized_identity",
    "Cloudflare Access assertion has no permitted identity",
  );
}

export function extractAccessAssertion(headers: {
  [key: string]: string | string[] | undefined;
}): string | undefined {
  const raw = headers["cf-access-jwt-assertion"];
  if (Array.isArray(raw)) return raw[0];
  return raw;
}
