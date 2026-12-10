import { describe, expect, it } from "vitest";
import {
  sanitizeForumHtml,
  sanitizeForumSignatureHtml,
  extractForumMentions,
} from "./forum-html-sanitizer.js";
import { bbcodeToSafeHtml, htmlToBbcode } from "./bbcode-parser.js";

const VALID_MEDIA_UUID = "11111111-2222-3333-4444-555555555555";
const EMO_SET = new Set(["smile", "wink", "floppy", "heart", "party"]);

describe("Phase 7 Forum HTML Sanitizer & Deterministic AST BBCode Parser", () => {
  it("sanitizes rich forum HTML: allows structured tags, strips scripts/CSS/external images, and enforces approved media", () => {
    const html = `
      <h2>Retro Setups</h2>
      <p style="color:red" onclick="alert(1)">Hello <strong>world</strong>! <span data-emoticon-key="floppy" aria-label="Floppy">:floppy:</span></p>
      <script>alert('xss')</script>
      <img src="https://evil.example/track.png" alt="bad" />
      <img src="/v1/media/${VALID_MEDIA_UUID}/file" alt="crt desk" />
      <pre data-lang="ts"><code>const x = "&lt;script&gt;";</code></pre>
      <a href="javascript:alert(1)">bad link</a>
      <a href="https://example.org/docs">ok link</a>
    `;

    const res = sanitizeForumHtml(html, {
      allowedMediaIds: new Set([VALID_MEDIA_UUID]),
      allowedEmoticonKeys: EMO_SET,
      allowlistEntries: [
        {
          id: "test-example",
          host: "example.org",
          allowedSchemes: ["https"],
          allowedPathPrefixes: ["/"],
          allowedContexts: ["general_ugc"],
          enabled: true,
        },
      ],
    });

    expect(res.sanitizedHtml).toContain("<h2>Retro Setups</h2>");
    expect(res.sanitizedHtml).toContain("<strong>world</strong>");
    expect(res.sanitizedHtml).toContain('data-emoticon-key="floppy"');
    expect(res.sanitizedHtml).toContain(`/v1/media/${VALID_MEDIA_UUID}/file`);
    expect(res.sanitizedHtml).toContain('rel="nofollow ugc noopener noreferrer"');
    expect(res.sanitizedHtml).not.toContain("<script");
    expect(res.sanitizedHtml).not.toContain("onclick");
    expect(res.sanitizedHtml).not.toContain("style=");
    expect(res.sanitizedHtml).not.toContain("evil.example");
    expect(res.sanitizedHtml).not.toContain("javascript:");
    expect(res.inlineMediaIds).toEqual([VALID_MEDIA_UUID]);
    expect(res.emoticonKeys).toEqual(["floppy"]);
    expect(res.blockedLinks).toContain("javascript:alert(1)");
    expect(res.extractedLinks).toEqual(["https://example.org/docs"]);
  });

  it("parses valid classic BBCode safely, converts emoticon shortcodes outside [code], and extracts structured quotes", () => {
    const replyUuid = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    const bb = `[quote="alice" reply="${replyUuid}"]Check this out :smile:[/quote]
[b]Bold[/b] [i]Italic[/i] [u]Under[/u] [s]Strike[/s]
[list=1][*]First[*]Second[/list]
[code=js]const a = "<img src=x onerror=alert(1)>"; // :smile: stays literal[/code]
[img]/v1/media/${VALID_MEDIA_UUID}/file[/img]`;

    const res = bbcodeToSafeHtml(bb, {
      allowedMediaIds: new Set([VALID_MEDIA_UUID]),
      allowedEmoticonKeys: EMO_SET,
    });

    expect(res.unsupportedTags).toEqual([]);
    expect(res.quotes).toHaveLength(1);
    expect(res.quotes[0]).toMatchObject({
      quoteIndex: 0,
      authorUsername: "alice",
      sourceType: "reply",
      sourceId: replyUuid,
      quoteDepth: 1,
    });
    expect(res.sanitized.sanitizedHtml).toContain("<strong>Bold</strong>");
    expect(res.sanitized.sanitizedHtml).toContain("<em>Italic</em>");
    expect(res.sanitized.sanitizedHtml).toContain("<ol><li>First</li><li>Second</li></ol>");
    expect(res.sanitized.sanitizedHtml).toContain("&lt;img src=x onerror=alert(1)&gt;");
    // Emoticon outside code is rendered; inside code stays literal
    expect(res.sanitized.emoticonKeys).toEqual(["smile"]);
    expect(res.sanitized.inlineMediaIds).toEqual([VALID_MEDIA_UUID]);
  });

  it("never executes and never silently deletes unsupported or unsafe BBCode tags, emitting explicit diagnostics", () => {
    const bb = `[script]alert(1)[/script] [color=red]red[/color] [img]https://evil.example/a.gif[/img] [b]unclosed`;
    const res = bbcodeToSafeHtml(bb, { allowedEmoticonKeys: EMO_SET });

    expect(res.unsupportedTags).toEqual(["color", "script"]);
    expect(res.warnings.some((w) => w.code === "BBCODE_UNSUPPORTED_TAG")).toBe(true);
    expect(res.warnings.some((w) => w.code === "BBCODE_EXTERNAL_IMAGE_REJECTED")).toBe(true);
    expect(res.warnings.some((w) => w.code === "BBCODE_UNCLOSED_TAG")).toBe(true);
    expect(res.sanitized.sanitizedHtml).not.toContain("<script");
    expect(res.sanitized.sanitizedHtml).not.toContain('evil.example/a.gif"');
    expect(res.sanitized.plainText).toContain("[script]alert(1)[/script]");
    expect(res.sanitized.plainText).toContain("[color=red]red[/color]");
  });

  it("enforces max quote nesting depth (2) and max quotes per reply (3)", () => {
    const bb = `[quote="a"][quote="b"][quote="c"]too deep[/quote][/quote][/quote]
[quote="u1"]q1[/quote][quote="u2"]q2[/quote][quote="u3"]q3[/quote]`;
    const res = bbcodeToSafeHtml(bb);
    expect(res.sanitized.maxQuoteDepth).toBeLessThanOrEqual(2);
    expect(res.sanitized.quoteCount).toBeLessThanOrEqual(3);
    expect(res.warnings.some((w) => w.code === "BBCODE_QUOTE_DEPTH_LIMIT")).toBe(true);
    expect(res.warnings.some((w) => w.code === "BBCODE_QUOTE_COUNT_LIMIT")).toBe(true);
  });

  it("enforces forum signature caps (<= 300 chars, <= 4 lines, <= 3 emoticons, <= 1 image)", () => {
    const okSig = sanitizeForumSignatureHtml(
      `<p>Line 1 :smile:</p><p>Line 2 <img src="/v1/media/${VALID_MEDIA_UUID}/file" alt="sig" /></p>`,
      { allowedMediaIds: new Set([VALID_MEDIA_UUID]), allowedEmoticonKeys: EMO_SET },
    );
    expect(okSig.exceedsLimits).toBe(false);
    expect(okSig.mediaId).toBe(VALID_MEDIA_UUID);

    const tooLong = sanitizeForumSignatureHtml(`<p>${"x".repeat(310)}</p>`);
    expect(tooLong.exceedsLimits).toBe(true);
    expect(tooLong.diagnostics.some((d) => d.code === "FORUM_SIGNATURE_CHAR_LIMIT")).toBe(true);

    const tooManyLines = sanitizeForumSignatureHtml(`<p>1<br/>2<br/>3<br/>4<br/>5</p>`);
    expect(tooManyLines.exceedsLimits).toBe(true);
    expect(tooManyLines.diagnostics.some((d) => d.code === "FORUM_SIGNATURE_LINE_LIMIT")).toBe(
      true,
    );
  });

  it("caps @mentions at 5 per post and converts rich HTML to BBCode with compatibility warnings", () => {
    const mentions = extractForumMentions("@u1 @u2 @u3 @u4 @u5 @u6 @u7");
    expect(mentions.mentions).toHaveLength(5);
    expect(mentions.truncated).toBe(true);

    const conv = htmlToBbcode(
      `<h2>Title</h2><table><tr><td>Cell</td></tr></table><p><strong>Hi</strong></p>`,
    );
    expect(conv.bbcode).toContain("[b]Title[/b]");
    expect(conv.bbcode).toContain("[b]Hi[/b]");
    expect(conv.compatibilityWarnings.length).toBeGreaterThanOrEqual(2);
  });
});
