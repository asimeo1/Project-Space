"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PublicShell } from "../../../components/PublicShell";
import { authApiRequest, type AuthSessionResponse } from "../../../lib/auth-api";
import { fetchLayoutCategories, submitCommunityLayout } from "../../../lib/layouts-api";

export default function SubmitCommunityLayoutPage() {
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [categories, setCategories] = useState<Array<{ slug: string; label: string }>>([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [categorySlug, setCategorySlug] = useState("classic_internet");
  const [aesthetic, setAesthetic] = useState("classic_internet");
  const [tagsRaw, setTagsRaw] = useState("retro, classic");
  const [changeSummary, setChangeSummary] = useState(
    "Initial community submission from Profile Studio",
  );
  const [rightsConfirmed, setRightsConfirmed] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<{
    layoutId: string;
    slug: string;
    status: string;
    strippedPrivateMediaCount: number;
  } | null>(null);

  useEffect(() => {
    void authApiRequest<AuthSessionResponse>("/session").then((res) => {
      if (res.ok) setSession(res.data);
    });
    void fetchLayoutCategories().then((res) => {
      if (res.ok) {
        setCategories(res.data.items);
        if (res.data.items[0]) setCategorySlug(res.data.items[0].slug);
      }
    });
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.authenticated || !session.csrfToken) return;
    if (!rightsConfirmed) {
      setError("Please confirm originality and platform reuse rights before submitting.");
      return;
    }
    setBusy(true);
    setError(null);

    const res = await submitCommunityLayout(session.csrfToken, {
      title,
      description,
      categorySlug,
      aesthetic,
      tags: tagsRaw
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
      changeSummary,
      fromActiveDraft: true,
    });

    if (res.ok) {
      setSubmitted({
        layoutId: res.data.layoutId,
        slug: res.data.slug,
        status: res.data.status,
        strippedPrivateMediaCount: res.data.strippedPrivateMediaCount,
      });
    } else {
      setError(res.error.message);
    }
    setBusy(false);
  };

  return (
    <PublicShell activeNav="layouts" sessionOverride={session} onSessionChange={setSession}>
      <div className="retro-panel">
        <div
          className="retro-panel-header"
          style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
        >
          <span>Submit Profile Layout to Community Library</span>
          <Link href="/layouts" className="retro-btn" style={{ textDecoration: "none" }}>
            &larr; Back to Library
          </Link>
        </div>
        <div className="retro-panel-body">
          {!session?.authenticated ? (
            <p>
              Please <Link href="/login">sign in</Link> with an active adult-verified account to
              submit a community layout.
            </p>
          ) : submitted ? (
            <div className="retro-alert retro-alert-success">
              <h3 style={{ marginTop: 0 }}>Submitted for Human Moderation Review</h3>
              <p>
                Your layout <strong>{title}</strong> (<code>{submitted.slug}</code>) is now{" "}
                <code>{submitted.status}</code>. Community layouts never auto-publish — our
                moderation team inspects every submission inside an isolated sandbox before public
                listing.
              </p>
              {submitted.strippedPrivateMediaCount > 0 && (
                <p>
                  Privacy Protection: {submitted.strippedPrivateMediaCount} private media
                  reference(s) and all personal profile bio text were automatically stripped and
                  replaced with synthetic demo placeholders.
                </p>
              )}
              <div style={{ display: "flex", gap: "8px", marginTop: "8px" }}>
                <Link
                  href="/layouts/mine"
                  className="retro-btn retro-btn-primary"
                  style={{ textDecoration: "none" }}
                >
                  Track in My Submissions
                </Link>
                <Link href="/layouts" className="retro-btn" style={{ textDecoration: "none" }}>
                  Return to Library
                </Link>
              </div>
            </div>
          ) : (
            <form
              onSubmit={handleSubmit}
              style={{ display: "grid", gap: "10px", maxWidth: "680px" }}
            >
              <div className="retro-alert retro-alert-warning" style={{ margin: 0 }}>
                <strong>Automatic Privacy Redaction &amp; Mandatory Review:</strong> Submitting
                exports your current <Link href="/profile/studio">Profile Studio draft</Link>,
                automatically strips your personal bio text &amp; private uploads, scans for
                impersonation or unsafe CSS, and queues it for mandatory human staff review.
              </div>

              {error && <div className="retro-alert retro-alert-error">{error}</div>}

              <label style={{ display: "grid", gap: "4px", fontSize: "13px" }}>
                <strong>Layout Title (3-80 chars)</strong>
                <input
                  type="text"
                  className="retro-input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Midnight Cassette CRT"
                  required
                  minLength={3}
                  maxLength={80}
                />
              </label>

              <label style={{ display: "grid", gap: "4px", fontSize: "13px" }}>
                <strong>Description (10-500 chars)</strong>
                <textarea
                  className="retro-input"
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe the aesthetic, color palette, and best uses for this profile layout..."
                  required
                  minLength={10}
                  maxLength={500}
                />
              </label>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                <label style={{ display: "grid", gap: "4px", fontSize: "13px" }}>
                  <strong>Category</strong>
                  <select
                    className="retro-input"
                    value={categorySlug}
                    onChange={(e) => setCategorySlug(e.target.value)}
                  >
                    {categories.map((c) => (
                      <option key={c.slug} value={c.slug}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label style={{ display: "grid", gap: "4px", fontSize: "13px" }}>
                  <strong>Primary Aesthetic</strong>
                  <input
                    type="text"
                    className="retro-input"
                    value={aesthetic}
                    onChange={(e) => setAesthetic(e.target.value)}
                    placeholder="e.g., y2k, retro_computing, kawaii"
                    required
                  />
                </label>
              </div>

              <label style={{ display: "grid", gap: "4px", fontSize: "13px" }}>
                <strong>Tags (comma-separated, up to 8)</strong>
                <input
                  type="text"
                  className="retro-input"
                  value={tagsRaw}
                  onChange={(e) => setTagsRaw(e.target.value)}
                />
              </label>

              <label style={{ display: "grid", gap: "4px", fontSize: "13px" }}>
                <strong>Change Summary</strong>
                <input
                  type="text"
                  className="retro-input"
                  value={changeSummary}
                  onChange={(e) => setChangeSummary(e.target.value)}
                />
              </label>

              <label
                style={{ display: "flex", gap: "8px", alignItems: "flex-start", fontSize: "12px" }}
              >
                <input
                  type="checkbox"
                  checked={rightsConfirmed}
                  onChange={(e) => setRightsConfirmed(e.target.checked)}
                />
                <span>
                  I confirm this layout is my original work using only approved platform assets,
                  does not impersonate platform staff or login UI, and may be reused by other
                  members under PLATFORM-REUSE-V1.
                </span>
              </label>

              <div>
                <button type="submit" className="retro-btn retro-btn-primary" disabled={busy}>
                  {busy ? "Validating & Submitting..." : "Submit Layout for Human Review"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </PublicShell>
  );
}
