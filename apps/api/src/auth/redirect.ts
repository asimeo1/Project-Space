/**
 * Safe relative-path redirect sanitizer preventing open redirects and scheme injection.
 * Only permits same-origin relative paths beginning with a single `/`.
 */
export function sanitizeSafeRedirectPath(
  target: string | undefined | null,
  fallback = "/",
): string {
  if (!target) return fallback;
  const trimmed = target.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    trimmed.includes("\\") ||
    /\p{Cc}/u.test(trimmed)
  ) {
    return fallback;
  }
  try {
    const parsed = new URL(trimmed, "https://project-space.invalid");
    if (parsed.origin !== "https://project-space.invalid") {
      return fallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

/**
 * Minimal, privacy-preserving browser & OS family summary for active session listings.
 * Explicitly avoids invasive device fingerprinting or exposing raw User-Agent strings.
 */
export function summarizeUserAgent(rawUserAgent: string | undefined | null): string {
  if (!rawUserAgent || !rawUserAgent.trim()) {
    return "Unknown browser";
  }
  const ua = rawUserAgent.slice(0, 512);

  let browser = "Browser";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/OPR\//i.test(ua)) browser = "Opera";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Chrome\//i.test(ua) && !/Chromium\//i.test(ua)) browser = "Chrome";
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = "Safari";

  let os = "Unknown OS";
  if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/Windows NT/i.test(ua)) os = "Windows";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  if (browser === "Browser" && os === "Unknown OS") {
    return "Unknown browser";
  }
  return `${browser} on ${os}`;
}
