#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require(path.resolve(process.cwd(), "apps/web/node_modules/@playwright/test"));

const WEB_URL = process.env.WEB_URL || "http://localhost:3100";
const OUT_DIR =
  process.env.CLASSIC_GATE_OUT_DIR ||
  "/Users/asimeonov/Documents/project-space-theme-master-vault/authenticity-reset/classic-system";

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

const MOCK_FORUMS = {
  groups: [
    {
      id: "grp-1",
      groupKey: "general",
      name: "General Community & Introductions",
      description: "Welcome announcements and member introductions.",
      sortOrder: 1,
      forums: [
        {
          id: "f-1",
          groupId: "grp-1",
          slug: "announcements",
          name: "Site Announcements & Release Notes",
          description:
            "Official Project Space updates, safety charter notices, and Classic Web milestones.",
          sortOrder: 1,
          visibility: "public",
          postingPolicy: "staff_only",
          isStaffOnlyTopics: true,
          isReadOnly: false,
          isArchived: false,
          safetyNotice: null,
          topicsCount: 14,
          repliesCount: 128,
          lastTopicId: "t-1",
          lastActivityAt: "2026-12-11T05:20:00.000Z",
        },
        {
          id: "f-2",
          groupId: "grp-1",
          slug: "introductions",
          name: "Member Introductions & Guestbook",
          description:
            "Say hello, share your favorite 2000s bands, and link your Standard Profile.",
          sortOrder: 2,
          visibility: "public",
          postingPolicy: "members",
          isStaffOnlyTopics: false,
          isReadOnly: false,
          isArchived: false,
          safetyNotice: null,
          topicsCount: 86,
          repliesCount: 642,
          lastTopicId: "t-2",
          lastActivityAt: "2026-12-11T05:55:00.000Z",
        },
      ],
    },
    {
      id: "grp-2",
      groupKey: "webcraft",
      name: "Classic Webcraft, Profiles & Music",
      description: "HTML/CSS layouts, pixel graphics, and music discovery.",
      sortOrder: 2,
      forums: [
        {
          id: "f-3",
          groupId: "grp-2",
          slug: "profile-layouts",
          name: "Profile Layouts & CSS Help",
          description:
            "Share sandboxed CSS snippets, 88x31 buttons, and table-based classic layouts.",
          sortOrder: 1,
          visibility: "public",
          postingPolicy: "members",
          isStaffOnlyTopics: false,
          isReadOnly: false,
          isArchived: false,
          safetyNotice: null,
          topicsCount: 53,
          repliesCount: 419,
          lastTopicId: "t-3",
          lastActivityAt: "2026-12-11T04:40:00.000Z",
        },
        {
          id: "f-4",
          groupId: "grp-2",
          slug: "music-exchange",
          name: "Music, Mixtapes & Indie Discovery",
          description: "Swap album recommendations, show reviews, and early-2000s playlists.",
          sortOrder: 2,
          visibility: "public",
          postingPolicy: "members",
          isStaffOnlyTopics: false,
          isReadOnly: false,
          isArchived: false,
          safetyNotice: null,
          topicsCount: 41,
          repliesCount: 305,
          lastTopicId: "t-4",
          lastActivityAt: "2026-12-11T03:15:00.000Z",
        },
      ],
    },
  ],
};

const MOCK_PROFILE = {
  user: {
    id: "u-alex",
    username: "alex_2004",
    displayName: "Alex Rivera",
    memberSince: "2025-09-14T00:00:00.000Z",
    accountStatus: "active",
  },
  profile: {
    headline: "Classic Webmaster · phpBB 2.x & Hand-Coded HTML",
    mood: "listening to shoegaze",
    personalQuote: "View Source is still the best teacher on the web.",
    aboutMe:
      "Building classic early-2000s personal homepages, collecting 88x31 buttons, and hanging out on chronological community forums.",
    whoIdLikeToMeet: "Fellow retro web builders, pixel icon artists, and indie music fans.",
    avatarMediaId: null,
    avatarUrl: null,
    bannerMediaId: null,
    bannerUrl: null,
    profileViewCount: 1482,
    isOnline: true,
    lastOnlineAt: "2026-12-11T06:00:00.000Z",
    sections: [
      {
        sectionKey: "interests",
        bodyText: "HTML tables, 16x16 pixel icons, vinyl records, late-night phpBB threads",
      },
      {
        sectionKey: "music",
        bodyText: "Indie rock, synthpop, 2000s shoegaze, chiptune, acoustic demos",
      },
      { sectionKey: "movies", bodyText: "The Matrix, Office Space, Hackers, Spirited Away" },
      { sectionKey: "books", bodyText: "Neuromancer, Snow Crash, Designing Web Usability (2000)" },
    ],
    socialHandles: [],
    searchEngineIndexingAllowed: true,
  },
  social: {
    friendsCount: 24,
    friendsListVisible: true,
    mutualFriendsCount: 4,
    topFriends: [
      {
        position: 1,
        userId: "u-2",
        username: "maya_css",
        displayName: "Maya Lin",
        avatarMediaId: null,
        avatarUrl: null,
      },
      {
        position: 2,
        userId: "u-3",
        username: "sam_vinyl",
        displayName: "Sam Ortiz",
        avatarMediaId: null,
        avatarUrl: null,
      },
      {
        position: 3,
        userId: "u-4",
        username: "jules_88x31",
        displayName: "Jules Park",
        avatarMediaId: null,
        avatarUrl: null,
      },
      {
        position: 4,
        userId: "u-5",
        username: "devon_bb",
        displayName: "Devon Cho",
        avatarMediaId: null,
        avatarUrl: null,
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
    canInviteToCommunity: false,
    restrictionReasonCode: null,
  },
  ownerModerationStatus: null,
};

const MOCK_SESSION = {
  authenticated: true,
  csrfToken: "classic-gate-preview-token",
  isStaff: false,
  account: {
    id: "u-viewer",
    username: "maya_css",
    displayName: "Maya Lin",
    email: "maya@example.com",
    status: "active",
    emailVerified: true,
  },
};

const MOCK_MAIL = {
  items: [
    {
      conversationId: "conv-1",
      subject: "Re: Classic 16x16 pixel icons pack for the forum board",
      folder: "inbox",
      requestState: "accepted",
      unreadCount: 2,
      messageCount: 5,
      lastMessageAt: "2026-12-11T05:42:00.000Z",
      lastSeq: 5,
      status: "active",
      participants: [
        {
          userId: "u-alex",
          username: "alex_2004",
          displayName: "Alex Rivera",
          avatarUrl: null,
          role: "member",
          presence: "online",
        },
      ],
    },
    {
      conversationId: "conv-2",
      subject: "Weekend mixtape swap & Top Friends update",
      folder: "inbox",
      requestState: "accepted",
      unreadCount: 0,
      messageCount: 3,
      lastMessageAt: "2026-12-10T21:15:00.000Z",
      lastSeq: 3,
      status: "active",
      participants: [
        {
          userId: "u-3",
          username: "sam_vinyl",
          displayName: "Sam Ortiz",
          avatarUrl: null,
          role: "member",
          presence: "away",
        },
      ],
    },
    {
      conversationId: "conv-3",
      subject: "Welcome to Project Space Classic Mail Center",
      folder: "inbox",
      requestState: "accepted",
      unreadCount: 0,
      messageCount: 1,
      lastMessageAt: "2026-12-09T14:30:00.000Z",
      lastSeq: 1,
      status: "active",
      participants: [
        {
          userId: "u-4",
          username: "jules_88x31",
          displayName: "Jules Park",
          avatarUrl: null,
          role: "member",
          presence: "offline",
        },
      ],
    },
  ],
  page: 1,
  pageSize: 20,
  total: 3,
};

async function main() {
  const browser = await chromium.launch({ executablePath: resolveExecutable(), headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();

  const consoleErrors = [];
  page.on("pageerror", (e) => consoleErrors.push(String(e)));

  await page.addInitScript(() => {
    window.localStorage.setItem(
      "ps.theme.preferences.v1",
      JSON.stringify({
        themeKey: "classic",
        environmentKey: "portal-daylight",
        decorationIntensity: "full",
        motionMode: "full",
        typographyMode: "system-verdana",
        contrastMode: "standard",
        textScale: "100",
      }),
    );
  });

  // 1. Live unmocked Homepage
  const metrics = [];
  const checkDom = async (name, url) => {
    const check = await page.evaluate(() => {
      const structural = document.querySelectorAll(
        ".retro-panel, .retro-panel-header, .retro-btn, .retro-input, .retro-table, .retro-nav-classic-link",
      );
      const nonZeroRadii = [];
      structural.forEach((el) => {
        const r = getComputedStyle(el).borderRadius;
        if (r && r !== "0px") nonZeroRadii.push({ cls: el.className, r });
      });
      return {
        theme: document.documentElement.dataset.theme,
        env: document.documentElement.dataset.env,
        structuralCount: structural.length,
        nonZeroRadii,
      };
    });
    metrics.push({ shot: name, url, ...check });
    await page.screenshot({ path: path.join(OUT_DIR, name), fullPage: false });
  };

  await page.goto(`${WEB_URL}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(300);
  await checkDom("01-classic-after-homepage.png", `${WEB_URL}/`);

  // Attach read-only visual-QA fixture routes for Forum, Standard Profile, and Messaging
  await page.route("**/api/forums", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(MOCK_FORUMS),
    }),
  );
  await page.route("**/api/users/alex_2004", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(MOCK_PROFILE),
    }),
  );
  await page.route("**/api/layouts/public/alex_2004", (route) =>
    route.fulfill({
      status: 404,
      contentType: "application/json",
      body: JSON.stringify({ code: "NOT_FOUND" }),
    }),
  );
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(MOCK_SESSION),
    }),
  );
  await page.route("**/api/messages/unread-counts", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        privateMailUnread: 2,
        instantMessageUnread: 1,
        messageRequestsCount: 0,
        pendingGroupInvites: 0,
        totalUnread: 3,
      }),
    }),
  );
  await page.route("**/api/messages/mail*", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(MOCK_MAIL),
    }),
  );

  // 2. Forums
  await page.goto(`${WEB_URL}/forum`, { waitUntil: "networkidle" });
  await page.waitForTimeout(300);
  await checkDom("02-classic-after-forum.png", `${WEB_URL}/forum`);

  // 3. Standard Profile
  await page.goto(`${WEB_URL}/u/alex_2004`, { waitUntil: "networkidle" });
  await page.waitForTimeout(300);
  await checkDom("03-classic-after-profile.png", `${WEB_URL}/u/alex_2004`);

  // 4. Messaging
  await page.goto(`${WEB_URL}/messages`, { waitUntil: "networkidle" });
  await page.waitForTimeout(300);
  await checkDom("04-classic-after-messaging.png", `${WEB_URL}/messages`);

  // 5. Interactive Dialog on /settings/appearance
  await page.goto(`${WEB_URL}/settings/appearance`, { waitUntil: "networkidle" });
  await page.waitForTimeout(300);
  const dialogBtn = page.getByRole("button", { name: /Open Themed Modal/i }).first();
  await dialogBtn.scrollIntoViewIfNeeded();
  await dialogBtn.click();
  await page.waitForTimeout(300);
  const dialogCheck = await page.evaluate(() => {
    const dlg = document.querySelector(".ps-dialog-window");
    return {
      dialogOpen: Boolean(dlg),
      dialogRadius: dlg ? getComputedStyle(dlg).borderRadius : null,
    };
  });
  metrics.push({ shot: "05-classic-after-dialog.png", ...dialogCheck });
  await page.screenshot({
    path: path.join(OUT_DIR, "05-classic-after-dialog.png"),
    fullPage: false,
  });

  // 6. Mobile 390px responsive check
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${WEB_URL}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(250);
  const mobileOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  metrics.push({ shot: "06-classic-after-mobile-390px.png", mobileOverflow });
  await page.screenshot({
    path: path.join(OUT_DIR, "06-classic-after-mobile-390px.png"),
    fullPage: false,
  });

  const report = { capturedAt: new Date().toISOString(), consoleErrors, metrics };
  fs.writeFileSync(path.join(OUT_DIR, "classic-gate-report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
