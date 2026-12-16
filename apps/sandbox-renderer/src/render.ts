import { createHash, createHmac } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

export const SANDBOX_POLICY_VERSION = "2026-12-p4-v2";
const OPAQUE_TOKEN_RE = /^[A-Za-z0-9_-]{32,128}$/;

export interface SandboxBundlePayload {
  sanitizedHtml: string;
  sanitizedCss: string;
  securityPolicyVersion: string;
  contentHash: string;
  sourceKind: "draft_preview" | "published" | "revision_preview";
}

export interface SandboxHandlerOptions {
  apiInternalOrigin: string;
  signingSecret: string;
  signingKeyId?: string;
  frameAncestors: string;
  imgSrcOrigins: string;
  /** Optional narrowly scoped font-src (default "'none'", or "'self'" when verified self-hosted OFL fonts are enabled). */
  fontSrcPolicy?: "'none'" | "'self'";
  /** Max requests per IP per 60s window (default 120). */
  rateLimitPerIpPerMinute?: number;
  fetchImpl?: typeof fetch;
}

function escapeAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function neutralizeStyleBreakout(css: string): string {
  return css.replace(/<\/style/gi, "<\\/style").replace(/<!--/g, "");
}

function buildSecurityHeaders(opts: SandboxHandlerOptions): Record<string, string> {
  const fontSrc = opts.fontSrcPolicy === "'self'" ? "'self'" : "'none'";
  const csp = [
    "default-src 'none'",
    "script-src 'none'",
    "style-src 'unsafe-inline'",
    `img-src ${opts.imgSrcOrigins}`,
    `font-src ${fontSrc}`,
    "connect-src 'none'",
    "media-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    `frame-ancestors ${opts.frameAncestors}`,
  ].join("; ");

  const headers: Record<string, string> = {
    "content-type": "text/html; charset=utf-8",
    "content-security-policy": csp,
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    "cache-control": "no-store, max-age=0",
    "cross-origin-resource-policy": "cross-origin",
  };
  if ((process.env.APP_ENV ?? "local") === "staging") {
    headers["x-robots-tag"] = "noindex, nofollow, noarchive";
  }
  return headers;
}

function renderFallbackHtml(title: string, message: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeAttr(title)}</title>
<style>
  html, body { margin: 0; padding: 16px; background: #f4f6f9; color: #1a1a1a; font-family: "Courier New", Courier, "Liberation Mono", monospace; font-size: 14px; }
  .ps-fallback { border: 1px solid #8b9bb4; background: #ffffff; padding: 14px; max-width: 640px; margin: 0 auto; }
</style>
</head>
<body>
  <div class="ps-fallback">
    <strong>${escapeAttr(title)}</strong>
    <p>${escapeAttr(message)}</p>
  </div>
</body>
</html>`;
}

function renderSandboxedBundleHtml(bundle: SandboxBundlePayload): string {
  const safeCss = neutralizeStyleBreakout(bundle.sanitizedCss);
  const policyVer = escapeAttr(bundle.securityPolicyVersion);
  const hashAttr = escapeAttr(bundle.contentHash);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Profile Layout Sandbox</title>
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    overflow-x: hidden;
    background: #e8ecf2;
    color: #1a1a1a;
    font-family: "Courier New", Courier, "Liberation Mono", monospace;
    font-size: 14px;
    line-height: 1.5;
  }
  .ps-canvas {
    position: relative !important;
    isolation: isolate !important;
    contain: layout style !important;
    overflow-x: hidden !important;
    min-height: 100%;
    width: 100% !important;
    max-width: 100% !important;
  }
  /* P4-REV-05 / P4-REC-05: Unoverridable physical containment per section, subsection, decorative zone & code island */
  .ps-canvas .ps-section,
  .ps-canvas .ps-subsection,
  .ps-canvas .ps-zone,
  .ps-canvas .ps-code-island {
    position: relative !important;
    isolation: isolate !important;
    contain: layout style paint !important;
    overflow: hidden !important;
    max-width: 100% !important;
  }
  ${safeCss}
</style>
</head>
<body>
  <div class="ps-canvas" data-policy-version="${policyVer}" data-content-hash="${hashAttr}">
${bundle.sanitizedHtml}
  </div>
</body>
</html>`;
}

/**
 * Canonical v1 HMAC-SHA256 signature for internal sandbox-renderer <-> API fetches.
 * Format: `v1:<keyId>:<timestampSeconds>:<METHOD>:<tokenHash>`
 */
export function signSandboxBundleRequest(
  signingSecret: string,
  timestampSeconds: string,
  tokenHash: string,
  keyId = "v1",
  method = "GET",
): string {
  return createHmac("sha256", signingSecret)
    .update(`v1:${keyId}:${timestampSeconds}:${method.toUpperCase()}:${tokenHash}`)
    .digest("hex");
}

interface RateBucket {
  count: number;
  resetAtMs: number;
}

export function createSandboxHandler(opts: SandboxHandlerOptions) {
  const fetchFn = opts.fetchImpl ?? fetch;
  const keyId = opts.signingKeyId?.trim() || "v1";
  const maxPerMin = opts.rateLimitPerIpPerMinute ?? 120;
  const buckets = new Map<string, RateBucket>();

  function checkRateLimit(ip: string, nowMs: number): boolean {
    if (buckets.size > 10_000) {
      for (const [k, v] of buckets) {
        if (v.resetAtMs <= nowMs) buckets.delete(k);
      }
      if (buckets.size > 10_000) buckets.clear();
    }
    const existing = buckets.get(ip);
    if (!existing || existing.resetAtMs <= nowMs) {
      buckets.set(ip, { count: 1, resetAtMs: nowMs + 60_000 });
      return true;
    }
    if (existing.count >= maxPerMin) {
      return false;
    }
    existing.count += 1;
    return true;
  }

  return async function handleSandboxRequest(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const method = (req.method ?? "GET").toUpperCase();
    const rawUrl = req.url ?? "/";
    const pathOnly = rawUrl.split("?")[0] ?? "/";

    if (method !== "GET" && method !== "HEAD") {
      res.writeHead(405, {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "no-store",
      });
      res.end("Method Not Allowed");
      return;
    }

    if (pathOnly === "/health") {
      const healthHeaders: Record<string, string> = {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      };
      if ((process.env.APP_ENV ?? "local") === "staging") {
        healthHeaders["x-robots-tag"] = "noindex, nofollow, noarchive";
      }
      res.writeHead(200, healthHeaders);
      const healthBody =
        (process.env.APP_ENV ?? "local") === "local"
          ? {
              status: "ok",
              service: "sandbox-renderer",
              securityImplemented: true,
              phase: "4",
              policyVersion: SANDBOX_POLICY_VERSION,
            }
          : { status: "ok" };
      res.end(JSON.stringify(healthBody));
      return;
    }

    // P4-REV-04: Bounded per-IP rate limiting on /render/:token
    const clientIp = req.socket?.remoteAddress || "unknown";
    if (!checkRateLimit(clientIp, Date.now())) {
      const headers = buildSecurityHeaders(opts);
      res.writeHead(429, { ...headers, "retry-after": "60" });
      res.end(
        renderFallbackHtml(
          "Too Many Requests",
          "Renderer rate limit exceeded. Please wait briefly or switch to Standard Profile.",
        ),
      );
      return;
    }

    const renderMatch = /^\/render\/([^/]+)$/.exec(pathOnly);
    if (!renderMatch) {
      const headers = buildSecurityHeaders(opts);
      res.writeHead(404, headers);
      res.end(
        renderFallbackHtml(
          "Not Found",
          "Sandbox endpoint requires a valid render capability token.",
        ),
      );
      return;
    }

    const token = renderMatch[1] ?? "";
    if (!OPAQUE_TOKEN_RE.test(token)) {
      const headers = buildSecurityHeaders(opts);
      res.writeHead(400, headers);
      res.end(
        renderFallbackHtml(
          "Invalid Render Token",
          "The requested profile render token is malformed.",
        ),
      );
      return;
    }

    const tokenHash = createHash("sha256").update(token, "utf8").digest("hex");
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = signSandboxBundleRequest(opts.signingSecret, ts, tokenHash, keyId, "GET");

    const apiBase = opts.apiInternalOrigin.replace(/\/+$/, "");
    const bundleUrl = `${apiBase}/v1/internal/sandbox/bundles/${tokenHash}`;

    try {
      const upstream = await fetchFn(bundleUrl, {
        method: "GET",
        headers: {
          accept: "application/json",
          "x-sandbox-key-id": keyId,
          "x-sandbox-timestamp": ts,
          "x-sandbox-signature": sig,
        },
        signal: AbortSignal.timeout(5_000),
      });

      const headers = buildSecurityHeaders(opts);

      if (upstream.status === 404 || upstream.status === 410 || upstream.status === 403) {
        res.writeHead(410, headers);
        res.end(
          renderFallbackHtml(
            "Layout Preview Unavailable",
            "This custom layout render bundle has expired or is no longer available. Reload to request a fresh view or switch to Standard Profile.",
          ),
        );
        return;
      }

      if (!upstream.ok) {
        res.writeHead(502, headers);
        res.end(
          renderFallbackHtml(
            "Layout Unavailable",
            "Custom layout could not be retrieved safely. Use View Standard Profile.",
          ),
        );
        return;
      }

      const data = (await upstream.json()) as Partial<SandboxBundlePayload>;
      if (
        typeof data.sanitizedHtml !== "string" ||
        typeof data.sanitizedCss !== "string" ||
        typeof data.securityPolicyVersion !== "string" ||
        typeof data.contentHash !== "string" ||
        data.securityPolicyVersion !== SANDBOX_POLICY_VERSION
      ) {
        res.writeHead(502, headers);
        res.end(
          renderFallbackHtml(
            "Invalid Layout Bundle",
            "Custom layout payload failed security policy or integrity checks. Use View Standard Profile.",
          ),
        );
        return;
      }

      const htmlDoc = renderSandboxedBundleHtml({
        sanitizedHtml: data.sanitizedHtml,
        sanitizedCss: data.sanitizedCss,
        securityPolicyVersion: data.securityPolicyVersion,
        contentHash: data.contentHash,
        sourceKind:
          data.sourceKind === "draft_preview" || data.sourceKind === "revision_preview"
            ? data.sourceKind
            : "published",
      });

      res.writeHead(200, headers);
      res.end(method === "HEAD" ? undefined : htmlDoc);
    } catch {
      const headers = buildSecurityHeaders(opts);
      res.writeHead(503, headers);
      res.end(
        renderFallbackHtml(
          "Sandbox Temporarily Unavailable",
          "Custom layout renderer could not reach layout verification service. Standard Profile remains available.",
        ),
      );
    }
  };
}
