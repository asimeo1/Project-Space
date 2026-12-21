import { describe, expect, it } from "vitest";
import { GET as robotsGet } from "../app/robots.txt/route";
import { GET as sitemapGet } from "../app/sitemap.xml/route";
import { isStagingSeoOverride, STAGING_ROBOTS_TXT } from "./staging-seo";

describe("staging SEO override", () => {
  it("disallows all crawling in staging and leaves other environments unchanged", async () => {
    const previous = process.env.APP_ENV;
    try {
      process.env.APP_ENV = "staging";
      expect(isStagingSeoOverride()).toBe(true);
      const robots = robotsGet();
      expect(robots.status).toBe(200);
      expect(await robots.text()).toBe(STAGING_ROBOTS_TXT);
      expect(robots.headers.get("x-robots-tag")).toBe("noindex, nofollow, noarchive");
      expect(sitemapGet().status).toBe(404);

      process.env.APP_ENV = "production";
      expect(robotsGet().status).toBe(404);
    } finally {
      process.env.APP_ENV = previous;
    }
  });
});
