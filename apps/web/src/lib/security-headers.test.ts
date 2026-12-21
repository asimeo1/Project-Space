import { describe, expect, it } from "vitest";
import { buildWebSecurityHeaderRules, NO_STORE_ROUTE_SOURCE } from "./security-headers.js";

describe("SA-001 web security header matrix", () => {
  it("applies baseline hardening globally and no-store on sensitive routes", () => {
    const rules = buildWebSecurityHeaderRules("http://sandbox.project-space.local:3005");
    expect(rules).toHaveLength(2);

    const global = rules[0]!;
    expect(global.source).toBe("/:path*");
    const keys = global.headers.map((h) => h.key);
    expect(keys).toEqual([
      "Referrer-Policy",
      "X-Content-Type-Options",
      "X-Frame-Options",
      "Content-Security-Policy",
      "Permissions-Policy",
    ]);
    expect(global.headers.find((h) => h.key === "X-Frame-Options")?.value).toBe("DENY");
    expect(global.headers.find((h) => h.key === "X-Content-Type-Options")?.value).toBe("nosniff");
    expect(global.headers.find((h) => h.key === "Referrer-Policy")?.value).toBe("no-referrer");
    expect(global.headers.find((h) => h.key === "Content-Security-Policy")?.value).toContain(
      "frame-ancestors 'none'",
    );
    expect(global.headers.find((h) => h.key === "Content-Security-Policy")?.value).toContain(
      "frame-src http://sandbox.project-space.local:3005",
    );

    const noStore = rules[1]!;
    expect(noStore.source).toBe(NO_STORE_ROUTE_SOURCE);
    expect(noStore.source).toContain("invite");
    expect(noStore.source).toContain("checkout");
    expect(noStore.source).toContain("admin");
    expect(noStore.source).toContain("age-assurance");
    expect(noStore.headers).toEqual([{ key: "Cache-Control", value: "no-store" }]);
  });

  it("adds staging noindex headers without changing the local baseline", () => {
    const staging = buildWebSecurityHeaderRules("https://weblune.me", "staging");
    expect(staging[0]!.headers.find((h) => h.key === "X-Robots-Tag")?.value).toBe(
      "noindex, nofollow, noarchive",
    );
    const local = buildWebSecurityHeaderRules("https://weblune.me", "local");
    expect(local[0]!.headers.find((h) => h.key === "X-Robots-Tag")).toBeUndefined();
  });

  it("strips trailing slashes from sandbox origin in CSP", () => {
    const rules = buildWebSecurityHeaderRules("https://sandbox.example.com/");
    const csp = rules[0]!.headers.find((h) => h.key === "Content-Security-Policy")!.value;
    expect(csp).toContain("frame-src https://sandbox.example.com;");
    expect(csp).not.toContain("sandbox.example.com/;");
  });
});
