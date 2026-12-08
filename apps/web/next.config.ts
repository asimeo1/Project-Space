import type { NextConfig } from "next";

/**
 * Same-origin API preference: browser calls /api/* on the web origin;
 * Next rewrites to NestJS. Auth cookies can remain host-only on the app host.
 */
const apiOrigin = process.env.API_INTERNAL_ORIGIN ?? "http://127.0.0.1:3001";

const nextConfig: NextConfig = {
  outputFileTracingRoot: new URL("../..", import.meta.url).pathname,
  transpilePackages: [
    "@retro-social/branding",
    "@retro-social/design-tokens",
    "@retro-social/config",
  ],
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
