# Master Specification — Retro Social Networking Platform (Curated Overview)

**This is a curated high-level overview only.**  
**Immutable verbatim requirements:** [`ORIGINAL_MASTER_SPECIFICATION.md`](ORIGINAL_MASTER_SPECIFICATION.md) (full original 58-section owner prompt).  
**Stable requirement IDs:** [`REQUIREMENTS_CATALOGUE.md`](REQUIREMENTS_CATALOGUE.md).  
Unresolved items: [`DECISION_REGISTER.md`](DECISION_REGISTER.md). Progress: [`DEVELOPMENT_PROGRESS.md`](DEVELOPMENT_PROGRESS.md).  

Do not treat this curated file as complete requirements preservation.

## 1. Product objective

Independent social networking platform inspired by MySpace / SpaceHey / the social web of ~2003–2009.

**Not:** a SpaceHey clone; not Instagram, Facebook, Discord, or X.

**Centred on:** personal identity, creative freedom, customisable profiles, friendships, interest communities, forums, chronological feeds, expression, achievements, nostalgia, belonging.

**Engineering bar:** authentic early-2000s visual design with modern performance, security, accessibility, responsive design, and trust-and-safety.

**Age:** strictly 16+. Users aged 16–17 are minors. Safety is architectural, not optional.

**Branding:** name/domain unset. Use central branding configuration only — never hardcode placeholder brand strings across the app.

## 2. Design direction

- ~80% authentic early-2000s social site, ~20% refined craft.
- Default chrome: clean, neutral, organised. Creative expression belongs on profiles.
- Rejected: busy Frutiger Aero / glitter / giant logos / saturated clutter; modern SaaS dashboard with retro skin; Y2K gaming excess.
- Use: white/light-grey surfaces, classic blue nav, darker blue headers, rectangular panels, thin borders, bevelled buttons, colourful retro icons, blue links, tables, numbered pagination.
- Avoid: pill nav everywhere, glassmorphism, huge empty space, neon, modern feed-first UI that erases retro identity.
- Typography: Verdana / Tahoma / Arial (or licensed alternatives). Readable. No pixel fonts for body/a11y text.
- Fully responsive; desktop multi-column; mobile stacks without becoming a generic modern app shell.
- Global nav protected from user HTML/CSS.

## 3. Core product surfaces

| Surface | Intent |
|---|---|
| Landing | Welcome, Top Pro Supporters (5), intro, New Members (3), footer |
| Auth | Register, login, verify, reset, sessions, optional user 2FA, mandatory staff MFA |
| Profiles | MySpace-inspired personal spaces + contact panel + friends |
| Profile Studio | Visual editor + HTML/CSS + live preview on one document model |
| Layouts & assets | Public layout library + creative asset library |
| Feed / blogs / bulletins | Chronological social content |
| Forums | Classic discussion boards |
| Groups | Interest communities with unlock requirements |
| Messaging | MSN-inspired realtime DM/groups (server-moderated, not E2EE) |
| Progression | XP, levels, ranks, achievements, leaderboards |
| Pro Supporters | Paid cosmetics + showcase eligibility — no moderation privileges |
| Admin | Full operational control centre |

## 4. Non-negotiable safety rules

1. One universal moderation + punishment system for all content types.
2. No NSFW communities or adult modes.
3. Ordinary profanity allowed; context determines harassment/hate.
4. Strict link policy: validated Instagram/TikTok + approved platform pages only.
5. Profile HTML/CSS must not execute JS, steal sessions, or hide report/block/nav.
6. Quarantine removes public access immediately; evidence preserved separately.
7. Enforcement is backend-authoritative; frontend state is never trusted.
8. No public UGC, messaging, or communities before safety infrastructure is operational.
9. Passwords: Argon2id (or equivalent); never logged, emailed, or shown to staff.
10. Do not sell personal data; no ad-resale infrastructure.

## 5. Technology commitment

TypeScript + Node.js modular monolith:

- **Web/Admin UI:** Next.js (App Router) + React + TypeScript
- **API:** NestJS (TypeScript) on Node.js
- **Workers:** NestJS + BullMQ
- **DB:** PostgreSQL + Drizzle
- **Cache/queues/realtime fanout:** Redis
- **Storage:** S3-compatible (R2)
- **CDN/WAF:** Cloudflare
- **Payments:** Stripe Billing
- **Profile sandbox:** separate untrusted origin + iframe + strict CSP

HTML/CSS are presentation layers. Security is enforced in TypeScript/Node services, not by avoiding HTML.

## 6. Implementation phases

0 Planning → 1 Foundation → 2 Safety → 3 Public site/profiles → 4 Profile Studio → 5 Creative ecosystem → 6 Social content → 7 Forums → 8 Messaging/communities → 9 Progression → 10 Pro Supporters → 11 Admin expansion → 12 Hardening → 13 Controlled launch

See [`IMPLEMENTATION_ROADMAP.md`](IMPLEMENTATION_ROADMAP.md).

## 7. Related documents

- [`PRODUCT_REQUIREMENTS.md`](PRODUCT_REQUIREMENTS.md)
- [`ARCHITECTURE.md`](ARCHITECTURE.md)
- [`DATABASE_SCHEMA.md`](DATABASE_SCHEMA.md)
- [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md)
- [`PROFILE_CUSTOMISATION.md`](PROFILE_CUSTOMISATION.md)
- [`MODERATION_POLICY.md`](MODERATION_POLICY.md)
- [`PUNISHMENT_MATRIX.md`](PUNISHMENT_MATRIX.md)
- [`CHILD_SAFETY.md`](CHILD_SAFETY.md)
- [`SECURITY_ARCHITECTURE.md`](SECURITY_ARCHITECTURE.md)
- [`ADMIN_PERMISSIONS.md`](ADMIN_PERMISSIONS.md)
- [`API_SPECIFICATION.md`](API_SPECIFICATION.md)
- [`TESTING_STRATEGY.md`](TESTING_STRATEGY.md)
- [`DECISION_REGISTER.md`](DECISION_REGISTER.md)
