/**
 * Browser hardening header rules for Next.js `headers()` (Phase 13 SA-001).
 * Kept as a pure helper so the matrix can be unit-tested without booting Next.
 */

export type SecurityHeader = { key: string; value: string };

export type SecurityHeaderRule = {
  source: string;
  headers: SecurityHeader[];
};

export const NO_STORE_ROUTE_SOURCE =
  "/(login|register|invite|verify-email|forgot-password|reset-password|account/:path*|settings/:path*|mfa/:path*|staff-invite/:path*|checkout/:path*|admin|admin/:path*|appeals|appeals/:path*|age-assurance/:path*)";

export function buildWebSecurityHeaderRules(
  sandboxOrigin: string,
  appEnv = "local",
): SecurityHeaderRule[] {
  const origin = sandboxOrigin.replace(/\/+$/, "");
  const hostCspFrameLock = `frame-src ${origin}; frame-ancestors 'none'; object-src 'none'; base-uri 'self'`;
  const baselineHeaders: SecurityHeader[] = [
    { key: "Referrer-Policy", value: "no-referrer" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Content-Security-Policy", value: hostCspFrameLock },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    },
  ];
  if (appEnv === "staging") {
    baselineHeaders.push({ key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" });
  }
  return [
    { source: "/:path*", headers: baselineHeaders },
    {
      source: NO_STORE_ROUTE_SOURCE,
      headers: [{ key: "Cache-Control", value: "no-store" }],
    },
  ];
}
