import { createHmac } from "node:crypto";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const MAILPIT_API = process.env.LOCAL_MAILPIT_API_URL ?? "http://127.0.0.1:8025";
const P8_ADMIN_USERNAME = process.env.E2E_P8_ADMIN_USERNAME ?? "e2e_p8_admin";
const P8_ADMIN_PASSWORD = process.env.E2E_P8_ADMIN_PASSWORD ?? "Phase8Admin_Secure_Pass_2026!";
const P8_PASS = "Phase8_Messaging_Comm_E2E_2026!";

function base32Decode(input: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of cleaned) {
    value = (value << 5) | alphabet.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function generateTotp(secretBase32: string, stepSeconds = 30): string {
  const key = base32Decode(secretBase32);
  const counter = Math.floor(Date.now() / 1000 / stepSeconds);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = createHmac("sha1", key).update(buf).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const binCode =
    ((hmac[offset]! & 0x7f) << 24) |
    ((hmac[offset + 1]! & 0xff) << 16) |
    ((hmac[offset + 2]! & 0xff) << 8) |
    (hmac[offset + 3]! & 0xff);
  return String(binCode % 1_000_000).padStart(6, "0");
}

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
): Promise<{ csrfToken: string; userId: string }> {
  await page.goto("/register");
  await page.fill("#reg-username", username);
  await page.fill("#reg-display-name", username);
  await page.fill("#reg-email", email);
  await page.fill("#reg-dob", dob);
  await page.fill("#reg-password", P8_PASS);
  await page.getByLabel("Confirm Password").fill(P8_PASS);
  const checkboxes = page.locator('input[type="checkbox"]');
  const count = await checkboxes.count();
  for (let i = 0; i < count; i += 1) {
    await checkboxes.nth(i).check();
  }
  await page.getByRole("button", { name: /create account|register/i }).click();
  await expect(
    page.getByText(/check your email|verification email|account created/i).first(),
  ).toBeVisible({ timeout: 15_000 });

  const msg = await waitForMailpitMessage(email, /verify|confirm/i);
  const match = msg.text.match(/https?:\/\/[^\s]+\/verify-email\?token=[^\s]+/);
  expect(match, `Missing verify link in ${msg.text}`).toBeTruthy();
  const verifyPath = new URL(match![0]).pathname + new URL(match![0]).search;
  await page.goto(verifyPath);
  await page.getByRole("button", { name: /confirm|verify/i }).click();
  await expect(page.getByText(/verified|sign in/i).first()).toBeVisible({ timeout: 15_000 });

  await page.goto("/login");
  await page.fill('input[name="identifier"]', username);
  await page.fill('input[name="password"]', P8_PASS);
  await page.getByRole("button", { name: /sign in|log in/i }).click();
  await expect(page).toHaveURL(/\/account\/security/, { timeout: 15_000 });

  const sess = await page.evaluate(async () => {
    const r = await fetch("/api/auth/session", { credentials: "include" });
    return (await r.json()) as {
      authenticated: boolean;
      csrfToken?: string;
      account?: { publicAccountId: string };
    };
  });
  expect(sess.authenticated).toBe(true);
  const uid = sess.account?.publicAccountId;
  expect(uid).toBeTruthy();
  return { csrfToken: sess.csrfToken!, userId: uid! };
}

test.describe("Phase 8 — Messaging, Instant Messenger, Group Chats & Communities E2E", () => {
  test.setTimeout(180_000);

  test("Full Private Mail, Real-Time IM, Group Chat, Isolated Community Discussions, ContactPanel & Admin Portals", async ({
    browser,
  }) => {
    const suffix = Date.now().toString(36).slice(-5);
    const aliceUser = `p8_alice_${suffix}`;
    const bobUser = `p8_bob_${suffix}`;
    const aliceEmail = `${aliceUser}@example.test`;
    const bobEmail = `${bobUser}@example.test`;

    const aliceCtx: BrowserContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const bobCtx: BrowserContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const alicePage = await aliceCtx.newPage();
    const bobPage = await bobCtx.newPage();

    try {
      // 1. Register & verify Alice and Bob
      const alice = await registerAndVerifyUser(alicePage, aliceUser, aliceEmail);
      const bob = await registerAndVerifyUser(bobPage, bobUser, bobEmail);

      // 2. Bob sets profile visibility to members_only & friend requests to everyone via /profile/edit
      //    (also exercises the Phase 8 privacy controls on /profile/edit)
      await bobPage.goto("/profile/edit");
      await bobPage.selectOption("#priv-visibility", "members_only");
      await bobPage.selectOption("#priv-friend-req", "everyone");
      await bobPage.getByRole("button", { name: /save privacy settings/i }).click();
      await expect(bobPage.getByText(/privacy & discovery settings saved/i)).toBeVisible({
        timeout: 15_000,
      });

      // Establish mutual friendship through the real browser ContactPanel & /friends UI
      await alicePage.goto(`/u/${bobUser}`);
      await alicePage.getByRole("button", { name: /Add to Friends/i }).click();
      await expect(alicePage.getByText(/Friend request sent|Pending/i).first()).toBeVisible({
        timeout: 15_000,
      });

      await bobPage.goto("/friends");
      await bobPage
        .getByRole("button", { name: /^Accept$/i })
        .first()
        .click();
      await expect(bobPage.getByText(new RegExp(aliceUser, "i")).first()).toBeVisible({
        timeout: 15_000,
      });

      // Verify ContactPanel active classic buttons on /u/bobUser now that they are friends
      await alicePage.goto(`/u/${bobUser}`);
      await expect(alicePage.getByRole("button", { name: /Send Message/i })).toBeVisible({
        timeout: 15_000,
      });
      await expect(alicePage.getByRole("button", { name: /Instant Message/i })).toBeVisible();
      await expect(alicePage.getByRole("button", { name: /Invite to Group/i })).toBeVisible();

      // 3. Classic Private Mail: Alice composes mail to Bob -> Bob reads & replies -> Bob deletes his copy
      await alicePage.goto(`/messages/compose?to=${encodeURIComponent(bobUser)}`);
      await alicePage.getByPlaceholder(/Subject/i).fill(`Retro Mail ${suffix}`);
      await alicePage
        .locator("textarea")
        .first()
        .fill(`Hello Bob! Classic Private Mail works in Phase 8 (${suffix}).`);
      await alicePage.getByRole("button", { name: /Send Private Mail/i }).click();
      await expect(alicePage).toHaveURL(/\/messages\/mail\//, { timeout: 15_000 });
      const mailUrl = alicePage.url();
      const mailConvId = mailUrl.split("/messages/mail/")[1]!.split("?")[0]!;

      // Wait briefly for moderation approval if queued, then Bob opens /messages
      await bobPage.goto("/messages");
      await expect(bobPage.getByText(`Retro Mail ${suffix}`).first()).toBeVisible({
        timeout: 20_000,
      });
      await bobPage.getByText(`Retro Mail ${suffix}`).first().click();
      await expect(bobPage).toHaveURL(new RegExp(mailConvId));
      await expect(
        bobPage.getByText(`Classic Private Mail works in Phase 8 (${suffix})`),
      ).toBeVisible({ timeout: 15_000 });

      // Bob replies
      await bobPage.locator("textarea").first().fill(`Got your classic mail, Alice! (${suffix})`);
      await bobPage.getByRole("button", { name: /Send Reply/i }).click();
      await expect(bobPage.getByText(`Got your classic mail, Alice! (${suffix})`)).toBeVisible({
        timeout: 15_000,
      });

      // Bob deletes his own copy
      await bobPage.getByRole("button", { name: /Delete My Copy/i }).click();
      await bobPage.getByRole("button", { name: /Confirm Delete My Copy/i }).click();
      await expect(bobPage).toHaveURL(/\/messages$/, { timeout: 15_000 });

      // Alice still retains her copy!
      await alicePage.reload();
      await expect(
        alicePage.getByText(`Classic Private Mail works in Phase 8 (${suffix})`),
      ).toBeVisible({ timeout: 15_000 });

      // 4. Two-browser real-time Instant Messenger: live messaging, P8-REV-01 typing & P8-REV-02 presence
      await alicePage.goto("/messages/im");
      await bobPage.goto("/messages/im");
      await expect(alicePage.locator('[data-testid="ws-connection-status"]')).toContainText(
        "Live",
        {
          timeout: 15_000,
        },
      );
      await expect(bobPage.locator('[data-testid="ws-connection-status"]')).toContainText("Live", {
        timeout: 15_000,
      });

      // Alice opens direct IM with Bob
      await alicePage.getByRole("button", { name: /\+ Direct Chat/i }).click();
      await alicePage.fill("#im-new-direct-user", bobUser);
      await alicePage.getByRole("button", { name: /^Start Chat$/i }).click();
      await expect(alicePage.locator('[data-testid="im-message-input"]')).toBeVisible({
        timeout: 15_000,
      });

      // Send live IM message
      await alicePage
        .locator('[data-testid="im-message-input"]')
        .fill(`Live IM ping from Alice ${suffix}`);
      await alicePage.getByRole("button", { name: /^Send$/i }).click();
      await expect(alicePage.getByText(`Live IM ping from Alice ${suffix}`)).toBeVisible({
        timeout: 15_000,
      });

      // Bob opens the conversation and receives the IM message
      await bobPage.reload();
      await expect(bobPage.locator('[data-testid="ws-connection-status"]')).toContainText("Live", {
        timeout: 15_000,
      });
      await bobPage.getByText(new RegExp(aliceUser, "i")).first().click();
      await expect(bobPage.getByText(`Live IM ping from Alice ${suffix}`)).toBeVisible({
        timeout: 15_000,
      });

      // P8-REV-01 Two-browser live typing indicator verification (start -> visible on Bob -> stop -> hidden)
      await alicePage.locator('[data-testid="im-message-input"]').fill("Typing live right now...");
      await expect(bobPage.locator('[data-testid="im-typing-indicator"]')).toContainText(
        aliceUser,
        { timeout: 10_000 },
      );
      await alicePage.locator('[data-testid="im-message-input"]').fill("");
      await expect(bobPage.locator('[data-testid="im-typing-indicator"]')).toHaveCount(0, {
        timeout: 10_000,
      });

      // P8-REV-02 Two-browser live presence verification:
      // Privacy-first default (showOnlineStatus=false) -> Bob observes Alice as offline initially
      const bobAlicePresence = bobPage.locator(`[data-testid="peer-presence-${aliceUser}"]`);
      await expect(bobAlicePresence).toHaveAttribute("data-presence-status", "offline", {
        timeout: 10_000,
      });

      // Alice opts into sharing online status -> Bob immediately observes "online" via live privacy.updated push
      await alicePage.evaluate(async (csrf) => {
        const res = await fetch("/api/me/privacy", {
          method: "PATCH",
          credentials: "include",
          headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
          body: JSON.stringify({ showOnlineStatus: true }),
        });
        if (!res.ok) throw new Error(`privacy update failed: ${res.status}`);
      }, alice.csrfToken);

      await expect(bobAlicePresence).toHaveAttribute("data-presence-status", "online", {
        timeout: 10_000,
      });

      await alicePage.selectOption('[data-testid="im-presence-select"]', "away");
      await expect(bobAlicePresence).toHaveAttribute("data-presence-status", "away", {
        timeout: 10_000,
      });

      await alicePage.selectOption('[data-testid="im-presence-select"]', "invisible");
      await expect(bobAlicePresence).toHaveAttribute("data-presence-status", "offline", {
        timeout: 10_000,
      });

      // Reload Alice while Invisible: Alice restores Invisible and Bob MUST STILL see "offline" (never Online!)
      await alicePage.reload();
      await expect(alicePage.locator('[data-testid="ws-connection-status"]')).toContainText(
        "Live",
        {
          timeout: 15_000,
        },
      );
      await expect(alicePage.locator('[data-testid="im-presence-select"]')).toHaveValue(
        "invisible",
        { timeout: 10_000 },
      );
      await expect(bobAlicePresence).toHaveAttribute("data-presence-status", "offline", {
        timeout: 10_000,
      });

      // Switch Alice back to Online and verify Bob observes Online again
      await alicePage.selectOption('[data-testid="im-presence-select"]', "online");
      await expect(bobAlicePresence).toHaveAttribute("data-presence-status", "online", {
        timeout: 10_000,
      });

      // 5. Communities: Alice creates a community + posts Community Discussion -> isolated from /forum
      const commSlug = `retro-synth-${suffix}`;
      const commTopicTitle = `Community Exclusive Topic ${suffix}`;
      await alicePage.goto("/groups/new");
      await alicePage.fill("#comm-name", `Retro Synth ${suffix}`);
      await alicePage.fill("#comm-slug", commSlug);
      await alicePage
        .locator("textarea")
        .first()
        .fill("A classic retro community dedicated to synth music and early-2000s web nostalgia.");
      await alicePage.getByRole("button", { name: /Create Community/i }).click();
      await expect(alicePage).toHaveURL(new RegExp(`/groups/${commSlug}`), { timeout: 15_000 });

      // Wait until community is active & check protected chrome panel
      await expect(alicePage.locator('[data-protected-panel="community-chrome"]')).toBeVisible({
        timeout: 15_000,
      });

      // Post a Community Discussion topic
      await alicePage.getByRole("tab", { name: /^Discussions$/i }).click();
      await alicePage.fill("#comm-new-topic-title", commTopicTitle);
      await alicePage.fill(
        "#comm-new-topic-body",
        "This discussion belongs strictly inside the community scope.",
      );
      await alicePage.getByRole("button", { name: /Create Discussion Topic/i }).click();
      await expect(alicePage.getByText(commTopicTitle)).toBeVisible({ timeout: 15_000 });

      // Strict Phase 7 Forum Isolation: MUST NOT appear in /forum or /forum/search
      await alicePage.goto(`/forum/search?q=${encodeURIComponent(commTopicTitle)}`);
      await expect(alicePage.getByText(commTopicTitle)).toHaveCount(0);

      // 6. Responsive 390x844 mobile viewport check on /messages & /groups
      await alicePage.setViewportSize({ width: 390, height: 844 });
      for (const route of ["/messages", "/messages/im", "/groups"]) {
        await alicePage.goto(route);
        await alicePage.waitForLoadState("networkidle");
        const overflow = await alicePage.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(overflow, `Mobile horizontal overflow on ${route}`).toBeLessThanOrEqual(4);
      }
    } finally {
      await aliceCtx.close();
      await bobCtx.close();
    }
  });

  test("Isolated Verdana Staff Portals: /admin/messaging (12 views) & /admin/communities (13 views)", async ({
    browser,
  }) => {
    const adminCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await adminCtx.newPage();

    try {
      await page.goto("/login");
      await page.fill('input[name="identifier"]', P8_ADMIN_USERNAME);
      await page.fill('input[name="password"]', P8_ADMIN_PASSWORD);
      await page.getByRole("button", { name: /sign in|log in/i }).click();

      const secretCodeLocator = page
        .locator("code")
        .filter({ hasText: /^[A-Z2-7]{16,}$/ })
        .first();
      await expect(secretCodeLocator).toBeVisible({ timeout: 15_000 });
      const adminTotpSecret = (await secretCodeLocator.innerText()).trim();
      await page.fill(
        'input[name="code"], input[inputmode="numeric"], input[placeholder="123456"]',
        generateTotp(adminTotpSecret),
      );
      await page
        .getByRole("button", { name: /confirm|enable|verify/i })
        .first()
        .click();
      await expect(page.getByText(/Save Your Recovery Codes/i)).toBeVisible({ timeout: 15_000 });
      await page.locator('input[type="checkbox"]').check();
      await page.getByRole("button", { name: /I Have Saved These Codes/i }).click();
      await expect(page).toHaveURL(/\/account\/security/, { timeout: 15_000 });

      await page.goto("/admin/messaging");
      await expect(
        page.getByRole("heading", { name: /Messaging & Instant Messenger Admin/i }),
      ).toBeVisible({
        timeout: 15_000,
      });
      // Spot-check key tabs out of the 12 views
      await expect(page.getByRole("button", { name: "Overview" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Retention & Legal Holds" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Restrictions & Locks" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Audit Logs" })).toBeVisible();

      await page.goto("/admin/communities");
      await expect(page.getByRole("heading", { name: /Communities Admin/i })).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByRole("button", { name: "Overview" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Categories" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Eligibility & Config" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Audit Logs" })).toBeVisible();
    } finally {
      await adminCtx.close();
    }
  });
});
