import { createServer } from "node:http";
import { createLogger } from "@retro-social/logger";
import { SANDBOX_POLICY_VERSION, createSandboxHandler } from "./render.js";

/**
 * Phase 4 Isolated Untrusted Profile Layout Sandbox Renderer.
 *
 * Security invariants:
 * - Zero database credentials, zero `@retro-social/db`, zero `@retro-social/config`, zero session cookies.
 * - Renders ONLY pre-sanitized HTML/CSS bundles fetched over HMAC-signed internal capability requests.
 * - Emits fail-closed CSP (`default-src 'none'; script-src 'none'; font-src 'none'; connect-src 'none'; form-action 'none'`).
 */
// Railway injects PORT; local/compose may set SANDBOX_PORT. Prefer PORT when present.
const port = Number(process.env.PORT ?? process.env.SANDBOX_PORT ?? "3005");
const host = process.env.SANDBOX_HOST ?? "127.0.0.1";
const appEnv = process.env.APP_ENV ?? "local";
const configuredApiInternalOrigin = process.env.SANDBOX_API_INTERNAL_ORIGIN?.trim() ?? "";
const apiInternalOrigin = configuredApiInternalOrigin || "http://127.0.0.1:4000";
if (appEnv === "staging" || appEnv === "production") {
  if (!configuredApiInternalOrigin) {
    throw new Error("SANDBOX_API_INTERNAL_ORIGIN is required outside local/test");
  }
  let parsed: URL;
  try {
    parsed = new URL(configuredApiInternalOrigin);
  } catch {
    throw new Error("SANDBOX_API_INTERNAL_ORIGIN is not a valid URL");
  }
  const originHost = parsed.hostname.toLowerCase();
  if (originHost === "api.weblune.space") {
    throw new Error(
      "SANDBOX_API_INTERNAL_ORIGIN must use Railway private networking, not the public API hostname",
    );
  }
}
const signingSecret =
  process.env.SANDBOX_RENDER_SIGNING_SECRET ??
  (appEnv === "local" || appEnv === "test"
    ? "local_dev_only_sandbox_render_hmac_signing_key_v1_change_in_prod"
    : "");

if (!signingSecret || signingSecret.length < 32) {
  throw new Error(
    "SANDBOX_RENDER_SIGNING_SECRET must be set (>= 32 chars) for non-local sandbox-renderer",
  );
}

const isLocalOrTest = appEnv === "local" || appEnv === "test";

const frameAncestors =
  process.env.SANDBOX_FRAME_ANCESTORS?.trim() ||
  (isLocalOrTest
    ? "'self' http://127.0.0.1:3000 http://localhost:3000 http://app.project-space.local:3000"
    : "'self'");

const imgSrcOrigins =
  process.env.SANDBOX_IMG_SRC_ORIGINS?.trim() ||
  (isLocalOrTest
    ? "'self' http://127.0.0.1:4000 http://localhost:4000 http://127.0.0.1:9090"
    : "'self'");

const logger = createLogger({
  service: "sandbox-renderer",
  env: appEnv,
  level: "info",
});

const signingKeyId = (process.env.SANDBOX_RENDER_ACTIVE_KEY_ID ?? "v1").trim() || "v1";

const handler = createSandboxHandler({
  apiInternalOrigin,
  signingSecret,
  signingKeyId,
  frameAncestors,
  imgSrcOrigins,
});

const server = createServer((req, res) => {
  void handler(req, res).catch(() => {
    if (!res.headersSent) {
      res.writeHead(500, {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "no-store",
      });
    }
    res.end("Sandbox error");
  });
});

server.listen(port, host, () => {
  logger.info("sandbox_started", {
    port,
    host,
    securityImplemented: true,
    phase: "4",
    policyVersion: SANDBOX_POLICY_VERSION,
  });
});

process.on("SIGTERM", () => server.close());
process.on("SIGINT", () => server.close());
