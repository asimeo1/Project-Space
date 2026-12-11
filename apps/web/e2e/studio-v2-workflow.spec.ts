import { expect, test } from "@playwright/test";
import {
  compileCanonicalModuleCss,
  validateAndCompileProfileLayoutV2,
} from "@retro-social/moderation";
import {
  createDefaultProfileLayoutDocument,
  createDefaultProfileLayoutDocumentV2,
  CURATED_STUDIO_FONTS,
  DECORATIVE_PLACEMENT_ZONES,
  PROFILE_MODULE_REGISTRY,
  PROTECTED_HOST_SECTIONS,
  STUDIO_BUDGETS,
  type ProfileLayoutDocumentV1,
  type ProfileLayoutDocumentV2,
} from "@retro-social/shared";

const BASE_URL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000";

test.describe("Phase 9.5 Acceptance — End-to-End Profile Studio Creative Workflow", () => {
  test("authenticated member builds, saves, reloads, previews, publishes, restores & resets a full Schema V2 modular personal website through Profile Studio UI", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });

    // Stateful in-memory backend backing all Studio + Portfolio + Translation endpoints
    let draftVersion = 1;
    let draftDocV1: ProfileLayoutDocumentV1 = createDefaultProfileLayoutDocument();
    let draftDocV2: ProfileLayoutDocumentV2 | null = null;
    let publishedRevisionNumber = 0;
    let activeRevisionId: string | null = null;
    const revisions: Array<{
      id: string;
      revisionNumber: number;
      status: string;
      changeSummary: string;
      documentV1: ProfileLayoutDocumentV1;
      documentV2: ProfileLayoutDocumentV2 | null;
      createdAt: string;
    }> = [];

    const collections: Array<{
      id: string;
      slug: string;
      discipline: string;
      title: string;
      description: string;
      locale: string;
      visibility: string;
      defaultPreset: string;
      sortMode: string;
      displayOrder: number;
      status: string;
      items: Array<Record<string, unknown>>;
    }> = [];

    const translations: Array<{
      locale: string;
      headline: string;
      aboutMe: string;
      whoIdLikeToMeet: string;
      customNavLabelsJson: Record<string, string>;
    }> = [];

    const approvedMedia = [
      {
        id: "11111111-1111-4111-8111-111111111111",
        originalFilename: "illustration-moonlight.png",
        detectedMime: "image/png",
        mediaKind: "image",
        width: 800,
        height: 600,
        durationMs: null,
        isAnimated: false,
        createdAt: new Date().toISOString(),
      },
      {
        id: "22222222-2222-4222-8222-222222222222",
        originalFilename: "voice-reel-en-jp.wav",
        detectedMime: "audio/wav",
        mediaKind: "audio",
        width: null,
        height: null,
        durationMs: 32000,
        isAnimated: false,
        createdAt: new Date().toISOString(),
      },
    ];

    const csrfToken = "studio-e2e-csrf-token";

    await page.route("**/api/**", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const p = url.pathname;
      const method = req.method();

      const json = (body: unknown, status = 200) =>
        route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

      if (p === "/api/session" || p === "/api/auth/session") {
        return json({
          authenticated: true,
          account: {
            id: "u-creator",
            username: "creator_studio",
            displayName: "Creator Studio",
            emailVerified: true,
            roles: ["member"],
            permissions: [],
          },
          csrfToken,
        });
      }

      if (p === "/api/profile/studio/state" && method === "GET") {
        return json({
          draft: {
            draftVersion,
            document: draftDocV1,
            documentV2: draftDocV2,
            htmlSource: "<div>Studio draft</div>",
            cssSource: draftDocV2?.customCss ?? "",
            editorMode: "visual",
            syncTier: 1,
            diagnostics: [],
            lastSavedAt: new Date().toISOString(),
          },
          published: {
            isCustomLayoutActive: activeRevisionId !== null,
            activeRevisionId,
            publishedRevisionNumber,
            lastPublishedAt: activeRevisionId ? new Date().toISOString() : null,
            fallbackEnforcedReason: null,
          },
          pendingRevision: null,
          securityPolicyVersion: "studio-sec-v1",
          budgets: STUDIO_BUDGETS,
          curatedFonts: CURATED_STUDIO_FONTS,
          decorativeZones: DECORATIVE_PLACEMENT_ZONES,
          protectedHostSections: PROTECTED_HOST_SECTIONS,
        });
      }

      if (p === "/api/profile/studio/draft" && method === "PUT") {
        const body = req.postDataJSON() as {
          document: ProfileLayoutDocumentV1;
          documentV2?: ProfileLayoutDocumentV2;
        };
        draftVersion += 1;
        draftDocV1 = body.document;
        let diagnostics: unknown[] = [];
        if (body.documentV2) {
          const validated = validateAndCompileProfileLayoutV2(body.documentV2);
          draftDocV2 = validated.document;
          diagnostics = validated.compileResult.diagnostics;
        }
        return json({
          draftVersion,
          document: draftDocV1,
          documentV2: draftDocV2,
          htmlSource: "<div>Studio draft</div>",
          cssSource: draftDocV2?.customCss ?? "",
          editorMode: "visual",
          syncTier: 1,
          diagnostics,
          lastSavedAt: new Date().toISOString(),
        });
      }

      if (p === "/api/profile/studio/preview" && method === "POST") {
        return json({
          sandboxRenderUrl: "about:blank",
          expiresAt: new Date(Date.now() + 600_000).toISOString(),
          securityPolicyVersion: "studio-sec-v1",
          contentHash: "hash-preview",
          diagnostics: [],
          unapprovedMediaIds: [],
        });
      }

      if (p === "/api/profile/studio/publish" && method === "POST") {
        const body = req.postDataJSON() as {
          document?: ProfileLayoutDocumentV1;
          documentV2?: ProfileLayoutDocumentV2;
          changeSummary?: string;
        };
        publishedRevisionNumber += 1;
        const revId = `rev-${publishedRevisionNumber}`;
        const validatedV2 = body.documentV2
          ? validateAndCompileProfileLayoutV2(body.documentV2).document
          : draftDocV2;
        revisions.unshift({
          id: revId,
          revisionNumber: publishedRevisionNumber,
          status: "approved",
          changeSummary: body.changeSummary ?? `Rev #${publishedRevisionNumber}`,
          documentV1: structuredClone(body.document ?? draftDocV1),
          documentV2: validatedV2 ? structuredClone(validatedV2) : null,
          createdAt: new Date().toISOString(),
        });
        activeRevisionId = revId;
        draftDocV2 = validatedV2;
        return json({
          revisionId: revId,
          revisionNumber: publishedRevisionNumber,
          moderationItemId: `mod-${revId}`,
          moderationState: "approved",
          published: true,
          securityPolicyVersion: "studio-sec-v1",
          diagnostics: [],
        });
      }

      if (p === "/api/profile/studio/revisions" && method === "GET") {
        return json({
          activeRevisionId,
          items: revisions.map((r) => ({
            id: r.id,
            revisionNumber: r.revisionNumber,
            status: r.status,
            isActive: r.id === activeRevisionId,
            securityPolicyVersion: "studio-sec-v1",
            changeSummary: r.changeSummary,
            moderationItemId: `mod-${r.id}`,
            publishedAt: r.createdAt,
            createdAt: r.createdAt,
          })),
        });
      }

      if (p.startsWith("/api/profile/studio/revisions/") && p.endsWith("/restore")) {
        const revId = p.split("/")[5];
        const target = revisions.find((r) => r.id === revId);
        if (!target) return json({ code: "NOT_FOUND", message: "Missing revision" }, 404);
        publishedRevisionNumber += 1;
        const nextId = `rev-${publishedRevisionNumber}`;
        draftDocV1 = structuredClone(target.documentV1);
        draftDocV2 = target.documentV2 ? structuredClone(target.documentV2) : null;
        revisions.unshift({
          id: nextId,
          revisionNumber: publishedRevisionNumber,
          status: "approved",
          changeSummary: `Restored from #${target.revisionNumber}`,
          documentV1: structuredClone(draftDocV1),
          documentV2: draftDocV2 ? structuredClone(draftDocV2) : null,
          createdAt: new Date().toISOString(),
        });
        activeRevisionId = nextId;
        return json({
          revisionId: nextId,
          revisionNumber: publishedRevisionNumber,
          moderationState: "approved",
          published: true,
        });
      }

      if (p === "/api/profile/studio/reset-default" && method === "POST") {
        activeRevisionId = null;
        draftDocV2 = null;
        draftDocV1 = createDefaultProfileLayoutDocument();
        draftVersion += 1;
        return json({
          isCustomLayoutActive: false,
          resetDraft: true,
          draftVersion,
          preservedRevisionsCount: revisions.length,
        });
      }

      if (p === "/api/profile/studio/modules/compile-css" && method === "POST") {
        const body = req.postDataJSON() as { cssSource: string; instanceIds: string[] };
        const compiled = compileCanonicalModuleCss(body.cssSource, new Set(body.instanceIds));
        return json(compiled);
      }

      if (p === "/api/profile/studio/modules/catalog") {
        return json({ items: PROFILE_MODULE_REGISTRY, disciplines: {} });
      }

      if (p === "/api/profile/studio/assets" || p === "/api/profile/studio/media") {
        return json({ items: [], total: 0 });
      }

      if (p === "/api/portfolio/my/collections" && method === "GET") {
        return json({ items: collections });
      }

      if (p === "/api/portfolio/my/media" && method === "GET") {
        return json({ items: approvedMedia });
      }

      if (p === "/api/portfolio/collections" && method === "POST") {
        const body = req.postDataJSON() as Record<string, string>;
        const col = {
          id: `col-${collections.length + 1}`,
          slug: body.slug ?? "col",
          discipline: body.discipline ?? "art_gallery",
          title: body.title ?? "Untitled",
          description: body.description ?? "",
          locale: body.locale ?? "en",
          visibility: body.visibility ?? "public",
          defaultPreset: body.defaultPreset ?? "six_artwork_showcase",
          sortMode: "manual",
          displayOrder: collections.length,
          status: "approved",
          items: [],
        };
        collections.push(col);
        return json({ collection: col, moderationStatus: "approved" }, 201);
      }

      if (p === "/api/portfolio/items" && method === "POST") {
        const body = req.postDataJSON() as Record<string, unknown>;
        const col = collections.find((c) => c.id === body.collectionId);
        if (!col) return json({ code: "NOT_FOUND", message: "Collection not found" }, 404);
        const item = {
          id: `item-${col.items.length + 1}`,
          collectionId: col.id,
          discipline: col.discipline,
          title: body.title,
          description: body.description ?? "",
          locale: body.locale ?? "en",
          isFeatured: false,
          displayOrder: col.items.length,
          createdYearMonth: "2026-12",
          toolsTagsJson: [],
          creditsText: "",
          rightsDeclaration: "original_creator",
          metadataJsonb: body.metadata ?? {},
          viewCount: 0,
          favoriteCount: 0,
          status: "approved",
          createdAt: new Date().toISOString(),
          media: [],
        };
        col.items.push(item);
        return json({ item, moderationStatus: "approved" }, 201);
      }

      if (p.startsWith("/api/profile/translations/") && method === "PUT") {
        const locale = p.split("/").pop()!;
        const body = req.postDataJSON() as Record<string, string>;
        const entry = {
          locale,
          headline: body.headline ?? "",
          aboutMe: body.aboutMe ?? "",
          whoIdLikeToMeet: body.whoIdLikeToMeet ?? "",
          customNavLabelsJson: {},
        };
        const idx = translations.findIndex((t) => t.locale === locale);
        if (idx >= 0) translations[idx] = entry;
        else translations.push(entry);
        return json({ translation: entry, moderationStatus: "approved" });
      }

      if (p === "/api/users/creator_studio") {
        return json({
          user: {
            id: "u-creator",
            username: "creator_studio",
            displayName: "Creator Studio",
            memberSince: "2025-09-01T00:00:00.000Z",
          },
          profile: {
            headline: "Artist & Voice Actor",
            aboutMe: "Hand-crafted modular personal profile.",
            whoIdLikeToMeet: "Fellow illustrators and audio engineers.",
            personalQuote: "Built through Profile Studio UI.",
            mood: "Creative",
            avatarMediaId: null,
            bannerMediaId: null,
            isOnline: true,
            lastOnlineAt: new Date().toISOString(),
            profileViewCount: 12,
            sections: [{ sectionKey: "interests", bodyText: "Drawing, Audio, Retro Web" }],
            socialHandles: [],
          },
          social: {
            friendsCount: 2,
            mutualFriendsCount: 0,
            topFriends: [],
          },
          progression: {
            visible: true,
            currentLevel: 5,
            totalXp: 1200,
            progressPercent: 40,
            achievementsEarnedCount: 3,
            rank: { name: "Creator", colorHex: "#184682", artworkUrl: null },
            featuredAchievements: [],
          },
          viewerRelation: {
            isAuthenticated: true,
            isOwner: true,
            friendStatus: "none",
            pendingRequestId: null,
            isFavorite: false,
            canSendPrivateMail: false,
            canStartInstantMessage: false,
            canInviteToGroup: false,
            canInviteToCommunity: false,
            restrictionReasonCode: null,
          },
        });
      }

      if (p === "/api/users/creator_studio/layout") {
        const active = revisions.find((r) => r.id === activeRevisionId);
        if (!active || !active.documentV2) {
          return json({
            hasCustomLayout: false,
            sandboxRenderUrl: null,
            revisionNumber: null,
            securityPolicyVersion: "studio-sec-v1",
          });
        }
        const compiled = compileCanonicalModuleCss(
          active.documentV2.customCss ?? "",
          new Set(active.documentV2.modules.map((m) => m.instanceId)),
        );
        return json({
          hasCustomLayout: true,
          sandboxRenderUrl: null,
          revisionNumber: active.revisionNumber,
          securityPolicyVersion: "studio-sec-v1",
          layoutV2: active.documentV2,
          compiledModuleStyles: compiled.compiledStylesByInstance,
          canvasBackground: {
            pageBackgroundColor: active.documentV2.theme.pageBackgroundColor,
            pageBackgroundGradient: active.documentV2.theme.pageBackgroundGradient ?? null,
            pageBackgroundRepeat: active.documentV2.theme.pageBackgroundRepeat ?? "repeat",
            pageBackgroundSize: "auto",
          },
        });
      }

      if (p === "/api/users/creator_studio/translations") {
        return json({ items: translations });
      }

      if (p === "/api/users/creator_studio/portfolio/collections") {
        return json({ items: collections });
      }

      if (
        p.startsWith("/api/users/creator_studio/portfolio/collections/") &&
        p.endsWith("/items")
      ) {
        const slug = p.split("/")[6];
        const col = collections.find((c) => c.slug === slug);
        if (!col) return json({ code: "NOT_FOUND", message: "Collection not found" }, 404);
        return json({ collection: col, items: col.items });
      }

      if (p === "/api/themes") {
        return json({ items: [] });
      }

      return json({ items: [] });
    });

    // 1. Open Profile Studio & launch Modular Personal Website Builder
    await page.goto(`${BASE_URL}/profile/studio`);
    await expect(page.getByTestId("toggle-modular-builder-btn")).toBeVisible({
      timeout: 15_000,
    });
    await page.getByTestId("toggle-modular-builder-btn").click();
    await expect(page.getByTestId("modular-studio-drawer")).toBeVisible();

    // 2. Customize full-width canvas & personal navigation
    await page.getByTestId("drawer-tab-canvas").click();
    await page.getByTestId("v2-canvas-bg-color").fill("#1f1638");
    await page.getByTestId("v2-nav-variant").selectOption("pills");

    // 3. Create 2 galleries (6-artwork + 2nd gallery) & a multilingual voice reel collection via UI
    await page.getByTestId("drawer-tab-portfolios").click();
    await page.getByTestId("portfolio-col-slug").fill("main-gallery");
    await page.getByTestId("portfolio-col-title").fill("Six Artwork Showcase");
    await page.getByTestId("portfolio-col-discipline").selectOption("art_gallery");
    await page.getByTestId("create-portfolio-col-btn").click();
    await expect(page.getByText(/Created collection "Six Artwork Showcase"/i)).toBeVisible();

    for (let i = 1; i <= 6; i++) {
      await page.getByTestId("portfolio-item-title").fill(`Artwork #${i}`);
      await page.getByTestId("portfolio-item-media").selectOption(approvedMedia[0]!.id);
      await page.getByTestId("create-portfolio-item-btn").click();
      await expect(page.getByText(`Added item "Artwork #${i}"`)).toBeVisible();
    }

    await page.getByTestId("portfolio-col-slug").fill("sketch-archive");
    await page.getByTestId("portfolio-col-title").fill("Sketch Archive");
    await page.getByTestId("portfolio-col-discipline").selectOption("art_gallery");
    await page.getByTestId("create-portfolio-col-btn").click();

    await page.getByTestId("portfolio-col-slug").fill("voice-reels");
    await page.getByTestId("portfolio-col-title").fill("Voice Acting Reels");
    await page.getByTestId("portfolio-col-discipline").selectOption("voice_reels");
    await page.getByTestId("create-portfolio-col-btn").click();
    await page.getByTestId("portfolio-item-title").fill("Bilingual Character Reel");
    await page.getByTestId("portfolio-item-media").selectOption(approvedMedia[1]!.id);
    await page.getByTestId("create-portfolio-item-btn").click();

    // 4. Edit Japanese translation & enable bilingual switcher
    await page.getByTestId("toggle-bilingual-ja").check();
    await page.getByTestId("drawer-tab-translations").click();
    await page.getByTestId("translation-locale-select").selectOption("ja");
    await page
      .getByTestId("translation-headline-input")
      .fill("イラストレーター・声優ポートフォリオ");
    await page.getByTestId("translation-about-input").fill("日本語プロフィール紹介文です。");
    await page.getByTestId("save-translation-btn").click();
    await expect(page.getByText(/Saved "ja" translation/i)).toBeVisible();

    // 5. Add a personal subpage ("Gallery"), add 2 Art Gallery modules + Voice Reels, duplicate, reorder, resize, attach rotated decoration, edit canonical CSS with line diagnostics
    await page.getByTestId("drawer-tab-layout").click();
    await page.getByTestId("new-subpage-input").fill("Gallery");
    await page.getByTestId("add-subpage-btn").click();
    await expect(page.getByTestId("subpage-tab-gallery")).toBeVisible();

    await page.getByTestId("open-module-catalog-btn").click();
    await page.getByTestId("add-module-art_gallery").click();
    await page.getByTestId("module-title-input").fill("Main 6-Art Gallery");
    await page.getByTestId("module-collection-slug-input").fill("main-gallery");
    await page.getByTestId("module-width-select").selectOption("full");

    // Duplicate to create second independently styled gallery
    await page.getByTestId("duplicate-module-btn").click();
    await page.getByTestId("module-title-input").fill("Sketch Archive Gallery");
    await page.getByTestId("module-collection-slug-input").fill("sketch-archive");

    // Reorder module up
    await page.getByTestId("move-module-up-btn").click();

    // Attach decoration with scale, rotation & offset
    await page.getByTestId("deco-anchor-select").selectOption("top_right");
    await page.getByTestId("deco-caption-input").fill("✦");
    await page.getByTestId("attach-decoration-btn").click();

    // Add Voice Reels module on Home page
    await page.getByTestId("subpage-tab-home").click();
    await page.getByTestId("open-module-catalog-btn").click();
    await page.getByTestId("add-module-voice_reels").click();
    await page.getByTestId("module-collection-slug-input").fill("voice-reels");

    // Test bidirectional CSS + line-level diagnostics for hostile CSS
    const blurbsBtn = page.getByTestId("select-module-mod_blurbs");
    if (await blurbsBtn.isVisible()) {
      await blurbsBtn.click();
    }
    await page
      .getByTestId("canonical-module-css-input")
      .fill(
        `.\\72 etro-header { display: none; }\n[data-ps-module="mod_blurbs"] {\n  background-color: #fef3c7;\n  position: fixed;\n}`,
      );
    await page.getByTestId("sync-canonical-css-btn").click();
    await expect(page.getByTestId("canonical-css-diagnostics")).toContainText("Line 1");
    await expect(page.getByTestId("canonical-css-diagnostics")).toContainText(
      "ESCAPED_SELECTOR_BLOCKED",
    );
    await expect(page.getByTestId("canonical-css-status")).toContainText("Synced 1 canonical rule");

    if (process.env.CAPTURE_STUDIO_PROOF === "1") {
      await page.screenshot({ path: "/tmp/studio-v2-editor.png", fullPage: true });
    }

    // 6. Save Draft, reload `/profile/studio`, verify V2 persisted across reload!
    await page.getByRole("button", { name: /^Save Draft$/i }).click();
    await expect(page.getByText(/Draft v2 saved/i)).toBeVisible();

    await page.reload();
    await page.getByTestId("toggle-modular-builder-btn").click();
    await expect(page.getByTestId("subpage-tab-gallery")).toBeVisible();

    // 7. Publish Revision #1 and verify rendered public profile + subpage + mobile no-overflow!
    await page.getByRole("button", { name: /Publish Layout/i }).click();
    await expect(page.getByText(/Published live as Revision #1/i)).toBeVisible();

    await page.goto(`${BASE_URL}/u/creator_studio`);
    await expect(page.getByTestId("personal-subpage-nav")).toBeVisible();
    await expect(page.getByTestId("modular-profile-renderer")).toBeVisible();

    // Navigate to subpage /u/creator_studio/p/gallery and verify 6 artworks + 2nd gallery
    await page.goto(`${BASE_URL}/u/creator_studio/p/gallery`);
    await expect(page.getByText("Main 6-Art Gallery")).toBeVisible();
    await expect(page.getByText("Sketch Archive Gallery")).toBeVisible();
    await expect(page.getByText("Artwork #6").first()).toBeVisible();

    // Verify mobile layout (390px) has ZERO horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(2);

    // 8. Return to Studio, publish Rev #2, restore Rev #1, then Reset to Standard Profile
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${BASE_URL}/profile/studio`);
    await page.getByRole("button", { name: /Publish Layout/i }).click();
    await expect(page.getByText(/Published live as Revision #2/i)).toBeVisible();

    await page.getByRole("button", { name: /History/i }).click();
    await page
      .getByRole("button", { name: /Restore/i })
      .last()
      .click();
    await expect(page.getByText(/Restored & published live as Revision #3/i)).toBeVisible();

    await page.getByRole("button", { name: /^Reset Default$/i }).click();
    await page.getByRole("button", { name: /Confirm Reset to Default/i }).click();
    await expect(page.getByText(/Custom layout deactivated/i)).toBeVisible();

    await page.goto(`${BASE_URL}/u/creator_studio`);
    await expect(page.getByTestId("personal-profile-canvas")).toHaveAttribute(
      "data-profile-theme-owner",
      "canonical-classic",
    );
  });
});
