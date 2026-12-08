import { getDisplayTitle, brandingConfig } from "@retro-social/branding";

/**
 * Phase 1A temporary application shell only.
 * Not the final landing page, nav, profiles, or social feed.
 */
export default function HomePage() {
  const title = getDisplayTitle();

  return (
    <>
      <header className="shell-header">
        <h1>{title}</h1>
        <p style={{ margin: "4px 0 0", fontSize: "0.9rem" }}>
          {brandingConfig.slogan || "Internal engineering foundation (Phase 1A)"}
        </p>
      </header>
      <main className="shell-main">
        <h2 style={{ marginTop: 0 }}>Development shell</h2>
        <p>
          This page is a temporary runnable shell for Project Space. Public branding, the final
          landing page, profiles, and social features are not implemented yet.
        </p>
        <div className="shell-panel">
          <strong>Phase 1A status</strong>
          <ul>
            <li>
              Same-origin <code>/api</code> rewrite to NestJS (host-only cookie ready)
            </li>
            <li>Public registration disabled by configuration</li>
            <li>Sandbox security not implemented (Phase 4)</li>
          </ul>
          <button type="button" className="shell-btn" disabled>
            Placeholder control
          </button>
        </div>
      </main>
    </>
  );
}
