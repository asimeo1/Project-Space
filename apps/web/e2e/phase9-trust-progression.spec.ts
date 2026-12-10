import { expect, test, type Page } from "@playwright/test";

const MAILPIT_API = process.env.LOCAL_MAILPIT_API_URL ?? "http://127.0.0.1:8025";
const P9_PASS = "Phase9_Progression_E2E_2026!";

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
        const detailRes = await fetch(`${MAILPIT_API}/api/v1/message/${match.ID}`);
        if (detailRes.ok) {
          const detail = (await detailRes.json()) as { ID: string; Subject: string; Text?: string };
          return { id: detail.ID, subject: detail.Subject, text: detail.Text ?? "" };
        }
      }
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  throw new Error(`Timed out waiting for Mailpit email to ${recipientEmail}`);
}

async function registerAndVerifyUser(
  page: Page,
  username: string,
  email: string,
  dob = "1991-06-15",
): Promise<void> {
  await page.goto("/register");
  await page.fill("#reg-username", username);
  await page.fill("#reg-display-name", username);
  await page.fill("#reg-email", email);
  await page.fill("#reg-dob", dob);
  await page.fill("#reg-password", P9_PASS);
  await page.getByLabel("Confirm Password").fill(P9_PASS);
  const checkboxes = page.locator('input[type="checkbox"]');
  const count = await checkboxes.count();
  for (let i = 0; i < count; i += 1) {
    await checkboxes.nth(i).check();
  }
  await page.getByRole("button", { name: /create account|register/i }).click();
  await expect(page.getByText(/Account Created|Email Verification/i).first()).toBeVisible({
    timeout: 15_000,
  });

  const msg = await waitForMailpitMessage(email, /verify|confirm/i);
  const match = msg.text.match(/https?:\/\/[^\s]+\/verify-email\?token=[^\s]+/);
  expect(match, `Missing verify link in ${msg.text}`).toBeTruthy();
  const verifyPath = new URL(match![0]).pathname + new URL(match![0]).search;
  await page.goto(verifyPath);
  await page.getByRole("button", { name: /confirm|verify/i }).click();
  await expect(page.getByText(/verified|confirmed|sign in/i).first()).toBeVisible({
    timeout: 15_000,
  });

  await page.goto("/login");
  await page.fill('input[name="identifier"]', username);
  await page.fill('input[name="password"]', P9_PASS);
  await page.getByRole("button", { name: /sign in|log in/i }).click();
  await expect(page).toHaveURL(/\/account\/security/, { timeout: 15_000 });
}

test.describe("Phase 9 Trust, XP, Levels, Ranks, Achievements & Leaderboards Browser E2E", () => {
  test("member views /progression, /achievements, /leaderboards, host-controlled /u/[username], and /groups/new checklist", async ({
    page,
  }) => {
    const suffix = Date.now().toString(36).slice(-5);
    const username = `p9e2e_${suffix}`;
    const email = `${username}@example.test`;

    await registerAndVerifyUser(page, username, email);

    // 1. Personal progression dashboard
    await page.goto("/progression");
    await expect(page.getByTestId("progression-rank-name")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("progression-xp-summary")).toBeVisible();
    await expect(page.getByTestId("eligibility-card-community.create")).toBeVisible();

    // Fresh unverified account: leaderboard opt-in stays fail-closed disabled until adult verification + public profile
    await page.selectOption("#prog-visibility", "public");
    await expect(page.getByTestId("leaderboard-opt-in-checkbox")).toBeDisabled();
    await page.getByTestId("save-progression-privacy-btn").click();
    await expect(page.getByText(/preferences saved/i)).toBeVisible({ timeout: 10_000 });

    // 2. Achievements directory + hidden tab masking + detail page
    await page.goto("/achievements");
    await expect(page.getByRole("heading", { name: /achievements catalogue/i })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByTestId("achievement-card-member_verified")).toBeVisible();

    await page.getByTestId("achievements-tab-hidden").click();
    await expect(page.getByText("Hidden Achievement").first()).toBeVisible({ timeout: 10_000 });

    await page.goto("/achievements/blog_first_chapter");
    await expect(page.getByRole("heading", { name: "First Chapter" })).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByText(/fewer than 100 active members/i)).toBeVisible();

    // 3. Leaderboards page (7 boards + honest Phase 10 supporters link)
    await page.goto("/leaderboards");
    await expect(page.getByRole("heading", { name: /community leaderboards/i })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByTestId("leaderboard-tab-general_overall")).toBeVisible();
    await expect(page.getByTestId("leaderboard-tab-category_blogs")).toBeVisible();
    await expect(page.getByTestId("leaderboard-tab-category_communities")).toBeVisible();
    await expect(page.getByRole("link", { name: /pro supporters/i })).toBeVisible();

    // 4. Host-controlled progression panel on /u/[username] (strictly outside any sandbox iframe)
    await page.goto(`/u/${username}`);
    const progPanel = page.getByTestId("host-profile-progression-panel");
    await expect(progPanel).toBeVisible({ timeout: 15_000 });
    await expect(progPanel.locator("iframe")).toHaveCount(0);

    // 5. Community creation page shows live Trust & Progression checklist
    await page.goto("/groups/new");
    await expect(page.getByTestId("community-progression-checklist")).toBeVisible({
      timeout: 15_000,
    });

    // 6. Regular member cannot access isolated /admin/progression portal
    await page.goto("/admin/progression");
    await expect(
      page.getByText(/access denied|sign in|permission|forbidden|staff/i).first(),
    ).toBeVisible({
      timeout: 10_000,
    });
  });
});
