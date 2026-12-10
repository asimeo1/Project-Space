/**
 * Phase 6 Social Hashtag Extractor & Normalizer.
 *
 * Rules:
 * - Unicode NFKC normalization + lowercasing for canonical deduplication.
 * - Valid tag body: 2..32 characters of letters, digits, or underscore (`[\p{L}\p{N}_]`),
 *   requiring at least one letter or digit (never pure underscores).
 * - Capped at `MAX_HASHTAGS_PER_ITEM` (8) unique canonical tags per post/blog/bulletin.
 */

export const MAX_HASHTAGS_PER_ITEM = 8;
export const MIN_HASHTAG_LENGTH = 2;
export const MAX_HASHTAG_LENGTH = 32;

export interface ExtractedHashtag {
  normalized: string;
  display: string;
}

const VALID_TAG_BODY_RE = /^[\p{L}\p{N}_]{2,32}$/u;
const HAS_ALNUM_RE = /[\p{L}\p{N}]/u;
const INLINE_HASHTAG_RE = /(^|[\s([{\u2014\u2013,;:])#([\p{L}\p{N}_]{2,32})/gu;

export function normalizeHashtag(raw: string): ExtractedHashtag | null {
  const stripped = raw.normalize("NFKC").trim().replace(/^#+/, "");
  if (
    stripped.length < MIN_HASHTAG_LENGTH ||
    stripped.length > MAX_HASHTAG_LENGTH ||
    !VALID_TAG_BODY_RE.test(stripped) ||
    !HAS_ALNUM_RE.test(stripped)
  ) {
    return null;
  }
  return {
    normalized: stripped.toLowerCase(),
    display: stripped,
  };
}

/**
 * Extract canonical deduplicated hashtags from inline text plus optional explicit tags array.
 * Returns up to `MAX_HASHTAGS_PER_ITEM` (8) tags in stable first-seen order.
 */
export function extractHashtags(
  text: string,
  explicitTags: readonly string[] = [],
  maxTags: number = MAX_HASHTAGS_PER_ITEM,
): ExtractedHashtag[] {
  const seen = new Set<string>();
  const out: ExtractedHashtag[] = [];
  const cap = Math.max(1, Math.min(maxTags, MAX_HASHTAGS_PER_ITEM));

  const add = (candidate: string): void => {
    if (out.length >= cap) return;
    const norm = normalizeHashtag(candidate);
    if (!norm || seen.has(norm.normalized)) return;
    seen.add(norm.normalized);
    out.push(norm);
  };

  for (const tag of explicitTags) {
    add(tag);
  }

  const normalizedText = text.normalize("NFKC");
  for (const match of normalizedText.matchAll(INLINE_HASHTAG_RE)) {
    if (out.length >= cap) break;
    const body = match[2];
    if (body) add(body);
  }

  return out;
}
