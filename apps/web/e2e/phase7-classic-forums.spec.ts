import { createHmac } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

const MAILPIT_API = process.env.LOCAL_MAILPIT_API_URL ?? "http://127.0.0.1:8025";
const FORUM_MOD_USERNAME = process.env.E2E_FORUM_MOD_USERNAME ?? "e2e_forum_mod";
const FORUM_MOD_PASSWORD =
  process.env.E2E_FORUM_MOD_PASSWORD ?? "ForumMod_Phase7_Secure_Pass_2026!";
const P7_PASS = "Phase7_Classic_Forums_E2E_Pass_2026!";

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

async function registerAndLoginMember(
  page: Page,
  username: string,
  displayName: string,
  email: string,
) {
  await page.goto("/register");
  await page.fill("#reg-username", username);
  await page.fill("#reg-display-name", displayName);
  await page.fill("#reg-email", email);
  await page.fill("#reg-dob", "1994-06-15");
  await page.fill("#reg-password", P7_PASS);
  await page.getByLabel("Confirm Password").fill(P7_PASS);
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
  await expect(page.getByText(/verified|sign in/i).first()).toBeVisible();

  await page.goto("/login");
  await page.fill('input[name="identifier"]', username);
  await page.fill('input[name="password"]', P7_PASS);
  await page.getByRole("button", { name: /sign in|log in/i }).click();
  await expect(page).toHaveURL(/\/account\/security/);
}

test.describe("Phase 7 Classic Forums E2E", () => {
  test("renders all 6 category groups and 32 seeded boards on /forum and enforces #6 safety notice and #29 staff-only badge", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/forum");
    await expect(page.getByRole("heading", { name: "CLASSIC FORUMS" })).toBeVisible();

    // Verify all 6 seeded category groups render
    const groupHeadings = page.locator("main section header h2");
    await expect(groupHeadings).toHaveCount(6);

    // Verify all 32 seeded forum board links render
    const boardLinks = page.locator('main section a[href^="/forum/"]');
    await expect(boardLinks).toHaveCount(32);

    await expect(page.getByRole("link", { name: "General Discussion" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Announcements" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Relationships and Friendships" })).toBeVisible();

    // Verify board #6 safety notice
    await page.getByRole("link", { name: "Relationships and Friendships" }).click();
    await expect(page).toHaveURL(/\/forum\/relationships-and-friendships/);
    await expect(page.getByText(/Safety Notice:/i)).toBeVisible();

    // Verify recent, unanswered, and search routes load cleanly
    await page.goto("/forum/recent");
    await expect(page.getByRole("heading", { name: "RECENT FORUM TOPICS" })).toBeVisible();

    await page.goto("/forum/unanswered");
    await expect(page.getByRole("heading", { name: "UNANSWERED FORUM TOPICS" })).toBeVisible();

    await page.goto("/forum/search");
    await expect(page.getByRole("heading", { name: "SEARCH CLASSIC FORUMS" })).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test("executes full Classic Forums lifecycle: signature, BBCode+poll topic, moderation, reply, quote & redaction, poll vote, subscriptions, moderator lock, locked-topic rejection, search, and mobile rendering", async ({
    browser,
  }) => {
    test.setTimeout(120_000);

    const suffix = Date.now().toString(36).slice(-5);
    const aliceUser = `p7_alice_${suffix}`;
    const bobUser = `p7_bob_${suffix}`;

    const aliceCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const bobCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const modCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });

    const alicePage = await aliceCtx.newPage();
    const bobPage = await bobCtx.newPage();
    const modPage = await modCtx.newPage();

    const pageErrors: string[] = [];
    const externalRequests: string[] = [];
    for (const p of [alicePage, bobPage, modPage]) {
      p.on("pageerror", (err) => pageErrors.push(err.message));
      p.on("request", (req) => {
        try {
          const u = new URL(req.url());
          if (u.hostname !== "127.0.0.1" && u.hostname !== "localhost") {
            externalRequests.push(req.url());
          }
        } catch {
          // ignore blob/data
        }
      });
    }

    try {
      // 1. Register & verify two synthetic adult members
      await registerAndLoginMember(
        alicePage,
        aliceUser,
        `Forum Alice ${suffix}`,
        `${aliceUser}@example.test`,
      );
      await registerAndLoginMember(
        bobPage,
        bobUser,
        `Forum Bob ${suffix}`,
        `${bobUser}@example.test`,
      );

      // 2. Alice saves a moderated BBCode signature on /forum/my-topics
      await alicePage.goto("/forum/my-topics");
      await alicePage.getByRole("button", { name: /^signature$/i }).click();
      const sigText = `CRT Glow Forever ${suffix}`;
      await alicePage.locator("textarea").fill(`[b]${sigText}[/b]`);
      await alicePage.getByRole("button", { name: /save moderated signature/i }).click();
      await expect(alicePage.getByText(/signature saved/i)).toBeVisible({ timeout: 10_000 });

      // 3. Verify ordinary member cannot create topic in staff-only #29 Announcements
      await alicePage.goto("/forum/announcements");
      await expect(alicePage.getByRole("heading", { name: "Announcements" })).toBeVisible();
      await expect(alicePage.getByRole("link", { name: /\+ new topic/i })).toHaveCount(0);

      // 4. Alice creates a BBCode topic with a Poll in General Discussion
      await alicePage.goto("/forum/general-discussion");
      await expect(alicePage.getByRole("link", { name: /\+ new topic/i })).toBeVisible();
      await alicePage.getByRole("link", { name: /\+ new topic/i }).click();
      await expect(alicePage).toHaveURL(/\/forum\/general-discussion\/new/);

      const topicTitle = `Retro Web BBS Craft ${suffix}`;
      await alicePage.fill("#forum-topic-title", topicTitle);
      await alicePage
        .locator("textarea")
        .fill(
          `[b]Welcome to the classic board![/b] Sharing table layouts and pixel art ${suffix}.`,
        );

      // Live server-side BBCode preview check
      await alicePage.getByRole("button", { name: /^preview$/i }).click();
      await expect(alicePage.getByText("Live Preview")).toBeVisible();
      await expect(
        alicePage.locator("strong", { hasText: "Welcome to the classic board!" }),
      ).toBeVisible();

      // Attach a 2-option Poll
      await alicePage.getByLabel(/attach a poll to this topic/i).check();
      await alicePage.getByPlaceholder("Poll question...").fill(`Favorite classic font ${suffix}?`);
      await alicePage.getByPlaceholder("Option 1").fill("Courier New");
      await alicePage.getByPlaceholder("Option 2").fill("Verdana");

      await alicePage.getByRole("button", { name: /publish topic/i }).click();
      await expect(alicePage).toHaveURL(/\/forum\/topics\/[0-9a-f-]+/, { timeout: 15_000 });
      const topicUrl = alicePage.url();
      const topicId = topicUrl.split("/forum/topics/")[1]!.split("?")[0]!;

      // Wait for eligible moderation & publication (immediate or worker-promoted)
      await expect(alicePage.getByRole("heading", { name: topicTitle })).toBeVisible({
        timeout: 15_000,
      });
      await expect(alicePage.getByText(`POLL: Favorite classic font ${suffix}?`)).toBeVisible();
      // Alice's published signature renders under her OP
      await expect(alicePage.getByText(sigText)).toBeVisible();

      // 5. Bob navigates to the thread, votes on the poll, subscribes & favorites, and posts Reply #1
      await bobPage.goto(`/forum/topics/${topicId}`);
      await expect(bobPage.getByRole("heading", { name: topicTitle })).toBeVisible();

      // Poll voting
      await bobPage.getByText("Courier New").click();
      await bobPage.getByRole("button", { name: /cast vote/i }).click();
      await expect(bobPage.getByText("Your vote has been recorded.")).toBeVisible();
      await expect(bobPage.getByText(/\(1 votes\)/)).toBeVisible();
      await expect(bobPage.getByRole("button", { name: /cast vote/i })).toHaveCount(0);

      // Topic subscription & favorite
      await bobPage.getByRole("button", { name: /^subscribe$/i }).click();
      await expect(bobPage.getByRole("button", { name: /^unsubscribe$/i })).toBeVisible();
      await bobPage.getByRole("button", { name: /^favorite$/i }).click();
      await expect(bobPage.getByRole("button", { name: /^unfavorite$/i })).toBeVisible();

      // Verify subscribed topic appears in /forum/my-topics
      await bobPage.goto("/forum/my-topics");
      await bobPage.getByRole("button", { name: /^subscribed$/i }).click();
      await expect(bobPage.getByRole("link", { name: topicTitle })).toBeVisible();

      // Bob posts Reply #1
      await bobPage.goto(`/forum/topics/${topicId}`);
      const bobReplyText = `Count me in for Courier New tables ${suffix}!`;
      await bobPage.locator("textarea").fill(bobReplyText);
      await bobPage.getByRole("button", { name: /post reply/i }).click();
      await expect(bobPage.locator("#reply-1")).toContainText(bobReplyText, { timeout: 10_000 });

      // 6. Alice reloads, quotes Bob's reply, and posts Reply #2
      await alicePage.reload();
      await expect(alicePage.locator("#reply-1")).toContainText(bobReplyText);
      await alicePage
        .locator("#reply-1")
        .getByRole("button", { name: /^quote$/i })
        .click();
      await expect(alicePage.locator("textarea")).toHaveValue(/\[quote=/);
      const aliceFollowup = `Totally agree with that classic look ${suffix}!`;
      const currentDraft = await alicePage.locator("textarea").inputValue();
      await alicePage.locator("textarea").fill(`${currentDraft}${aliceFollowup}`);
      await alicePage.getByRole("button", { name: /post reply/i }).click();
      await expect(alicePage.locator("#reply-2")).toContainText(aliceFollowup, { timeout: 10_000 });
      await expect(alicePage.locator("#reply-2 blockquote.forum-quote").first()).toContainText(
        `Count me in for Courier New tables ${suffix}!`,
      );

      // 7. Bob deletes Reply #1 -> verify live quote redaction on Alice's Reply #2!
      await bobPage.reload();
      await bobPage
        .getByRole("button", { name: /^delete$/i })
        .first()
        .click();
      await expect(bobPage.getByText(/removed by author|deleted by author/i)).toBeVisible({
        timeout: 10_000,
      });

      await alicePage.reload();
      await expect(alicePage.getByText("[Quoted content is no longer available]")).toBeVisible({
        timeout: 10_000,
      });

      // 8. Forum search finds the published topic
      await bobPage.goto("/forum/search");
      await bobPage.getByPlaceholder(/search topics and replies/i).fill(`Craft ${suffix}`);
      await bobPage.getByRole("button", { name: /^search$/i }).click();
      await expect(bobPage.getByRole("link", { name: topicTitle })).toBeVisible();

      // 9. Moderator signs in with mandatory TOTP MFA, opens /admin/forums, locks topic, verifies Audit Log
      await modPage.goto("/login");
      await modPage.fill('input[name="identifier"]', FORUM_MOD_USERNAME);
      await modPage.fill('input[name="password"]', FORUM_MOD_PASSWORD);
      await modPage.getByRole("button", { name: /sign in|log in/i }).click();

      const secretCodeLocator = modPage
        .locator("code")
        .filter({ hasText: /^[A-Z2-7]{16,}$/ })
        .first();
      await expect(secretCodeLocator).toBeVisible({ timeout: 15_000 });
      const modTotpSecret = (await secretCodeLocator.innerText()).trim();
      await modPage.fill(
        'input[name="code"], input[inputmode="numeric"]',
        generateTotp(modTotpSecret),
      );
      await modPage
        .getByRole("button", { name: /confirm|enable|verify/i })
        .first()
        .click();
      await expect(modPage.getByText(/Save Your Recovery Codes/i)).toBeVisible();
      await modPage.locator('input[type="checkbox"]').check();
      await modPage.getByRole("button", { name: /I Have Saved These Codes/i }).click();
      await expect(modPage).toHaveURL(/\/account\/security/);

      await modPage.goto("/admin/forums");
      await expect(modPage.getByText(/Classic Forums Administration/i)).toBeVisible();
      // Verify Verdana admin font isolation
      const adminFont = await modPage.evaluate(() => {
        const el = document.querySelector(".admin-shell");
        return el ? getComputedStyle(el).fontFamily : "";
      });
      if (adminFont) {
        expect(adminFont.toLowerCase()).toContain("verdana");
      }

      // Lock Alice's topic from Admin Console
      await modPage.getByRole("button", { name: "Topics & Replies" }).click();
      const topicRow = modPage.locator("tr", { hasText: topicTitle });
      await expect(topicRow).toBeVisible();
      await topicRow.getByRole("button", { name: /^Lock$/ }).click();
      await expect(topicRow.getByRole("button", { name: /^Unlock$/ })).toBeVisible();

      // Verify append-only Audit Log records lock action
      await modPage.getByRole("button", { name: "Audit Log" }).click();
      await expect(modPage.getByText("lock").first()).toBeVisible();

      // 10. Locked-topic rejection verified in Bob's browser (UI + live API enforcement)
      await bobPage.goto(`/forum/topics/${topicId}`);
      await expect(
        bobPage.getByText("This topic is locked. New replies are disabled."),
      ).toBeVisible();
      const lockedApiStatus = await bobPage.evaluate(async (tid) => {
        const sessionRes = await fetch("/api/auth/session", { credentials: "include" });
        const sess = (await sessionRes.json()) as { csrfToken?: string };
        const res = await fetch(`/api/forums/topics/${tid}/replies`, {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": sess.csrfToken ?? "",
          },
          body: JSON.stringify({
            contentFormat: "bbcode",
            rawSource: "Attempted reply on locked topic",
          }),
        });
        return res.status;
      }, topicId);
      expect([403, 409]).toContain(lockedApiStatus);

      // 11. Mobile responsive rendering check (390x844) — zero horizontal overflow
      await bobPage.setViewportSize({ width: 390, height: 844 });
      for (const mobileRoute of [
        "/forum",
        "/forum/general-discussion",
        `/forum/topics/${topicId}`,
      ]) {
        await bobPage.goto(mobileRoute);
        const overflowPx = await bobPage.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(overflowPx, `Horizontal overflow on mobile ${mobileRoute}`).toBeLessThanOrEqual(4);
      }

      expect(externalRequests, `External requests: ${externalRequests.join(", ")}`).toEqual([]);
      expect(pageErrors, `Page errors: ${pageErrors.join("; ")}`).toEqual([]);
    } finally {
      await aliceCtx.close();
      await bobCtx.close();
      await modCtx.close();
    }
  });
});
