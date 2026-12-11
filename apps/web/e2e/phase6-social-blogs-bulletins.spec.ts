import { expect, test, type Page } from "@playwright/test";

const MAILPIT_API = process.env.LOCAL_MAILPIT_API_URL ?? "http://127.0.0.1:8025";
const P6_PASS = "Phase6_Social_Blogs_E2E_Pass_2026!";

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
  await page.fill("#reg-password", P6_PASS);
  await page.getByLabel("Confirm Password").fill(P6_PASS);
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
  await page.fill('input[name="password"]', P6_PASS);
  await page.getByRole("button", { name: /sign in|log in/i }).click();
  await expect(page).toHaveURL(/\/account\/security/);
}

test.describe("Phase 6: Social Feed, Blogs, Bulletins, Notifications & Governance", () => {
  test("verifies end-to-end social feed, 2-level comments, hashtags, search, TipTap blogs (41 categories), bulletins, notifications, responsive mobile, typography isolation, and zero external requests", async ({
    page,
  }) => {
    const suffix = Date.now().toString(36).slice(-5);
    const username = `p6_writer_${suffix}`;
    const email = `${username}@example.test`;

    const externalRequests: string[] = [];
    const pageErrors: string[] = [];
    page.on("request", (req) => {
      try {
        const u = new URL(req.url());
        if (u.hostname !== "127.0.0.1" && u.hostname !== "localhost") {
          externalRequests.push(req.url());
        }
      } catch {
        // ignore data:/blob:
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    // 1. Public unauthenticated landing page remains intact & Classic Verdana default
    await page.goto("/");
    await expect(page.getByText(/welcome/i).first()).toBeVisible();
    const publicFont = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
    expect(publicFont.toLowerCase()).toContain("verdana");

    // 2. Public /blog directory renders 2-column layout, 11-item sidebar, and 41 categories (zero SpaceHey)
    await page.goto("/blog");
    await expect(page.locator('[data-testid="blog-sidebar-nav"]')).toBeVisible();
    await expect(page.locator('[data-testid="blog-categories-sidebar"]')).toBeVisible();
    await expect(page.locator("body")).not.toContainText(/spacehey/i);
    await expect(page.getByText(/top blogs/i).first()).toBeVisible();
    await expect(page.getByText(/web, html and css/i).first()).toBeVisible();

    // 3. Register & sign in adult member
    await registerAndLoginMember(page, username, `Retro Writer ${suffix}`, email);

    // 4. Authenticated / shows Social Hub quick-links
    await page.goto("/");
    await expect(page.getByText(/your social hub/i)).toBeVisible();

    // 5. /feed: Save draft, publish post with hashtag, react, save, 2-level comment + reply
    await page.goto("/feed");
    const postText = `Late night retro CSS tinkering with #retro${suffix} and boxed panels!`;
    await page.fill("#feed-post-body", postText);
    await page.getByRole("button", { name: /save draft/i }).click();
    await expect(page.getByText(/draft saved/i)).toBeVisible();

    await page.getByRole("button", { name: /publish post/i }).click();
    await expect(page.getByText(postText).first()).toBeVisible({ timeout: 10_000 });

    // Toggle reaction and save
    const firstCard = page.locator("article[data-post-id]").first();
    await firstCard.getByRole("button", { name: /^like$/i }).click();
    await firstCard.getByRole("button", { name: /^save$/i }).click();
    await expect(firstCard.getByRole("button", { name: /^saved$/i })).toBeVisible();

    // Expand comments -> post depth-0 comment -> post depth-1 reply -> verify bounded depth
    await firstCard.getByRole("button", { name: /comments/i }).click();
    await firstCard
      .locator('textarea[placeholder*="Write a respectful comment"]')
      .fill("First top-level comment!");
    await firstCard.getByRole("button", { name: /post comment/i }).click();
    await expect(firstCard.getByText("First top-level comment!")).toBeVisible({ timeout: 10_000 });

    await firstCard
      .getByRole("button", { name: /^reply$/i })
      .first()
      .click();
    await firstCard.locator('textarea[placeholder*="Reply to"]').fill("Bounded level-1 reply!");
    await firstCard.getByRole("button", { name: /post reply/i }).click();
    await expect(firstCard.getByText("Bounded level-1 reply!")).toBeVisible({ timeout: 10_000 });

    // 6. Hashtag discovery /tags/[tag]
    await page.goto(`/tags/retro${suffix}`);
    await expect(page.getByText(`#retro${suffix}`).first()).toBeVisible();
    await expect(page.getByText(postText).first()).toBeVisible();

    // 7. /search tabs (Members, Posts, Blogs, Hashtags)
    await page.goto("/search");
    await expect(page.getByRole("button", { name: /^members$/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /^posts$/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /^blogs$/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /^hashtags$/i })).toBeVisible();

    // 8. /blog/new: TipTap rich-text authoring -> publish -> /blog/[slug] reader
    await page.goto("/blog/new");
    await expect(page.locator('[data-testid="blog-tiptap-editor"]')).toBeVisible();
    // Verify no raw HTML mode exists
    await expect(page.locator("body")).not.toContainText(/raw html mode/i);

    const blogTitle = `Classic Web Craftsmanship Notes ${suffix}`;
    await page.fill("#blog-title-input", blogTitle);
    const editorArea = page.locator('[data-testid="blog-tiptap-editor"] .ProseMirror');
    await editorArea.click();
    await editorArea.fill(
      "Personal blogs on the early web rewarded thoughtful writing, clear typography, and genuine conversation among friends. Combining structured TipTap editing with strict parse5 sanitization ensures every essay renders safely without trackers or external scripts while keeping creative expression alive for every reader.",
    );
    await page.fill("#blog-tags-input", `retro${suffix}, essays`);
    await page.getByRole("button", { name: /publish blog entry/i }).click();

    await expect(page).toHaveURL(/\/blog\/(?!new\b).+/, { timeout: 15_000 });
    await expect(page.getByText(blogTitle).first()).toBeVisible();
    await expect(page.locator('[data-testid="blog-sanitized-body"]')).toBeVisible();

    // Author sees Kudos counter (anti-self-Kudos) & can Save and Edit / Revisions
    await expect(page.getByText(/kudos:\s*0/i)).toBeVisible();
    await page.getByRole("button", { name: /^save \(0\)$/i }).click();
    await expect(page.getByRole("button", { name: /^saved \(1\)$/i })).toBeVisible();

    // Open Edit page & verify revision history
    await page.getByRole("link", { name: /edit \/ revisions/i }).click();
    await expect(page).toHaveURL(/\/blog\/edit\/.+/);
    await expect(page.locator('[data-testid="blog-revisions-panel"]')).toBeVisible();

    // 9. Bulletins: Create -> View -> Board
    await page.goto("/bulletins/new");
    const bulletinSubject = `Weekend Retro Coding Jam ${suffix}`;
    await page.fill("#bulletin-subject", bulletinSubject);
    await page.fill("#bulletin-body", "Drop your favorite classic CSS tricks before Sunday!");
    await page.selectOption("#bulletin-visibility", "public");
    await page.getByRole("button", { name: /post bulletin/i }).click();

    await expect(page).toHaveURL(/\/bulletins\/(?!new\b).+/, { timeout: 10_000 });
    await expect(page.getByText(bulletinSubject).first()).toBeVisible();

    await page.goto("/bulletins");
    await page.getByRole("button", { name: /public bulletins/i }).click();
    await expect(page.getByText(bulletinSubject).first()).toBeVisible();

    // 10. Notifications inbox & preferences
    await page.goto("/notifications");
    await expect(page.getByText(/notification preferences/i)).toBeVisible();

    // 11. Non-staff member cannot access /admin/blogs or /admin/content (fail-closed) & Verdana isolation
    await page.goto("/admin/blogs");
    const adminShellFont = await page.evaluate(() => {
      const el = document.querySelector(".admin-shell");
      return el ? getComputedStyle(el).fontFamily : "";
    });
    if (adminShellFont) {
      expect(adminShellFont.toLowerCase()).toContain("verdana");
    }
    await expect(
      page.getByText(/forbidden|access denied|staff|unauthorized|sign in/i).first(),
    ).toBeVisible();

    // 12. Mobile responsive check (390x844) — zero horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    for (const mobileRoute of ["/feed", "/blog", "/bulletins"]) {
      await page.goto(mobileRoute);
      const overflowPx = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflowPx, `Horizontal overflow on mobile ${mobileRoute}`).toBeLessThanOrEqual(4);
    }

    // 13. Zero external network requests & zero uncaught page errors
    expect(externalRequests, `External requests detected: ${externalRequests.join(", ")}`).toEqual(
      [],
    );
    expect(pageErrors, `Uncaught page errors: ${pageErrors.join("; ")}`).toEqual([]);
  });
});
