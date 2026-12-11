import { expect, test, type Page } from "@playwright/test";
import { OFFICIAL_ENVIRONMENTS, OFFICIAL_THEMES } from "@retro-social/themes";

const BASE_URL = process.env.E2E_BASE_URL || "http://127.0.0.1:3100";

const MOCK_SESSION = {
  authenticated: true,
  csrfToken: "e2e-readonly-csrf-token",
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

async function installProfileRoutes(
  page: Page,
  options: { withCustomLayout?: boolean; failLayoutFetch?: boolean } = {},
) {
  let profileMutationCount = 0;

  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const url = req.url();
    const method = req.method();

    if (
      ["POST", "PUT", "PATCH", "DELETE"].includes(method) &&
      /\/(users|studio|profile|layouts)/.test(url)
    ) {
      profileMutationCount += 1;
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
      if (options.failLayoutFetch) {
        return route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ error: "unavailable" }),
        });
      }
      if (options.withCustomLayout) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            hasCustomLayout: true,
            revisionNumber: 7,
            securityPolicyVersion: "v1-strict-sandbox",
            sandboxRenderUrl: "about:blank",
          }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ hasCustomLayout: false, revisionNumber: 0, sandboxRenderUrl: null }),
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
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({}),
    });
  });

  return () => profileMutationCount;
}

async function readProfileCanvasSignature(page: Page) {
  return page.evaluate(() => {
    const canvas = document.querySelector('[data-testid="personal-profile-canvas"]');
    const panel = canvas?.querySelector(".retro-panel");
    const header = canvas?.querySelector(".retro-panel-header:not(.retro-panel-header-warm)");
    const warmHeader = canvas?.querySelector(".retro-panel-header-warm");
    const th = canvas?.querySelector(".retro-interests-table th");
    const td = canvas?.querySelector(".retro-interests-table td");
    const link = canvas?.querySelector(".retro-panel-body a:not(.retro-btn)");
    const btn = canvas?.querySelector(".retro-btn:not(.retro-btn-primary):not(.retro-btn-danger)");
    const online = canvas?.querySelector(".retro-online-pill");
    const badge = canvas?.querySelector(".retro-badge");
    const hostHeader = document.querySelector("header.retro-header");

    const cs = (el: Element | null | undefined) => (el ? getComputedStyle(el) : null);
    return {
      canvasBg: cs(canvas)?.backgroundColor,
      canvasColor: cs(canvas)?.color,
      canvasFont: cs(canvas)?.fontFamily,
      panelBg: cs(panel)?.backgroundColor,
      panelBorder: cs(panel)?.borderTopColor,
      panelRadius: cs(panel)?.borderRadius,
      headerBgImg: cs(header)?.backgroundImage,
      headerColor: cs(header)?.color,
      warmHeaderBgImg: cs(warmHeader)?.backgroundImage,
      thBg: cs(th)?.backgroundColor,
      thColor: cs(th)?.color,
      tdBg: cs(td)?.backgroundColor,
      linkColor: cs(link)?.color,
      btnBg: cs(btn)?.backgroundColor,
      btnColor: cs(btn)?.color,
      onlineBg: cs(online)?.backgroundColor,
      onlineColor: cs(online)?.color,
      badgeBg: cs(badge)?.backgroundColor,
      badgeColor: cs(badge)?.color,
      hostHeaderBg: cs(hostHeader)?.backgroundImage || cs(hostHeader)?.backgroundColor,
    };
  });
}

test.describe("Phase 9.5 — Mandatory Personal Profile Theme Isolation", () => {
  test("uncustomized personal profile renders identically across ALL 12 global themes and ALL 49 environments", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const getMutationCount = await installProfileRoutes(page);

    await page.goto(`${BASE_URL}/u/alex_2004`, { waitUntil: "domcontentloaded" });
    await page.locator('[data-testid="personal-profile-canvas"]').waitFor({ state: "visible" });

    // Baseline under canonical Classic
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-theme", "classic");
      document.documentElement.setAttribute("data-env", "portal-daylight");
      document.documentElement.setAttribute("data-contrast", "standard");
    });
    const classicSig = await readProfileCanvasSignature(page);
    expect(classicSig.canvasBg).toBe("rgb(229, 233, 239)");
    expect(classicSig.panelBg).toBe("rgb(255, 255, 255)");
    expect(classicSig.panelRadius).toBe("0px");
    expect(classicSig.linkColor).toBe("rgb(0, 51, 153)");

    const seenHostHeaderBgs = new Set<string>();
    const driftViolations: string[] = [];

    for (const env of OFFICIAL_ENVIRONMENTS) {
      await page.evaluate(
        ({ themeKey, envKey }) => {
          document.documentElement.setAttribute("data-theme", themeKey);
          document.documentElement.setAttribute("data-env", envKey);
        },
        { themeKey: env.themeKey, envKey: env.key },
      );

      const sig = await readProfileCanvasSignature(page);
      if (sig.hostHeaderBg) seenHostHeaderBgs.add(sig.hostHeaderBg);

      const keysToMatch: Array<keyof typeof classicSig> = [
        "canvasBg",
        "canvasColor",
        "canvasFont",
        "panelBg",
        "panelBorder",
        "panelRadius",
        "headerBgImg",
        "headerColor",
        "warmHeaderBgImg",
        "thBg",
        "thColor",
        "tdBg",
        "linkColor",
        "btnBg",
        "btnColor",
        "onlineBg",
        "onlineColor",
        "badgeBg",
        "badgeColor",
      ];

      for (const k of keysToMatch) {
        if (sig[k] !== classicSig[k]) {
          driftViolations.push(
            `${env.themeKey}/${env.key} drifted on ${k}: expected "${classicSig[k]}", got "${sig[k]}"`,
          );
        }
      }
    }

    expect(driftViolations).toEqual([]);
    // Confirm the surrounding trusted host navigation genuinely changed across global themes
    expect(seenHostHeaderBgs.size).toBeGreaterThanOrEqual(6);
    expect(OFFICIAL_THEMES).toHaveLength(12);
    expect(OFFICIAL_ENVIRONMENTS).toHaveLength(49);
    // Changing visitor theme must never mutate the profile
    expect(getMutationCount()).toBe(0);
  });

  test("preserves sandboxed custom profile toggle, auto fallback, protected safety controls, enhanced contrast & mobile layout", async ({
    page,
  }) => {
    await installProfileRoutes(page, { withCustomLayout: true });

    await page.goto(`${BASE_URL}/u/alex_2004`, { waitUntil: "domcontentloaded" });
    await page.locator('[data-testid="personal-profile-canvas"]').waitFor({ state: "visible" });

    // Switch visitor global theme to Metro Pulse while viewing customized profile
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-theme", "metro-pulse");
      document.documentElement.setAttribute("data-env", "nocturne-flourish-damask");
    });

    const iframe = page.locator('[data-testid="public-custom-layout-iframe"]');
    await expect(iframe).toBeVisible();
    await expect(iframe).toHaveAttribute("sandbox", "");

    // Protected host safety controls remain visible outside sandbox iframe
    await expect(page.getByRole("button", { name: /Block User/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Report User/i })).toBeVisible();

    // Toggle to Standard Profile (Canonical Classic) and verify isolation holds
    await page.locator('[data-testid="toggle-standard-profile"]').click();
    await expect(iframe).toBeHidden();
    await expect(page.locator('[data-testid="personal-profile-canvas"]')).toHaveAttribute(
      "data-profile-theme-owner",
      "canonical-classic",
    );

    const stdSig = await readProfileCanvasSignature(page);
    expect(stdSig.panelBg).toBe("rgb(255, 255, 255)");
    expect(stdSig.canvasBg).toBe("rgb(229, 233, 239)");

    // Explicit enhanced-contrast accessibility override still works inside isolated canvas
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-contrast", "enhanced");
    });
    const highContrastCanvasBg = await page
      .locator('[data-testid="personal-profile-canvas"]')
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(highContrastCanvasBg).toBe("rgb(255, 255, 255)");

    // Mobile 390px overflow check
    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
    );
    expect(overflow).toBe(false);
  });

  test("automatic fallback renders canonical Classic Standard Profile when custom layout fetch fails", async ({
    page,
  }) => {
    await installProfileRoutes(page, { failLayoutFetch: true });

    await page.goto(`${BASE_URL}/u/alex_2004`, { waitUntil: "domcontentloaded" });
    await page.locator('[data-testid="layout-auto-fallback"]').waitFor({ state: "visible" });

    await page.evaluate(() => {
      document.documentElement.setAttribute("data-theme", "terminal-86");
      document.documentElement.setAttribute("data-env", "phosphor-5151");
    });

    const sig = await readProfileCanvasSignature(page);
    expect(sig.canvasBg).toBe("rgb(229, 233, 239)");
    expect(sig.panelBg).toBe("rgb(255, 255, 255)");
    expect(sig.linkColor).toBe("rgb(0, 51, 153)");
  });
});
