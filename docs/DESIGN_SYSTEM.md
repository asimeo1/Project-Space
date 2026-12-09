# Design System

## Intent

Exceptionally well-designed ~2005 social website, rebuilt with modern tech. Default chrome is clean and classic. Profiles are where heavy expression happens.

## Branding

All brand strings and assets come from `packages/branding` / `branding_config`. Do not hardcode temporary product names in components.

## Colour tokens (`packages/design-tokens`)

| Token | Role | Provisional value |
|---|---|---|
| `--color-bg` | Page background | `#ffffff` |
| `--color-bg-muted` | Panels / zebra | `#f0f0f0` |
| `--color-nav` | Nav bar | `#3b5998`-inspired classic blue `#2f5aa0` |
| `--color-header` | Darker header | `#1e3a6e` |
| `--color-link` | Hyperlinks | `#0000ee` / visited `#551a8b` |
| `--color-border` | Thin borders | `#999999` |
| `--color-text` | Body | `#111111` |
| `--color-panel` | Rectangle panels | `#ffffff` with border |
| `--color-gold` | Rank 1 | restrained metallic gold |
| `--color-silver` | Rank 2 | restrained silver |
| `--color-bronze` | Rank 3 | restrained bronze |
| `--color-danger` | Report / errors | classic red |

Gradients: subtle blue header gradients only. No purple SaaS defaults. No cream-serif terracotta cluster. No glitter overlays on chrome.

## Typography

- **Public UI & Standard Profiles (Phase 4 Global Migration):** Courier New monospace (`--font-ui: "Courier New", Courier, "Nimbus Mono PS", "Liberation Mono", monospace`) across all public platform pages, navigation chrome, forms, directories, and Standard Profiles, with tuned compact sizes, readable line heights, and responsive wrapping (`overflow-wrap: anywhere` on monospace URLs/usernames) so mobile `375px` viewports remain readable without horizontal overflow.
- **Admin Portal Isolation:** Admin operational routes retain crisp sans-serif readability via `--font-admin-ui: Verdana, Tahoma, "DejaVu Sans", sans-serif` scoped to `.admin-shell`.
- **Profile Studio Custom Fonts:** 11 curated system-safe fonts (`courier_new` default, `verdana`, `tahoma`, `trebuchet_ms`, `georgia`, `times_new_roman`, `arial`, `lucida_console`, `impact`, `comic_sans_ms`, `palatino`) with zero external webfont CDN dependencies (`font-src 'none'` in sandbox CSP).
- No pixel fonts for long-form or critical a11y text.

## Iconography

Custom colourful retro set inspired by classic desktop/MSN/early web (without copying protected assets): mail, folder, friend-add, report flag, star, speech bubble, trophy, medal, silhouette, globe, search.

Sizes: 16×16 / 24×24 typical. Not monochrome outline-only as the whole identity.

## Components

| Component | Rules |
|---|---|
| Global nav | Horizontal classic bar; active state clear; mobile expandable |
| Panels | Rectangular; thin decorative borders; subtle shadow optional |
| Buttons | Tasteful bevel; not oversized pills |
| Forms | Compact labels + inputs |
| Tables | Classic data tables for forums/leaderboards |
| Pagination | Numbered |
| Links | Traditional underline where appropriate |
| Cards | Default: no cards. Cards only when they contain a real interaction |

## Layout

- Desktop: multi-column classic website structure
- Tablet/mobile: stack columns; collapse secondary nav; adapt tables (scroll or stacked rows)
- Do not shrink desktop unreadably
- Do not replace mobile with generic modern social chrome

## Leaderboard / showcase metallic treatment

Positions 1–3: subtle gold/silver/bronze panels + classic medal/trophy. Positions 4–5 (landing): standard panels. Tasteful only.

## Motion

Restrained. Prefer 2–3 intentional motions max on marketing surfaces. Honour `prefers-reduced-motion`. Profiles may offer reduced-motion viewing mode.

## Accessibility

- Visible focus states
- Semantic HTML
- Contrast AA for default chrome
- Alt text on meaningful images
- Keyboard alternatives to drag-and-drop in Studio
- “View default layout” always available for profiles
- Report/Block always accessible regardless of custom CSS

## Admin UI

May prioritise operational density and clarity over public retro fidelity, while remaining coherent. Never ship non-functional vanity metric cards with fabricated numbers.

## Anti-patterns (banned in default chrome)

Excessive rounded cards · pill navigation everywhere · glassmorphism · giant decorative logos · glitter · neon · landscape wallpaper behind every page · huge empty hero whitespace · modern algorithmic feed skin as the platform identity
