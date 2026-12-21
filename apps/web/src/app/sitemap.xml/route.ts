import { isStagingSeoOverride, STAGING_ROBOTS_HEADER } from "../../lib/staging-seo";

export const dynamic = "force-dynamic";

export function GET(): Response {
  const headers: Record<string, string> = { "cache-control": "no-store" };
  if (isStagingSeoOverride()) {
    headers["x-robots-tag"] = STAGING_ROBOTS_HEADER;
  }
  return new Response("Not Found", { status: 404, headers });
}
