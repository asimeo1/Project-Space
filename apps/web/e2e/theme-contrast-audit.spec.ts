import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { OFFICIAL_ENVIRONMENTS, OFFICIAL_THEMES } from "@retro-social/themes";

interface ContrastViolation {
  theme: string;
  env: string;
  route: string;
  selector: string;
  textSample: string;
  fg: string;
  bg: string;
  ratio: number;
  required: number;
}

/**
 * Permanent WCAG 2.2 AA Theme Readability & Contrast Regression Suite (Phase 9.5 V7).
 *
 * Audits actual computed foreground colors against effective composited background colors
 * across themes, environments, interactive controls, tables, notices, and departments.
 * Never suppresses violations or weakens WCAG 2.2 AA thresholds (4.5:1 normal, 3.0:1 large).
 */
test.describe("Phase 9.5 V7 Permanent WCAG 2.2 AA Contrast Regression Audit", () => {
  test("verifies WCAG 2.2 AA contrast across all 12 themes, dark/light secondary environments, and core departments", async ({
    page,
  }) => {
    test.setTimeout(180_000);

    const runAll49 = process.env.FULL_49_ENV_AUDIT === "1";
    const envPairs: Array<{ theme: string; env: string }> = runAll49
      ? OFFICIAL_ENVIRONMENTS.map((e) => ({ theme: e.themeKey, env: e.key }))
      : [
          ...OFFICIAL_THEMES.map((t) => ({ theme: t.key, env: t.defaultEnvironmentKey })),
          { theme: "terminal-86", env: "amber-vt220" },
          { theme: "terminal-86", env: "commander-86" },
          { theme: "tokyo-pocket", env: "yamanote-night" },
          { theme: "jelly-hardware", env: "atomic-purple" },
          { theme: "metro-pulse", env: "pulse-oscilloscope" },
          { theme: "aero-paradise", env: "coral-reef-aquarium" },
        ];

    const violations: ContrastViolation[] = [];
    const checkedSummary: Array<{
      theme: string;
      env: string;
      route: string;
      elementsChecked: number;
      minRatio: number;
    }> = [];

    await page.setViewportSize({ width: 1280, height: 800 });

    const auditCurrentPage = async (theme: string, env: string, route: string) => {
      const res = await page.evaluate(
        ({ themeKey, envKey, routePath }) => {
          const parseRgba = (str: string): [number, number, number, number] | null => {
            const m = str.match(
              /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/,
            );
            if (!m) return null;
            return [
              Number(m[1]),
              Number(m[2]),
              Number(m[3]),
              m[4] !== undefined ? Number(m[4]) : 1,
            ];
          };

          const blend = (
            fg: [number, number, number, number],
            bg: [number, number, number],
          ): [number, number, number] => {
            const a = fg[3];
            return [
              Math.round(fg[0] * a + bg[0] * (1 - a)),
              Math.round(fg[1] * a + bg[1] * (1 - a)),
              Math.round(fg[2] * a + bg[2] * (1 - a)),
            ];
          };

          const relLum = ([r, g, b]: [number, number, number]): number => {
            const ch = (v: number) => {
              const s = v / 255;
              return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
            };
            return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
          };

          const contrast = (c1: [number, number, number], c2: [number, number, number]): number => {
            const l1 = relLum(c1);
            const l2 = relLum(c2);
            return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
          };

          const extractGradientStops = (
            bgImage: string,
          ): Array<[number, number, number, number]> => {
            if (!bgImage || bgImage === "none" || !bgImage.includes("gradient(")) return [];
            const matches = bgImage.match(/rgba?\([^)]+\)/g) ?? [];
            const stops: Array<[number, number, number, number]> = [];
            for (const m of matches) {
              const p = parseRgba(m);
              if (p && p[3] > 0.05) stops.push(p);
            }
            return stops;
          };

          const effectiveBg = (
            el: Element,
            fgRgba: [number, number, number, number],
          ): [number, number, number] => {
            const layers: Array<[number, number, number, number]> = [];
            let cur: Element | null = el;
            while (cur) {
              const cs = getComputedStyle(cur);
              const gradStops = extractGradientStops(cs.backgroundImage);
              if (gradStops.length > 0) {
                // Evaluate against the worst-case gradient stop for strict WCAG 2.2 AA compliance
                let worst = gradStops[0]!;
                let worstRatio = 22;
                for (const st of gradStops) {
                  const stRgb: [number, number, number] = [st[0], st[1], st[2]];
                  const r = contrast(blend(fgRgba, stRgb), stRgb);
                  if (r < worstRatio) {
                    worstRatio = r;
                    worst = st;
                  }
                }
                layers.push(worst);
                if (worst[3] >= 0.99) break;
              }
              const bg = parseRgba(cs.backgroundColor);
              if (bg && bg[3] > 0.01) {
                layers.push(bg);
                if (bg[3] >= 0.99) break;
              }
              cur = cur.parentElement;
            }
            const bodyBg = parseRgba(getComputedStyle(document.body).backgroundColor);
            let base: [number, number, number] =
              bodyBg && bodyBg[3] > 0.5 ? [bodyBg[0], bodyBg[1], bodyBg[2]] : [255, 255, 255];
            for (let i = layers.length - 1; i >= 0; i -= 1) {
              base = blend(layers[i]!, base);
            }
            return base;
          };

          const selectors = [
            "h1, h2, h3",
            ".retro-panel-body p",
            ".retro-help",
            ".retro-nav-link",
            ".retro-btn:not(:disabled)",
            ".retro-badge",
            ".retro-alert",
            ".retro-notice",
            ".retro-table th, .retro-table td",
            ".retro-footer",
          ];

          const foundViolations: Array<{
            theme: string;
            env: string;
            route: string;
            selector: string;
            textSample: string;
            fg: string;
            bg: string;
            ratio: number;
            required: number;
          }> = [];
          let elementsChecked = 0;
          let minRatio = 21;

          for (const sel of selectors) {
            const nodes = Array.from(document.querySelectorAll(sel)).slice(0, 8);
            for (const el of nodes) {
              const rect = el.getBoundingClientRect();
              if (rect.width < 4 || rect.height < 4) continue;
              const text = (el.textContent ?? "").trim().replace(/\s+/g, " ");
              if (!text) continue;
              const cs = getComputedStyle(el);
              if (cs.visibility === "hidden" || Number(cs.opacity) < 0.2) continue;
              const fg = parseRgba(cs.color);
              if (!fg) continue;
              const bgRgb = effectiveBg(el, fg);
              const fgRgb = blend(fg, bgRgb);
              const ratio = contrast(fgRgb, bgRgb);
              const fontSize = parseFloat(cs.fontSize) || 12;
              const isBold = Number(cs.fontWeight) >= 700;
              const isLarge = fontSize >= 24 || (fontSize >= 18.66 && isBold);
              const required = isLarge ? 3.0 : 4.5;
              elementsChecked += 1;
              if (ratio < minRatio) minRatio = ratio;
              if (ratio < required) {
                foundViolations.push({
                  theme: themeKey,
                  env: envKey,
                  route: routePath,
                  selector: sel,
                  textSample: text.slice(0, 48),
                  fg: `rgb(${fgRgb.join(",")})`,
                  bg: `rgb(${bgRgb.join(",")})`,
                  ratio: Math.round(ratio * 100) / 100,
                  required,
                });
              }
            }
          }
          return {
            elementsChecked,
            minRatio: Math.round(minRatio * 100) / 100,
            foundViolations,
          };
        },
        { themeKey: theme, envKey: env, routePath: route },
      );

      checkedSummary.push({
        theme,
        env,
        route,
        elementsChecked: res.elementsChecked,
        minRatio: res.minRatio,
      });
      violations.push(...res.foundViolations);
    };

    const routesToCheck = runAll49 ? ["/"] : ["/", "/forum", "/achievements", "/leaderboards"];

    for (const pair of envPairs) {
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await page.evaluate(
        ({ t, e }) => {
          document.documentElement.setAttribute("data-theme", t);
          document.documentElement.setAttribute("data-env", e);
        },
        { t: pair.theme, e: pair.env },
      );

      for (const route of routesToCheck) {
        if (route !== "/") {
          await page.goto(route, { waitUntil: "domcontentloaded" });
          await page.evaluate(
            ({ t, e }) => {
              document.documentElement.setAttribute("data-theme", t);
              document.documentElement.setAttribute("data-env", e);
            },
            { t: pair.theme, e: pair.env },
          );
        }
        await auditCurrentPage(pair.theme, pair.env, route);
      }
    }

    if (process.env.CONTRAST_REPORT_PATH) {
      fs.mkdirSync(path.dirname(process.env.CONTRAST_REPORT_PATH), { recursive: true });
      fs.writeFileSync(
        process.env.CONTRAST_REPORT_PATH,
        JSON.stringify(
          {
            generatedAt: new Date().toISOString(),
            envPairsAudited: envPairs.length,
            totalChecks: checkedSummary.length,
            violationsCount: violations.length,
            violations,
            summary: checkedSummary,
          },
          null,
          2,
        ),
      );
    }

    expect(
      violations,
      `Found ${violations.length} WCAG 2.2 AA contrast violations: ${JSON.stringify(violations.slice(0, 8))}`,
    ).toEqual([]);
  });
});
