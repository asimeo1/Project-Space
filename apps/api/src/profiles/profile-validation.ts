import { HttpStatus } from "@nestjs/common";
import {
  STANDARD_PROFILE_SECTION_KEYS,
  type ProfileRevisionSnapshot,
  type StandardProfileSectionKey,
} from "@retro-social/db";
import { AuthApiError } from "../auth/auth.errors.js";

export const SOCIAL_HANDLE_PLATFORMS = ["instagram", "tiktok", "discord"] as const;
export type SocialHandlePlatform = (typeof SOCIAL_HANDLE_PLATFORMS)[number];

export const STANDARD_SECTION_TITLES: Record<StandardProfileSectionKey, string> = {
  interests: "General Interests",
  hobbies: "Hobbies",
  music: "Music",
  movies: "Movies",
  television: "Television",
  books: "Books",
  gaming: "Gaming",
  heroes: "Heroes",
};

export interface ProfileSectionInput {
  sectionKey: StandardProfileSectionKey;
  title: string;
  bodyText: string;
  displayOrder: number;
}

export interface ProfileSocialHandleInput {
  platform: SocialHandlePlatform;
  handleValue: string;
  canonicalUrl: string | null;
}

export type ValidatedProfileSnapshot = ProfileRevisionSnapshot;

export const PROFILE_FIELD_LIMITS = {
  displayName: 64,
  headline: 140,
  mood: 64,
  personalQuote: 240,
  aboutMe: 4000,
  whoIdLikeToMeet: 2000,
  sectionBody: 2000,
  handleValue: 64,
} as const;

const RAW_HTML_OR_SCRIPT_PATTERN =
  /<\s*\/?\s*(?:script|style|iframe|object|embed|svg|math|form|input|button|link|meta|base|img|a|div|span|body|html)\b|javascript\s*:|vbscript\s*:|data\s*:\s*text\/html|on[a-z]+\s*=/i;

function hasDisallowedControlChars(input: string): boolean {
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (
      (code >= 0x00 && code <= 0x08) ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0x7f
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Validate plain-text standard profile fields (Phase 3 Standard Profile — REQ-PROF-002).
 * Rejects raw HTML/script/style/event-handler payloads so ordinary fields stay safe plain text.
 * Full sandboxed HTML/CSS customisation belongs strictly to Phase 4!
 */
export function sanitizePlainTextField(
  fieldName: string,
  value: string | null | undefined,
  maxLength: number,
  options?: { allowNewlines?: boolean },
): string {
  if (value === undefined || value === null) return "";
  let normalized = value.replace(/\r\n/g, "\n").trim();
  if (!options?.allowNewlines) {
    normalized = normalized.replace(/[\r\n]+/g, " ").replace(/\s{2,}/g, " ");
  }
  if (normalized.length === 0) return "";
  if (hasDisallowedControlChars(normalized)) {
    throw new AuthApiError({
      statusCode: HttpStatus.BAD_REQUEST,
      code: "PROFILE_INVALID_TEXT",
      message: `${fieldName} contains unsupported control characters.`,
    });
  }
  if (normalized.length > maxLength) {
    throw new AuthApiError({
      statusCode: HttpStatus.BAD_REQUEST,
      code: "PROFILE_FIELD_TOO_LONG",
      message: `${fieldName} must be at most ${maxLength} characters.`,
    });
  }
  if (RAW_HTML_OR_SCRIPT_PATTERN.test(normalized)) {
    throw new AuthApiError({
      statusCode: HttpStatus.BAD_REQUEST,
      code: "PROFILE_PLAIN_TEXT_ONLY",
      message: `${fieldName} accepts plain text only; raw HTML, scripts, or CSS are not permitted in standard profile fields.`,
    });
  }
  return normalized;
}

/**
 * Validate and normalize external social handles (`REQ-PROF-004`):
 * - Instagram: handle or `https://(www.)instagram.com/<handle>` -> canonical `https://instagram.com/<handle>`
 * - TikTok: handle or `https://(www.)tiktok.com/@<handle>` -> canonical `https://www.tiktok.com/@<handle>`
 * - Discord: handle ONLY (strictly rejects `discord.gg`, `discord.com/invite`, or ANY URL!)
 */
export function validateAndNormalizeSocialHandle(input: {
  platform: string;
  handleValue: string;
}): ProfileSocialHandleInput {
  const platform = input.platform.trim().toLowerCase() as SocialHandlePlatform;
  if (!SOCIAL_HANDLE_PLATFORMS.includes(platform)) {
    throw new AuthApiError({
      statusCode: HttpStatus.BAD_REQUEST,
      code: "SOCIAL_HANDLE_UNSUPPORTED_PLATFORM",
      message: "Only Instagram, TikTok, and Discord handles are supported.",
    });
  }

  let raw = input.handleValue.trim();
  if (!raw || raw.length > 200 || hasDisallowedControlChars(raw)) {
    throw new AuthApiError({
      statusCode: HttpStatus.BAD_REQUEST,
      code: "SOCIAL_HANDLE_INVALID",
      message: `Invalid ${platform} handle.`,
    });
  }

  if (platform === "discord") {
    if (
      /https?:\/\//i.test(raw) ||
      /discord\.gg/i.test(raw) ||
      /discord(?:app)?\.com/i.test(raw) ||
      raw.includes("/") ||
      raw.includes("?")
    ) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "DISCORD_INVITE_NOT_ALLOWED",
        message:
          "Discord supports plain usernames/handles only — server invites and URLs are not allowed.",
      });
    }
    raw = raw.replace(/^@/, "");
    if (!/^[a-zA-Z0-9._]{2,32}(?:#[0-9]{4})?$/.test(raw) || raw.includes("..")) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "SOCIAL_HANDLE_INVALID",
        message: "Enter a valid Discord username (2-32 letters, numbers, underscores, or periods).",
      });
    }
    return {
      platform: "discord",
      handleValue: raw,
      canonicalUrl: null,
    };
  }

  if (platform === "instagram") {
    const urlMatch = raw.match(
      /^https?:\/\/(?:www\.)?instagram\.com\/([a-zA-Z0-9._]{1,30})\/?(?:\?.*)?$/i,
    );
    const handle = (urlMatch ? urlMatch[1]! : raw.replace(/^@/, "")).trim();
    if (
      !/^[a-zA-Z0-9._]{1,30}$/.test(handle) ||
      handle.startsWith(".") ||
      handle.endsWith(".") ||
      handle.includes("..")
    ) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "SOCIAL_HANDLE_INVALID",
        message: "Enter a valid Instagram username or https://instagram.com/<username> URL.",
      });
    }
    return {
      platform: "instagram",
      handleValue: handle,
      canonicalUrl: `https://instagram.com/${handle}`,
    };
  }

  const urlMatch = raw.match(
    /^https?:\/\/(?:www\.)?tiktok\.com\/@([a-zA-Z0-9._]{2,24})\/?(?:\?.*)?$/i,
  );
  const handle = (urlMatch ? urlMatch[1]! : raw.replace(/^@/, "")).trim();
  if (!/^[a-zA-Z0-9._]{2,24}$/.test(handle) || handle.endsWith(".") || handle.includes("..")) {
    throw new AuthApiError({
      statusCode: HttpStatus.BAD_REQUEST,
      code: "SOCIAL_HANDLE_INVALID",
      message: "Enter a valid TikTok username or https://www.tiktok.com/@<username> URL.",
    });
  }
  return {
    platform: "tiktok",
    handleValue: handle,
    canonicalUrl: `https://www.tiktok.com/@${handle}`,
  };
}

export function validateProfileSections(
  rawSections: ReadonlyArray<{ sectionKey: string; bodyText: string }> | undefined,
): ProfileSectionInput[] {
  if (!rawSections || rawSections.length === 0) return [];
  const seen = new Set<StandardProfileSectionKey>();
  const validated: ProfileSectionInput[] = [];

  for (const item of rawSections) {
    const key = item.sectionKey.trim().toLowerCase() as StandardProfileSectionKey;
    if (!STANDARD_PROFILE_SECTION_KEYS.includes(key)) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "PROFILE_INVALID_SECTION_KEY",
        message: `Unsupported profile section key "${item.sectionKey}".`,
      });
    }
    if (seen.has(key)) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "PROFILE_DUPLICATE_SECTION",
        message: `Duplicate profile section "${key}".`,
      });
    }
    seen.add(key);
    const body = sanitizePlainTextField(key, item.bodyText, PROFILE_FIELD_LIMITS.sectionBody, {
      allowNewlines: true,
    });
    if (body) {
      validated.push({
        sectionKey: key,
        title: STANDARD_SECTION_TITLES[key],
        bodyText: body,
        displayOrder: STANDARD_PROFILE_SECTION_KEYS.indexOf(key),
      });
    }
  }
  return validated;
}

export function validateProfileSocialHandles(
  rawHandles: ReadonlyArray<{ platform: string; handleValue: string }> | undefined,
): ProfileSocialHandleInput[] {
  if (!rawHandles || rawHandles.length === 0) return [];
  const seen = new Set<SocialHandlePlatform>();
  const validated: ProfileSocialHandleInput[] = [];
  for (const item of rawHandles) {
    if (!item.handleValue || item.handleValue.trim().length === 0) continue;
    const normalized = validateAndNormalizeSocialHandle(item);
    if (seen.has(normalized.platform)) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "SOCIAL_HANDLE_DUPLICATE_PLATFORM",
        message: `Only one ${normalized.platform} handle may be configured.`,
      });
    }
    seen.add(normalized.platform);
    validated.push(normalized);
  }
  return validated;
}

/**
 * Combine all profile snapshot text fields into a single canonical moderation payload so
 * every field (`displayName`, `headline`, `mood`, `quote`, `aboutMe`, `whoIdLikeToMeet`,
 * sections, and social handles) is evaluated through Phase 2 Universal Moderation!
 */
export function buildProfileModerationText(snapshot: ValidatedProfileSnapshot): string {
  const parts: string[] = [];
  if (snapshot.displayName) parts.push(`Display Name: ${snapshot.displayName}`);
  if (snapshot.headline) parts.push(`Headline: ${snapshot.headline}`);
  if (snapshot.mood) parts.push(`Mood: ${snapshot.mood}`);
  if (snapshot.personalQuote) parts.push(`Quote: ${snapshot.personalQuote}`);
  if (snapshot.aboutMe) parts.push(`About Me:\n${snapshot.aboutMe}`);
  if (snapshot.whoIdLikeToMeet) parts.push(`Who I'd Like to Meet:\n${snapshot.whoIdLikeToMeet}`);
  for (const sec of snapshot.sections) {
    parts.push(`${sec.title}:\n${sec.bodyText}`);
  }
  for (const h of snapshot.socialHandles) {
    parts.push(`Social ${h.platform}: ${h.handleValue}`);
  }
  return parts.join("\n\n") || "(empty profile update)";
}

/**
 * Deterministic New Member completion check (`REQ-LAND-008`, `PROFILE-NEW-MEMBER-COMPLETION`):
 * Requires approved non-default avatar, non-empty approved About Me (>= 10 chars),
 * and at least one approved interest/profile section.
 */
export function isProfileCompleteForShowcase(params: {
  avatarMediaId: string | null;
  aboutMe: string | null;
  sectionCount: number;
}): boolean {
  return (
    Boolean(params.avatarMediaId) &&
    Boolean(params.aboutMe && params.aboutMe.trim().length >= 10) &&
    params.sectionCount >= 1
  );
}
