import { brandingConfig } from "@retro-social/branding";

/**
 * Phase 0 placeholder only — not a production landing page.
 * Full landing ships in Phase 3 after safety foundation.
 */
export default function HomePage() {
  const title = brandingConfig.displayName || "Platform";

  return (
    <main>
      <h1>{title}</h1>
      <p>
        Phase 0 scaffold. See <code>docs/MASTER_SPECIFICATION.md</code> and wait
        for Phase 1 foundation before feature work.
      </p>
    </main>
  );
}
