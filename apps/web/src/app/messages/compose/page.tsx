"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { PublicShell } from "@/components/PublicShell";
import { authApiRequest, type AuthSessionResponse } from "@/lib/auth-api";
import { phase8Api } from "@/lib/phase8-api";

const RETRO_EMOTICONS = [":)", ":(", ";)", ":D", ":P", "<3", "B)", "o_O", ":star:", ":wave:"];

function ComposeMailInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [session, setSession] = useState<AuthSessionResponse | null>(null);
  const [recipientUsername, setRecipientUsername] = useState(searchParams.get("to") ?? "");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [draftId, setDraftId] = useState<string | undefined>(
    searchParams.get("draftId") ?? undefined,
  );
  const [attachmentIds, setAttachmentIds] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    void authApiRequest<AuthSessionResponse>("/session").then((res) => {
      if (res.ok) setSession(res.data);
    });
  }, []);

  useEffect(() => {
    if (!draftId || !session?.authenticated) return;
    void phase8Api.listDrafts().then((res) => {
      if (!res.ok) return;
      const found = res.data.items.find((d) => d.id === draftId);
      if (found) {
        setSubject(found.subject ?? "");
        setBody(found.bodyText ?? "");
      }
    });
  }, [draftId, session?.authenticated]);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !session?.csrfToken) return;
    setUploading(true);
    setError(null);
    const res = await phase8Api.uploadMessageImageAttachment(file, session.csrfToken);
    setUploading(false);
    if (res.ok) {
      setAttachmentIds((prev) => [...prev, res.data.mediaId]);
      setNotice("Image uploaded to quarantine for safety scanning and attached.");
    } else {
      setError(res.error.message);
    }
    e.target.value = "";
  }

  async function handleSaveDraft() {
    if (!session?.csrfToken) return;
    setSavingDraft(true);
    setError(null);
    const res = await phase8Api.saveDraft({ draftId, subject, body }, session.csrfToken);
    setSavingDraft(false);
    if (res.ok) {
      setDraftId(res.data.draftId);
      setNotice("Encrypted private draft saved.");
    } else {
      setError(res.error.message);
    }
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!session?.csrfToken) return;
    setSubmitting(true);
    setError(null);
    const res = await phase8Api.composeMail(
      {
        recipientUsername: recipientUsername.trim().replace(/^@/, ""),
        subject: subject.trim(),
        body,
        attachmentMediaIds: attachmentIds.length > 0 ? attachmentIds : undefined,
        clientIdempotencyKey: `mail-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      },
      session.csrfToken,
    );
    setSubmitting(false);
    if (res.ok) {
      if (draftId) {
        await phase8Api.deleteDraft(draftId, session.csrfToken);
      }
      router.push(`/messages/mail/${encodeURIComponent(res.data.conversationId)}`);
    } else {
      setError(res.error.message);
    }
  }

  return (
    <PublicShell activeNav="messages" sessionOverride={session} onSessionChange={setSession}>
      <section
        className="retro-panel"
        style={{ fontFamily: "'Courier New', Courier, monospace" }}
        aria-label="Compose Private Mail"
      >
        <div
          className="retro-panel-header"
          style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
        >
          <span>Compose Classic Private Mail</span>
          <Link href="/messages" className="retro-btn" style={{ textDecoration: "none" }}>
            &laquo; Back to Mail Center
          </Link>
        </div>

        <div className="retro-panel-body">
          {!session?.authenticated ? (
            <div className="retro-alert retro-alert-info">
              Please <Link href="/login">sign in</Link> to compose Private Mail.
            </div>
          ) : (
            <form onSubmit={(e) => void handleSend(e)}>
              {error && <div className="retro-alert retro-alert-error">{error}</div>}
              {notice && <div className="retro-alert retro-alert-info">{notice}</div>}

              <div className="retro-form-row">
                <label className="retro-label" htmlFor="mail-to">
                  To (Username)
                </label>
                <input
                  id="mail-to"
                  type="text"
                  className="retro-input"
                  value={recipientUsername}
                  onChange={(e) => setRecipientUsername(e.target.value)}
                  placeholder="username"
                  required
                />
              </div>

              <div className="retro-form-row">
                <label className="retro-label" htmlFor="mail-subject">
                  Subject
                </label>
                <input
                  id="mail-subject"
                  type="text"
                  className="retro-input"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  maxLength={140}
                  placeholder="Subject line..."
                  required
                />
              </div>

              <div className="retro-form-row">
                <label className="retro-label" htmlFor="mail-body">
                  Message Body
                </label>
                <div style={{ display: "flex", gap: "4px", flexWrap: "wrap", marginBottom: "6px" }}>
                  {RETRO_EMOTICONS.map((emo) => (
                    <button
                      key={emo}
                      type="button"
                      className="retro-btn"
                      style={{ padding: "2px 6px", fontSize: "11px" }}
                      onClick={() => setBody((prev) => `${prev}${prev ? " " : ""}${emo} `)}
                    >
                      {emo}
                    </button>
                  ))}
                </div>
                <textarea
                  id="mail-body"
                  className="retro-textarea"
                  rows={8}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Write your classic private mail..."
                  required
                />
              </div>

              <div className="retro-form-row">
                <label className="retro-label" htmlFor="mail-attach">
                  Image Attachment (JPEG/PNG/GIF/WebP, quarantined &amp; scanned)
                </label>
                <input
                  id="mail-attach"
                  type="file"
                  accept="image/jpeg,image/png,image/gif,image/webp"
                  onChange={(e) => void handleFileChange(e)}
                  disabled={uploading}
                />
                {attachmentIds.length > 0 && (
                  <p className="retro-help">Attached media IDs: {attachmentIds.join(", ")}</p>
                )}
              </div>

              <div className="retro-actions">
                <button
                  type="submit"
                  className="retro-btn retro-btn-primary"
                  disabled={submitting || uploading}
                >
                  {submitting ? "Sending..." : "Send Private Mail"}
                </button>
                <button
                  type="button"
                  className="retro-btn"
                  disabled={savingDraft}
                  onClick={() => void handleSaveDraft()}
                >
                  {savingDraft ? "Saving Draft..." : "Save Draft"}
                </button>
              </div>
            </form>
          )}
        </div>
      </section>
    </PublicShell>
  );
}

export default function ComposeMailPage() {
  return (
    <Suspense fallback={<div className="retro-container">Loading composer...</div>}>
      <ComposeMailInner />
    </Suspense>
  );
}
