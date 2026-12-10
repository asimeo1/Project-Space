"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PublicShell } from "@/components/PublicShell";
import { authApiRequest, type AuthSessionResponse } from "@/lib/auth-api";
import {
  phase8Api,
  type CommunityCategoryItem,
  type CommunityEligibilityResponse,
} from "@/lib/phase8-api";
import { fetchMyProgression, type FeatureEligibilityView } from "@/lib/phase9-api";

export default function CreateCommunityPage() {
  const router = useRouter();
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [eligibility, setEligibility] = useState<CommunityEligibilityResponse | null>(null);
  const [progressionRule, setProgressionRule] = useState<FeatureEligibilityView | null>(null);
  const [categories, setCategories] = useState<CommunityCategoryItem[]>([]);

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [categorySlug, setCategorySlug] = useState("");
  const [membershipModel, setMembershipModel] = useState<
    "public_open" | "approval_required" | "private_invite_only"
  >("public_open");
  const [description, setDescription] = useState("");
  const [rulesText, setRulesText] = useState("");
  const [welcomeText, setWelcomeText] = useState("");
  const [enableChat, setEnableChat] = useState(true);
  const [bannerBgHex, setBannerBgHex] = useState("#dce7f6");
  const [accentHex, setAccentHex] = useState("#2f5c99");
  const [borderStyle, setBorderStyle] = useState<"solid" | "double" | "ridge" | "dashed">("solid");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void authApiRequest<AuthSessionResponse>("/session").then((res) => {
      if (res.ok) {
        setSession(res.data);
        if (res.data.authenticated) {
          void Promise.all([
            phase8Api.getCommunityCreationEligibility(),
            phase8Api.listCommunityCategories(),
            fetchMyProgression(),
          ]).then(([eligRes, catRes, progRes]) => {
            if (eligRes.ok) setEligibility(eligRes.data);
            if (catRes.ok) setCategories(catRes.data.items);
            if (progRes.ok) {
              const rule = progRes.data.eligibility.find((r) => r.unlockKey === "community.create");
              if (rule) setProgressionRule(rule);
            }
          });
        }
      }
    });
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!session?.csrfToken) return;
    setSubmitting(true);
    setError(null);
    const res = await phase8Api.createCommunity(
      {
        name: name.trim(),
        slug: slug.trim() || undefined,
        categorySlug: categorySlug || undefined,
        membershipModel,
        description: description.trim(),
        rulesText: rulesText.trim() || undefined,
        welcomeText: welcomeText.trim() || undefined,
        enableChat,
        themeConfig: {
          headerColor: bannerBgHex,
          accentColor: accentHex,
          borderStyle,
        },
      },
      session.csrfToken,
    );
    setSubmitting(false);
    if (res.ok) {
      router.push(`/groups/${encodeURIComponent(res.data.slug)}`);
    } else {
      setError(res.error.message);
    }
  }

  return (
    <PublicShell activeNav="groups" sessionOverride={session} onSessionChange={setSession}>
      <section className="retro-panel" aria-label="Create Community">
        <div
          className="retro-panel-header"
          style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
        >
          <span>Create a New Community</span>
          <Link href="/groups" className="retro-btn" style={{ textDecoration: "none" }}>
            &laquo; Back to Communities
          </Link>
        </div>

        <div className="retro-panel-body">
          {!session?.authenticated ? (
            <div className="retro-alert retro-alert-info">
              Please <Link href="/login">sign in</Link> to create a community.
            </div>
          ) : (
            <>
              {eligibility && (
                <div
                  className={`retro-alert ${
                    eligibility.eligible ? "retro-alert-info" : "retro-alert-warning"
                  }`}
                >
                  <strong>
                    Creation Eligibility ({eligibility.eligibilityMode}):{" "}
                    {eligibility.eligible ? "Eligible" : "Currently Ineligible"}
                  </strong>
                  <div style={{ fontSize: "12px", marginTop: "4px" }}>
                    Owned communities: {eligibility.policySummary.currentOwnedCount} /{" "}
                    {eligibility.policySummary.maxOwnedCommunitiesPerUser} · Minimum account age:{" "}
                    {eligibility.policySummary.minAccountAgeDays} day(s)
                  </div>
                  {eligibility.reasons.length > 0 && (
                    <ul style={{ margin: "6px 0 0", paddingLeft: "18px" }}>
                      {eligibility.reasons.map((r) => (
                        <li key={r}>{r}</li>
                      ))}
                    </ul>
                  )}
                  {progressionRule && (
                    <div
                      data-testid="community-progression-checklist"
                      style={{
                        marginTop: "8px",
                        paddingTop: "8px",
                        borderTop: "1px solid #c5b89a",
                        fontSize: "11.5px",
                      }}
                    >
                      <strong>
                        Trust &amp; Progression Checklist (Level {progressionRule.currentLevel} /{" "}
                        {progressionRule.requiredLevel} required):
                      </strong>
                      <ul style={{ margin: "4px 0 0", paddingLeft: "18px" }}>
                        {progressionRule.checks.map((chk) => (
                          <li key={chk.code}>
                            <strong>{chk.passed ? "[PASS]" : "[NEEDED]"}</strong> {chk.label}:{" "}
                            {chk.message}
                          </li>
                        ))}
                      </ul>
                      <div style={{ marginTop: "6px" }}>
                        <Link href="/progression">View full progression dashboard &raquo;</Link>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {error && <div className="retro-alert retro-alert-error">{error}</div>}

              <form onSubmit={(e) => void handleSubmit(e)}>
                <div className="retro-form-row">
                  <label className="retro-label" htmlFor="comm-name">
                    Community Name
                  </label>
                  <input
                    id="comm-name"
                    type="text"
                    className="retro-input"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    minLength={3}
                    maxLength={80}
                    required
                  />
                </div>

                <div className="retro-form-row">
                  <label className="retro-label" htmlFor="comm-slug">
                    URL Slug (optional, lowercase letters/numbers/hyphens)
                  </label>
                  <input
                    id="comm-slug"
                    type="text"
                    className="retro-input"
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    placeholder="retro-web-builders"
                  />
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                    gap: "10px",
                    marginBottom: "10px",
                  }}
                >
                  <div>
                    <label className="retro-label" htmlFor="comm-category">
                      Category
                    </label>
                    <select
                      id="comm-category"
                      className="retro-input"
                      value={categorySlug}
                      onChange={(e) => setCategorySlug(e.target.value)}
                    >
                      <option value="">General</option>
                      {categories.map((cat) => (
                        <option key={cat.slug} value={cat.slug}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="retro-label" htmlFor="comm-membership">
                      Membership Model
                    </label>
                    <select
                      id="comm-membership"
                      className="retro-input"
                      value={membershipModel}
                      onChange={(e) =>
                        setMembershipModel(
                          e.target.value as
                            "public_open" | "approval_required" | "private_invite_only",
                        )
                      }
                    >
                      <option value="public_open">Public Open (anyone can join)</option>
                      <option value="approval_required">
                        Approval Required (listed, requests reviewed)
                      </option>
                      <option value="private_invite_only">
                        Private Invite-Only (hidden from search &amp; directory)
                      </option>
                    </select>
                  </div>
                </div>

                <div className="retro-form-row">
                  <label className="retro-label" htmlFor="comm-desc">
                    Description
                  </label>
                  <textarea
                    id="comm-desc"
                    className="retro-textarea"
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    required
                  />
                </div>

                <div className="retro-form-row">
                  <label className="retro-label" htmlFor="comm-welcome">
                    Welcome Message (plain text)
                  </label>
                  <textarea
                    id="comm-welcome"
                    className="retro-textarea"
                    rows={2}
                    value={welcomeText}
                    onChange={(e) => setWelcomeText(e.target.value)}
                  />
                </div>

                <div className="retro-form-row">
                  <label className="retro-label" htmlFor="comm-rules">
                    Community Rules
                  </label>
                  <textarea
                    id="comm-rules"
                    className="retro-textarea"
                    rows={3}
                    value={rulesText}
                    onChange={(e) => setRulesText(e.target.value)}
                  />
                </div>

                <div
                  style={{
                    border: "1px solid #9db2ce",
                    background: "#f4f7fb",
                    padding: "10px",
                    marginBottom: "10px",
                  }}
                >
                  <strong style={{ fontSize: "12px" }}>
                    Declarative Community Theme (Validated Safe Palette — No Raw CSS/HTML)
                  </strong>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
                      gap: "10px",
                      marginTop: "8px",
                    }}
                  >
                    <div>
                      <label className="retro-label" htmlFor="theme-bg">
                        Banner Tint (#RRGGBB)
                      </label>
                      <input
                        id="theme-bg"
                        type="color"
                        value={bannerBgHex}
                        onChange={(e) => setBannerBgHex(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="retro-label" htmlFor="theme-accent">
                        Accent Border (#RRGGBB)
                      </label>
                      <input
                        id="theme-accent"
                        type="color"
                        value={accentHex}
                        onChange={(e) => setAccentHex(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="retro-label" htmlFor="theme-border">
                        Border Style
                      </label>
                      <select
                        id="theme-border"
                        className="retro-input"
                        value={borderStyle}
                        onChange={(e) =>
                          setBorderStyle(e.target.value as "solid" | "double" | "ridge" | "dashed")
                        }
                      >
                        <option value="solid">Solid</option>
                        <option value="double">Double</option>
                        <option value="ridge">Ridge</option>
                        <option value="dashed">Dashed</option>
                      </select>
                    </div>
                  </div>
                </div>

                <label
                  style={{
                    display: "flex",
                    gap: "6px",
                    alignItems: "center",
                    marginBottom: "10px",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={enableChat}
                    onChange={(e) => setEnableChat(e.target.checked)}
                  />
                  <span>Enable linked Community Group Chat</span>
                </label>

                <button
                  type="submit"
                  className="retro-btn retro-btn-primary"
                  disabled={submitting || (eligibility !== null && !eligibility.eligible)}
                >
                  {submitting ? "Creating..." : "Create Community"}
                </button>
              </form>
            </>
          )}
        </div>
      </section>
    </PublicShell>
  );
}
