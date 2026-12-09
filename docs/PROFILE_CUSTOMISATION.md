# Profile Customisation Architecture

## Goals

Users build unique MySpace-inspired profiles with significant HTML/CSS freedom **without** gaining the ability to attack the platform, users, or sessions.

## Document model

Single structured **Profile Document** (JSONB) shared by visual editor, code editor, and renderer:

```json
{
  "schemaVersion": 1,
  "sections": [
    {
      "id": "sec_...",
      "type": "core" | "contact" | "friends" | "custom" | "custom_code",
      "blocks": [],
      "style": {},
      "locked": false
    }
  ],
  "globalCss": "/* scoped */",
  "meta": { "title": "" }
}
```

- Section/block IDs stable across edits
- Visual changes mutate the document; HTML/CSS views are projections
- Unsupported-but-safe markup preserved in `custom_code` blocks — never silently deleted
- Compatibility limits explained in UI

## Editor modes

1. **Visual** — section tree, property panels, structured drag-and-drop, drop zones
2. **HTML/CSS** — CodeMirror (or equivalent): highlight, lint, format, search
3. **Live preview** — desktop/tablet/mobile + default-layout + reduced-motion

Editor chrome itself is retro (toolbars, tabs, bevelled buttons), not generic SaaS.

## Protected sections

Cannot remove or functionally disable:

- Core profile info / avatar
- Contact panel (including Report / Block)
- Friends / official badges as applicable
- Platform navigation (outside document)
- Safety notices

Users may style supported aspects only.

## Validation pipeline (save/publish)

1. Parse HTML (`parse5`)
2. Parse CSS (`csstree`)
3. Allowlist elements, attributes, properties
4. Validate asset references (platform-hosted only)
5. Detect unsafe structures (scripts, handlers, imports, iframes, etc.)
6. Link policy scan
7. Text moderation
8. Isolated render + resource budgets
9. A11y/perf checks
10. Approve or reject with actionable errors (line/component)

Accidental unsupported code ≠ automatic punishment. Deliberate malice → enforcement policy.

## Rendering isolation

| Control | Implementation |
|---|---|
| Origin | Separate sandbox host (`apps/sandbox-renderer`) |
| Embed | iframe from parent profile page |
| CSP | no script, restricted network, no privileged parents |
| Cookies | sandbox cannot read auth cookies |
| Assets | platform CDN only |
| Admin preview | same isolation or stronger |

User CSS must not cover or hide Report/Block (structural guarantees outside sandbox + tests).

## Versioning

- Autosave drafts
- Publish creates new version → pending/approved
- Public shows last approved published only
- History, restore, duplicate, personal saved layouts
- Compromised design → restore last safe approved version

## Layout application

Apply layout → backup current → copy into editor → preserve identity/friends/achievements/handles → preview → security checks → publish after approval. Independent copy; upstream edits do not mutate applied profiles unless user opts into updates.

## Sync rules

- Visual ↔ document ↔ code projections
- Lossless for supported components
- Custom code islands round-trip as opaque safe markup
- Never string-replace HTML as source of truth

## Phase 4 Implementation Status

Implemented on `phase-4-profile-studio`:
- Canonical document schema (`ProfileLayoutDocumentV1`, 11 curated fonts, 12 decorative zones, 4-tier code preservation): `packages/shared/src/studio.ts`
- AST sanitizer (`parse5` + `css-tree`), bidirectional Visual↔Code sync, SpaceHey importer, and redacted export: `packages/moderation/src/studio/*`
- Zero-privilege isolated sandbox HTTP renderer (`apps/sandbox-renderer`) with fail-closed CSP, HMAC-signed internal capability fetch, and zero DB/cookie/secret access
- Full Studio API & worker promotion/retention: `apps/api/src/studio/*`, `apps/worker/src/moderation-processor.ts`, `apps/worker/src/retention-purge.ts`
- Interactive `/profile/studio` workspace (Visual / CodeMirror 6 / Split View, 85 original CC0-1.0 starter assets, Import/Export, Version History/Restore, Reset to Default) & host-controlled `/u/[username]` `"View Standard Profile (Default Layout)"` toggle
- Detailed specs: `docs/PROFILE_STUDIO_SPECIFICATION.md`, `docs/SANDBOX_THREAT_MODEL.md`, `docs/ASSET_ARCHITECTURE_AND_LICENSING.md`

## Sandbox trust boundary (P0-06)

A separate application folder is **not** sufficient isolation. Security is enforced by **origin, cookies, CSP, iframe flags, and credential-free content delivery**.

### Deployment target

- Production: host sandbox on a **separate registrable domain** (e.g. `profile-assets.example.net`) — not merely a sibling subdomain that shares the site’s cookie parent if that would expose auth cookies.
- Local: distinct origin (`SANDBOX_ORIGIN`) with no auth cookies set for that host.

### Browser controls

| Control | Requirement |
|---|---|
| Cookies | No authentication cookies on sandbox domain |
| iframe | `sandbox` attributes: no scripts, no forms, no top-nav, no pointer-lock as applicable; allow only needed flags |
| CSP | Default deny; no `script-src` execution; restrict `connect-src`/`img-src`/`font-src`/`style-src` to approved asset CDN |
| Network | No arbitrary user-driven fetches; no tracking pixels |
| APIs | Sandbox cannot call privileged API; no DB credentials in renderer |
| Content feed | Renderer receives **pre-approved sanitized HTML/CSS** via signed short-lived URLs or server-side inject of static files — not a privileged DB session |

### Allowlists & budgets

- HTML element/attribute allowlists (`parse5`)  
- CSS property allowlists (`csstree`); block imports, expression, behavior, etc.  
- Document size, nesting depth, animation, selector complexity budgets  
- Approved asset hosts only  

### Anti-phishing / anti-impersonation

- Block fake login forms and credential fields  
- Official badges only from trusted platform components outside UGC  
- Platform nav, Report, Block, account controls **outside** the iframe  

### Supported styling of protected sections

Protected sections may expose a limited style API (colors/borders within bounds) applied by the **platform**, not by unconstrained absolute positioning over chrome.

### Admin previews

Admin dashboard previews use the **same or stricter** sandbox isolation — never `dangerouslySetInnerHTML` in the privileged origin.

### Security tests (Phase 4)

Script execution attempts, cookie theft, overlay of Report/Block, exfil via CSS/attr, nested iframe breakout, CSP bypass, large CSS DoS, phishing form injection, badge impersonation.

**Do not implement full Profile Studio during Phase 0 corrections.**
