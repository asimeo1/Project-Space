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
