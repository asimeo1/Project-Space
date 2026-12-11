import { expect, test, type Page } from "@playwright/test";
import {
  APPEARANCE_COOKIE_NAME,
  getDefaultAppearancePreferences,
  OFFICIAL_ENVIRONMENTS,
  OFFICIAL_THEMES,
  serializeAppearanceCookie,
  type ThemeKey,
} from "@retro-social/themes";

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

async function setVisitorThemeCookie(
  page: Page,
  themeKey: ThemeKey,
  environmentKey: string,
  extra: { highContrastMode?: "standard" | "enhanced" } = {},
) {
  const prefs = {
    ...getDefaultAppearancePreferences(themeKey),
    environmentKey,
    ...(extra.highContrastMode ? { highContrastMode: extra.highContrastMode } : {}),
  };
  const cookieVal = serializeAppearanceCookie(prefs);
  const parsedUrl = new URL(BASE_URL);
  await page.context().addCookies([
    {
      name: APPEARANCE_COOKIE_NAME,
      value: cookieVal,
      domain: parsedUrl.hostname,
      path: "/",
    },
  ]);
  return cookieVal;
}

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
    if (url.includes("/api/themes")) {
      return route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({ error: "not_mocked" }),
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

async function readFullPageSignature(page: Page) {
  return page.evaluate(() => {
    const html = document.documentElement;
    const topbar = document.querySelector(".retro-topbar-account");
    const header = document.querySelector("header.retro-header");
    const nav = document.querySelector("nav.retro-nav-classic");
    const fullArea = document.querySelector('[data-testid="profile-fullwidth-area"]');
    const canvas = document.querySelector('[data-testid="personal-profile-canvas"]');
    const panel = canvas?.querySelector(".retro-panel");
    const panelHeader = canvas?.querySelector(".retro-panel-header:not(.retro-panel-header-warm)");
    const footer = document.querySelector("footer.retro-footer");
    const stage = document.querySelector(".ps-theme-stage");
    const cs = (el: Element | null | undefined) => (el ? getComputedStyle(el) : null);

    return {
      dataTheme: html.getAttribute("data-theme"),
      dataEnv: html.getAttribute("data-env"),
      dataProfileRoute: html.getAttribute("data-profile-route"),
      dataDeco: html.getAttribute("data-deco"),
      dataAmbientMotion: html.getAttribute("data-ambient-motion"),
      hasVisitorStage: Boolean(stage),
      bodyBg: cs(document.body)?.backgroundColor,
      topbarBg: cs(topbar)?.backgroundColor,
      headerBg: cs(header)?.backgroundImage || cs(header)?.backgroundColor,
      navBg: cs(nav)?.backgroundImage || cs(nav)?.backgroundColor,
      fullAreaBg: cs(fullArea)?.backgroundColor,
      fullAreaBgImg: cs(fullArea)?.backgroundImage,
      panelBg: cs(panel)?.backgroundColor,
      panelRadius: cs(panel)?.borderRadius,
      panelHeaderBg: cs(panelHeader)?.backgroundImage || cs(panelHeader)?.backgroundColor,
      footerBg: cs(footer)?.backgroundColor,
    };
  });
}

test.describe("Phase 9.5 — Full-Page Personal Profile Appearance Isolation", () => {
  test("suspends visitor global theme across ALL 12 themes & ALL 49 environments on /u/[username], never overwrites cookie, and restores immediately on leaving", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const getMutationCount = await installProfileRoutes(page);

    // Baseline under canonical Classic
    await setVisitorThemeCookie(page, "classic", "portal-daylight");
    await page.goto(`${BASE_URL}/u/alex_2004`, { waitUntil: "domcontentloaded" });
    await page.locator('[data-testid="personal-profile-canvas"]').waitFor({ state: "visible" });
    const classicSig = await readFullPageSignature(page);

    expect(classicSig.dataTheme).toBe("classic");
    expect(classicSig.dataEnv).toBe("portal-daylight");
    expect(classicSig.dataProfileRoute).toBe("true");
    expect(classicSig.dataDeco).toBe("off");
    expect(classicSig.dataAmbientMotion).toBe("off");
    expect(classicSig.hasVisitorStage).toBe(false);
    expect(classicSig.fullAreaBg).toBe("rgb(229, 233, 239)");
    expect(classicSig.panelRadius).toBe("0px");

    // Verify EVERY SINGLE ONE of the 12 global themes and 49 environments
    const driftViolations: string[] = [];
    for (const env of OFFICIAL_ENVIRONMENTS) {
      const savedCookie = await setVisitorThemeCookie(page, env.themeKey, env.key);
      await page.goto(`${BASE_URL}/u/alex_2004`, { waitUntil: "domcontentloaded" });
      await page.locator('[data-testid="personal-profile-canvas"]').waitFor({ state: "visible" });

      const sig = await readFullPageSignature(page);
      for (const key of Object.keys(classicSig) as Array<keyof typeof classicSig>) {
        if (sig[key] !== classicSig[key]) {
          driftViolations.push(
            `${env.themeKey}/${env.key} drifted on ${key}: expected "${String(classicSig[key])}", got "${String(sig[key])}"`,
          );
        }
      }

      // Visitor saved appearance cookie must NEVER be overwritten
      const cookies = await page.context().cookies(BASE_URL);
      const currentCookie = cookies.find((c) => c.name === APPEARANCE_COOKIE_NAME)?.value;
      if (currentCookie !== savedCookie) {
        driftViolations.push(`${env.themeKey}/${env.key} mutated visitor ps_appearance cookie`);
      }
    }

    expect(driftViolations).toEqual([]);
    expect(OFFICIAL_THEMES).toHaveLength(12);
    expect(OFFICIAL_ENVIRONMENTS).toHaveLength(49);
    expect(getMutationCount()).toBe(0);

    // Navigate away from /u/alex_2004 back to / and verify visitor's selected theme is IMMEDIATELY restored!
    await setVisitorThemeCookie(page, "metro-pulse", "nocturne-flourish-damask");
    await page.goto(`${BASE_URL}/u/alex_2004`, { waitUntil: "domcontentloaded" });
    await page.locator('[data-testid="personal-profile-canvas"]').waitFor({ state: "visible" });
    expect(await page.evaluate(() => document.documentElement.getAttribute("data-theme"))).toBe(
      "classic",
    );

    await page.getByRole("link", { name: /^Home$/i }).click();
    await page.waitForURL(`${BASE_URL}/`);
    await page.waitForFunction(
      () => document.documentElement.getAttribute("data-theme") === "metro-pulse",
    );
    const restoredAttrs = await page.evaluate(() => ({
      theme: document.documentElement.getAttribute("data-theme"),
      env: document.documentElement.getAttribute("data-env"),
      profileRoute: document.documentElement.getAttribute("data-profile-route"),
    }));
    expect(restoredAttrs).toEqual({
      theme: "metro-pulse",
      env: "nocturne-flourish-damask",
      profileRoute: null,
    });
  });

  test("customized profile applies owner styling to actual profile modules identically across Classic, Metro Pulse, Sugar.exe & Terminal 86, protects ContactPanel, toggles to Standard Profile, and preserves accessibility overrides", async ({
    page,
  }) => {
    await installProfileRoutes(page, { withCustomLayout: true });

    const readOwnerModuleSig = async () =>
      page.evaluate(() => {
        const cs = (sel: string) => {
          const el = document.querySelector(sel);
          return el ? getComputedStyle(el) : null;
        };
        return {
          dataTheme: document.documentElement.getAttribute("data-theme"),
          ownerAttr: document
            .querySelector('[data-testid="personal-profile-canvas"]')
            ?.getAttribute("data-profile-theme-owner"),
          fullAreaBg: cs('[data-testid="profile-fullwidth-area"]')?.backgroundColor,
          fullAreaBgImg: cs('[data-testid="profile-fullwidth-area"]')?.backgroundImage,
          blurbsBg: cs('[data-profile-module="blurbs"]')?.backgroundColor,
          blurbsHeaderBg: cs('[data-profile-module="blurbs"] > .retro-panel-header')
            ?.backgroundColor,
          interestsHeaderBg: cs('[data-profile-module="interests"] > .retro-panel-header')
            ?.backgroundColor,
          friendsHeaderBg: cs('[data-profile-module="friends"] > .retro-panel-header')
            ?.backgroundColor,
          canvasFont: cs('[data-testid="personal-profile-canvas"]')?.fontFamily,
          contactPanelBg: cs('[data-protected-host-panel="true"]')?.backgroundColor,
          hasHeaderDeco: Boolean(
            document.querySelector('[data-testid="owner-header-decorations"]'),
          ),
          hasDividerDeco: Boolean(document.querySelector('[data-testid="owner-section-divider"]')),
          hasSignoffDeco: Boolean(document.querySelector('[data-testid="owner-footer-signoff"]')),
        };
      });

    const fourVisitorThemes: Array<{ theme: ThemeKey; env: string }> = [
      { theme: "classic", env: "portal-daylight" },
      { theme: "metro-pulse", env: "nocturne-flourish-damask" },
      { theme: "sugar-exe", env: "strawberry-cream" },
      { theme: "terminal-86", env: "phosphor-5151" },
    ];

    let baselineOwnerSig: Awaited<ReturnType<typeof readOwnerModuleSig>> | null = null;
    for (const v of fourVisitorThemes) {
      await setVisitorThemeCookie(page, v.theme, v.env);
      await page.goto(`${BASE_URL}/u/alex_2004`, { waitUntil: "domcontentloaded" });
      await page.locator('[data-testid="personal-profile-canvas"]').waitFor({ state: "visible" });
      const sig = await readOwnerModuleSig();
      if (!baselineOwnerSig) {
        baselineOwnerSig = sig;
      } else {
        expect(sig).toEqual(baselineOwnerSig);
      }
    }

    expect(baselineOwnerSig).not.toBeNull();
    expect(baselineOwnerSig!.dataTheme).toBe("classic");
    expect(baselineOwnerSig!.ownerAttr).toBe("owner-custom");
    // Full-width owner background
    expect(baselineOwnerSig!.fullAreaBg).toBe("rgb(36, 19, 56)");
    expect(baselineOwnerSig!.fullAreaBgImg).toContain("linear-gradient");
    // Distinct per-component section headers & surfaces applied to actual profile modules
    expect(baselineOwnerSig!.blurbsBg).toBe("rgb(255, 247, 253)");
    expect(baselineOwnerSig!.blurbsHeaderBg).toBe("rgb(134, 25, 143)");
    expect(baselineOwnerSig!.interestsHeaderBg).toBe("rgb(15, 118, 110)");
    expect(baselineOwnerSig!.friendsHeaderBg).toBe("rgb(154, 52, 18)");
    expect(baselineOwnerSig!.canvasFont?.toLowerCase()).toContain("trebuchet");
    // Decorative artwork rendered
    expect(baselineOwnerSig!.hasHeaderDeco).toBe(true);
    expect(baselineOwnerSig!.hasDividerDeco).toBe(true);
    expect(baselineOwnerSig!.hasSignoffDeco).toBe(true);
    // Protected ContactPanel stays canonical Classic white surface
    expect(baselineOwnerSig!.contactPanelBg).toBe("rgb(255, 255, 255)");

    const iframe = page.locator('[data-testid="public-custom-layout-iframe"]');
    await expect(iframe).toBeVisible();
    await expect(iframe).toHaveAttribute("sandbox", "");

    // Protected host safety controls remain outside user-controlled sandbox
    await expect(page.getByRole("button", { name: /Block User/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Report User/i })).toBeVisible();

    // Toggle to Standard Profile — full-width background AND all profile modules revert immediately to canonical Classic
    await page.locator('[data-testid="toggle-standard-profile"]').click();
    await expect(iframe).toBeHidden();
    const stdSig = await readFullPageSignature(page);
    expect(stdSig.fullAreaBg).toBe("rgb(229, 233, 239)");
    expect(await page.locator('[data-testid="owner-header-decorations"]').count()).toBe(0);

    // Explicit visitor enhanced-contrast accessibility override is preserved on /u/[username]
    await setVisitorThemeCookie(page, "midnight-scene", "crimson-velvet", {
      highContrastMode: "enhanced",
    });
    await page.goto(`${BASE_URL}/u/alex_2004`, { waitUntil: "domcontentloaded" });
    await page.locator('[data-testid="personal-profile-canvas"]').waitFor({ state: "visible" });
    const contrastAttrs = await page.evaluate(() => ({
      theme: document.documentElement.getAttribute("data-theme"),
      contrast: document.documentElement.getAttribute("data-contrast"),
    }));
    expect(contrastAttrs).toEqual({ theme: "classic", contrast: "enhanced" });

    // Mobile 390px overflow check
    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
    );
    expect(overflow).toBe(false);
  });

  test("automatic fallback renders full-page canonical Classic Standard Profile when custom layout fetch fails", async ({
    page,
  }) => {
    await installProfileRoutes(page, { failLayoutFetch: true });
    await setVisitorThemeCookie(page, "midnight-scene", "crimson-velvet");

    await page.goto(`${BASE_URL}/u/alex_2004`, { waitUntil: "domcontentloaded" });
    await page.locator('[data-testid="layout-auto-fallback"]').waitFor({ state: "visible" });

    const sig = await readFullPageSignature(page);
    expect(sig.dataTheme).toBe("classic");
    expect(sig.dataProfileRoute).toBe("true");
    expect(sig.fullAreaBg).toBe("rgb(229, 233, 239)");
    expect(sig.panelBg).toBe("rgb(255, 255, 255)");
  });
});
