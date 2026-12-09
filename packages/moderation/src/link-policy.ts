/**
 * Universal Strict External-Link Allowlist Engine (Phase 2 Section 8, REQ-LINK-001).
 *
 * Security invariants:
 * - Permitted external destinations are strictly limited to explicitly approved Instagram,
 *   TikTok, and separately configured official platform pages.
 * - Zero arbitrary server-side HTTP fetching (immune to SSRF & tracking-resource injection).
 * - Rejects URL shorteners, Discord invites, Telegram, YouTube, IP literals, userinfo,
 *   non-https schemes, IDN/lookalike domains, open redirectors, encoded/obfuscated URLs,
 *   and misleading display-text links.
 * - Extracts links from plain text, Markdown, HTML attributes, and CSS `url(...)`/`@import`.
 */

export type LinkContextScope =
  "general_ugc" | "profile_social" | "layout_html_css" | "official_announcement";

export interface LinkAllowlistEntry {
  id: string;
  host: string; // canonical lowercase ASCII host, e.g. "www.instagram.com"
  allowedSchemes: readonly "https"[];
  allowedPathPrefixes: readonly string[]; // e.g. ["/"] or ["/p/", "/reel/"]
  disallowedPathPrefixes?: readonly string[];
  allowedContexts: readonly LinkContextScope[];
  enabled: boolean;
  label?: string;
}

export interface LinkEvaluationFinding {
  rawMatch: string;
  source: "text" | "markdown_href" | "html_attr" | "css_url" | "obfuscated_text";
  displayText?: string;
  parsedHost?: string;
  parsedScheme?: string;
  allowed: boolean;
  isInternalNativePath: boolean;
  reasonCode: string;
  matchedEntryId?: string;
}

export interface LinkPolicyAssessment {
  allowed: boolean;
  findings: LinkEvaluationFinding[];
  blockedFindings: LinkEvaluationFinding[];
  reasonCodes: string[];
}

export const DEFAULT_LINK_ALLOWLIST_ENTRIES: readonly LinkAllowlistEntry[] = [
  {
    id: "builtin-instagram-apex",
    host: "instagram.com",
    allowedSchemes: ["https"],
    allowedPathPrefixes: ["/"],
    disallowedPathPrefixes: ["/linkshim", "/accounts/login", "/l.php", "/redirect"],
    allowedContexts: ["general_ugc", "profile_social", "official_announcement"],
    enabled: true,
    label: "Official Instagram (apex)",
  },
  {
    id: "builtin-instagram-www",
    host: "www.instagram.com",
    allowedSchemes: ["https"],
    allowedPathPrefixes: ["/"],
    disallowedPathPrefixes: ["/linkshim", "/accounts/login", "/l.php", "/redirect"],
    allowedContexts: ["general_ugc", "profile_social", "official_announcement"],
    enabled: true,
    label: "Official Instagram (www)",
  },
  {
    id: "builtin-tiktok-apex",
    host: "tiktok.com",
    allowedSchemes: ["https"],
    allowedPathPrefixes: ["/"],
    disallowedPathPrefixes: ["/link/", "/redirect", "/t/"],
    allowedContexts: ["general_ugc", "profile_social", "official_announcement"],
    enabled: true,
    label: "Official TikTok (apex)",
  },
  {
    id: "builtin-tiktok-www",
    host: "www.tiktok.com",
    allowedSchemes: ["https"],
    allowedPathPrefixes: ["/"],
    disallowedPathPrefixes: ["/link/", "/redirect", "/t/"],
    allowedContexts: ["general_ugc", "profile_social", "official_announcement"],
    enabled: true,
    label: "Official TikTok (www)",
  },
] as const;

const KNOWN_URL_SHORTENERS = new Set([
  "bit.ly",
  "tinyurl.com",
  "t.co",
  "goo.gl",
  "ow.ly",
  "is.gd",
  "buff.ly",
  "adf.ly",
  "rb.gy",
  "rebrand.ly",
  "shorturl.at",
  "cutt.ly",
  "linktr.ee",
  "vm.tiktok.com",
  "vt.tiktok.com",
  "instagr.am",
  "youtu.be",
]);

const KNOWN_DISALLOWED_SOCIAL_HOSTS = new Set([
  "discord.gg",
  "discord.com",
  "discordapp.com",
  "t.me",
  "telegram.me",
  "telegram.org",
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "wa.me",
  "snapchat.com",
  "x.com",
  "twitter.com",
  "onlyfans.com",
]);

const REDIRECT_QUERY_KEYS = new Set([
  "next",
  "redirect",
  "redirect_uri",
  "redirect_url",
  "url",
  "u",
  "target",
  "dest",
  "destination",
  "continue",
  "return",
  "return_to",
  "goto",
]);

const MAX_LINK_INPUT_CHARS = 65_536;
const MAX_CANDIDATES_PER_EVALUATION = 100;

function isIpLiteralHost(hostname: string): boolean {
  const cleaned = hostname.replace(/^\[|\]$/g, "");
  // IPv6 literal
  if (cleaned.includes(":")) return true;
  // Standard IPv4 dotted quad
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(cleaned)) return true;
  // Decimal / hex / octal single-integer IPv4 obfuscation (e.g. 2130706433, 0x7f000001)
  if (/^(0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(cleaned)) return true;
  // Mixed octal/hex dotted notation
  if (/^(0x[0-9a-f]+|\d+)(\.(0x[0-9a-f]+|\d+)){1,3}$/i.test(cleaned)) return true;
  return false;
}

function isLocalOrInternalHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return (
    h === "localhost" ||
    h.endsWith(".localhost") ||
    h.endsWith(".local") ||
    h.endsWith(".internal") ||
    h === "metadata.google.internal" ||
    h === "169.254.169.254"
  );
}

function looksLikeAllowlistLookalike(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h.startsWith("xn--") || h.includes(".xn--")) {
    return true;
  }
  const allowedExact = new Set([
    "instagram.com",
    "www.instagram.com",
    "tiktok.com",
    "www.tiktok.com",
  ]);
  if (allowedExact.has(h)) return false;

  // Catch instagram-verify.com, login.instagram.com.evil.com, 1nstagram.com, t1ktok.com
  const normalizedLookalike = h
    .replaceAll("1", "i")
    .replaceAll("0", "o")
    .replaceAll("3", "e")
    .replaceAll("5", "s");
  if (
    normalizedLookalike.includes("instagram") ||
    normalizedLookalike.includes("tiktok") ||
    normalizedLookalike.includes("instagr")
  ) {
    return true;
  }
  return false;
}

function hasControlOrInvalidUrlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f || code === 0x5c) {
      return true;
    }
  }
  return false;
}

function decodeUpToTwice(raw: string): string {
  let cur = raw;
  for (let i = 0; i < 2; i++) {
    try {
      const dec = decodeURIComponent(cur);
      if (dec === cur) break;
      cur = dec;
    } catch {
      break;
    }
  }
  return cur;
}

/**
 * Validate a single URL candidate strictly against context-specific allowlist entries.
 */
export function evaluateSingleUrl(input: {
  rawUrl: string;
  source: LinkEvaluationFinding["source"];
  displayText?: string;
  context: LinkContextScope;
  allowlistEntries: readonly LinkAllowlistEntry[];
  officialPlatformHosts?: readonly string[];
}): LinkEvaluationFinding {
  const trimmed = input.rawUrl.trim().replace(/[),.;!?]+$/, "");

  // Reject control chars, whitespace inside URLs, or backslashes (parser differentials).
  if (hasControlOrInvalidUrlChar(trimmed)) {
    return {
      rawMatch: input.rawUrl,
      source: input.source,
      ...(input.displayText ? { displayText: input.displayText } : {}),
      allowed: false,
      isInternalNativePath: false,
      reasonCode: "malformed_url_characters",
    };
  }

  // Distinguish native internal relative navigation paths ("/help", "/about") from protocol-relative ("//evil.com").
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    const decodedPath = decodeUpToTwice(trimmed).toLowerCase();
    if (decodedPath.includes("http://") || decodedPath.includes("https://")) {
      return {
        rawMatch: input.rawUrl,
        source: input.source,
        allowed: false,
        isInternalNativePath: false,
        reasonCode: "nested_redirect_in_relative_path",
      };
    }
    return {
      rawMatch: input.rawUrl,
      source: input.source,
      allowed: input.context !== "layout_html_css",
      isInternalNativePath: true,
      reasonCode:
        input.context === "layout_html_css"
          ? "layout_external_or_unapproved_url_blocked"
          : "native_internal_path_allowed",
    };
  }

  // Reject protocol-relative URLs (e.g. //evil.example)
  if (trimmed.startsWith("//")) {
    return {
      rawMatch: input.rawUrl,
      source: input.source,
      allowed: false,
      isInternalNativePath: false,
      reasonCode: "protocol_relative_url_blocked",
    };
  }

  // De-obfuscate common evasion tricks (hxxp://, hxxps://, [.], (dot)) BEFORE parsing.
  const deobfuscated = trimmed
    .replace(/^hxxps:\/\//i, "https://")
    .replace(/^hxxp:\/\//i, "http://")
    .replace(/\[\.\]/g, ".")
    .replace(/\(dot\)/gi, ".");

  // Check dangerous schemes BEFORE URL parsing (handles encoded javascript: etc.)
  const decodedLower = decodeUpToTwice(deobfuscated).toLowerCase();
  if (/^(javascript|vbscript|data|file|blob|ftp|ws|wss|mailto|tel):/i.test(decodedLower)) {
    return {
      rawMatch: input.rawUrl,
      source: input.source,
      allowed: false,
      isInternalNativePath: false,
      reasonCode: "disallowed_scheme",
    };
  }

  // If the original raw string used hxxp or [.] obfuscation, always block as obfuscated URL.
  if (deobfuscated !== trimmed) {
    return {
      rawMatch: input.rawUrl,
      source: input.source,
      allowed: false,
      isInternalNativePath: false,
      reasonCode: "obfuscated_url_blocked",
    };
  }

  let parsed: URL;
  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    parsed = new URL(withScheme);
  } catch {
    return {
      rawMatch: input.rawUrl,
      source: input.source,
      allowed: false,
      isInternalNativePath: false,
      reasonCode: "malformed_url_parse_error",
    };
  }

  const scheme = parsed.protocol.replace(":", "").toLowerCase();
  const host = parsed.hostname.toLowerCase();

  // Strictly require HTTPS
  if (scheme !== "https") {
    return {
      rawMatch: input.rawUrl,
      source: input.source,
      parsedHost: host,
      parsedScheme: scheme,
      allowed: false,
      isInternalNativePath: false,
      reasonCode: "https_required",
    };
  }

  // Reject userinfo component (e.g. https://instagram.com@evil.example)
  if (parsed.username !== "" || parsed.password !== "") {
    return {
      rawMatch: input.rawUrl,
      source: input.source,
      parsedHost: host,
      parsedScheme: scheme,
      allowed: false,
      isInternalNativePath: false,
      reasonCode: "userinfo_component_rejected",
    };
  }

  // Reject non-default ports
  if (parsed.port !== "") {
    return {
      rawMatch: input.rawUrl,
      source: input.source,
      parsedHost: host,
      parsedScheme: scheme,
      allowed: false,
      isInternalNativePath: false,
      reasonCode: "explicit_port_rejected",
    };
  }

  // Reject IP literals and localhost/internal hosts (SSRF & bypass defense)
  if (isIpLiteralHost(host)) {
    return {
      rawMatch: input.rawUrl,
      source: input.source,
      parsedHost: host,
      parsedScheme: scheme,
      allowed: false,
      isInternalNativePath: false,
      reasonCode: "ip_literal_rejected",
    };
  }

  if (isLocalOrInternalHost(host)) {
    return {
      rawMatch: input.rawUrl,
      source: input.source,
      parsedHost: host,
      parsedScheme: scheme,
      allowed: false,
      isInternalNativePath: false,
      reasonCode: "internal_host_rejected",
    };
  }

  // Reject URL shorteners explicitly
  if (KNOWN_URL_SHORTENERS.has(host)) {
    return {
      rawMatch: input.rawUrl,
      source: input.source,
      parsedHost: host,
      parsedScheme: scheme,
      allowed: false,
      isInternalNativePath: false,
      reasonCode: "url_shortener_rejected",
    };
  }

  // Reject Discord invites & disallowed third-party social/chat links explicitly
  if (KNOWN_DISALLOWED_SOCIAL_HOSTS.has(host)) {
    return {
      rawMatch: input.rawUrl,
      source: input.source,
      parsedHost: host,
      parsedScheme: scheme,
      allowed: false,
      isInternalNativePath: false,
      reasonCode: host.includes("discord")
        ? "discord_invite_or_url_rejected"
        : "disallowed_external_service",
    };
  }

  // Reject IDN punycode or lookalike impersonation domains
  if (looksLikeAllowlistLookalike(host)) {
    return {
      rawMatch: input.rawUrl,
      source: input.source,
      parsedHost: host,
      parsedScheme: scheme,
      allowed: false,
      isInternalNativePath: false,
      reasonCode: "lookalike_or_idn_domain_rejected",
    };
  }

  // Check misleading display text (e.g. display text says "instagram.com" while href is another host)
  if (input.displayText) {
    const dispLower = input.displayText.toLowerCase();
    const dispHostMatch = dispLower.match(/(?:https?:\/\/)?([a-z0-9.-]+\.[a-z]{2,})/);
    if (dispHostMatch?.[1] && dispHostMatch[1] !== host && `www.${dispHostMatch[1]}` !== host) {
      return {
        rawMatch: input.rawUrl,
        source: input.source,
        displayText: input.displayText,
        parsedHost: host,
        parsedScheme: scheme,
        allowed: false,
        isInternalNativePath: false,
        reasonCode: "misleading_display_text_mismatch",
      };
    }
  }

  // Reject nested redirect query parameters containing external URLs
  for (const [k, v] of parsed.searchParams.entries()) {
    const decodedVal = decodeUpToTwice(v).toLowerCase();
    if (
      REDIRECT_QUERY_KEYS.has(k.toLowerCase()) &&
      (decodedVal.includes("http://") ||
        decodedVal.includes("https://") ||
        decodedVal.startsWith("//"))
    ) {
      return {
        rawMatch: input.rawUrl,
        source: input.source,
        parsedHost: host,
        parsedScheme: scheme,
        allowed: false,
        isInternalNativePath: false,
        reasonCode: "nested_redirect_param_rejected",
      };
    }
  }

  // Layout HTML/CSS context never permits arbitrary external tracking URLs
  if (input.context === "layout_html_css") {
    return {
      rawMatch: input.rawUrl,
      source: input.source,
      parsedHost: host,
      parsedScheme: scheme,
      allowed: false,
      isInternalNativePath: false,
      reasonCode: "layout_external_resource_blocked",
    };
  }

  // Match strictly against configured allowlist entries + configured official platform hosts
  const allEntries: LinkAllowlistEntry[] = [...input.allowlistEntries];
  for (const officialHost of input.officialPlatformHosts ?? []) {
    const cleanHost = officialHost.trim().toLowerCase();
    if (cleanHost) {
      allEntries.push({
        id: `official-platform:${cleanHost}`,
        host: cleanHost,
        allowedSchemes: ["https"],
        allowedPathPrefixes: ["/"],
        allowedContexts: ["general_ugc", "profile_social", "official_announcement"],
        enabled: true,
        label: "Official Platform Host",
      });
    }
  }

  const normalizedPath = decodeUpToTwice(parsed.pathname).toLowerCase();
  // Prevent path traversal like /../redirect
  if (normalizedPath.includes("..")) {
    return {
      rawMatch: input.rawUrl,
      source: input.source,
      parsedHost: host,
      parsedScheme: scheme,
      allowed: false,
      isInternalNativePath: false,
      reasonCode: "path_traversal_rejected",
    };
  }

  for (const entry of allEntries) {
    if (!entry.enabled) continue;
    if (entry.host.toLowerCase() !== host) continue;
    if (!entry.allowedContexts.includes(input.context)) {
      return {
        rawMatch: input.rawUrl,
        source: input.source,
        parsedHost: host,
        parsedScheme: scheme,
        allowed: false,
        isInternalNativePath: false,
        reasonCode: "host_disallowed_in_context",
      };
    }
    const disallowedPath = (entry.disallowedPathPrefixes ?? []).some((prefix) =>
      normalizedPath.startsWith(prefix.toLowerCase()),
    );
    if (disallowedPath) {
      return {
        rawMatch: input.rawUrl,
        source: input.source,
        parsedHost: host,
        parsedScheme: scheme,
        allowed: false,
        isInternalNativePath: false,
        reasonCode: "disallowed_redirector_path",
      };
    }
    const allowedPath = entry.allowedPathPrefixes.some((prefix) =>
      normalizedPath.startsWith(prefix.toLowerCase()),
    );
    if (!allowedPath) {
      return {
        rawMatch: input.rawUrl,
        source: input.source,
        parsedHost: host,
        parsedScheme: scheme,
        allowed: false,
        isInternalNativePath: false,
        reasonCode: "path_not_in_allowlist",
      };
    }

    return {
      rawMatch: input.rawUrl,
      source: input.source,
      parsedHost: host,
      parsedScheme: scheme,
      allowed: true,
      isInternalNativePath: false,
      reasonCode: "allowlist_host_permitted",
      matchedEntryId: entry.id,
    };
  }

  return {
    rawMatch: input.rawUrl,
    source: input.source,
    parsedHost: host,
    parsedScheme: scheme,
    allowed: false,
    isInternalNativePath: false,
    reasonCode: "host_not_in_allowlist",
  };
}

interface ExtractedCandidate {
  rawUrl: string;
  source: LinkEvaluationFinding["source"];
  displayText?: string;
}

/**
 * Extract link candidates from text, Markdown, HTML attributes, and CSS `url(...)`/`@import`.
 * Uses linear bounded regexes with hard candidate limits.
 */
export function extractLinkCandidates(input: string): ExtractedCandidate[] {
  const bounded = input.slice(0, MAX_LINK_INPUT_CHARS);
  const candidates: ExtractedCandidate[] = [];
  const seen = new Set<string>();

  const pushCandidate = (c: ExtractedCandidate) => {
    if (candidates.length >= MAX_CANDIDATES_PER_EVALUATION) return;
    const key = `${c.source}|${c.rawUrl}|${c.displayText ?? ""}`;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push(c);
  };

  // 1. Markdown links: [display](href)
  const mdRe = /\[([^\]]{1,200})\]\(([^)\s]{1,1000})\)/g;
  for (const m of bounded.matchAll(mdRe)) {
    pushCandidate({
      rawUrl: m[2]!,
      displayText: m[1]!,
      source: "markdown_href",
    });
  }

  // 2. HTML attributes (href, src, action, formaction, poster, data, xlink:href)
  const htmlAttrRe =
    /\b(?:href|src|action|formaction|poster|xlink:href)\s*=\s*(?:"([^"]{1,1000})"|'([^']{1,1000})'|([^\s>]{1,1000}))/gi;
  for (const m of bounded.matchAll(htmlAttrRe)) {
    const val = m[1] ?? m[2] ?? m[3] ?? "";
    if (val) pushCandidate({ rawUrl: val, source: "html_attr" });
  }

  // 3. CSS url(...) and @import
  const cssUrlRe = /url\(\s*(?:"([^"]{1,1000})"|'([^']{1,1000})'|([^)\s]{1,1000}))\s*\)/gi;
  for (const m of bounded.matchAll(cssUrlRe)) {
    const val = m[1] ?? m[2] ?? m[3] ?? "";
    if (val) pushCandidate({ rawUrl: val, source: "css_url" });
  }
  const cssImportRe = /@import\s+(?:"([^"]{1,1000})"|'([^']{1,1000})')/gi;
  for (const m of bounded.matchAll(cssImportRe)) {
    const val = m[1] ?? m[2] ?? "";
    if (val) pushCandidate({ rawUrl: val, source: "css_url" });
  }

  // 4. Explicit schemes in plain text (including javascript:, data:, http:, https:, hxxp:, ftp:)
  const schemeRe = /\b(?:https?|hxxps?|ftp|file|javascript|vbscript|data):[^\s<>"')]{1,1000}/gi;
  for (const m of bounded.matchAll(schemeRe)) {
    pushCandidate({ rawUrl: m[0]!, source: "text" });
  }

  // 5. Bare domain or obfuscated domain references (e.g. "discord.gg/abc", "bit.ly/x", "evil[.]com/x")
  const bareDomainRe =
    /\b(?:[a-z0-9-]{1,63}(?:\.|\[\.\]))+(?:com|net|org|gg|me|ly|io|co|be|tv|xyz|ru|cn|uk|de|fr|at|ee|to|info|biz)(?:\/[^\s<>"')]{0,300})?\b/gi;
  for (const m of bounded.matchAll(bareDomainRe)) {
    const token = m[0]!;
    // Avoid duplicating substrings already captured with an explicit scheme
    const alreadyCovered = candidates.some((c) => c.rawUrl.includes(token));
    if (!alreadyCovered) {
      pushCandidate({
        rawUrl: token,
        source: token.includes("[.]") ? "obfuscated_text" : "text",
      });
    }
  }

  return candidates;
}

/**
 * Evaluate all links contained within text, HTML, or CSS against the universal link allowlist.
 */
export function evaluateLinkPolicy(input: {
  content: string;
  context: LinkContextScope;
  allowlistEntries?: readonly LinkAllowlistEntry[];
  officialPlatformHosts?: readonly string[];
}): LinkPolicyAssessment {
  const entries = input.allowlistEntries ?? DEFAULT_LINK_ALLOWLIST_ENTRIES;
  const candidates = extractLinkCandidates(input.content);
  const findings = candidates.map((c) =>
    evaluateSingleUrl({
      rawUrl: c.rawUrl,
      source: c.source,
      ...(c.displayText ? { displayText: c.displayText } : {}),
      context: input.context,
      allowlistEntries: entries,
      ...(input.officialPlatformHosts
        ? { officialPlatformHosts: input.officialPlatformHosts }
        : {}),
    }),
  );

  const blockedFindings = findings.filter((f) => !f.allowed);
  const reasonCodes = Array.from(new Set(blockedFindings.map((f) => f.reasonCode)));

  return {
    allowed: blockedFindings.length === 0,
    findings,
    blockedFindings,
    reasonCodes,
  };
}

/**
 * Validate profile social handles (Instagram, TikTok, Discord handle ONLY — never Discord invites).
 */
export function validateProfileSocialHandle(input: {
  platform: "instagram" | "tiktok" | "discord";
  handle: string;
}): { valid: boolean; normalized?: string; reasonCode: string } {
  const trimmed = input.handle.trim();
  if (!trimmed || trimmed.length > 64) {
    return { valid: false, reasonCode: "invalid_handle_length" };
  }
  const lower = trimmed.toLowerCase();
  if (
    lower.includes("http:") ||
    lower.includes("https:") ||
    lower.includes("discord.gg") ||
    lower.includes("discord.com") ||
    lower.includes("/") ||
    lower.includes("\\") ||
    lower.includes(" ")
  ) {
    return { valid: false, reasonCode: "urls_and_invites_prohibited_in_handle" };
  }

  const stripped = trimmed.startsWith("@") ? trimmed.slice(1) : trimmed;

  if (input.platform === "instagram") {
    if (!/^[a-zA-Z0-9._]{1,30}$/.test(stripped) || stripped.includes("..")) {
      return { valid: false, reasonCode: "invalid_instagram_handle" };
    }
    return {
      valid: true,
      normalized: stripped.toLowerCase(),
      reasonCode: "valid_instagram_handle",
    };
  }

  if (input.platform === "tiktok") {
    if (!/^[a-zA-Z0-9._]{2,24}$/.test(stripped) || stripped.includes("..")) {
      return { valid: false, reasonCode: "invalid_tiktok_handle" };
    }
    return { valid: true, normalized: stripped.toLowerCase(), reasonCode: "valid_tiktok_handle" };
  }

  // Discord handle ONLY (modern handle format: lowercase letters, digits, underscores, periods; no invite URLs)
  if (!/^[a-z0-9._]{2,32}$/.test(stripped.toLowerCase()) || stripped.includes("..")) {
    return { valid: false, reasonCode: "invalid_discord_handle" };
  }
  return { valid: true, normalized: stripped.toLowerCase(), reasonCode: "valid_discord_handle" };
}
