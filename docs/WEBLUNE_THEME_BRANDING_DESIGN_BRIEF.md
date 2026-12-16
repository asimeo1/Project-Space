# Weblune theme branding design brief

**Status:** Design brief only. **No final logos. No provisional assets approved for production.**  
**Architecture:** `@retro-social/branding` typed registry with accessible text fallback.  
**Related:** [`WEBLUNE_BRAND_INFRA_DEPLOYMENT.md`](WEBLUNE_BRAND_INFRA_DEPLOYMENT.md) · [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md)

Canonical public name: **Weblune**. Internal theme keys stay unchanged. Classic public display name: **Weblune Classic**.

Until reviewed artwork exists, every surface must render the word **Weblune** (or the env override) as text. Do not ship invented marks.

---

## Shared asset set (every theme)

| Role | Placement | Dimensions | Formats | Contrast |
|---|---|---|---|---|
| Wordmark | Header / about | 240×48 CSS px (export 2×) | SVG preferred; PNG/WebP fallback | Light and dark variants when polarity requires |
| Compact mark | Favicon-adjacent / mobile header | 32×32 | SVG + PNG | Must remain identifiable at 16×16 |
| Header desktop | PublicShell header | 320×64 | SVG/WebP | Match theme header chrome |
| Header compact | Narrow viewports | 160×40 | SVG/WebP | Same as desktop, simplified |
| Decorative | Theme ornament slot | theme-specific; never replaces nav | SVG/WebP | Decorative only; `alt=""` if ornamental |
| 88×31 badge | Footer badge strip | **88×31** | PNG/WebP, pixel-aligned | Readable at 1×; no third-party trademarks |
| Text fallback | Always available | n/a | live text | WCAG AA against header background |

Accessible name: `Weblune` plus role when an image is shown. Missing or unapproved assets resolve to text.

Do not alter user profile CSS/HTML freedom. Platform marks belong to host chrome only. Profile routes suspend platform theme.

---

## Per-theme visual direction

Artwork must follow each theme’s existing early-web language. Do not flatten all twelve into a generic SaaS wordmark.

### Weblune Classic (`classic`, light)
Steel-blue portal header, Win32 bevels, Verdana/Tahoma. Wordmark: compact bitmap-leaning serif or Tahoma-like grotesque, navy on silver. Badge: 88×31 portal button reading Weblune. Need light-header contrast; dark variant only if a dark classic environment is later used for host chrome.

### Cyberwave 2000 (`cyberwave`, dark)
Late-90s sci-fi portal. Wordmark: geometric extended caps, ice cyan on slate. Light-on-dark primary; provide a light-surface variant for high-contrast mode. Compact mark: simple orbital chevron, not a copied franchise glyph.

### Aero Paradise (`aero-paradise`, light)
Frutiger-aero glass and sky gradients. Wordmark: humanist sans with a single water-drop or horizon cue. Avoid unreadable transparency; keep a solid fallback plate behind the mark.

### Metro Pulse (`metro-pulse`, dark)
Urban night / equalizer. Wordmark: condensed gothic, electric accent. Dark-first; light plate for HC mode.

### Soft Club 99 (`soft-club-99`, light)
Soft Y2K club flyer. Wordmark: rounded sans, candy contrast without neon bloom on body text. Badge may use sticker geometry unique to this theme.

### Sugar.exe (`sugar-exe`, light)
Pastel .exe / deco. Wordmark: pixel or rounded display that still reads at 14px header size. Compact mark: original Mochimimi/Puru-adjacent emblem only if separately approved; otherwise letter mark.

### Midnight Scene (`midnight-scene`, dark)
Scene/goth portal. Wordmark: high-contrast pale type on near-black. Provide light-surface variant.

### Liquid Chrome (`liquid-chrome`, dark)
Chrome/Y2K metal. Wordmark: restrained chrome gradient **plus** a flat high-contrast fallback (gradients fail HC). Never rely on shine alone.

### Virtual Sunset (`virtual-sunset`, light)
Sunset mall / vacation portal. Wordmark: warm display over a solid cream plate. Badge: 88×31 sunset strip with Weblune text still legible.

### Terminal 86 (`terminal-86`, dark)
Phosphor terminal. Wordmark: monospace, single phosphor color. Compact mark: block cursor + W. Light variant for inverted HC.

### Tokyo Pocket (`tokyo-pocket`, light)
Pocket/keitai stationery. Wordmark: compact friendly sans. Keep Japanese-capable fallback fonts already in the theme stack; do not embed unlicensed display fonts.

### Jelly Hardware (`jelly-hardware`, light)
Translucent gadget plastic. Wordmark: bold rounded sans on opaque jelly plate. Avoid low-contrast type on blur.

---

## Production rules

1. Owner visual review required per theme.  
2. `approvedForProduction` stays false until explicit sign-off.  
3. Registry entries without approval resolve to text.  
4. Favicon remains the existing generic icon until a compact mark is approved.  
5. Profile customization and sandbox rendering stay independent of platform wordmarks.

See `docs/WEBLUNE_THEME_ASSET_AUDIT.md` for the current asset audit and missing-art brief. Production approval is still unset.
