"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type {
  AnchoredProfileDecoration,
  BoundedPartStyle,
  ModulePartKey,
  ProfileModuleInstance,
} from "@retro-social/shared";
import {
  fetchProfileGuestbook,
  postProfileGuestbookEntry,
  type GuestbookEntryItem,
} from "../../lib/portfolio-api";
import { ModuleStyleWrapper, partStyleToCss } from "./ModuleStyleWrapper";

const SAFE_BADGE_PATH_RE =
  /^\/(?:themes|theme-assets|api|assets|icons)\/[a-zA-Z0-9._/-]+\.(?:svg|png|webp|gif|jpg|jpeg)$/i;

export function GuestbookModule({
  username,
  module,
  partStyles,
  decorations,
  csrfToken,
  isAuthenticated,
  highContrastMode,
}: {
  username: string;
  module: ProfileModuleInstance;
  partStyles: Partial<Record<ModulePartKey, BoundedPartStyle>>;
  decorations?: AnchoredProfileDecoration[];
  csrfToken: string | null;
  isAuthenticated: boolean;
  highContrastMode: string;
}) {
  const [entries, setEntries] = useState<GuestbookEntryItem[]>([]);
  const [draft, setDraft] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchProfileGuestbook(username).then((res) => {
      if (active && res.ok) setEntries(res.data.items);
    });
    return () => {
      active = false;
    };
  }, [username]);

  const cardStyle = partStyleToCss(partStyles.card, highContrastMode);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!csrfToken || !draft.trim()) return;
    setSubmitting(true);
    setStatusMsg(null);
    const res = await postProfileGuestbookEntry(username, draft.trim(), csrfToken);
    setSubmitting(false);
    if (res.ok) {
      setDraft("");
      setStatusMsg(
        res.data.moderationStatus === "approved"
          ? "Guestbook entry signed!"
          : "Guestbook entry submitted for moderation review.",
      );
      const refreshed = await fetchProfileGuestbook(username);
      if (refreshed.ok) setEntries(refreshed.data.items);
    } else {
      setStatusMsg(res.error?.message || "Unable to post guestbook entry.");
    }
  }

  return (
    <ModuleStyleWrapper
      instanceId={module.instanceId}
      type="guestbook"
      title={module.title || "Profile Guestbook"}
      partStyles={partStyles}
      decorations={decorations}
      highContrastMode={highContrastMode}
    >
      {isAuthenticated && csrfToken ? (
        <form onSubmit={handleSubmit} style={{ marginBottom: "10px" }}>
          <label
            htmlFor={`gb-${module.instanceId}`}
            style={{ display: "block", fontWeight: 700, marginBottom: "4px", fontSize: "12px" }}
          >
            {String(module.config.promptText ?? "Sign the guestbook:")}
          </label>
          <textarea
            id={`gb-${module.instanceId}`}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={1000}
            rows={2}
            placeholder="Leave a friendly note..."
            className="retro-input"
            style={{ width: "100%", marginBottom: "6px" }}
          />
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <button
              type="submit"
              disabled={submitting || !draft.trim()}
              className="retro-btn retro-btn-primary"
            >
              {submitting ? "Signing..." : "Sign Guestbook"}
            </button>
            {statusMsg && <span style={{ fontSize: "11.5px" }}>{statusMsg}</span>}
          </div>
        </form>
      ) : (
        <p className="retro-help" style={{ margin: "0 0 8px", fontSize: "11.5px" }}>
          <Link href="/login">Sign in</Link> to sign this member&apos;s guestbook.
        </p>
      )}

      {entries.length === 0 ? (
        <p className="retro-help" style={{ margin: 0, fontSize: "12px" }}>
          No guestbook entries yet.
        </p>
      ) : (
        <div style={{ display: "grid", gap: "8px" }}>
          {entries.map((entry) => (
            <div
              key={entry.id}
              className="ps-part-card"
              style={{
                border: "1px solid var(--ps-owner-border-color, #8b9bb4)",
                background: "var(--ps-owner-surface-alt, #f4f6f9)",
                padding: "7px 9px",
                ...cardStyle,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: "11px",
                  marginBottom: "4px",
                }}
              >
                <Link
                  href={`/u/${encodeURIComponent(entry.authorUsername)}`}
                  style={{ fontWeight: 700 }}
                >
                  {entry.authorDisplayName} (@{entry.authorUsername})
                </Link>
                <span className="retro-help">{new Date(entry.createdAt).toLocaleDateString()}</span>
              </div>
              <p style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: "12px" }}>
                {entry.bodyText}
              </p>
            </div>
          ))}
        </div>
      )}
    </ModuleStyleWrapper>
  );
}

export function GenericPersonalModule({
  module,
  partStyles,
  decorations,
  activeLocale,
  highContrastMode,
}: {
  module: ProfileModuleInstance;
  partStyles: Partial<Record<ModulePartKey, BoundedPartStyle>>;
  decorations?: AnchoredProfileDecoration[];
  activeLocale: string;
  highContrastMode: string;
}) {
  const title = module.localizedTitles?.[activeLocale] ?? module.title;
  const cardStyle = partStyleToCss(partStyles.card, highContrastMode);
  const cfg = module.config;

  switch (module.type) {
    case "custom_banner": {
      const headline =
        (cfg.localizedHeadlines as Record<string, string> | undefined)?.[activeLocale] ??
        String(cfg.headline ?? title ?? "");
      const subheadline =
        (cfg.localizedSubheadlines as Record<string, string> | undefined)?.[activeLocale] ??
        String(cfg.subheadline ?? "");
      const imgUrl =
        typeof cfg.imageUrl === "string" && SAFE_BADGE_PATH_RE.test(cfg.imageUrl)
          ? cfg.imageUrl
          : null;
      return (
        <ModuleStyleWrapper
          instanceId={module.instanceId}
          type="custom_banner"
          partStyles={partStyles}
          decorations={decorations}
          highContrastMode={highContrastMode}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
              flexWrap: "wrap",
            }}
          >
            <div>
              <h2
                style={{
                  margin: "0 0 4px",
                  fontSize: "18px",
                  fontFamily: "var(--ps-owner-font-heading, inherit)",
                }}
              >
                {headline}
              </h2>
              {subheadline && (
                <p style={{ margin: 0, fontSize: "12.5px", opacity: 0.9 }}>{subheadline}</p>
              )}
            </div>
            {imgUrl && (
              <img
                src={imgUrl}
                alt=""
                style={{ maxHeight: "48px", width: "auto", imageRendering: "pixelated" }}
              />
            )}
          </div>
        </ModuleStyleWrapper>
      );
    }

    case "custom_text": {
      const body =
        (cfg.localizedBody as Record<string, string> | undefined)?.[activeLocale] ??
        String(cfg.body ?? "");
      return (
        <ModuleStyleWrapper
          instanceId={module.instanceId}
          type="custom_text"
          title={title || "Personal Note"}
          partStyles={partStyles}
          decorations={decorations}
          highContrastMode={highContrastMode}
        >
          <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{body}</p>
        </ModuleStyleWrapper>
      );
    }

    case "availability_status": {
      const status = String(cfg.status ?? "open");
      const summary =
        (cfg.localizedSummary as Record<string, string> | undefined)?.[activeLocale] ??
        String(cfg.summary ?? "");
      const badgeBg = status === "open" ? "#166534" : status === "waitlist" ? "#92400e" : "#991b1b";
      return (
        <ModuleStyleWrapper
          instanceId={module.instanceId}
          type="availability_status"
          title={title || "Availability"}
          partStyles={partStyles}
          decorations={decorations}
          highContrastMode={highContrastMode}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "6px" }}>
            <span
              style={{
                background: highContrastMode === "enhanced" ? "#000000" : badgeBg,
                color: "#ffffff",
                padding: "2px 8px",
                fontSize: "11px",
                fontWeight: 700,
                textTransform: "uppercase",
              }}
            >
              {status}
            </span>
            {typeof cfg.turnaround === "string" && (
              <span style={{ fontSize: "11.5px" }}>{cfg.turnaround}</span>
            )}
          </div>
          {summary && <p style={{ margin: 0, fontSize: "12px" }}>{summary}</p>}
        </ModuleStyleWrapper>
      );
    }

    case "skills_matrix": {
      const groups = Array.isArray(cfg.groups)
        ? (cfg.groups as Array<{ label: string; items: string[] }>)
        : [];
      return (
        <ModuleStyleWrapper
          instanceId={module.instanceId}
          type="skills_matrix"
          title={title || "Skills & Tools"}
          partStyles={partStyles}
          decorations={decorations}
          highContrastMode={highContrastMode}
        >
          <div style={{ display: "grid", gap: "8px" }}>
            {groups.map((g, idx) => (
              <div key={idx} className="ps-part-card" style={{ ...cardStyle }}>
                <div style={{ fontWeight: 700, fontSize: "12px", marginBottom: "4px" }}>
                  {g.label}
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "4px" }}>
                  {(g.items ?? []).map((tag) => (
                    <span
                      key={tag}
                      style={{
                        border: "1px solid var(--ps-owner-border-color, #8b9bb4)",
                        background: "var(--ps-owner-surface-alt, #f4f6f9)",
                        padding: "2px 6px",
                        fontSize: "11px",
                      }}
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </ModuleStyleWrapper>
      );
    }

    case "timeline": {
      const entries = Array.isArray(cfg.entries)
        ? (cfg.entries as Array<{ year: string; title: string; detail?: string }>)
        : [];
      return (
        <ModuleStyleWrapper
          instanceId={module.instanceId}
          type="timeline"
          title={title || "Timeline & Credits"}
          partStyles={partStyles}
          decorations={decorations}
          highContrastMode={highContrastMode}
        >
          <ul style={{ margin: 0, paddingLeft: "16px", display: "grid", gap: "6px" }}>
            {entries.map((item, idx) => (
              <li key={idx} style={{ fontSize: "12px" }}>
                <strong>{item.year}</strong> &mdash; <strong>{item.title}</strong>
                {item.detail ? <span>: {item.detail}</span> : null}
              </li>
            ))}
          </ul>
        </ModuleStyleWrapper>
      );
    }

    case "favorite_websites": {
      const links = Array.isArray(cfg.links)
        ? (cfg.links as Array<{ label: string; note?: string; href?: string }>)
        : [];
      return (
        <ModuleStyleWrapper
          instanceId={module.instanceId}
          type="favorite_websites"
          title={title || "Favorite Websites & Webring"}
          partStyles={partStyles}
          decorations={decorations}
          highContrastMode={highContrastMode}
        >
          <ul
            style={{
              margin: 0,
              paddingLeft: "16px",
              display: "grid",
              gap: "5px",
              fontSize: "12px",
            }}
          >
            {links.map((lk, idx) => (
              <li key={idx}>
                {lk.href && lk.href.startsWith("/") ? (
                  <Link href={lk.href}>{lk.label}</Link>
                ) : (
                  <strong>{lk.label}</strong>
                )}
                {lk.note ? <span className="retro-help"> &mdash; {lk.note}</span> : null}
              </li>
            ))}
          </ul>
        </ModuleStyleWrapper>
      );
    }

    case "web_badges": {
      const badges = Array.isArray(cfg.badges)
        ? (cfg.badges as Array<{ label: string; imageUrl?: string }>)
        : [];
      return (
        <ModuleStyleWrapper
          instanceId={module.instanceId}
          type="web_badges"
          title={title || "88x31 Web Badges"}
          partStyles={partStyles}
          decorations={decorations}
          highContrastMode={highContrastMode}
        >
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
            {badges.map((b, idx) => {
              const safeSrc = b.imageUrl && SAFE_BADGE_PATH_RE.test(b.imageUrl) ? b.imageUrl : null;
              return safeSrc ? (
                <img
                  key={idx}
                  src={safeSrc}
                  alt={b.label}
                  title={b.label}
                  style={{
                    height: "31px",
                    width: "auto",
                    imageRendering: "pixelated",
                    border: "1px solid var(--ps-owner-border-color, #8b9bb4)",
                  }}
                />
              ) : (
                <span
                  key={idx}
                  style={{
                    display: "inline-block",
                    padding: "4px 7px",
                    fontSize: "10.5px",
                    fontWeight: 700,
                    border: "1px solid var(--ps-owner-border-color, #8b9bb4)",
                    background: "var(--ps-owner-surface-alt, #f4f6f9)",
                  }}
                >
                  {b.label}
                </span>
              );
            })}
          </div>
        </ModuleStyleWrapper>
      );
    }

    case "blog_showcase": {
      const posts = Array.isArray(cfg.posts)
        ? (cfg.posts as Array<{ slug: string; title: string; date: string; excerpt: string }>)
        : [];
      return (
        <ModuleStyleWrapper
          instanceId={module.instanceId}
          type="blog_showcase"
          title={title || "Recent Blog Entries"}
          partStyles={partStyles}
          decorations={decorations}
          highContrastMode={highContrastMode}
        >
          {posts.length === 0 ? (
            <p className="retro-help" style={{ margin: 0, fontSize: "12px" }}>
              No published blog entries highlighted yet.
            </p>
          ) : (
            <div style={{ display: "grid", gap: "8px" }}>
              {posts.map((p) => (
                <article
                  key={p.slug}
                  className="ps-part-card"
                  style={{
                    border: "1px solid var(--ps-owner-border-color, #8b9bb4)",
                    background: "var(--ps-owner-surface-alt, #f4f6f9)",
                    padding: "8px 10px",
                    ...cardStyle,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
                    <Link href={`/blog/${encodeURIComponent(p.slug)}`} style={{ fontWeight: 700 }}>
                      {p.title}
                    </Link>
                    <span className="retro-help" style={{ fontSize: "11px" }}>
                      {p.date}
                    </span>
                  </div>
                  <p style={{ margin: "4px 0 0", fontSize: "12px" }}>{p.excerpt}</p>
                </article>
              ))}
            </div>
          )}
        </ModuleStyleWrapper>
      );
    }

    case "image_showcase": {
      const images = Array.isArray(cfg.images)
        ? (cfg.images as Array<{ url: string; caption?: string; credit?: string }>)
        : [];
      return (
        <ModuleStyleWrapper
          instanceId={module.instanceId}
          type="image_showcase"
          title={title || "Image Showcase"}
          partStyles={partStyles}
          decorations={decorations}
          highContrastMode={highContrastMode}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: images.length > 1 ? "repeat(2, minmax(0, 1fr))" : "1fr",
              gap: "8px",
            }}
          >
            {images.map((im, idx) => {
              const safeSrc = SAFE_BADGE_PATH_RE.test(im.url) ? im.url : null;
              if (!safeSrc) return null;
              return (
                <figure key={idx} style={{ margin: 0 }}>
                  <img
                    src={safeSrc}
                    alt={im.caption ?? "Showcase image"}
                    style={{
                      width: "100%",
                      maxHeight: "260px",
                      objectFit: "cover",
                      border: "1px solid var(--ps-owner-border-color, #8b9bb4)",
                    }}
                  />
                  {(im.caption || im.credit) && (
                    <figcaption style={{ fontSize: "11.5px", marginTop: "4px" }}>
                      {im.caption}
                      {im.credit ? <span className="retro-help"> &middot; {im.credit}</span> : null}
                    </figcaption>
                  )}
                </figure>
              );
            })}
          </div>
        </ModuleStyleWrapper>
      );
    }

    case "custom_footer": {
      const signoffText =
        (cfg.localizedSignoff as Record<string, string> | undefined)?.[activeLocale] ??
        String(cfg.signoffText ?? "");
      return (
        <ModuleStyleWrapper
          instanceId={module.instanceId}
          type="custom_footer"
          partStyles={partStyles}
          decorations={decorations}
          highContrastMode={highContrastMode}
        >
          <div style={{ textAlign: "center", fontSize: "11.5px" }}>{signoffText}</div>
        </ModuleStyleWrapper>
      );
    }

    default:
      return null;
  }
}
