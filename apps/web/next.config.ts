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
    const hostCspFrameLock = `frame-src ${sandboxOrigin}; frame-ancestors 'none'; object-src 'none'; base-uri 'self'`;
    return [
      {
        source:
          "/(login|register|verify-email|forgot-password|reset-password|account/:path*|settings/:path*|mfa/:path*|admin|admin/:path*|appeals|appeals/:path*|profile/edit|profile/studio|friends|favorites|layouts/:path*|u/:path*|forum|forum/:path*|messages|messages/:path*|groups|groups/:path*)",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cache-Control", value: "no-store" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: hostCspFrameLock },
        ],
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
