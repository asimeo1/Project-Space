import { describe, expect, it } from "vitest";
import {
  buildProfileModerationText,
  isProfileCompleteForShowcase,
  sanitizePlainTextField,
  validateAndNormalizeSocialHandle,
  validateProfileSections,
  validateProfileSocialHandles,
} from "./profile-validation.js";

describe("Phase 3 Profile Validation & Sanitization", () => {
  it("accepts clean plain-text fields and normalizes whitespace", () => {
    expect(sanitizePlainTextField("Headline", "  Hello   retro   world!  ", 140)).toBe(
      "Hello retro world!",
    );
    expect(
      sanitizePlainTextField("About Me", "Line 1\r\nLine 2 & friends", 4000, {
        allowNewlines: true,
      }),
    ).toBe("Line 1\nLine 2 & friends");
  });

  it("rejects raw HTML, scripts, styles, and event handlers in plain-text fields", () => {
    expect(() => sanitizePlainTextField("About Me", "<script>alert(1)</script>", 4000)).toThrow(
      /plain text only/i,
    );
    expect(() =>
      sanitizePlainTextField("Headline", "<style>body{display:none}</style>", 140),
    ).toThrow(/plain text only/i);
    expect(() => sanitizePlainTextField("Quote", "click javascript:alert(1)", 240)).toThrow(
      /plain text only/i,
    );
    expect(() => sanitizePlainTextField("About Me", "img onerror=alert(1)", 4000)).toThrow(
      /plain text only/i,
    );
  });

  it("validates Instagram and TikTok handles/URLs and strictly rejects Discord invites/URLs", () => {
    expect(
      validateAndNormalizeSocialHandle({
        platform: "instagram",
        handleValue: "https://www.instagram.com/Retro.User_99/?hl=en",
      }),
    ).toEqual({
      platform: "instagram",
      handleValue: "Retro.User_99",
      canonicalUrl: "https://instagram.com/Retro.User_99",
    });

    expect(
      validateAndNormalizeSocialHandle({
        platform: "tiktok",
        handleValue: "@retro_vibes",
      }),
    ).toEqual({
      platform: "tiktok",
      handleValue: "retro_vibes",
      canonicalUrl: "https://www.tiktok.com/@retro_vibes",
    });

    expect(
      validateAndNormalizeSocialHandle({
        platform: "discord",
        handleValue: "retro_member.05",
      }),
    ).toEqual({
      platform: "discord",
      handleValue: "retro_member.05",
      canonicalUrl: null,
    });

    expect(() =>
      validateAndNormalizeSocialHandle({
        platform: "discord",
        handleValue: "https://discord.gg/myserver",
      }),
    ).toThrow(/invites and URLs are not allowed/i);

    expect(() =>
      validateAndNormalizeSocialHandle({
        platform: "discord",
        handleValue: "discord.com/invite/abc123",
      }),
    ).toThrow(/invites and URLs are not allowed/i);
  });

  it("validates standard sections, deduplicates keys, and computes showcase completion", () => {
    const sections = validateProfileSections([
      { sectionKey: "music", bodyText: "Indie rock, synthwave, lo-fi" },
      { sectionKey: "gaming", bodyText: "Classic RPGs and co-op games" },
    ]);
    expect(sections).toHaveLength(2);
    expect(sections[0]?.title).toBe("Music");

    expect(() =>
      validateProfileSections([
        { sectionKey: "music", bodyText: "A" },
        { sectionKey: "music", bodyText: "B" },
      ]),
    ).toThrow(/Duplicate profile section/i);

    const handles = validateProfileSocialHandles([
      { platform: "instagram", handleValue: "retro_ig" },
    ]);
    const combined = buildProfileModerationText({
      displayName: "Retro Fan",
      headline: "Hello 2005",
      mood: "Nostalgic",
      personalQuote: "Stay classic",
      aboutMe: "Building classic web communities safely.",
      whoIdLikeToMeet: "Creative folks",
      sections,
      socialHandles: handles,
    });
    expect(combined).toContain("Music:");
    expect(combined).toContain("Social instagram: retro_ig");

    expect(
      isProfileCompleteForShowcase({
        avatarMediaId: "11111111-1111-4111-8111-111111111111",
        aboutMe: "Hello classic web community!",
        sectionCount: 1,
      }),
    ).toBe(true);

    expect(
      isProfileCompleteForShowcase({
        avatarMediaId: null,
        aboutMe: "Hello classic web community!",
        sectionCount: 1,
      }),
    ).toBe(false);
  });
});
