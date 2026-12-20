import { describe, expect, it, vi } from "vitest";
import { SignJWT, exportJWK, generateKeyPair } from "jose";
import { buildUpstreamHeaders, proxyApiRequest, type ApiProxyEnv } from "./api-proxy";
import { rewriteBrowserMediaHtml, toBrowserApiUrl } from "./browser-media-url";

async function stagingFixture() {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = await exportJWK(publicKey);
  jwk.kid = "test-key";
  jwk.alg = "RS256";
  jwk.use = "sig";
  const processEnv: NodeJS.ProcessEnv = {
    NODE_ENV: "test",
    APP_ENV: "staging",
    STAGING_ACCESS_TEAM_DOMAIN: "example.cloudflareaccess.com",
    STAGING_ACCESS_AUD: "aud-staging",
    STAGING_ACCESS_ALLOWED_EMAILS: "tester@example.com",
    STAGING_ACCESS_SERVICE_TOKEN_IDS: "vercel-proxy.access",
    STAGING_ACCESS_JWKS_JSON: JSON.stringify({ keys: [jwk] }),
  };
  const token = await new SignJWT({ type: "app", email: "tester@example.com", sub: "user-1" })
    .setProtectedHeader({ alg: "RS256", kid: "test-key" })
    .setIssuer("https://example.cloudflareaccess.com")
    .setAudience("aud-staging")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(privateKey);
  const serviceToken = await new SignJWT({
    type: "app",
    common_name: "vercel-proxy.access",
    sub: "",
  })
    .setProtectedHeader({ alg: "RS256", kid: "test-key" })
    .setIssuer("https://example.cloudflareaccess.com")
    .setAudience("aud-staging")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(privateKey);
  const env: ApiProxyEnv = {
    appEnv: "staging",
    apiInternalOrigin: "http://127.0.0.1:3001",
    accessClientId: "test-client-id",
    accessClientSecret: "test-client-secret",
  };
  return { token, serviceToken, env, processEnv };
}

describe("staging /api proxy", () => {
  it("strips untrusted forwarding and identity headers and preserves cookies/CSRF", () => {
    const incoming = new Headers({
      cookie: "__Host-ps_session=abc; CF_Authorization=should-not-forward",
      "x-csrf-token": "csrf-1",
      origin: "https://weblune.space",
      "x-forwarded-for": "1.2.3.4",
      "cf-access-authenticated-user-email": "spoof@example.com",
      "cf-access-jwt-assertion": "browser-jwt",
    });
    const headers = buildUpstreamHeaders(incoming, {
      appEnv: "staging",
      apiInternalOrigin: "https://api.weblune.space",
      accessClientId: "id",
      accessClientSecret: "secret",
    });
    expect(headers.get("cookie")).toBe("__Host-ps_session=abc");
    expect(headers.get("x-csrf-token")).toBe("csrf-1");
    expect(headers.get("origin")).toBe("https://weblune.space");
    expect(headers.get("x-forwarded-for")).toBeNull();
    expect(headers.get("cf-access-authenticated-user-email")).toBeNull();
    expect(headers.get("cf-access-jwt-assertion")).toBeNull();
    expect(headers.get("CF-Access-Client-Id")).toBe("id");
  });

  it("rejects missing tester JWT and service-token identity in staging", async () => {
    const { serviceToken, env, processEnv } = await stagingFixture();
    const missing = await proxyApiRequest(
      new Request("http://weblune.space/api/auth/session"),
      ["auth", "session"],
      env,
      vi.fn() as unknown as typeof fetch,
      processEnv,
    );
    expect(missing.status).toBe(401);

    const service = await proxyApiRequest(
      new Request("http://weblune.space/api/auth/session", {
        headers: { "cf-access-jwt-assertion": serviceToken },
      }),
      ["auth", "session"],
      env,
      vi.fn() as unknown as typeof fetch,
      processEnv,
    );
    expect(service.status).toBe(401);
  });

  it("proxies authenticated staging requests and preserves Set-Cookie", async () => {
    const { token, env, processEnv } = await stagingFixture();
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe("http://127.0.0.1:3001/v1/auth/session?x=1");
      const headers = new Headers(init?.headers);
      expect(headers.get("CF-Access-Client-Id")).toBe("test-client-id");
      expect(headers.get("cookie")).toContain("__Host-ps_session=abc");
      const responseHeaders = new Headers({ "content-type": "application/json" });
      responseHeaders.append("set-cookie", "a=1; Path=/");
      responseHeaders.append("set-cookie", "b=2; Path=/");
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: responseHeaders });
    }) as unknown as typeof fetch;

    const res = await proxyApiRequest(
      new Request("http://weblune.space/api/auth/session?x=1", {
        headers: {
          "cf-access-jwt-assertion": token,
          cookie: "__Host-ps_session=abc",
        },
      }),
      ["auth", "session"],
      env,
      fetchImpl,
      processEnv,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow, noarchive");
    const setCookies =
      typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
    expect(setCookies.length).toBeGreaterThanOrEqual(1);
  });

  it("rejects unsafe proxy paths", async () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const res = await proxyApiRequest(
      new Request("http://127.0.0.1:3000/api/../internal"),
      ["..", "internal"],
      {
        appEnv: "local",
        apiInternalOrigin: "http://127.0.0.1:3001",
        accessClientId: "",
        accessClientSecret: "",
      },
      fetchImpl,
      { NODE_ENV: "test", APP_ENV: "local" },
    );
    expect(res.status).toBe(400);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("preserves public cache validators and keeps private responses uncached", async () => {
    const publicFetch = vi.fn(async () => {
      return new Response("{}", {
        status: 200,
        headers: { "cache-control": "public, max-age=60, must-revalidate" },
      });
    }) as unknown as typeof fetch;
    const publicRes = await proxyApiRequest(
      new Request("http://127.0.0.1:3000/api/themes/classic/manifest", {
        headers: { cookie: "ps_appearance=guest" },
      }),
      ["themes", "classic", "manifest"],
      {
        appEnv: "local",
        apiInternalOrigin: "http://127.0.0.1:3001",
        accessClientId: "",
        accessClientSecret: "",
      },
      publicFetch,
      { NODE_ENV: "test", APP_ENV: "local" },
    );
    expect(publicRes.headers.get("cache-control")).toContain("must-revalidate");

    const privateFetch = vi.fn(async () => {
      return new Response("{}", {
        status: 200,
        headers: { "cache-control": "public, max-age=60, must-revalidate" },
      });
    }) as unknown as typeof fetch;
    const privateRes = await proxyApiRequest(
      new Request("http://127.0.0.1:3000/api/auth/session", {
        headers: { cookie: "__Host-ps_session=abc" },
      }),
      ["auth", "session"],
      {
        appEnv: "local",
        apiInternalOrigin: "http://127.0.0.1:3001",
        accessClientId: "",
        accessClientSecret: "",
      },
      privateFetch,
      { NODE_ENV: "test", APP_ENV: "local" },
    );
    expect(privateRes.headers.get("cache-control")).toBe("no-store");
  });

  it("forwards 304 responses without a body", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(null, {
          status: 304,
          headers: { etag: '"classic-test"', "cache-control": "must-revalidate" },
        }),
    ) as unknown as typeof fetch;
    const res = await proxyApiRequest(
      new Request("http://127.0.0.1:3000/api/themes/manifest", {
        headers: { "if-none-match": '"classic-test"' },
      }),
      ["themes", "manifest"],
      {
        appEnv: "local",
        apiInternalOrigin: "http://127.0.0.1:3001",
        accessClientId: "",
        accessClientSecret: "",
      },
      fetchImpl,
      { NODE_ENV: "test", APP_ENV: "local" },
    );
    expect(res.status).toBe(304);
    expect(res.headers.get("etag")).toBe('"classic-test"');
    expect(await res.text()).toBe("");
  });

  it("keeps local proxying without Access credentials", async () => {
    const fetchImpl = vi.fn(
      async () => new Response("{}", { status: 200 }),
    ) as unknown as typeof fetch;
    const res = await proxyApiRequest(
      new Request("http://127.0.0.1:3000/api/health"),
      ["health"],
      {
        appEnv: "local",
        apiInternalOrigin: "http://127.0.0.1:3001",
        accessClientId: "",
        accessClientSecret: "",
      },
      fetchImpl,
      { NODE_ENV: "test", APP_ENV: "local" },
    );
    expect(res.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledOnce();
  });
});

describe("browser media URL normalization", () => {
  it("rewrites canonical /v1 media paths for same-origin browser fetches", () => {
    expect(toBrowserApiUrl("/v1/media/abc/file")).toBe("/api/media/abc/file");
    expect(rewriteBrowserMediaHtml('<img src="/v1/media/abc/file">')).toContain(
      "/api/media/abc/file",
    );
  });
});
