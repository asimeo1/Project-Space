import type { NextConfig } from "next";

/**
 * Same-origin API preference: browser calls /api/* on the web origin;
 * Next rewrites to NestJS. Auth cookies can remain host-only on the app host.
 */
const apiOrigin = process.env.API_INTERNAL_ORIGIN ?? "http://127.0.0.1:3001";
const sandboxOrigin = (
  process.env.SANDBOX_ORIGIN ??
  process.env.NEXT_PUBLIC_SANDBOX_ORIGIN ??
  "http://127.0.0.1:3002"
).replace(/\/+$/, "");

const nextConfig: NextConfig = {
  outputFileTracingRoot: new URL("../..", import.meta.url).pathname,
  transpilePackages: [
    "@retro-social/branding",
    "@retro-social/design-tokens",
    "@retro-social/config",
    "@retro-social/shared",
    "@retro-social/themes",
  ],
  webpack(config) {
    config.resolve.extensionAlias = {
      ".js": [".ts", ".tsx", ".js"],
      ".mjs": [".mts", ".mjs"],
    };
    return config;
  },
  async headers() {
    // Phase 13 SA-001: apply baseline browser hardening to ALL routes (not an allowlist).
    // Sensitive account/auth surfaces additionally get Cache-Control: no-store.
    const hostCspFrameLock = `frame-src ${sandboxOrigin}; frame-ancestors 'none'; object-src 'none'; base-uri 'self'`;
    const baselineHeaders = [
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Content-Security-Policy", value: hostCspFrameLock },
      {
        key: "Permissions-Policy",
        value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
      },
    ];
    return [
      {
        source: "/:path*",
        headers: baselineHeaders,
      },
      {
        source:
          "/(login|register|invite|verify-email|forgot-password|reset-password|account/:path*|settings/:path*|mfa/:path*|staff-invite/:path*|checkout/:path*|admin|admin/:path*|appeals|appeals/:path*|age-assurance/:path*)",
        headers: [{ key: "Cache-Control", value: "no-store" }],
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${apiOrigin}/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
