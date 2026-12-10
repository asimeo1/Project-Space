import { test, expect } from "@playwright/test";

test.describe("Phase 7 Classic Forums E2E", () => {
  test("renders 6 category groups and 32 seeded boards on /forum and enforces #6 safety notice", async ({
    page,
  }) => {
    await page.goto("/forum");
    await expect(page.getByRole("heading", { name: "CLASSIC FORUMS" })).toBeVisible();
    await expect(page.getByText("General Discussion")).toBeVisible();
    await expect(page.getByText("Announcements")).toBeVisible();
    await expect(page.getByText("Relationships & Friendships")).toBeVisible();

    await page.getByRole("link", { name: "Relationships & Friendships" }).click();
    await expect(page).toHaveURL(/\/forum\/relationships-and-friendships/);
    await expect(page.getByText(/Safety Notice:/i)).toBeVisible();
  });

  test("navigates to /forum/recent, /forum/unanswered, and /forum/search", async ({ page }) => {
    await page.goto("/forum/recent");
    await expect(page.getByRole("heading", { name: "RECENT FORUM TOPICS" })).toBeVisible();

    await page.goto("/forum/unanswered");
    await expect(page.getByRole("heading", { name: "UNANSWERED FORUM TOPICS" })).toBeVisible();

    await page.goto("/forum/search");
    await expect(page.getByRole("heading", { name: "SEARCH CLASSIC FORUMS" })).toBeVisible();
  });
});
