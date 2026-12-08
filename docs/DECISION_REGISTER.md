# Decision Register

Track product/architecture decisions. **Proposed** values are not approved. Do not hardcode proposed values as final in production config without updating status to `Accepted`.

| ID | Topic | Status | Proposed default | Accepted value | Notes |
|---|---|---|---|---|---|
| BRAND-NAME | Platform name | Unset | — | | Central branding config only |
| BRAND-DOMAIN | Domain | Unset | — | | |
| BRAND-LOGO | Logo / visual identity | Unset | — | | |
| STACK-CORE | TS/Node Nest+Next monorepo | Accepted | NestJS + Next.js + PG + Redis | NestJS + Next.js + PG + Redis | Owner confirmed TypeScript/Node direction |
| HOST-PROVIDER | Hosting | Unset | Fly.io or Render + CF | | |
| PAY-PROVIDER | Payments | Accepted | Stripe Billing | Stripe Billing | |
| PAY-PRICE | Subscription pricing | Unset | — | | |
| EMAIL-PROVIDER | Transactional email | Proposed | Postmark | | Resend alternative |
| STORAGE | Object storage | Proposed | Cloudflare R2 | | MinIO local |
| CDN-WAF | Edge security | Accepted | Cloudflare | Cloudflare | |
| XP-AMOUNTS | XP reward amounts | Unset | — | | Server config |
| XP-LEVELS | Level thresholds | Unset | — | | |
| XP-RANKS | Rank names | Unset | Classic-internet inspired TBD | | Need approval |
| COMMUNITY-LEVEL | Community create unlock | Proposed | Configurable level+trust | | Exact level unset |
| ACHIEVEMENTS | Achievement catalogue | Unset | — | | |
| ASSET-RARITY | Supporter rarity labels | Unset | — | | |
| PUNISH-DURATIONS | Mute/suspend durations | Unset | See PUNISHMENT_MATRIX provisional | | **Launch blocker** |
| PUNISH-ESCALATION | Escalation matrix | Unset | Provisional table only | | **Launch blocker** |
| FILTER-DICTS | Owner filter dictionaries | Unset | Infrastructure first | | Import later |
| MOD-VENDOR | Image moderation vendor | Unset | — | | |
| AI-MODEL | Secondary AI moderator | Unset | Structured output only | | |
| AGE-ASSURANCE-PROVIDER | Age assurance | Unset | DOB + server calc minimum | | May add vendor |
| MSG-ADULT-MINOR | Adult↔minor messaging policy | Unset | No unsolicited adult→minor DM | | **Launch blocker for Phase 8** |
| SHOWCASE-ELIG | Public promo eligibility | Proposed | Consenting adults only | | |
| NEW-MEMBER-WINDOW | New member eligibility window | Proposed | 7 days | | Admin configurable |
| NEW-MEMBER-ROTATION | Rotation interval | Unset | — | | Admin configurable |
| SUB-ASSET-EXPIRY | Exclusive assets after sub ends | Proposed | Keep applied; block new exclusive applies | | |
| RETENTION | Data retention schedules | Unset | — | | Legal |
| LEGAL-REPORT | Authority reporting SOP | Unset | — | | Legal |
| LEGAL-TOS | Terms of service | Unset | — | | Legal |
| LEGAL-PRIVACY | Privacy policy | Unset | — | | Must disclose server-side moderation |
| LEGAL-STANDARDS | Community standards | Unset | — | | |
| STAFF-MATRIX | Final staff permission matrix | Proposed | See ADMIN_PERMISSIONS | | Refine before invites |
| INFRA-BUDGET | Infrastructure budget | Unset | See ARCHITECTURE cost bands | | |
| SECURITY-HARDENING | Extra security emphasis | Accepted | Server-authoritative TS/Node; sandbox UGC; staff MFA; EnforcementGuard all writes | Accepted | Owner request 2026-12-09 |

## Change log

| Date | Change |
|---|---|
| 2026-12-09 | Register created; STACK-CORE, PAY-PROVIDER, CDN-WAF, SECURITY-HARDENING accepted |
