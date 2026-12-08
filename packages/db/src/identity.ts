/**
 * Username / email normalisation rules (Phase 1B).
 * - Username: Unicode NFKC, trim, lower-case for uniqueness key; display form stored separately.
 * - Email: trim + lower-case only. No Gmail-dot or plus-alias provider merging.
 */

export function normalizeUsername(username: string): string {
  return username.normalize("NFKC").trim().toLowerCase();
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export const USERNAME_PATTERN = /^[a-zA-Z0-9_]{3,32}$/;

export function isValidUsernameFormat(username: string): boolean {
  return USERNAME_PATTERN.test(username.normalize("NFKC").trim());
}
