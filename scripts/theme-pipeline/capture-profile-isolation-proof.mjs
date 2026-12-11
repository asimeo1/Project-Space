#!/usr/bin/env node
/**
 * Phase 9.5 — Captures native-resolution screenshots proving FULL-PAGE
 * Personal Profile Appearance Isolation:
 *   1. Uncustomized /u/alex_2004 viewed by a visitor on Metro Pulse (full page = canonical Classic)
 *   2. Uncustomized /u/alex_2004 viewed by a visitor on Terminal 86 (full page = canonical Classic)
 *   3. Customized /u/alex_2004 viewed by a visitor on Terminal 86 (Classic host chrome + owner full-width custom background)
 *   4. Same visitor clicks Home (/) — visitor's Metro Pulse global theme is IMMEDIATELY restored!
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require(path.resolve(process.cwd(), "apps/web/node_modules/@playwright/test"));

const BASE_URL = process.env.E2E_BASE_URL || "http://127.0.0.1:3100";
const OUT_DIR =
  process.env.PROFILE_ISOLATION_OUT_DIR ||
  "/Users/asimeonov/Documents/project-space-theme-master-vault/authenticity-reset/profile-isolation";

fs.mkdirSync(OUT_DIR, { recursive: true });

function resolveExecutable() {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }
  const cacheDir = path.join(os.homedir(), "Library", "Caches", "ms-playwright");
  if (fs.existsSync(cacheDir)) {
    const dirs = fs
      .readdirSync(cacheDir)
      .filter((d) => d.startsWith("chromium-"))
      .sort()
      .reverse();
    for (const d of dirs) {
      const candidates = [
        path.join(
          cacheDir,
          d,
          "chrome-mac-arm64",
          "Google Chrome for Testing.app",
          "Contents",
          "MacOS",
          "Google Chrome for Testing",
        ),
        path.join(cacheDir, d, "chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium"),
      ];
      for (const c of candidates) if (fs.existsSync(c)) return c;
    }
  }
  const macChrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  return fs.existsSync(macChrome) ? macChrome : undefined;
}

const MOCK_SESSION = {
  authenticated: true,
  csrfToken: "readonly-proof-token",
  account: {
    id: "00000000-0000-4000-8000-000000000001",
    username: "maya_css",
    displayName: "Maya Lin",
    email: "maya@example.test",
    role: "member",
    emailVerified: true,
    mfaEnabled: false,
    ageStatus: "verified_adult",
  },
};

const MOCK_PROFILE = {
  user: {
    id: "00000000-0000-4000-8000-000000000002",
    username: "alex_2004",
    displayName: "Alex Rivera",
    memberSince: "2025-09-14T10:00:00.000Z",
    ageStatus: "verified_adult",
  },
  profile: {
    avatarMediaId: null,
    bannerMediaId: null,
    headline: "Classic Webmaster · phpBB 2.x & Hand-Coded HTML",
    aboutMe:
      "Building classic early-2000s personal homepages, collecting 88x31 buttons, and hanging out on chronological community forums.",
    whoIdLikeToMeet: "Fellow retro web builders, pixel icon artists, and indie music fans.",
    mood: "listening to shoegaze",
    personalQuote: "View Source is still the best teacher on the web.",
    isOnline: true,
    lastOnlineAt: "2026-12-11T05:00:00.000Z",
    profileViewCount: 1482,
    socialHandles: [],
    sections: [
      { sectionKey: "interests", bodyText: "HTML tables, 16x16 pixel icons, vinyl records" },
      { sectionKey: "music", bodyText: "Indie rock, synthpop, 2000s shoegaze, chiptune" },
      { sectionKey: "books", bodyText: "Neuromancer, Snow Crash, Designing Web Usability (2000)" },
    ],
  },
  social: {
    friendsCount: 24,
    mutualFriendsCount: 4,
    topFriends: [
      {
        userId: "00000000-0000-4000-8000-000000000001",
        username: "maya_css",
        displayName: "Maya Lin",
        avatarMediaId: null,
      },
      {
        userId: "00000000-0000-4000-8000-000000000003",
        username: "sam_vinyl",
        displayName: "Sam Ortiz",
        avatarMediaId: null,
      },
    ],
  },
  viewerRelation: {
    isAuthenticated: true,
    isOwner: false,
    friendStatus: "friends",
    pendingRequestId: null,
    isFavorite: true,
    canSendPrivateMail: true,
    canStartInstantMessage: true,
    canInviteToGroup: true,
    canInviteToCommunity: true,
    restrictionReasonCode: null,
  },
  progression: null,
};

async function activateVisitorTheme(page, themeKey) {
  const cookieVal = encodeURIComponent(JSON.stringify({ v: 1, t: themeKey }));
  const parsedUrl = new URL(BASE_URL);
  await page.context().addCookies([
    {
      name: "ps_appearance",
      value: cookieVal,
      domain: parsedUrl.hostname,
      path: "/",
    },
  ]);
}

async function main() {
  const browser = await chromium.launch({
    headless: true,
    executablePath: resolveExecutable(),
  });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    let customLayoutMode = false;
    await page.route("**/api/**", async (route) => {
      const url = route.request().url();
      if (url.includes("/api/themes")) {
        return route.fulfill({
          status: 404,
          contentType: "application/json",
          body: JSON.stringify({ error: "not_mocked" }),
        });
      }
      if (url.includes("/api/auth/session")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(MOCK_SESSION),
        });
      }
      if (
        url.includes("/api/users/alex_2004/layout") ||
        url.includes("/api/layouts/public/alex_2004")
      ) {
        if (customLayoutMode) {
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              hasCustomLayout: true,
              revisionNumber: 7,
              securityPolicyVersion: "v1-strict-sandbox",
              sandboxRenderUrl: "about:blank",
              canvasBackground: {
                pageBackgroundColor: "#241338",
                pageBackgroundGradient: "linear-gradient(180deg, #241338 0%, #3e1f5e 100%)",
                pageBackgroundRepeat: "no-repeat",
                pageBackgroundSize: "cover",
              },
              profileAppearance: {
                theme: {
                  pageBackgroundColor: "#241338",
                  pageBackgroundGradient: "linear-gradient(180deg, #241338 0%, #3e1f5e 100%)",
                  pageBackgroundRepeat: "no-repeat",
                  pageBackgroundSize: "cover",
                  surfaceColor: "#fdf8ff",
                  surfaceAltColor: "#f1e4fa",
                  textColor: "#221033",
                  mutedTextColor: "#5e4378",
                  linkColor: "#6d28d9",
                  accentColor: "#5b21b6",
                  headerTextColor: "#ffffff",
                  borderColor: "#7c3aed",
                  borderStyle: "ridge",
                  borderWidthPx: 2,
                  borderRadiusPx: 6,
                  headingFont: "georgia",
                  bodyFont: "trebuchet_ms",
                  baseFontSizePx: 14,
                  lineHeight: 1.5,
                  layoutColumns: "two_column_wide_right",
                  sectionGapPx: 14,
                  cardPaddingPx: 12,
                  contentMaxWidthPx: 960,
                },
                sectionStyles: {
                  summary: {
                    headerBackgroundColor: "#4c1d95",
                    headerTextColor: "#ffffff",
                    borderColor: "#7c3aed",
                  },
                  blurbs: {
                    headerBackgroundColor: "#86198f",
                    headerTextColor: "#ffffff",
                    backgroundColor: "#fff7fd",
                    borderColor: "#c026d3",
                  },
                  interests: {
                    headerBackgroundColor: "#0f766e",
                    headerTextColor: "#ffffff",
                    borderColor: "#0d9488",
                  },
                  friends: {
                    headerBackgroundColor: "#9a3412",
                    headerTextColor: "#ffffff",
                    borderColor: "#ea580c",
                  },
                  social_handles: {
                    headerBackgroundColor: "#1e3a8a",
                    headerTextColor: "#ffffff",
                  },
                },
                decorations: [
                  {
                    zone: "header_corner_left",
                    enabled: true,
                    assetUrl: "/theme-assets/sugar-exe/sugar-mochimimi-mascot-ornament.webp",
                    caption: "ALEX'S LATE-NIGHT ZINE CORNER",
                    opacity: 1,
                  },
                  {
                    zone: "header_corner_right",
                    enabled: true,
                    assetUrl: "/theme-assets/classic/classic-badge-projectspace-88x31.webp",
                    caption: "EST. 2004",
                    opacity: 1,
                  },
                  {
                    zone: "section_divider_top",
                    enabled: true,
                    assetUrl: "/theme-assets/midnight-scene/midnight-divider-checker-tile.webp",
                    caption: "★ NOW SPINNING: LOVELESS (1991) ★",
                    opacity: 0.95,
                  },
                  {
                    zone: "footer_signoff_strip",
                    enabled: true,
                    assetUrl: "/theme-assets/sugar-exe/sugar-proof-divider-tile.webp",
                    caption: "THANKS FOR SIGNING MY GUESTBOOK!",
                    opacity: 0.95,
                  },
                ],
              },
            }),
          });
        }
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            hasCustomLayout: false,
            revisionNumber: 0,
            sandboxRenderUrl: null,
          }),
        });
      }
      if (url.includes("/api/users/alex_2004")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(MOCK_PROFILE),
        });
      }
      if (url.includes("/api/messages/unread-counts") || url.includes("/api/notifications")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            privateMailUnread: 0,
            instantMessageUnread: 0,
            messageRequestsCount: 0,
            pendingGroupInvites: 0,
            totalUnread: 0,
            unreadCount: 0,
            items: [],
          }),
        });
      }
      return route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({ error: "not_mocked" }),
      });
    });

    // 1. Visitor selects Metro Pulse -> visits uncustomized /u/alex_2004 -> FULL PAGE is canonical Classic!
    await activateVisitorTheme(page, "metro-pulse");
    customLayoutMode = false;
    await page.goto(`${BASE_URL}/u/alex_2004`, { waitUntil: "networkidle" });
    await page.locator('[data-testid="personal-profile-canvas"]').waitFor({ state: "visible" });
    await page.screenshot({
      path: path.join(OUT_DIR, "01-fullpage-uncustomized-visitor-metro-pulse.png"),
    });

    // 2. Visitor clicks Home -> Metro Pulse is IMMEDIATELY restored!
    await page.getByRole("link", { name: /^Home$/i }).click();
    await page.waitForURL(`${BASE_URL}/`);
    await page.waitForFunction(() => document.documentElement.dataset.theme === "metro-pulse");
    await page.waitForTimeout(200);
    await page.screenshot({
      path: path.join(OUT_DIR, "02-visitor-metro-pulse-restored-on-home.png"),
    });

    // 3. Visitor selects Terminal 86 -> visits uncustomized /u/alex_2004 -> IDENTICAL full-page canonical Classic!
    await activateVisitorTheme(page, "terminal-86");
    customLayoutMode = false;
    await page.goto(`${BASE_URL}/u/alex_2004`, { waitUntil: "networkidle" });
    await page.locator('[data-testid="personal-profile-canvas"]').waitFor({ state: "visible" });
    await page.screenshot({
      path: path.join(OUT_DIR, "03-fullpage-uncustomized-visitor-terminal-86.png"),
    });

    // 4-7. Capture the SAME fully customized profile while visiting with Classic, Metro Pulse, Sugar.exe, and Terminal 86!
    customLayoutMode = true;
    for (const [idx, themeKey] of [
      ["04", "classic"],
      ["05", "metro-pulse"],
      ["06", "sugar-exe"],
      ["07", "terminal-86"],
    ]) {
      await activateVisitorTheme(page, themeKey);
      await page.goto(`${BASE_URL}/u/alex_2004`, { waitUntil: "networkidle" });
      await page.locator('[data-testid="personal-profile-canvas"]').waitFor({ state: "visible" });
      await page.screenshot({
        path: path.join(OUT_DIR, `${idx}-full-custom-profile-visitor-${themeKey}.png`),
      });
    }

    // 8. Leave the customized profile while on Sugar.exe -> verify Sugar.exe is immediately restored!
    await activateVisitorTheme(page, "sugar-exe");
    await page.goto(`${BASE_URL}/u/alex_2004`, { waitUntil: "networkidle" });
    await page.locator('[data-testid="personal-profile-canvas"]').waitFor({ state: "visible" });
    await page.getByRole("link", { name: /^Home$/i }).click();
    await page.waitForURL(`${BASE_URL}/`);
    await page.waitForFunction(() => document.documentElement.dataset.theme === "sugar-exe");
    await page.waitForTimeout(200);
    await page.screenshot({
      path: path.join(OUT_DIR, "08-visitor-sugar-exe-restored-on-home.png"),
    });

    console.log(
      "Captured all 8 full-page profile isolation & complete customization proof screenshots.",
    );
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
