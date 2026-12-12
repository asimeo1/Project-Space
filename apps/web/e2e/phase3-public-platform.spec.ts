import { expect, test, type Page } from "@playwright/test";
import {
  expectNoObsoleteDevPhaseLabelsInPlatformChrome,
  findObsoleteDevPhaseLabelsInPlatformChrome,
} from "./public-chrome-guards";

const MAILPIT_API = process.env.LOCAL_MAILPIT_API_URL ?? "http://127.0.0.1:8025";
const P3_PASS = "Phase3_Browser_E2E_Strong_Pass_2026!";

async function waitForMailpitMessage(
  recipientEmail: string,
  subjectMatch: RegExp,
  timeoutMs = 20_000,
): Promise<{ id: string; subject: string; text: string }> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const listRes = await fetch(`${MAILPIT_API}/api/v1/messages?limit=50`);
    if (listRes.ok) {
      const list = (await listRes.json()) as {
        messages?: Array<{ ID: string; Subject: string; To: Array<{ Address: string }> }>;
      };
      const match = (list.messages ?? []).find(
        (m) =>
          m.To?.some((t) => t.Address.toLowerCase() === recipientEmail.toLowerCase()) &&
          subjectMatch.test(m.Subject),
      );
      if (match) {
        const msgRes = await fetch(`${MAILPIT_API}/api/v1/message/${match.ID}`);
        if (msgRes.ok) {
          const full = (await msgRes.json()) as { Text?: string; Subject?: string };
          return { id: match.ID, subject: full.Subject ?? match.Subject, text: full.Text ?? "" };
        }
      }
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for Mailpit message for ${recipientEmail}`);
}

async function registerAndVerifyMember(
  page: Page,
  username: string,
  displayName: string,
  email: string,
) {
  await page.goto("/register");
  await page.fill("#reg-username", username);
  await page.fill("#reg-display-name", displayName);
  await page.fill("#reg-email", email);
  await page.fill("#reg-dob", "1994-05-15");
  await page.fill("#reg-password", P3_PASS);
  await page.getByLabel("Confirm Password").fill(P3_PASS);
  const checkboxes = page.locator('input[type="checkbox"]');
  const count = await checkboxes.count();
  for (let i = 0; i < count; i += 1) {
    await checkboxes.nth(i).check();
  }
  await page.getByRole("button", { name: /create account|register/i }).click();
  await expect(
    page.getByText(/check your email|verification email|account created/i).first(),
  ).toBeVisible();

  const msg = await waitForMailpitMessage(email, /verify|confirm/i);
  const match = msg.text.match(/https?:\/\/[^\s]+\/verify-email\?token=[^\s]+/);
  expect(match, `Missing verify link in ${msg.text}`).toBeTruthy();
  const verifyPath = new URL(match![0]).pathname + new URL(match![0]).search;

  await page.goto(verifyPath);
  await page.getByRole("button", { name: /confirm|verify/i }).click();
  await expect(page.locator(".retro-alert-success")).toBeVisible();
}

async function signInMember(page: Page, username: string) {
  await page.goto("/login");
  await page.fill('input[name="identifier"]', username);
  await page.fill('input[name="password"]', P3_PASS);
  await page.getByRole("button", { name: /sign in|log in/i }).click();
  await expect(page).toHaveURL(/\/account\/security/);
}

async function signOutMember(page: Page) {
  await page.goto("/");
  const signOutBtn = page.getByRole("button", { name: /sign out/i }).first();
  if (await signOutBtn.isVisible().catch(() => false)) {
    await signOutBtn.click();
    await expect(page.getByRole("link", { name: "Sign In" }).first()).toBeVisible();
  }
}

test.describe("Project Space — Phase 3 Public Platform & Standard Profiles E2E", () => {
  test.describe.configure({ mode: "serial" });

  const suffix = Math.random().toString(36).slice(2, 6);
  const aliceUser = `p3_alice_${suffix}`;
  const aliceEmail = `${aliceUser}@example.test`;
  const bobUser = `p3_bob_${suffix}`;
  const bobEmail = `${bobUser}@example.test`;

  test("1. Homepage enforces exact 6-section order, 14-item desktop nav, honest Phase 10 supporter slots, NO View More on New Members, and responsive mobile drawer", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");

    // Verify all 14 classic top navigation links exist
    const navLinks = page.locator("#classic-primary-nav-list a");
    await expect(navLinks).toHaveCount(14);

    // Verify exact vertical order of Homepage sections:
    // Top Pro Supporters -> Welcome & Auth -> New Members -> Platform Info -> Footer
    const sectionOrder = await page.evaluate(() => {
      const tops = [
        document.querySelector('[data-section="top-pro-supporters"]')?.getBoundingClientRect()
          .top ?? -1,
        document.querySelector('[data-section="welcome-and-auth"]')?.getBoundingClientRect().top ??
          -1,
        document.querySelector('[data-section="new-members"]')?.getBoundingClientRect().top ?? -1,
        document.querySelector('[data-section="platform-info"]')?.getBoundingClientRect().top ?? -1,
        document.querySelector("footer.retro-footer")?.getBoundingClientRect().top ?? -1,
      ];
      return tops;
    });
    expect(sectionOrder.every((t) => t > 0)).toBe(true);
    for (let i = 1; i < sectionOrder.length; i += 1) {
      expect(sectionOrder[i]!).toBeGreaterThan(sectionOrder[i - 1]!);
    }

    // Top Pro Supporters has 5 slots (Gold/Silver/Bronze 1..3 + 4..5) and View More -> /leaderboards/supporters
    await expect(page.locator("[data-supporter-rank]")).toHaveCount(5);
    const viewMore = page.locator(
      '[data-section="top-pro-supporters"] a[href="/leaderboards/supporters"]',
    );
    await expect(viewMore).toBeVisible();

    // New Members MUST NOT contain any "View More" link/button (`REQ-LAND-008`)
    await expect(page.locator('[data-section="new-members"]').getByText(/view more/i)).toHaveCount(
      0,
    );

    // Navigate to live Supporter Leaderboard and layouts destination.
    // Platform chrome must not show obsolete developer phase labels; member display names may.
    await viewMore.click();
    await expect(page).toHaveURL(/\/leaderboards\/supporters/);
    await expect(page.getByText(/Top Project Space Supporters Leaderboard/i).first()).toBeVisible();
    await expectNoObsoleteDevPhaseLabelsInPlatformChrome(page);
    // If the local E2E fixture is ranked, its "Phase 10" display name is legitimate UGC — not a failure.
    const fixtureInTable = page
      .locator('[data-testid="supporter-leaderboard-table"]')
      .getByText(/E2E Phase 10 Supporter/i);
    if ((await fixtureInTable.count()) > 0) {
      await expect(fixtureInTable.first()).toBeVisible();
    }

    await page.goto("/layouts");
    await expect(page.getByText(/Community Profile Layouts/i).first()).toBeVisible();
    await expectNoObsoleteDevPhaseLabelsInPlatformChrome(page);

    // Mobile viewport check (390x844): menu button toggles drawer cleanly with zero horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    const menuBtn = page.locator("button.retro-mobile-menu-btn");
    await expect(menuBtn).toBeVisible();
    await expect(menuBtn).toHaveAttribute("aria-expanded", "false");
    await menuBtn.click();
    await expect(menuBtn).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator("#classic-primary-nav-list")).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(2);
    expect(errors).toEqual([]);
  });

  test("2. Standard profile editing, plain-text HTML rejection, member discovery, friends/Top Friends, favorites, confidential report, and atomic block", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    // Register & verify Alice and Bob
    await registerAndVerifyMember(page, aliceUser, "Alice Classic", aliceEmail);
    await registerAndVerifyMember(page, bobUser, "Bob Classic", bobEmail);

    // Sign in as Alice and update profile on /profile/edit
    await signInMember(page, aliceUser);
    await page.goto("/profile/edit");
    await expect(page.locator("#edit-display-name")).toBeVisible();

    // Reject raw HTML in plain-text field visibly
    await page.fill("#edit-headline", "<script>alert(1)</script>");
    await page.getByRole("button", { name: /save & submit profile/i }).click();
    await expect(page.locator(".retro-alert-error")).toContainText(/plain text only/i);

    // Submit clean standard profile + standard sections + Discord handle
    await page.fill("#edit-headline", "Spinning records since 2005");
    await page.fill("#edit-mood", "Creative");
    await page.fill(
      "#edit-about-me",
      "Welcome to my classic retro profile! Love music and coding.",
    );
    await page.fill("#edit-sec-music", "Daft Punk, Interpol, Metric");
    await page.fill("#edit-discord", "alice_classic_05");
    await page.getByRole("button", { name: /save & submit profile/i }).click();
    await expect(page.locator(".retro-alert-success")).toContainText(/approved and published/i);

    // Ensure Alice is discoverable to signed-in members in Search
    await page.selectOption("#priv-visibility", "members_only");
    await page.selectOption("#priv-friend-req", "everyone");
    await page.getByLabel(/discoverable in member search/i).check();
    await page.getByRole("button", { name: /save privacy settings/i }).click();
    await expect(page.getByText(/privacy & discovery settings saved/i)).toBeVisible();

    // View Alice's standard profile (/u/[username])
    await page.goto(`/u/${aliceUser}`);
    await expect(page.getByText("Spinning records since 2005")).toBeVisible();
    await expect(page.getByText("Daft Punk, Interpol, Metric")).toBeVisible();
    await expect(page.locator('[data-protected-panel="contact"]')).toBeVisible();

    await signOutMember(page);

    // Sign in as Bob -> search for Alice -> visit Alice's profile -> Add Friend, Favorite, Report
    await signInMember(page, bobUser);
    await page.goto(`/search?q=${encodeURIComponent(aliceUser)}`);
    await expect(page.getByRole("link", { name: "Alice Classic" })).toBeVisible();
    await page.getByRole("link", { name: "Alice Classic" }).click();
    await expect(page).toHaveURL(new RegExp(`/u/${aliceUser}`));

    await page.getByRole("button", { name: /add to friends/i }).click();
    await expect(page.getByText(/friend request sent/i)).toBeVisible();

    await page.getByRole("button", { name: /add to favorites/i }).click();
    await expect(page.getByText(/saved to your favorites/i)).toBeVisible();

    // Verify Favorites page lists Alice
    await page.goto("/favorites");
    await expect(page.getByRole("link", { name: "Alice Classic" })).toBeVisible();

    // Submit confidential safety report from Contact Panel
    await page.goto(`/u/${aliceUser}`);
    await page.getByRole("button", { name: /report user/i }).click();
    await page.fill("#report-details", "Phase 3 E2E verification safety report entry.");
    await page.getByRole("button", { name: /submit safety report/i }).click();
    await expect(page.getByText(/RPT-/i)).toBeVisible();

    await signOutMember(page);

    // Alice accepts Bob's friend request on /friends and adds Bob to Top Friends
    await signInMember(page, aliceUser);
    await page.goto("/friends");
    await expect(page.getByRole("link", { name: "Bob Classic" }).first()).toBeVisible();
    await page.getByRole("button", { name: /^accept$/i }).click();
    await expect(page.getByText(/friend request accepted/i)).toBeVisible();

    await page.getByRole("button", { name: /add to top 8/i }).click();
    await page.getByRole("button", { name: /save top friends/i }).click();
    await expect(page.getByText(/top friends order saved/i)).toBeVisible();

    // Alice's profile now shows Bob in Top Friends
    await page.goto(`/u/${aliceUser}`);
    await expect(page.getByRole("link", { name: "Bob Classic" })).toBeVisible();

    await signOutMember(page);

    // Bob blocks Alice via Contact Panel -> Alice's profile immediately becomes unavailable!
    await signInMember(page, bobUser);
    await page.goto(`/u/${aliceUser}`);
    await page.getByRole("button", { name: /block user/i }).click();
    await page.getByRole("button", { name: /confirm block/i }).click();
    await expect(page.getByText(/profile not found|profile unavailable/i).first()).toBeVisible();
  });
});

test.describe("Phase 3 — UGC-safe obsolete phase-label chrome guard", () => {
  test("member display names containing Phase N do not false-fail; obsolete chrome placeholders still fail", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/leaderboards/supporters");
    await expect(page.getByText(/Top Project Space Supporters Leaderboard/i).first()).toBeVisible({
      timeout: 20_000,
    });

    // Inject a UGC-like member display name containing "Phase 10" into the leaderboard table
    // (or create a temporary table if the board is empty). This must NOT trip the chrome guard.
    await page.evaluate(() => {
      let table = document.querySelector(
        '[data-testid="supporter-leaderboard-table"]',
      ) as HTMLTableElement | null;
      if (!table) {
        const host = document.querySelector(".retro-panel-body") ?? document.body;
        table = document.createElement("table");
        table.setAttribute("data-testid", "supporter-leaderboard-table");
        table.innerHTML = "<tbody></tbody>";
        host.appendChild(table);
      }
      const tbody = table.querySelector("tbody") ?? table;
      const row = document.createElement("tr");
      row.setAttribute("data-e2e-ugc-phase-probe", "1");
      row.innerHTML =
        '<td>Gold #1</td><td><a href="/u/e2e_phase_probe"><strong>E2E Phase 10 Supporter Probe</strong> (@e2e_phase_probe)</a></td><td>Supporter</td><td>Hidden</td>';
      tbody.appendChild(row);
    });

    const ugcProbe = page.locator(
      '[data-testid="supporter-leaderboard-table"] [data-e2e-ugc-phase-probe="1"]',
    );
    await expect(ugcProbe).toBeVisible();
    await expect(ugcProbe.getByText(/Phase\s+10/i)).toBeVisible();
    await expectNoObsoleteDevPhaseLabelsInPlatformChrome(page);

    // Inject an obsolete developer placeholder into platform chrome (h1) — guard MUST detect it.
    await page.evaluate(() => {
      const h1 = document.querySelector("h1");
      if (!h1) throw new Error("missing h1 chrome probe target");
      h1.setAttribute("data-e2e-chrome-original", h1.textContent ?? "");
      h1.textContent = "Phase 10 Payments WIP Placeholder";
    });
    const offenders = await findObsoleteDevPhaseLabelsInPlatformChrome(page);
    expect(offenders.length).toBeGreaterThan(0);
    expect(offenders.some((o) => /Phase\s+10/i.test(o))).toBe(true);

    // Restore chrome and confirm the guard is clean again while UGC probe remains.
    await page.evaluate(() => {
      const h1 = document.querySelector("h1");
      if (h1?.hasAttribute("data-e2e-chrome-original")) {
        h1.textContent = h1.getAttribute("data-e2e-chrome-original");
        h1.removeAttribute("data-e2e-chrome-original");
      }
    });
    await expectNoObsoleteDevPhaseLabelsInPlatformChrome(page);
    await expect(ugcProbe.getByText(/Phase\s+10/i)).toBeVisible();
  });
});
