#!/usr/bin/env node
/**
 * Phase 9.5 — Captures native-resolution screenshots proving Mandatory Personal
 * Profile Theme Isolation across radically different visitor global themes:
 *   - Project Space Classic (portal-daylight)
 *   - Metro Pulse (nocturne-flourish-damask — black/dark-green/light-green)
 *   - Midnight Scene (crimson-velvet)
 *   - Terminal 86 (phosphor-5151)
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

const VISITOR_THEMES = [
  { themeKey: "classic", envKey: "portal-daylight", file: "01-visitor-classic.png" },
  {
    themeKey: "metro-pulse",
    envKey: "nocturne-flourish-damask",
    file: "02-visitor-metro-pulse.png",
  },
  { themeKey: "midnight-scene", envKey: "crimson-velvet", file: "03-visitor-midnight-scene.png" },
  { themeKey: "terminal-86", envKey: "phosphor-5151", file: "04-visitor-terminal-86.png" },
];

async function main() {
  const browser = await chromium.launch({
    headless: true,
    executablePath: resolveExecutable(),
  });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    await page.route("**/api/**", async (route) => {
      const url = route.request().url();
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
    });

    await page.goto(`${BASE_URL}/u/alex_2004`, { waitUntil: "networkidle" });
    await page.locator('[data-testid="personal-profile-canvas"]').waitFor({ state: "visible" });

    for (const v of VISITOR_THEMES) {
      await page.evaluate(({ themeKey, envKey }) => {
        document.documentElement.setAttribute("data-theme", themeKey);
        document.documentElement.setAttribute("data-env", envKey);
      }, v);
      await page.waitForTimeout(150);
      const outPath = path.join(OUT_DIR, v.file);
      await page.screenshot({ path: outPath });
      console.log(`Captured ${outPath}`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
