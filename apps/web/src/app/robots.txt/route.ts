import {
  isStagingSeoOverride,
  STAGING_ROBOTS_HEADER,
  STAGING_ROBOTS_TXT,
} from "../../lib/staging-seo";

export const dynamic = "force-dynamic";

export function GET(): Response {
  if (!isStagingSeoOverride()) {
    return new Response("Not Found", {
      status: 404,
      headers: { "cache-control": "no-store" },
    });
  }
  return new Response(STAGING_ROBOTS_TXT, {
    status: 200,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": STAGING_ROBOTS_HEADER,
    },
  });
}
