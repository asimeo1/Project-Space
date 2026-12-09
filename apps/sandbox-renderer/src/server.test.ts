import { createHash } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it, vi } from "vitest";
import {
  createSandboxHandler,
  SANDBOX_POLICY_VERSION,
  signSandboxBundleRequest,
} from "./render.js";

async function withTestSandboxServer(
  fetchImpl: typeof fetch,
  fn: (baseUrl: string) => Promise<void>,
  extraOpts?: { signingKeyId?: string; rateLimitPerIpPerMinute?: number },
) {
  const handler = createSandboxHandler({
    apiInternalOrigin: "http://127.0.0.1:4000",
    signingSecret: "test_sandbox_signing_secret_minimum_32_characters_ok",
    signingKeyId: extraOpts?.signingKeyId ?? "v2",
    rateLimitPerIpPerMinute: extraOpts?.rateLimitPerIpPerMinute ?? 120,
    frameAncestors: "'self' http://127.0.0.1:3000",
    imgSrcOrigins: "'self' http://127.0.0.1:4000",
    fetchImpl,
  });
  const server = createServer((req, res) => void handler(req, res));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address() as AddressInfo;
  try {
    await fn(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("Phase 4 isolated sandbox-renderer HTTP handler", () => {
  it("reports securityImplemented: true and policy 2026-12-p4-v2 on /health", async () => {
    const mockFetch = vi.fn() as unknown as typeof fetch;
    await withTestSandboxServer(mockFetch, async (base) => {
      const res = await fetch(`${base}/health`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.securityImplemented).toBe(true);
      expect(body.phase).toBe("4");
      expect(body.policyVersion).toBe(SANDBOX_POLICY_VERSION);
      expect(res.headers.get("set-cookie")).toBeNull();
    });
  });

  it("rejects malformed tokens with 400 and strict CSP", async () => {
    const mockFetch = vi.fn() as unknown as typeof fetch;
    await withTestSandboxServer(mockFetch, async (base) => {
      const res = await fetch(`${base}/render/short-bad`);
      expect(res.status).toBe(400);
      expect(res.headers.get("content-security-policy")).toContain("script-src 'none'");
      expect(res.headers.get("content-security-policy")).toContain("connect-src 'none'");
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  it("renders signed bundle with versioned HMAC, per-section containment CSS, and neutralizes </style> breakouts", async () => {
    const token = "a".repeat(48);
    const expectedHash = createHash("sha256").update(token, "utf8").digest("hex");
    const mockFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      const keyId = headers.get("x-sandbox-key-id");
      const ts = headers.get("x-sandbox-timestamp") ?? "";
      const sig = headers.get("x-sandbox-signature") ?? "";
      expect(keyId).toBe("v2");
      expect(ts).toMatch(/^\d+$/);
      expect(sig).toBe(
        signSandboxBundleRequest(
          "test_sandbox_signing_secret_minimum_32_characters_ok",
          ts,
          expectedHash,
          "v2",
          "GET",
        ),
      );
      return new Response(
        JSON.stringify({
          sanitizedHtml:
            '<div class="ps-profile-root"><section class="ps-section"><p>Hello Retro</p></section></div>',
          sanitizedCss: ".ps-canvas { color: #112233; } </style><script>alert(1)</script>",
          securityPolicyVersion: SANDBOX_POLICY_VERSION,
          contentHash: "b".repeat(64),
          sourceKind: "published",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    await withTestSandboxServer(mockFetch, async (base) => {
      const res = await fetch(`${base}/render/${token}`);
      expect(res.status).toBe(200);
      expect(res.headers.get("set-cookie")).toBeNull();
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("referrer-policy")).toBe("no-referrer");
      expect(res.headers.get("cache-control")).toBe("no-store, max-age=0");
      const csp = res.headers.get("content-security-policy") ?? "";
      expect(csp).toContain("default-src 'none'");
      expect(csp).toContain("script-src 'none'");
      expect(csp).toContain("font-src 'none'");
      expect(csp).toContain("form-action 'none'");
      expect(csp).toContain("frame-ancestors 'self' http://127.0.0.1:3000");
      const html = await res.text();
      expect(html).toContain("Hello Retro");
      expect(html).toContain("contain: layout style paint !important;");
      expect(html).not.toContain("</style><script>");
    });
  });

  it("fails closed on expired/revoked 410 bundle without reflecting input", async () => {
    const token = "c".repeat(48);
    const mockFetch = vi.fn(
      async () => new Response("Gone", { status: 410 }),
    ) as unknown as typeof fetch;
    await withTestSandboxServer(mockFetch, async (base) => {
      const res = await fetch(`${base}/render/${token}`);
      expect(res.status).toBe(410);
      const html = await res.text();
      expect(html).toContain("Layout Preview Unavailable");
      expect(html).not.toContain(token);
    });
  });

  it("P4-REV-04: enforces per-IP rate limiting with 429 and Retry-After", async () => {
    const token = "d".repeat(48);
    const mockFetch = vi.fn(
      async () => new Response("Gone", { status: 410 }),
    ) as unknown as typeof fetch;
    await withTestSandboxServer(
      mockFetch,
      async (base) => {
        const r1 = await fetch(`${base}/render/${token}`);
        const r2 = await fetch(`${base}/render/${token}`);
        const r3 = await fetch(`${base}/render/${token}`);
        expect(r1.status).toBe(410);
        expect(r2.status).toBe(410);
        expect(r3.status).toBe(429);
        expect(r3.headers.get("retry-after")).toBe("60");
      },
      { rateLimitPerIpPerMinute: 2 },
    );
  });
});
