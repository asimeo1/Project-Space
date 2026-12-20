import {
  AccessJwtError,
  extractAccessAssertion,
  loadStagingAccessConfig,
  verifyAccessJwt,
} from "@retro-social/config/staging-access";
import { isStagingSeoOverride, STAGING_ROBOTS_HEADER } from "./staging-seo";

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "host",
  "content-length",
  "content-encoding",
]);

const UNTRUSTED_FORWARD = new Set([
  "forwarded",
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-proto",
  "x-forwarded-port",
  "x-real-ip",
  "cf-connecting-ip",
  "cf-access-jwt-assertion",
  "cf-access-authenticated-user-email",
  "cf-access-client-id",
  "cf-access-client-secret",
  "cf-ray",
  "true-client-ip",
]);

const MAX_PROXY_BODY_BYTES = 26 * 1024 * 1024;
const PROXY_TIMEOUT_MS = 30_000;

export type ApiProxyEnv = {
  appEnv: string;
  apiInternalOrigin: string;
  accessClientId: string;
  accessClientSecret: string;
};

export function loadApiProxyEnv(env: NodeJS.ProcessEnv = process.env): ApiProxyEnv {
  return {
    appEnv: env.APP_ENV ?? "local",
    apiInternalOrigin: (env.API_INTERNAL_ORIGIN ?? "http://127.0.0.1:3001").replace(/\/+$/, ""),
    accessClientId: (env.CF_ACCESS_CLIENT_ID ?? "").trim(),
    accessClientSecret: (env.CF_ACCESS_CLIENT_SECRET ?? "").trim(),
  };
}

export function isAccessProxyRequired(appEnv: string): boolean {
  return appEnv === "staging";
}

function assertSafeUpstreamPath(pathSegments: string[]): string {
  if (pathSegments.some((part) => part === ".." || part.includes("://") || part.includes("\\"))) {
    throw new Error("unsafe_proxy_path");
  }
  return `/v1/${pathSegments.join("/")}`;
}

function stripCfAuthorization(cookieHeader: string | null): string | undefined {
  if (!cookieHeader) return undefined;
  const kept = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part && !/^CF_Authorization=/i.test(part));
  return kept.length > 0 ? kept.join("; ") : undefined;
}

function hasSessionCookie(cookieHeader: string | null): boolean {
  if (!cookieHeader) return false;
  return cookieHeader.split(";").some((part) => {
    const name = part.trim().split("=")[0]?.toLowerCase() ?? "";
    return name === "__host-ps_session" || name === "ps_session_dev";
  });
}

export function buildUpstreamHeaders(incoming: Headers, env: ApiProxyEnv): Headers {
  const headers = new Headers();
  incoming.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP.has(lower) || UNTRUSTED_FORWARD.has(lower) || lower === "cookie") return;
    headers.set(key, value);
  });
  const cookie = stripCfAuthorization(incoming.get("cookie"));
  if (cookie) headers.set("cookie", cookie);
  if (isAccessProxyRequired(env.appEnv)) {
    headers.set("CF-Access-Client-Id", env.accessClientId);
    headers.set("CF-Access-Client-Secret", env.accessClientSecret);
  }
  return headers;
}

function applyProxyResponseHeaders(
  target: Headers,
  source: Headers,
  appEnv: string,
  request: Request,
): void {
  source.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP.has(lower) || lower === "set-cookie") return;
    target.set(key, value);
  });
  const getSetCookie = (source as Headers & { getSetCookie?: () => string[] }).getSetCookie;
  const cookies = typeof getSetCookie === "function" ? getSetCookie.call(source) : [];
  for (const cookie of cookies) {
    target.append("set-cookie", cookie);
  }
  const upstreamCache = source.get("cache-control") ?? "";
  const privateResponse =
    cookies.length > 0 ||
    hasSessionCookie(request.headers.get("cookie")) ||
    (request.method !== "GET" && request.method !== "HEAD") ||
    !upstreamCache;
  if (privateResponse) {
    target.set("cache-control", "no-store");
  }
  if (isStagingSeoOverride(appEnv)) {
    target.set("x-robots-tag", STAGING_ROBOTS_HEADER);
  }
}

export async function proxyApiRequest(
  request: Request,
  pathSegments: string[],
  env: ApiProxyEnv = loadApiProxyEnv(),
  fetchImpl: typeof fetch = fetch,
  processEnv: NodeJS.ProcessEnv = process.env,
): Promise<Response> {
  const staging = isAccessProxyRequired(env.appEnv);
  const accessCfg = loadStagingAccessConfig(processEnv, env.appEnv);

  if (staging) {
    if (!accessCfg.teamDomain || !accessCfg.audience || accessCfg.allowedEmails.length === 0) {
      return jsonError(503, "STAGING_ACCESS_MISCONFIGURED", env.appEnv);
    }
    if (!env.accessClientId || !env.accessClientSecret) {
      return jsonError(503, "STAGING_ACCESS_MISCONFIGURED", env.appEnv);
    }
    if (!/^https:\/\/api\.weblune\.space$/i.test(env.apiInternalOrigin) && !accessCfg.jwksJson) {
      return jsonError(503, "STAGING_PROXY_ORIGIN_INVALID", env.appEnv);
    }
    try {
      await verifyAccessJwt(extractAccessAssertion(headerRecord(request.headers)), accessCfg, {
        requireUser: true,
      });
    } catch (err) {
      const code = err instanceof AccessJwtError ? err.code : "invalid_token";
      return jsonError(401, "STAGING_ACCESS_DENIED", env.appEnv, code);
    }
  }

  let upstreamPath: string;
  try {
    upstreamPath = assertSafeUpstreamPath(pathSegments);
  } catch {
    return jsonError(400, "UNSAFE_PROXY_PATH", env.appEnv);
  }

  let origin: URL;
  try {
    origin = new URL(env.apiInternalOrigin);
  } catch {
    return jsonError(503, "STAGING_PROXY_ORIGIN_INVALID", env.appEnv);
  }
  if (origin.username || origin.password) {
    return jsonError(503, "STAGING_PROXY_ORIGIN_INVALID", env.appEnv);
  }

  const incomingUrl = new URL(request.url);
  const target = new URL(upstreamPath + incomingUrl.search, origin);

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_PROXY_BODY_BYTES) {
    return jsonError(413, "PAYLOAD_TOO_LARGE", env.appEnv);
  }

  let body: ArrayBuffer | undefined;
  if (request.method !== "GET" && request.method !== "HEAD") {
    body = await request.arrayBuffer();
    if (body.byteLength > MAX_PROXY_BODY_BYTES) {
      return jsonError(413, "PAYLOAD_TOO_LARGE", env.appEnv);
    }
  }

  const upstream = await fetchImpl(target, {
    method: request.method,
    headers: buildUpstreamHeaders(request.headers, env),
    body,
    redirect: "manual",
    signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
  });

  const responseHeaders = new Headers();
  applyProxyResponseHeaders(responseHeaders, upstream.headers, env.appEnv, request);
  const nullBodyStatus =
    request.method === "HEAD" ||
    upstream.status === 204 ||
    upstream.status === 205 ||
    upstream.status === 304;
  const responseBody = nullBodyStatus ? null : await upstream.arrayBuffer();
  return new Response(responseBody, { status: upstream.status, headers: responseHeaders });
}

function headerRecord(headers: Headers): { [key: string]: string } {
  const record: { [key: string]: string } = {};
  headers.forEach((value, key) => {
    record[key.toLowerCase()] = value;
  });
  return record;
}

function jsonError(status: number, code: string, appEnv: string, reason?: string): Response {
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  if (isStagingSeoOverride(appEnv)) headers.set("x-robots-tag", STAGING_ROBOTS_HEADER);
  return new Response(
    JSON.stringify({
      statusCode: status,
      error: status === 401 ? "Unauthorized" : "Error",
      code,
      message: status === 401 ? "Staging access denied" : "Staging proxy rejected the request",
      ...(reason ? { reason } : {}),
    }),
    { status, headers },
  );
}
