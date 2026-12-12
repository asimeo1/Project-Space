import type { NextConfig } from "next";
import { buildWebSecurityHeaderRules } from "./src/lib/security-headers";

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
    // Phase 13 SA-001: global baseline + no-store on sensitive routes (unit-tested).
    return buildWebSecurityHeaderRules(sandboxOrigin);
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
