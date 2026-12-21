import type { NextFunction, Request, Response } from "express";
import {
  AccessJwtError,
  extractAccessAssertion,
  verifyAccessJwt,
  type ServerConfig,
} from "@retro-social/config";

const STAGING_ROBOTS = "noindex, nofollow, noarchive";

export function isPublicLivenessPath(path: string): boolean {
  return path === "/v1/health" || path === "/health";
}

export function isSandboxInternalBundlePath(path: string): boolean {
  return /^\/v1\/internal\/sandbox\/bundles\/[a-f0-9]{64}$/i.test(path);
}

export function applyStagingSeoHeaders(res: Response, appEnv: string): void {
  if (appEnv === "staging") {
    res.setHeader("X-Robots-Tag", STAGING_ROBOTS);
  }
}

export async function evaluateStagingAccess(
  path: string,
  headers: { [key: string]: string | string[] | undefined },
  config: ServerConfig,
): Promise<{ ok: true } | { ok: false; code: string }> {
  if (!config.stagingAccess.enabled) return { ok: true };
  if (isPublicLivenessPath(path) || isSandboxInternalBundlePath(path)) return { ok: true };
  try {
    await verifyAccessJwt(extractAccessAssertion(headers), config.stagingAccess);
    return { ok: true };
  } catch (err) {
    const code = err instanceof AccessJwtError ? err.code : "invalid_token";
    return { ok: false, code };
  }
}

export function createStagingAccessMiddleware(config: ServerConfig) {
  return function stagingAccessMiddleware(req: Request, res: Response, next: NextFunction): void {
    applyStagingSeoHeaders(res, config.public.appEnv);
    const path = (req.originalUrl ?? req.url ?? "").split("?")[0] ?? "";
    void evaluateStagingAccess(path, req.headers, config).then((decision) => {
      if (decision.ok) {
        next();
        return;
      }
      res.setHeader("Cache-Control", "no-store");
      res.status(401).json({
        statusCode: 401,
        error: "Unauthorized",
        code: "STAGING_ACCESS_DENIED",
        message: "Staging access denied",
        reason: decision.code,
      });
    });
  };
}

export async function assertStagingAccessOnUpgrade(
  headers: { [key: string]: string | string[] | undefined },
  config: ServerConfig,
): Promise<void> {
  if (!config.stagingAccess.enabled) return;
  await verifyAccessJwt(extractAccessAssertion(headers), config.stagingAccess);
}
