import { normalizeEmail, normalizeUsername } from "@retro-social/db";

/**
 * Strict ASCII username policy (proposed default tracked in Decision Register `AUTH-USERNAME-POLICY`):
 * - 3..32 ASCII letters, digits, or underscores (`[a-zA-Z0-9_]`).
 * - Must start and end with an alphanumeric character (no leading/trailing `_`).
 * - No consecutive underscores (`__`).
 * - Rejects non-ASCII and visually confusable Unicode characters in usernames (checked pre- and post-NFKC);
 *   rich Unicode belongs to separate `display_name`.
 */
export const STRICT_ASCII_USERNAME_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9]|_(?!_)){1,30}[a-zA-Z0-9]$/;

export const RESERVED_EXACT_USERNAMES = new Set<string>([
  "admin",
  "administrator",
  "admins",
  "mod",
  "mods",
  "moderator",
  "moderators",
  "staff",
  "support",
  "help",
  "helpdesk",
  "security",
  "system",
  "sysadmin",
  "root",
  "owner",
  "founder",
  "official",
  "trust",
  "safety",
  "trustandsafety",
  "trust_and_safety",
  "abuse",
  "postmaster",
  "webmaster",
  "hostmaster",
  "noreply",
  "no_reply",
  "projectspace",
  "project_space",
  "retrosocial",
  "retro_social",
  "api",
  "www",
  "mail",
  "auth",
  "login",
  "logout",
  "register",
  "signup",
  "signin",
  "account",
  "accounts",
  "settings",
  "profile",
  "profiles",
  "user",
  "users",
  "me",
  "home",
  "explore",
  "browse",
  "search",
  "messages",
  "blog",
  "blogs",
  "bulletins",
  "forum",
  "forums",
  "group",
  "groups",
  "layouts",
  "assets",
  "leaderboards",
  "supporters",
  "about",
  "privacy",
  "terms",
  "rules",
  "legal",
  "appeals",
  "report",
  "reports",
  "null",
  "undefined",
  "anonymous",
  "deleted",
  "suspended",
  "unknown",
]);

/** Impersonation stems blocked as prefix or underscore-delimited segment. */
const IMPERSONATION_SEGMENTS = [
  "admin",
  "administrator",
  "moderator",
  "staff",
  "support",
  "security",
  "official",
  "system",
  "owner",
  "projectspace",
  "retrosocial",
  "trustandsafety",
] as const;

const CONTROL_OR_BIDI_RE = /[\p{Cc}\p{Cf}\u202A-\u202E\u2066-\u2069]/u;

// Practical RFC-compatible email syntax validation (single @, ASCII local/domain, valid TLD, <=254 chars)
const EMAIL_LOCAL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}$/;
const EMAIL_DOMAIN_LABEL_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;

export type UsernameValidationResult =
  | { ok: true; username: string; usernameNormalized: string }
  | {
      ok: false;
      code:
        | "USERNAME_INVALID_FORMAT"
        | "USERNAME_UNICODE_CONFUSABLE"
        | "USERNAME_RESERVED"
        | "USERNAME_IMPERSONATION";
      message: string;
    };

export function validateUsernameCandidate(raw: string): UsernameValidationResult {
  const trimmed = raw.trim();
  if (trimmed !== raw) {
    return {
      ok: false,
      code: "USERNAME_INVALID_FORMAT",
      message: "Username must not contain leading or trailing whitespace",
    };
  }

  // Reject any non-ASCII or NFKC-mutated characters before regex matching so homoglyphs
  // (e.g. Cyrillic 'а', fullwidth 'Ａ', compatibility ligatures) can never pass as ASCII.
  if (trimmed.normalize("NFKC") !== trimmed || /[^\x20-\x7E]/.test(trimmed)) {
    return {
      ok: false,
      code: "USERNAME_UNICODE_CONFUSABLE",
      message: "Username may contain only standard ASCII letters, digits, and underscores",
    };
  }

  if (!STRICT_ASCII_USERNAME_RE.test(trimmed)) {
    return {
      ok: false,
      code: "USERNAME_INVALID_FORMAT",
      message:
        "Username must be 3 to 32 ASCII letters, numbers, or single underscores and start/end with a letter or number",
    };
  }

  const normalized = normalizeUsername(trimmed);
  if (RESERVED_EXACT_USERNAMES.has(normalized)) {
    return {
      ok: false,
      code: "USERNAME_RESERVED",
      message: "This username is reserved",
    };
  }

  const segments = normalized.split("_");
  for (const seg of segments) {
    if (IMPERSONATION_SEGMENTS.some((stem) => seg === stem)) {
      return {
        ok: false,
        code: "USERNAME_IMPERSONATION",
        message: "Username cannot impersonate platform staff or system identities",
      };
    }
  }

  return { ok: true, username: trimmed, usernameNormalized: normalized };
}

export type DisplayNameValidationResult =
  { ok: true; displayName: string } | { ok: false; code: "DISPLAY_NAME_INVALID"; message: string };

export function validateDisplayName(raw: string): DisplayNameValidationResult {
  const normalized = raw.normalize("NFC").trim();
  const len = Array.from(normalized).length;
  if (len < 1 || len > 50) {
    return {
      ok: false,
      code: "DISPLAY_NAME_INVALID",
      message: "Display name must be between 1 and 50 characters",
    };
  }
  if (CONTROL_OR_BIDI_RE.test(normalized)) {
    return {
      ok: false,
      code: "DISPLAY_NAME_INVALID",
      message: "Display name contains disallowed control or formatting characters",
    };
  }
  return { ok: true, displayName: normalized };
}

export type EmailValidationResult =
  | { ok: true; email: string; emailNormalized: string }
  | { ok: false; code: "EMAIL_INVALID"; message: string };

/**
 * Validate and normalize email without provider-specific alias or dot merging.
 */
export function validateAndNormalizeEmail(raw: string): EmailValidationResult {
  const trimmed = raw.trim();
  if (trimmed.length < 5 || trimmed.length > 254 || CONTROL_OR_BIDI_RE.test(trimmed)) {
    return { ok: false, code: "EMAIL_INVALID", message: "Invalid email address" };
  }
  if (/\s/.test(trimmed)) {
    return { ok: false, code: "EMAIL_INVALID", message: "Invalid email address" };
  }
  const atIndex = trimmed.indexOf("@");
  if (atIndex <= 0 || atIndex !== trimmed.lastIndexOf("@")) {
    return { ok: false, code: "EMAIL_INVALID", message: "Invalid email address" };
  }

  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  if (
    !EMAIL_LOCAL_RE.test(local) ||
    local.startsWith(".") ||
    local.endsWith(".") ||
    local.includes("..")
  ) {
    return { ok: false, code: "EMAIL_INVALID", message: "Invalid email address" };
  }

  const labels = domain.split(".");
  if (
    domain.length > 253 ||
    labels.length < 2 ||
    labels.some((label) => !EMAIL_DOMAIN_LABEL_RE.test(label)) ||
    !/^[A-Za-z]{2,63}$/.test(labels[labels.length - 1]!)
  ) {
    return { ok: false, code: "EMAIL_INVALID", message: "Invalid email address" };
  }

  return {
    ok: true,
    email: trimmed,
    emailNormalized: normalizeEmail(trimmed),
  };
}

export type LoginIdentifier =
  { kind: "email"; normalized: string } | { kind: "username"; normalized: string };

/**
 * Unambiguously classify a login identifier as email or username.
 * `@` is disallowed in usernames, so presence of `@` routes strictly to email lookup.
 */
export function classifyLoginIdentifier(raw: string): LoginIdentifier | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 254 || CONTROL_OR_BIDI_RE.test(trimmed)) {
    return null;
  }
  if (trimmed.includes("@")) {
    const emailRes = validateAndNormalizeEmail(trimmed);
    return emailRes.ok ? { kind: "email", normalized: emailRes.emailNormalized } : null;
  }
  const userNormalized = normalizeUsername(trimmed);
  if (!STRICT_ASCII_USERNAME_RE.test(trimmed) || trimmed.normalize("NFKC") !== trimmed) {
    return null;
  }
  return { kind: "username", normalized: userNormalized };
}
