import type { AuthConfig, PublicConfig } from "@retro-social/config";

export type AntiBotAction = "register" | "login" | "password_forgot" | "email_resend";

export interface AntiBotVerifyRequest {
  token: string;
  remoteIp: string | null;
  expectedHostname: string;
  expectedAction: AntiBotAction;
  now?: Date;
}

export type AntiBotRejectReason =
  | "missing_token"
  | "invalid_token"
  | "expired_token"
  | "replayed_token"
  | "hostname_mismatch"
  | "action_mismatch"
  | "provider_unavailable";

export type AntiBotVerifyResult =
  | { ok: true; provider: string; challengeTimestamp?: string }
  | { ok: false; provider: string; reason: AntiBotRejectReason };

export interface AntiBotProvider {
  readonly providerName: string;
  verifyChallenge(request: AntiBotVerifyRequest): Promise<AntiBotVerifyResult>;
}

/** Fail-closed provider used when no production anti-bot vendor has been approved/configured. */
export class UnconfiguredAntiBotProvider implements AntiBotProvider {
  readonly providerName = "unconfigured";

  async verifyChallenge(_request: AntiBotVerifyRequest): Promise<AntiBotVerifyResult> {
    return {
      ok: false,
      provider: this.providerName,
      reason: "provider_unavailable",
    };
  }
}

/**
 * Isolated local/test anti-bot adapter with replay and action/hostname checks.
 * Strictly impossible to instantiate outside `APP_ENV=local` (or vitest unit tests).
 */
export class LocalTestAntiBotProvider implements AntiBotProvider {
  readonly providerName = "local_test";
  private readonly consumedTokens = new Set<string>();

  constructor(appEnv: PublicConfig["appEnv"]) {
    if (appEnv !== "local") {
      throw new Error(`LocalTestAntiBotProvider is strictly forbidden when APP_ENV=${appEnv}`);
    }
  }

  async verifyChallenge(request: AntiBotVerifyRequest): Promise<AntiBotVerifyResult> {
    const token = request.token.trim();
    if (!token) {
      return { ok: false, provider: this.providerName, reason: "missing_token" };
    }
    if (token === "local-expired") {
      return { ok: false, provider: this.providerName, reason: "expired_token" };
    }
    if (token === "local-unavailable") {
      return { ok: false, provider: this.providerName, reason: "provider_unavailable" };
    }
    if (!token.startsWith("local-pass-")) {
      return { ok: false, provider: this.providerName, reason: "invalid_token" };
    }
    if (this.consumedTokens.has(token)) {
      return { ok: false, provider: this.providerName, reason: "replayed_token" };
    }

    // Optional format: local-pass-<action>-<hostname>-<nonce>
    const parts = token.split(":");
    if (parts.length >= 3) {
      const tokenAction = parts[1];
      const tokenHost = parts[2];
      if (tokenAction && tokenAction !== request.expectedAction) {
        return { ok: false, provider: this.providerName, reason: "action_mismatch" };
      }
      if (tokenHost && tokenHost !== request.expectedHostname) {
        return { ok: false, provider: this.providerName, reason: "hostname_mismatch" };
      }
    }

    if (this.consumedTokens.size >= 10_000) {
      const oldest = this.consumedTokens.values().next().value;
      if (oldest !== undefined) this.consumedTokens.delete(oldest);
    }
    this.consumedTokens.add(token);
    return {
      ok: true,
      provider: this.providerName,
      challengeTimestamp: (request.now ?? new Date()).toISOString(),
    };
  }
}

interface TurnstileSiteVerifyResponse {
  success?: boolean;
  hostname?: string;
  action?: string;
  challenge_ts?: string;
  "error-codes"?: string[];
}

/**
 * Candidate Cloudflare Turnstile adapter (Decision Register `ANTIBOT-PROVIDER` remains Unset/Proposed;
 * only instantiated if explicitly selected and configured). Fails closed on timeout, network error,
 * hostname mismatch, action mismatch, or stale challenge timestamp (>5 min).
 */
export class TurnstileAntiBotProvider implements AntiBotProvider {
  readonly providerName = "turnstile";
  private readonly maxChallengeAgeMs = 300_000;

  constructor(
    private readonly secretKey: string,
    private readonly expectedHostname: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    if (!secretKey || !expectedHostname) {
      throw new Error("TurnstileAntiBotProvider requires secretKey and expectedHostname");
    }
  }

  async verifyChallenge(request: AntiBotVerifyRequest): Promise<AntiBotVerifyResult> {
    if (!request.token.trim()) {
      return { ok: false, provider: this.providerName, reason: "missing_token" };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    try {
      const body = new URLSearchParams({
        secret: this.secretKey,
        response: request.token.trim(),
      });
      if (request.remoteIp) {
        body.set("remoteip", request.remoteIp);
      }

      const res = await this.fetchImpl(
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body,
          signal: controller.signal,
        },
      );
      if (!res.ok) {
        return { ok: false, provider: this.providerName, reason: "provider_unavailable" };
      }

      const data = (await res.json()) as TurnstileSiteVerifyResponse;
      if (!data.success) {
        const codes = data["error-codes"] ?? [];
        if (codes.includes("timeout-or-duplicate")) {
          return { ok: false, provider: this.providerName, reason: "replayed_token" };
        }
        return { ok: false, provider: this.providerName, reason: "invalid_token" };
      }

      const expectedHost = request.expectedHostname || this.expectedHostname;
      if (!data.hostname || data.hostname.toLowerCase() !== expectedHost.toLowerCase()) {
        return { ok: false, provider: this.providerName, reason: "hostname_mismatch" };
      }
      if (!data.action || data.action !== request.expectedAction) {
        return { ok: false, provider: this.providerName, reason: "action_mismatch" };
      }
      if (!data.challenge_ts) {
        return { ok: false, provider: this.providerName, reason: "expired_token" };
      }
      const ts = Date.parse(data.challenge_ts);
      const nowMs = (request.now ?? new Date()).getTime();
      const maxFutureSkewMs = 60_000;
      if (Number.isNaN(ts) || nowMs - ts > this.maxChallengeAgeMs || ts - nowMs > maxFutureSkewMs) {
        return { ok: false, provider: this.providerName, reason: "expired_token" };
      }

      return {
        ok: true,
        provider: this.providerName,
        challengeTimestamp: data.challenge_ts,
      };
    } catch {
      return { ok: false, provider: this.providerName, reason: "provider_unavailable" };
    } finally {
      clearTimeout(timer);
    }
  }
}

export function createAntiBotProvider(
  appEnv: PublicConfig["appEnv"],
  cfg: AuthConfig["antiBot"],
): AntiBotProvider {
  if (cfg.provider === "local_test") {
    return new LocalTestAntiBotProvider(appEnv);
  }
  if (cfg.provider === "turnstile") {
    return new TurnstileAntiBotProvider(cfg.secretKey, cfg.expectedHostname);
  }
  return new UnconfiguredAntiBotProvider();
}
