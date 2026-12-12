import { expect, type Page } from "@playwright/test";

/**
 * Matches obsolete developer-facing phase labels (e.g. "Phase 10", "Phase 1G", "Phase 9.5")
 * that must never appear in public platform chrome. Intentionally does **not** scan the full
 * document body — legitimate member display names / usernames may contain the same tokens.
 */
export const OBSOLETE_DEV_PHASE_LABEL_RE = /\bPhase\s+(?:\d+(?:\.\d+)?|[A-G])\b/i;

const PLATFORM_CHROME_SELECTOR = [
  "h1",
  "h2",
  "h3",
  "nav",
  "#classic-primary-nav-list",
  ".retro-panel-header",
  "footer.retro-footer",
  "[data-section] > .retro-panel-header",
  "[data-section] > h2",
  "[data-section] > h3",
].join(", ");

/** Member / UGC surfaces that may legally contain "Phase N" in display names or usernames. */
const UGC_ROOT_SELECTOR = [
  '[data-testid="supporter-leaderboard-table"]',
  "[data-supporter-rank]",
  'a[href^="/u/"]',
  "[data-member-display-name]",
  ".retro-member-card",
].join(", ");

/**
 * Returns chrome-only text nodes that contain obsolete developer phase labels.
 * UGC roots (leaderboard rows, supporter cards, profile links) are excluded.
 */
export async function findObsoleteDevPhaseLabelsInPlatformChrome(page: Page): Promise<string[]> {
  return page.evaluate(
    ({ chromeSelector, ugcRootSelector, patternSource }) => {
      const re = new RegExp(patternSource, "i");
      const ugcRoots = Array.from(document.querySelectorAll(ugcRootSelector));
      const isInsideUgc = (el: Element) =>
        ugcRoots.some((root) => root === el || root.contains(el));

      const offenders: string[] = [];
      for (const el of Array.from(document.querySelectorAll(chromeSelector))) {
        if (isInsideUgc(el)) continue;
        const clone = el.cloneNode(true) as HTMLElement;
        for (const ugc of Array.from(clone.querySelectorAll(ugcRootSelector))) {
          ugc.remove();
        }
        const chromeOnly = (clone.textContent ?? "").replace(/\s+/g, " ").trim();
        if (re.test(chromeOnly)) {
          offenders.push(`${el.tagName.toLowerCase()}: ${chromeOnly.slice(0, 160)}`);
        }
      }
      return offenders;
    },
    {
      chromeSelector: PLATFORM_CHROME_SELECTOR,
      ugcRootSelector: UGC_ROOT_SELECTOR,
      patternSource: OBSOLETE_DEV_PHASE_LABEL_RE.source,
    },
  );
}

export async function expectNoObsoleteDevPhaseLabelsInPlatformChrome(page: Page): Promise<void> {
  const offenders = await findObsoleteDevPhaseLabelsInPlatformChrome(page);
  expect(
    offenders,
    `Obsolete developer phase labels found in platform chrome (UGC excluded): ${offenders.join(" | ")}`,
  ).toEqual([]);
}
