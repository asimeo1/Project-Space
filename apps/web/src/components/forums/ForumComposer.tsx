"use client";

import { useEffect, useState } from "react";
import { forumsApi, type ForumEmoticon } from "@/lib/forums-api";
import { rewriteBrowserMediaHtml } from "@/lib/browser-media-url";

interface ForumComposerProps {
  mode: "topic" | "reply" | "signature";
  csrfToken: string;
  initialTitle?: string;
  initialSource?: string;
  submitLabel: string;
  onSubmit: (payload: {
    title?: string;
    contentFormat: "rich_text" | "bbcode";
    rawSource: string;
    poll?: { question: string; options: string[]; allowMultiple: boolean };
  }) => Promise<void>;
}

export function ForumComposer({
  mode,
  csrfToken,
  initialTitle = "",
  initialSource = "",
  submitLabel,
  onSubmit,
}: ForumComposerProps) {
  const [title, setTitle] = useState(initialTitle);
  const [contentFormat, setContentFormat] = useState<"bbcode" | "rich_text">("bbcode");
  const [rawSource, setRawSource] = useState(initialSource);
  const [emoticons, setEmoticons] = useState<ForumEmoticon[]>([]);
  const [showEmoticons, setShowEmoticons] = useState(false);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [previewWarnings, setPreviewWarnings] = useState<string[]>([]);
  const [enablePoll, setEnablePoll] = useState(false);
  const [pollQuestion, setPollQuestion] = useState("");
  const [pollOptions, setPollOptions] = useState(["", ""]);
  const [pollMulti, setPollMulti] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setRawSource(initialSource);
  }, [initialSource]);

  useEffect(() => {
    forumsApi
      .getEmoticons()
      .then((res) => setEmoticons(res.emoticons))
      .catch(() => {});
  }, []);

  function wrapTag(open: string, close: string) {
    setRawSource((prev) => `${prev}${open}${close}`);
  }

  async function handlePreview() {
    setError(null);
    try {
      const res = await forumsApi.preview(csrfToken, { contentFormat, rawSource, mode });
      setPreviewHtml(res.sanitizedHtml);
      setPreviewWarnings([
        ...res.warnings,
        ...res.unsupportedTags.map((t) => `Unsupported tag: ${t}`),
      ]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Preview failed");
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const poll =
        mode === "topic" && enablePoll
          ? {
              question: pollQuestion.trim(),
              options: pollOptions.map((o) => o.trim()).filter(Boolean),
              allowMultiple: pollMulti,
            }
          : undefined;
      await onSubmit({
        title: mode === "topic" ? title.trim() : undefined,
        contentFormat,
        rawSource,
        poll,
      });
      if (mode === "reply") {
        setRawSource("");
        setPreviewHtml(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Submission failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="retro-panel p-3 text-xs"
      style={{
        background: "var(--ps-panel-muted)",
        borderColor: "var(--ps-panel-border)",
        color: "var(--ps-text-primary)",
      }}
    >
      {mode === "topic" && (
        <div className="mb-3">
          <label
            className="mb-1 block font-bold uppercase"
            style={{ color: "var(--ps-text-primary)" }}
            htmlFor="forum-topic-title"
          >
            Topic Title
          </label>
          <input
            id="forum-topic-title"
            type="text"
            required
            minLength={3}
            maxLength={160}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Enter a clear topic subject..."
            className="retro-input w-full px-2 py-1.5 text-sm"
          />
        </div>
      )}

      <div
        className="mb-2 flex flex-wrap items-center justify-between gap-2 pb-2"
        style={{ borderBottom: "1px solid var(--ps-panel-border)" }}
      >
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            onClick={() => wrapTag("[b]", "[/b]")}
            className="retro-btn retro-btn-compact font-bold"
          >
            B
          </button>
          <button
            type="button"
            onClick={() => wrapTag("[i]", "[/i]")}
            className="retro-btn retro-btn-compact italic"
          >
            I
          </button>
          <button
            type="button"
            onClick={() => wrapTag("[u]", "[/u]")}
            className="retro-btn retro-btn-compact underline"
          >
            U
          </button>
          <button
            type="button"
            onClick={() => wrapTag("[quote]", "[/quote]")}
            className="retro-btn retro-btn-compact"
          >
            Quote
          </button>
          <button
            type="button"
            onClick={() => wrapTag("[code]", "[/code]")}
            className="retro-btn retro-btn-compact"
          >
            Code
          </button>
          <button
            type="button"
            onClick={() => wrapTag("[spoiler]", "[/spoiler]")}
            className="retro-btn retro-btn-compact"
          >
            Spoiler
          </button>
          <button
            type="button"
            onClick={() => setShowEmoticons((s) => !s)}
            className="retro-btn retro-btn-compact"
          >
            Emoticons ({emoticons.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1">
            <input
              type="radio"
              name={`fmt-${mode}`}
              checked={contentFormat === "bbcode"}
              onChange={() => setContentFormat("bbcode")}
            />
            BBCode
          </label>
          <label className="flex items-center gap-1">
            <input
              type="radio"
              name={`fmt-${mode}`}
              checked={contentFormat === "rich_text"}
              onChange={() => setContentFormat("rich_text")}
            />
            HTML
          </label>
        </div>
      </div>

      {showEmoticons && emoticons.length > 0 && (
        <div className="mb-2 max-h-36 overflow-y-auto border border-[#7f9db9] bg-white p-2">
          <div className="flex flex-wrap gap-1.5">
            {emoticons.map((em) => (
              <button
                key={em.key}
                type="button"
                title={`${em.label} (${em.shortcode})`}
                onClick={() => setRawSource((prev) => `${prev} ${em.shortcode} `)}
                className="inline-flex items-center gap-1 border border-[#d8e2ee] bg-[#fafcff] px-1.5 py-0.5 hover:bg-[#e5eef9]"
              >
                <span
                  className="inline-block h-4 w-4"
                  dangerouslySetInnerHTML={{ __html: em.svgMarkup }}
                />
                <span>{em.shortcode}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <textarea
        rows={mode === "signature" ? 3 : 7}
        required
        value={rawSource}
        onChange={(e) => setRawSource(e.target.value)}
        placeholder={
          mode === "signature"
            ? "Keep your signature concise (max 250 chars, 3 lines)..."
            : "Write your post using BBCode or safe HTML..."
        }
        className="mb-2 w-full border border-[#7f9db9] bg-white p-2 font-mono text-sm"
      />

      {mode === "topic" && (
        <div className="mb-3 border border-[#c5d3e3] bg-white p-2">
          <label className="flex items-center gap-2 font-bold text-[#1d3a6d]">
            <input
              type="checkbox"
              checked={enablePoll}
              onChange={(e) => setEnablePoll(e.target.checked)}
            />
            Attach a Poll to this Topic
          </label>
          {enablePoll && (
            <div className="mt-2 space-y-2">
              <input
                type="text"
                value={pollQuestion}
                onChange={(e) => setPollQuestion(e.target.value)}
                placeholder="Poll question..."
                className="w-full border border-[#7f9db9] px-2 py-1"
              />
              {pollOptions.map((opt, idx) => (
                <input
                  key={idx}
                  type="text"
                  value={opt}
                  onChange={(e) =>
                    setPollOptions((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
                  }
                  placeholder={`Option ${idx + 1}`}
                  className="w-full border border-[#7f9db9] px-2 py-1"
                />
              ))}
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => pollOptions.length < 10 && setPollOptions((p) => [...p, ""])}
                  className="border border-[#7f9db9] bg-[#eef3fa] px-2 py-0.5"
                >
                  + Add Option
                </button>
                <label className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={pollMulti}
                    onChange={(e) => setPollMulti(e.target.checked)}
                  />
                  Allow multiple choices
                </label>
              </div>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="mb-2 border border-[#b91c1c] bg-[#fef2f2] p-2 text-[#991b1b]">{error}</div>
      )}

      {previewHtml !== null && (
        <div className="mb-2 border border-[#7f9db9] bg-white p-2">
          <div className="mb-1 border-b border-[#d8e2ee] pb-1 font-bold uppercase text-[#1d3a6d]">
            Live Preview
          </div>
          {previewWarnings.length > 0 && (
            <div className="mb-1 text-[#b45309]">{previewWarnings.join(" | ")}</div>
          )}
          <div
            className="prose prose-sm max-w-none font-mono"
            dangerouslySetInnerHTML={{ __html: rewriteBrowserMediaHtml(previewHtml) }}
          />
        </div>
      )}

      <div className="flex items-center gap-2">
        <button
          type="submit"
          disabled={submitting}
          className="border-2 border-[#1d3a6d] bg-[#1d3a6d] px-4 py-1 font-bold text-white hover:bg-[#2a4f91] disabled:opacity-50"
        >
          {submitting ? "Submitting..." : submitLabel}
        </button>
        <button
          type="button"
          onClick={handlePreview}
          className="border border-[#7f9db9] bg-white px-3 py-1 font-bold text-[#1d3a6d] hover:bg-[#e5eef9]"
        >
          Preview
        </button>
      </div>
    </form>
  );
}
