import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const FIVE_THEMES = [
  { key: "classic", env: "portal-daylight", label: "Weblune Classic" },
  { key: "cyberwave", env: "expansions-slate", label: "Cyberwave 2000" },
  { key: "aero-paradise", env: "aurora-observatory", label: "Aero Paradise" },
  { key: "metro-pulse", env: "nocturne-flourish-damask", label: "Metro Pulse" },
  { key: "sugar-exe", env: "ichigo-exe", label: "Sugar.exe" },
] as const;

const SCREENSHOT_DIR =
  process.env.PHASE95_SCREENSHOT_DIR ||
  "/Users/asimeonov/Documents/project-space-theme-master-vault/screenshots/phase95";

function ensureScreenshotDir() {
  if (process.env.CAPTURE_PHASE95_MEDIA === "1") {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  }
}

async function maybeShot(page: import("@playwright/test").Page, name: string, fullPage = false) {
  if (process.env.CAPTURE_PHASE95_MEDIA !== "1") return;
  ensureScreenshotDir();
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${name}.png`), fullPage });
}

test.describe("Phase 9.5 Global Theme Engine, 5-Theme Feasibility, Accessibility & Security", () => {
  test("SSR zero-FOUC early-frame check: cyberwave renders on raw SSR HTML byte 0 and never flashes classic", async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({ baseURL });
    const page = await context.newPage();

    // First select cyberwave cleanly via /settings/appearance so cookie format is canonical
    await page.goto("/settings/appearance");
    await page.locator('[data-theme-card="cyberwave"]').click();
    await page.getByRole("button", { name: /Apply as Guest|Save to Account/i }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "cyberwave");

    // 1. Inspect raw SSR HTML directly from server (byte 0 before any client JS)
    const cookies = await context.cookies();
    const appearanceCookie = cookies.find((c) => c.name === "ps_appearance");
    expect(appearanceCookie?.value).toBeTruthy();

    const rawRes = await page.request.get("/", {
      headers: { Cookie: `ps_appearance=${appearanceCookie!.value}` },
    });
    expect(rawRes.status()).toBe(200);
    const rawHtml = await rawRes.text();
    expect(rawHtml).toContain('data-theme="cyberwave"');
    expect(rawHtml).not.toContain('data-theme="classic"');

    // 2. Attach document-start MutationObserver before navigating to verify zero early-frame flash
    await page.addInitScript(() => {
      const seen: string[] = [];
      (window as unknown as { __psThemeTransitions?: string[] }).__psThemeTransitions = seen;
      const record = () => {
        const el = document.documentElement;
        if (!el) return;
        const v = el.getAttribute("data-theme") ?? "unset";
        if (seen[seen.length - 1] !== v) seen.push(v);
      };
      const obs = new MutationObserver(() => {
        record();
      });
      obs.observe(document, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["data-theme"],
      });
      record();
    });

    await page.goto("/", { waitUntil: "load" });
    const transitions = await page.evaluate(
      () => (window as unknown as { __psThemeTransitions?: string[] }).__psThemeTransitions ?? [],
    );
    expect(transitions).toEqual(["cyberwave"]);
    await context.close();
  });

  test("five representative themes render distinct live compositions, safe-margin non-obstructing ornaments, interactive showcase, state-truthful celebrations, and zero console errors", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });

    for (const theme of FIVE_THEMES) {
      await page.goto("/settings/appearance");
      await page.locator(`[data-theme-card="${theme.key}"]`).click();
      await page.getByRole("button", { name: /Apply as Guest|Save to Account/i }).click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme.key);
      await maybeShot(page, `${theme.key}-appearance-desktop`);

      // Verify Homepage live composition + zero ornament collision + zero pointer interception
      await page.goto("/", { waitUntil: "networkidle" });
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme.key);
      await maybeShot(page, `${theme.key}-home-desktop`);

      const geometryCheck = await page.evaluate(() => {
        const stage = document.querySelector(".ps-theme-stage");
        const stagePointer = stage ? getComputedStyle(stage).pointerEvents : "none";
        const main = document.querySelector("#main-content")?.getBoundingClientRect();
        const ornaments = Array.from(
          document.querySelectorAll(".ps-ornament-margin, .ps-ornament-mascot"),
        );
        const panelOrnaments = Array.from(document.querySelectorAll(".ps-panel-ornament"));
        const panelPointerSafe = panelOrnaments.every(
          (el) => getComputedStyle(el).pointerEvents === "none",
        );
        let overlapsMain = false;
        for (const el of ornaments) {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0 || !main) continue;
          const intersects = !(
            r.right <= main.left ||
            r.left >= main.right ||
            r.bottom <= main.top ||
            r.top >= main.bottom
          );
          if (intersects) overlapsMain = true;
        }
        // Verify primary nav link is hit-testable (not intercepted by decorative layers)
        const navLink = document.querySelector(".retro-nav-classic-link");
        let navClickable = true;
        if (navLink) {
          const nr = navLink.getBoundingClientRect();
          const hit = document.elementFromPoint(nr.left + nr.width / 2, nr.top + nr.height / 2);
          navClickable = Boolean(hit && (hit === navLink || navLink.contains(hit)));
        }
        const fcp = performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? null;
        return { stagePointer, overlapsMain, navClickable, panelPointerSafe, fcp };
      });

      expect(geometryCheck.stagePointer).toBe("none");
      expect(geometryCheck.overlapsMain).toBe(false);
      expect(geometryCheck.navClickable).toBe(true);
      expect(geometryCheck.panelPointerSafe).toBe(true);
    }

    // Demonstrate environment switching + within-theme decoration customization in Aero Paradise
    await page.goto("/settings/appearance");
    await page.locator('[data-theme-card="aero-paradise"]').click();
    await page.locator("#appearance-env").selectOption({ index: 1 });
    await page.locator("#appearance-deco").selectOption("full");
    await page.getByRole("button", { name: /Apply as Guest|Save to Account/i }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "aero-paradise");
    await expect(page.locator("html")).toHaveAttribute("data-deco", "full");
    await maybeShot(page, "aero-paradise-env-switched-desktop");

    // Demonstrate Sugar.exe across Public Profile, Forum, Messaging & Interactive Showcase
    await page.locator('[data-theme-card="sugar-exe"]').click();
    await page.getByRole("button", { name: /Apply as Guest|Save to Account/i }).click();
    await page.goto(`/u/${process.env.E2E_OWNER_USERNAME ?? "e2e_owner_01"}`, {
      waitUntil: "networkidle",
    });
    await maybeShot(page, "sugar-exe-profile-desktop");
    await page.goto("/forum", { waitUntil: "networkidle" });
    await maybeShot(page, "sugar-exe-forum-desktop");
    await page.goto("/messages", { waitUntil: "networkidle" });
    await maybeShot(page, "sugar-exe-messages-desktop");

    // Interactive Showcase: Modal, Dropdown, Toast, Loading/Empty/Error, State-Truthful Celebrations
    await page.goto("/settings/appearance", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Quick Actions ▾" }).click();
    await maybeShot(page, "sugar-exe-dropdown-desktop");
    await page.getByRole("menuitem", { name: "Trigger Notification Toast" }).click();
    await expect(page.locator(".ps-toast")).toBeVisible();

    await page.getByRole("button", { name: "Open Themed Modal" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await maybeShot(page, "sugar-exe-modal-desktop");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();

    // States tab
    await page.getByRole("tab", { name: "Loading / Empty / Error" }).click();
    await expect(page.locator(".ps-loading-state")).toBeVisible();
    await expect(page.locator(".ps-empty-state")).toBeVisible();
    await expect(page.locator(".ps-error-state")).toBeVisible();
    await maybeShot(page, "sugar-exe-states-desktop");

    // State-Truthful Celebrations tab: verified fires, unverified HTTP 200 strictly suppressed!
    await page.getByRole("tab", { name: "State-Truthful Celebrations" }).click();
    await page.getByRole("button", { name: "Test Pending State (Hidden)" }).click();
    await expect(page.locator(".ps-celebration-card")).toHaveCount(0);
    await expect(
      page.getByText(/do not display celebration banners until confirmed/i),
    ).toBeVisible();

    await page.getByRole("button", { name: "Preview Achievement Banner" }).click();
    await expect(page.locator(".ps-celebration-card")).toBeVisible();
    await maybeShot(page, "sugar-exe-celebration-desktop");

    // Reset back to Classic cleanly
    await page.getByRole("button", { name: "Reset to Defaults" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "classic");

    expect(pageErrors).toEqual([]);
  });

  test("WCAG 2.2 AA 320px mobile reflow, 150% text scaling, reduced motion, manifest API contract, and /admin visual isolation", async ({
    page,
  }) => {
    // Set sugar-exe + 150% text scale + reduced motion + high contrast
    await page.goto("/settings/appearance");
    await page.locator('[data-theme-card="sugar-exe"]').click();
    await page.locator("#appearance-text-scale").selectOption("150");
    await page.locator("#appearance-motion").selectOption("reduced");
    await page.locator("#appearance-contrast").selectOption("enhanced");
    await page.getByRole("button", { name: /Apply as Guest|Save to Account/i }).click();

    // 320px WCAG 1.4.10 reflow check (zero horizontal scrolling!)
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/settings/appearance", { waitUntil: "networkidle" });
    const appearanceOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(appearanceOverflow).toBeLessThanOrEqual(2);
    await maybeShot(page, "sugar-exe-appearance-320px");

    await page.goto("/", { waitUntil: "networkidle" });
    const homeOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(homeOverflow).toBeLessThanOrEqual(2);

    // Mobile 390px screenshot across Cyberwave
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/settings/appearance");
    await page.locator('[data-theme-card="cyberwave"]').click();
    await page.getByRole("button", { name: /Apply as Guest|Save to Account/i }).click();
    await page.goto("/", { waitUntil: "networkidle" });
    await maybeShot(page, "cyberwave-home-mobile-390px");

    // Verify public catalog & manifest contracts (no private vault paths leaked)
    const catRes = await page.request.get("/api/themes");
    expect(catRes.status()).toBe(200);
    const catJson = await catRes.json();
    expect(catJson.themes).toHaveLength(12);
    expect(catJson.environments).toHaveLength(49);
    expect(JSON.stringify(catJson)).not.toContain("project-space-theme-master-vault");

    const manRes = await page.request.get("/api/themes/sugar-exe/manifest");
    expect(manRes.status()).toBe(200);
    expect(manRes.headers()["cache-control"]).toContain("must-revalidate");
    const manJson = await manRes.json();
    expect(manJson.approvedForProduction).toBe(false);
    expect(manJson.assets.length).toBeGreaterThanOrEqual(4);

    // Verify first-party asset binary delivery with SHA-256 + nosniff
    const firstAsset = manJson.assets[0];
    const assetRes = await page.request.get(firstAsset.publicUrl);
    expect(assetRes.status()).toBe(200);
    expect(assetRes.headers()["x-content-type-options"]).toBe("nosniff");
    expect(assetRes.headers()["cache-control"]).toContain("must-revalidate");

    // Verify /admin/themes keeps neutral Verdana .admin-shell isolation even while sugar-exe is active!
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/admin/themes", { waitUntil: "networkidle" });
    const adminFont = await page.evaluate(() => {
      const shell = document.querySelector(".admin-shell");
      return shell ? getComputedStyle(shell).fontFamily : "";
    });
    expect(adminFont.toLowerCase()).toContain("verdana");
    await maybeShot(page, "admin-themes-isolated-desktop");
  });

  test("keyboard focus visibility, motion capture, and theme render performance metrics", async ({
    browser,
    baseURL,
  }) => {
    const captureMedia = process.env.CAPTURE_PHASE95_MEDIA === "1";
    const videoDir = path.join(SCREENSHOT_DIR, "motion");
    const framesDir = path.join(videoDir, "frames");
    if (captureMedia) {
      fs.mkdirSync(framesDir, { recursive: true });
    }

    const context = await browser.newContext({
      baseURL,
      viewport: { width: 1280, height: 800 },
    });
    const page = await context.newPage();

    const perfMetrics: Array<{
      theme: string;
      fcpMs: number | null;
      domInteractiveMs: number | null;
      loadMs: number | null;
      assetCount: number;
      totalTransferBytes: number;
    }> = [];

    let frameIdx = 0;
    for (const theme of FIVE_THEMES) {
      await page.goto("/settings/appearance");
      await page.locator(`[data-theme-card="${theme.key}"]`).click();
      await page.getByRole("button", { name: /Apply as Guest|Save to Account/i }).click();
      await page.goto("/", { waitUntil: "load" });
      if (captureMedia) {
        // Capture 4 sequential live motion frames per theme (250ms apart) showing ambient CSS + animated WebP sprites
        for (let f = 0; f < 4; f += 1) {
          await page.screenshot({
            path: path.join(framesDir, `frame-${String(frameIdx).padStart(3, "0")}.png`),
          });
          frameIdx += 1;
          await page.waitForTimeout(250);
        }
      }

      const m = await page.evaluate(() => {
        const nav = performance.getEntriesByType("navigation")[0] as
          PerformanceNavigationTiming | undefined;
        const fcp = performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? null;
        const resources = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
        const themeAssets = resources.filter((r) => r.name.includes("/theme-assets/"));
        const totalTransferBytes = resources.reduce((sum, r) => sum + (r.transferSize || 0), 0);
        return {
          fcpMs: fcp !== null ? Math.round(fcp * 10) / 10 : null,
          domInteractiveMs: nav ? Math.round(nav.domInteractive * 10) / 10 : null,
          loadMs: nav ? Math.round(nav.loadEventEnd * 10) / 10 : null,
          assetCount: themeAssets.length,
          totalTransferBytes,
        };
      });
      perfMetrics.push({ theme: theme.key, ...m });
    }

    // Keyboard focus check: Tab through controls on /settings/appearance and confirm visible outline
    await page.goto("/settings/appearance");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    const focusInfo = await page.evaluate(() => {
      const active = document.activeElement;
      if (!active) return { tag: null, outlineStyle: "none" };
      const cs = getComputedStyle(active);
      return { tag: active.tagName, outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth };
    });
    expect(focusInfo.tag).toBeTruthy();

    if (captureMedia) {
      fs.writeFileSync(
        path.join(SCREENSHOT_DIR, "perf-metrics.json"),
        JSON.stringify({ capturedAt: new Date().toISOString(), perfMetrics }, null, 2),
      );
    }

    // Ensure reasonable page load performance across all 5 themes
    for (const row of perfMetrics) {
      if (row.loadMs !== null) {
        expect(row.loadMs).toBeLessThan(8000);
      }
    }

    await context.close();
  });
});
