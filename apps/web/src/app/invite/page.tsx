"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo } from "react";
import { RetroChrome } from "../../components/RetroChrome";

function InviteContent() {
  const searchParams = useSearchParams();
  const token = useMemo(() => {
    const raw = searchParams.get("token")?.trim() ?? "";
    return raw.length >= 32 && raw.length <= 128 ? raw : "";
  }, [searchParams]);

  const registerHref = token ? `/register?invite=${encodeURIComponent(token)}` : "/register";

  return (
    <RetroChrome activeSection="invite">
      <div style={{ maxWidth: "560px", margin: "0 auto" }}>
        <section className="retro-panel">
          <div className="retro-panel-header">Launch Invitation</div>
          <div className="retro-panel-body">
            <p style={{ marginTop: 0 }}>
              Project Space uses invite-only registration during controlled launch. Public
              registration remains disabled until the owner explicitly authorizes it. The platform
              is 16+ only: registration collects a self-declared date of birth (not a verified age
              check). Adult-only features remain locked without verified age assurance.
            </p>
            {token ? (
              <div className="retro-alert retro-alert-success" role="status">
                <p style={{ margin: "0 0 8px" }}>
                  An invitation token was detected in this link. Continue to registration to redeem
                  it. Invitations never bypass the 16+ self-declared DOB gate, email verification,
                  anti-bot checks, or Terms acceptance — and never grant verified-adult status.
                </p>
                <p style={{ margin: 0 }}>
                  <Link href={registerHref}>Continue to registration</Link>
                </p>
              </div>
            ) : (
              <div className="retro-alert" role="status">
                <p style={{ margin: "0 0 8px" }}>
                  No invitation token was found in this URL. Ask an authorized operator for a
                  single-use invite link, or open a link that includes <code>?token=…</code>.
                </p>
                <p style={{ margin: 0 }}>
                  <Link href="/login">Sign in</Link> if you already have an account.
                </p>
              </div>
            )}
          </div>
        </section>
      </div>
    </RetroChrome>
  );
}

export default function InvitePage() {
  return (
    <Suspense
      fallback={
        <RetroChrome activeSection="invite">
          <p role="status">Loading invitation…</p>
        </RetroChrome>
      }
    >
      <InviteContent />
    </Suspense>
  );
}
