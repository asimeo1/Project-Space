# Requirements Catalogue
Stable requirement IDs for Project Space. **Source of truth for detail:** [`ORIGINAL_MASTER_SPECIFICATION.md`](ORIGINAL_MASTER_SPECIFICATION.md).
Curated overview: [`MASTER_SPECIFICATION.md`](MASTER_SPECIFICATION.md).

| Kind | Meaning |
|---|---|
| Confirmed | Required by original master specification |
| Proposed | Provisional default pending Decision Register |
| Unresolved | Explicitly undecided |

| Status | Meaning |
|---|---|
| D | Done (Phase 0 docs/scaffold only where noted) |
| P | Planned |
| B | Blocked on decision |
| I | In progress |

Do **not** mark complete merely because a feature category exists in docs.

| ID | Spec § | Kind | Description | Module | Phase | Dependencies | Acceptance criteria | Status | Tests | Decisions |
|---|---|---|---|---|---|---|---|---|---|---|
| REQ-LAND-001 | 5.1-5.3 | Confirmed | Landing order: header/nav, Top Pro Supporters, welcome, New Members, info, footer | web | 3,10 | REQ-NAV-001 | DOM order matches spec on desktop | P | e2e-landing-order | — |
| REQ-LAND-002 | 5.3 | Confirmed | Top Pro Supporters showcase exactly five eligible active subscribers | Leaderboards,Subscriptions,web | 10 | REQ-LEAD-002 | Must show exactly 5 when ≥5 eligible exist; fewer only if fewer eligible; never fabricate | P | e2e-top5 | SHOWCASE-ELIG |
| REQ-LAND-003 | 5.3 | Confirmed | Top Pro Supporters appear immediately beneath header/navigation | web | 10 | REQ-LAND-002 | Visual position under nav | P | e2e-landing-order | — |
| REQ-LAND-004 | 5.3 | Confirmed | Top5 ranked by level then XP with deterministic tie-break; not spend/duration | Leaderboards | 10 | REQ-LEAD-001 | Ranking function excludes payment metrics | P | unit-rank | — |
| REQ-LAND-005 | 5.3 | Confirmed | Gold/silver/bronze metallic panels for positions 1-3; standard for 4-5 | web,design-tokens | 10 | REQ-LAND-002 | Visual treatment matches design system | P | visual | — |
| REQ-LAND-006 | 5.3 | Confirmed | View More on Top Pro Supporters links to Pro Supporters leaderboard | web | 10 | REQ-LEAD-002 | CTA href correct | P | e2e | — |
| REQ-LAND-007 | 5.5 | Confirmed | New Members showcase exactly three eligible members when enough exist | web,Accounts | 10 | REQ-LAND-008 | Must show exactly 3 when ≥3 eligible exist; fewer only if fewer eligible; never fabricate | P | e2e | NEW-MEMBER-WINDOW |
| REQ-LAND-008 | 5.5 | Confirmed | New Members eligibility: recent, verified email, non-default avatar, bio, configured profile, approved, anti-bot, no disqualifying punishment, privacy/consent | Accounts,Moderation | 10 | Phase2 | Eligibility predicate unit-tested | P | unit | NEW-MEMBER-WINDOW,SHOWCASE-ELIG |
| REQ-LAND-009 | 5.5 | Confirmed | New Members section must NOT include a View More button | web | 10 | REQ-LAND-007 | No View More control in section | P | e2e | — |
| REQ-LAND-010 | 5.5 | Confirmed | Fair rotation for new-member exposure; window/interval admin-configurable | Administration | 10,11 | — | Config keys exist; rotation fair | P | unit | NEW-MEMBER-ROTATION |
| REQ-NAV-001 | 4 | Confirmed | Classic horizontal nav with Home,Browse,Search,Messages,Blog,Bulletins,Forums,Groups,Layouts,Leaderboards,Favorites,Invite,Supporters,About | web | 3 | — | All items present desktop; protected from UGC CSS | P | e2e | — |
| REQ-NAV-002 | 4 | Confirmed | Global nav immune to user HTML/CSS hide/impersonate/reposition | ProfileRendering,web | 3,4 | REQ-SAND-001 | Sandbox cannot affect nav | P | security | — |
| REQ-AUTH-001 | 6 | Confirmed | Registration/login/logout/email verify/password reset/recovery/sessions/device visibility | Identity | 1 | — | Flows work end-to-end | P | e2e-auth | — |
| REQ-AUTH-002 | 6 | Confirmed | Optional user 2FA; mandatory staff MFA | Identity | 1 | REQ-AUTH-001 | Staff blocked without MFA | P | authz | — |
| REQ-AUTH-003 | 6.1 | Confirmed | Argon2id (or approved); never plaintext/reversible; never in logs/admin/email | Identity | 1 | — | Hash verify; log redaction tests | P | security | — |
| REQ-AUTH-004 | 6.2 | Confirmed | Secure session cookies HttpOnly/Secure/SameSite; revocation; fixation protection | Identity | 1 | AUTH_ARCH | Sessions revoke on suspend/password change | P | security | — |
| REQ-AUTH-005 | 6 | Confirmed | Platform strictly 16+ with server-side age assurance beyond checkbox | Identity,ChildSafety | 1 | REQ-CHILD-001 | Under-16 rejected server-side | P | unit | AGE-ASSURANCE-PROVIDER |
| REQ-PROF-001 | 7.1 | Confirmed | Core profile fields: username, display name, avatar, banner, bio, mood, quote, interests lists, membership date, level, rank, achievements, badges, friends, featured friends, blogs, forums, guestbook, optional view counter, privacy online/last online | Profiles | 3 | REQ-AUTH-001 | Fields persist; sensitive never public | P | e2e | — |
| REQ-PROF-002 | 7.2 | Confirmed | Contact panel: Add Friends, Favorites, Message, IM, Share, Invite Group, Block, Report with retro icons | Profiles,Friends | 3 | — | All actions present; respect privacy/blocks/age/rate limits | P | e2e | — |
| REQ-PROF-003 | 7.2 | Confirmed | Report/Block cannot be removed or obscured by custom CSS | ProfileRendering | 4 | REQ-SAND-001 | Security tests prove unhideable | P | security | — |
| REQ-PROF-004 | 7.3 | Confirmed | Social fields: Instagram/TikTok validated links; Discord handle only; no Discord invites; moderated | Profiles,LinkPolicy | 3 | REQ-LINK-001 | Invalid destinations rejected | P | unit | — |
| REQ-FRND-001 | 8 | Confirmed | Friend requests accept/reject/cancel/remove; block/unblock; favorites; featured friends reorder; mutual; privacy online | Friends | 3 | — | Graph ops + rate limits | P | integration | — |
| REQ-STUD-001 | 9.1-9.2 | Confirmed | Visual editor + HTML/CSS editor + live preview on shared document; retro editor chrome | ProfileEditor | 4 | REQ-DOC-001 | Modes sync | P | e2e | — |
| REQ-STUD-002 | 9.3 | Confirmed | Fixed protected sections: core info, avatar, contact, friends, badges, block/report, nav, safety notices | ProfileEditor | 4 | REQ-PROF-003 | Cannot remove essential functions | P | unit | — |
| REQ-STUD-003 | 9.4-9.5 | Confirmed | Custom sections add/remove/duplicate/reorder; structured DnD; keyboard alternatives | ProfileEditor | 4 | REQ-DOC-001 | A11y DnD alternatives | P | e2e | — |
| REQ-STUD-004 | 9.6-9.7 | Confirmed | Visual↔HTML/CSS sync via document model; custom-code islands preserved; code editor features | ProfileEditor | 4 | REQ-DOC-001 | No silent delete; sync tests | P | unit | — |
| REQ-STUD-005 | 9.8 | Confirmed | Autosave, draft, publish, version history, restore, duplicate, previews, default-layout, reduced-motion | ProfileEditor | 4 | REQ-DOC-001 | Draft≠public until approved | P | integration | — |
| REQ-DOC-001 | 9.6 | Confirmed | Structured profile document with section/block IDs, styles, nesting, scoped CSS, versioning, import/export | Profiles | 4 | — | Schema versioned JSON | P | unit | — |
| REQ-HTML-001 | 10.1 | Confirmed | Block JS, handlers, phishing forms, unapproved iframes/embeds, tracking, unsafe CSS imports, malicious SVG, cookie access, fake chrome, hide report/block | Moderation,ProfileRendering | 2,4 | REQ-SAND-001 | Parser rejects; security suite | P | security | — |
| REQ-SAND-001 | 10.2 | Confirmed | Isolated sandbox origin, separate untrusted domain preferred, strict CSP, no auth cookies, resource limits | sandbox-renderer | 4 | — | Escape tests pass | P | security | — |
| REQ-HTML-002 | 10.3 | Confirmed | Publish validation pipeline parse→allowlist→assets→unsafe detect→moderate→isolated render→a11y/perf→approve/reject | Moderation,ProfileEditor | 4 | REQ-HTML-001 | Unsafe publish blocked with actionable errors | P | integration | — |
| REQ-ASSET-001 | 11 | Confirmed | Public asset library: colours, palettes, gradients, backgrounds, patterns, textures, wallpapers, borders, dividers, pixel art, stamps, blinkies, animations, cursors, fonts, emoticons, stickers, icons, frames, buttons | Assets | 5 | — | Browse/search/filter/preview/favorite/apply; platform-hosted | P | e2e | — |
| REQ-ASSET-002 | 11.1 | Confirmed | Exclusive supporter assets; free experience remains fully creative | Assets,Subscriptions | 5,10 | REQ-SUB-001 | Entitlement gate; essentials free | P | authz | ASSET-RARITY |
| REQ-LAY-001 | 12.1 | Confirmed | Layout listing metadata: title, description, creator, link, screenshots, categories, tags, HTML, CSS, apply count, dates, version, favorites, comments, report, apply, preview | Layouts | 5 | REQ-HTML-001 | Listing fields present | P | e2e | — |
| REQ-LAY-002 | 12.2 | Confirmed | One-click apply: backup, copy, preserve identity/friends/achievements/handles, preview, edit, security, publish | Layouts | 5 | REQ-STUD-005 | Independent copy; backup exists | P | integration | — |
| REQ-LAY-003 | 12.3 | Confirmed | View/copy approved HTML/CSS; customise; import compatible external/SpaceHey layouts with warnings; not universal | Layouts | 5 | REQ-LAY-001 | Import warnings shown | P | e2e | — |
| REQ-LAY-004 | 12.4-12.6 | Confirmed | Submission review, admin management, compromised layout quarantine/notify/restore innocents unpunished | Layouts,Moderation,Administration | 5,11 | REQ-MOD-001 | Compromise path tested | P | integration | — |
| REQ-FEED-001 | 13 | Confirmed | Chronological feed default; posts/images/GIFs/captions/hashtags/comments/replies/reactions/favorites/edit/delete/report | Feed,Posts | 6 | REQ-MOD-001 | No engagement algo default | P | e2e | — |
| REQ-BLOG-001 | 14.1 | Confirmed | Personal blogs with rich text, images, categories, tags, comments, reactions, privacy | Posts | 6 | REQ-MOD-001 | CRUD + moderation | P | e2e | — |
| REQ-BLOG-002+ | 14.x | **Blocked** | Expanded blog surfaces (Top/Recent/For You/Rising/Subscriptions/Friends/Saved), Quality Engine, fraud, admin — **awaiting owner Blogs addendum** | Posts,Admin | 6,11 | REQ-BLOG-001 | See `BLOGS_SPECIFICATION.md` | D | doc | — |
| REQ-BULL-001 | 14.2 | Confirmed | Bulletins short friend announcements with optional expiry | Posts | 6 | REQ-MOD-001 | Friend visibility | P | e2e | — |
| REQ-FORUM-CAT-001 | 15.1 | Confirmed | Forum category seed: Community and Everyday Life / General Discussion | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-002 | 15.1 | Confirmed | Forum category seed: Community and Everyday Life / Introductions and Friends | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-003 | 15.1 | Confirmed | Forum category seed: Community and Everyday Life / Life and Personal Growth | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-004 | 15.1 | Confirmed | Forum category seed: Community and Everyday Life / Goals, Plans and Dreams | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-005 | 15.1 | Confirmed | Forum category seed: Community and Everyday Life / Helping Each Other | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-006 | 15.1 | Confirmed | Forum category seed: Community and Everyday Life / Relationships and Friendships | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-007 | 15.1 | Confirmed | Forum category seed: Creativity and Entertainment / Art and Photography | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-008 | 15.1 | Confirmed | Forum category seed: Creativity and Entertainment / Books and Stories | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-009 | 15.1 | Confirmed | Forum category seed: Creativity and Entertainment / Writing and Poetry | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-010 | 15.1 | Confirmed | Forum category seed: Creativity and Entertainment / Music | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-011 | 15.1 | Confirmed | Forum category seed: Creativity and Entertainment / Movies, TV and Celebrities | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-012 | 15.1 | Confirmed | Forum category seed: Creativity and Entertainment / Gaming | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-013 | 15.1 | Confirmed | Forum category seed: Creativity and Entertainment / Podcasts | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-014 | 15.1 | Confirmed | Forum category seed: Lifestyle and Interests / Fashion and Style | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-015 | 15.1 | Confirmed | Forum category seed: Lifestyle and Interests / Food and Cooking | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-016 | 15.1 | Confirmed | Forum category seed: Lifestyle and Interests / Travel and Places | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-017 | 15.1 | Confirmed | Forum category seed: Lifestyle and Interests / Pets and Animals | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-018 | 15.1 | Confirmed | Forum category seed: Lifestyle and Interests / Automotive | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-019 | 15.1 | Confirmed | Forum category seed: Lifestyle and Interests / Sports and Fitness | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-020 | 15.1 | Confirmed | Forum category seed: Technology and Nostalgia / Web, HTML and CSS | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-021 | 15.1 | Confirmed | Forum category seed: Technology and Nostalgia / Technology and Programming | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-022 | 15.1 | Confirmed | Forum category seed: Technology and Nostalgia / Profile Design and Layouts | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-023 | 15.1 | Confirmed | Forum category seed: Technology and Nostalgia / Retro Internet and Nostalgia | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-024 | 15.1 | Confirmed | Forum category seed: Education and Discussion / School, College and University | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-025 | 15.1 | Confirmed | Forum category seed: Education and Discussion / Jobs, Work and Careers | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-026 | 15.1 | Confirmed | Forum category seed: Education and Discussion / News and Politics | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-027 | 15.1 | Confirmed | Forum category seed: Education and Discussion / Religion and Philosophy | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-028 | 15.1 | Confirmed | Forum category seed: Education and Discussion / Dreams and the Supernatural | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-029 | 15.1 | Confirmed | Forum category seed: Official Platform Forums / Announcements | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-030 | 15.1 | Confirmed | Forum category seed: Official Platform Forums / Suggestions and Feedback | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-031 | 15.1 | Confirmed | Forum category seed: Official Platform Forums / Technical Support | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-CAT-032 | 15.1 | Confirmed | Forum category seed: Official Platform Forums / Quizzes and Surveys | Forums | 7 | — | Present and admin-configurable; no SpaceHey category | P | seed | — |
| REQ-FORUM-001 | 15.2-15.3 | Confirmed | Classic forum UX: topics/replies/quotes/polls/signatures/pins/locks/search/pagination/edit history; universal moderation; quote redaction | Forums | 7 | REQ-MOD-001 | Quote redaction works | P | integration | — |
| REQ-COMM-001 | 16 | Confirmed | Communities with unlock by level/trust; roles; invites; boards; chats; controlled customisation | Communities | 8 | REQ-PROG-001,REQ-CHILD-002 | New accounts cannot spam-create | P | authz | COMMUNITY-LEVEL |
| REQ-MSG-001 | 17 | Confirmed | Realtime DM/groups MSN-inspired; attachments moderated; no false E2EE; investigation audited case-based | Messaging | 8 | REQ-MOD-001,REQ-RT-001 | Pre-delivery screening where practical | P | e2e | MSG-ADULT-MINOR |
| REQ-LINK-001 | 18 | Confirmed | Strict link allowlist Instagram/TikTok/platform; proper URL validation; no shorteners/Telegram/YouTube/arbitrary | LinkPolicy | 2 | — | Misleading domains rejected | P | unit | — |
| REQ-MOD-001 | 19 | Confirmed | Single universal moderation engine all UGC surfaces; critical vs moderate; profanity allowed with context | Moderation | 2 | — | No per-feature punishment forks | P | integration | — |
| REQ-MOD-002 | 20 | Confirmed | Admin filtering system versioned rules; import dry-run rollback; evasion resistance | Moderation,Administration | 2,11 | REQ-MOD-001 | Rules not hardcoded dictionaries | P | unit | FILTER-DICTS |
| REQ-MOD-003 | 21 | Confirmed | Image/multimodal moderation + OCR + secondary AI advisory; CSAM specialist path | Moderation,Media | 2 | REQ-MOD-001 | AI cannot execute privileged actions | P | integration | MOD-VENDOR,AI-MODEL |
| REQ-MOD-004 | 22 | Confirmed | Quarantine immediate; revoke URLs; remove feeds/search/quotes/caches; evidence preserved | Moderation,Media | 2 | REQ-MOD-001 | Unapproved no public URL | P | security | — |
| REQ-MOD-005 | P0-07 | Confirmed | Fail-closed moderation; retries; DLQ; circuit breakers; idempotent; queue monitoring; emergency publish restrictions | Moderation,worker | 2 | REQ-MOD-001 | Provider outage does not publish pending high-risk | P | integration | — |
| REQ-PUN-001 | 23 | Confirmed | Central punishments: warn/mute/suspend/terminate/restore; mute blocks social writes; backend authoritative | Enforcement | 2 | REQ-MOD-001 | Mute cannot post via API | P | security | PUNISH-DURATIONS |
| REQ-PUN-002 | P0-08 | Confirmed | Overlapping punishments; precedence; independent reversal; effective restriction calculation | Enforcement | 2 | REQ-PUN-001 | Reversing mute does not lift suspension | P | integration | — |
| REQ-REP-001 | 25 | Confirmed | Report users/content/layouts/etc; categories; central queue; reporter protected | Reports | 2 | REQ-MOD-001 | Queue operable | P | e2e | — |
| REQ-APL-001 | 27 | Confirmed | Appeals for mute/suspend/terminate/content/layouts; reinstatement restores eligible data | Appeals | 2 | REQ-PUN-001 | Wrongful terminate restore path | P | integration | — |
| REQ-APL-002 | 27.3 | Confirmed | Reinstatement preserves profile design, info, friends, achievements, level, XP, layouts, entitlements, eligible content | Appeals,Accounts | 2 | REQ-APL-001 | Checklist restored; violating content excluded | P | integration | — |
| REQ-CHILD-001 | 28 | Confirmed | 16+ only; 16-17 minors; no NSFW; protective defaults; priority child-safety reports | ChildSafety | 1,3,8 | REQ-AUTH-005 | Defaults applied at create | P | unit | MSG-ADULT-MINOR,SHOWCASE-ELIG |
| REQ-CHILD-002 | 28 | Confirmed | Identity supports adult↔minor communication restrictions before messaging launch | ChildSafety,Messaging | 1,8 | REQ-CHILD-001 | Policy gated; no unrestricted adult→minor DM by default | P | authz | MSG-ADULT-MINOR |
| REQ-PROG-001 | 29-30 | Confirmed | Server-side XP ledger idempotent; levels/ranks/achievements configurable; no client assign; anti-farm | Progression,Achievements | 9 | — | Client XP rejected | P | security | XP-AMOUNTS,XP-LEVELS,XP-RANKS |
| REQ-LEAD-001 | 31.1 | Confirmed | General leaderboard by level+XP; classic styling; gold/silver/bronze top3 | Leaderboards | 9 | REQ-PROG-001 | Pagination/search/opt-out | P | e2e | — |
| REQ-LEAD-002 | 31.2 | Confirmed | Pro Supporters leaderboard eligible active only; same XP ranking; not spend/duration | Leaderboards,Subscriptions | 10 | REQ-SUB-001 | Ineligible excluded | P | unit | — |
| REQ-SUB-001 | 32 | Confirmed | Pro Supporter Stripe entitlements; cosmetics/showcase only; no moderation privilege; free creative path intact | Subscriptions | 10 | — | Webhook verified idempotent | P | integration | PAY-PRICE,SUB-ASSET-EXPIRY |
| REQ-ADM-001 | 33-38 | Confirmed | Admin departments including overview, users, staff, creators, moderation, reports, incidents, punishments, appeals, investigations, filtering, AI, forums, groups, layouts, assets, posts, achievements, XP, leaderboards, supporters, landing, analytics, tracking, SEO, business, billing, notifications, config, logs | Administration | 1,11 | REQ-RBAC-001 | No fabricated metrics | P | e2e | STAFF-MATRIX |
| REQ-RBAC-001 | 35,P0-04 | Confirmed | Deny-by-default granular permissions; no self-promote; case-based investigations; step-up; tamper-evident audit | Administration,Identity | 1 | REQ-AUTH-002 | Authz tests | P | authz | STAFF-MATRIX |
| REQ-AN-001 | 39 | Confirmed | Business analytics: registrations, DAU/WAU/MAU, retention, feature adoption, subscription MRR/churn — aggregated privacy-conscious | Analytics | 11 | — | No private message content in analytics | P | unit | — |
| REQ-SEO-001 | 40 | Confirmed | SEO admin: titles, meta, canonical, OG, sitemap, robots, indexing controls respecting privacy/minors | Administration | 11 | REQ-CHILD-001 | Private/minor restricted not indexed | P | integration | — |
| REQ-NOTIF-001 | 41 | Confirmed | Unified notifications + email + optional web push; preferences; no harmful previews | Notifications | 3+ | REQ-MOD-004 | Preference toggles persist | P | e2e | — |
| REQ-SEC-001 | 24,42,43 | Confirmed | IP logging trusted-proxy; device signals; ban-evasion multi-signal; anti-bot; distributed rate limits | Security,RateLimit | 1,2 | — | Shared IP alone no auto-terminate | P | security | — |
| REQ-SEC-002 | 44-45 | Confirmed | CDN/WAF/DDoS; app security controls; secrets management | Infrastructure,Security | 1,12 | — | Phase1 rate limits; Phase12 WAF tune | P | ops | CDN-WAF |
| REQ-MEDIA-001 | 46 | Confirmed | Quarantine media pipeline; re-encode; EXIF strip; revoke | Media | 2,3 | REQ-MOD-004 | Unapproved URLs fail | P | security | — |
| REQ-PRIV-001 | 47 | Confirmed | No data sale; accurate privacy disclosures including server moderation; deletion/export/consent | Accounts,Legal | 1,12 | — | Deletion lifecycle tracked | P | integration | LEGAL-PRIVACY,RETENTION |
| REQ-RT-001 | 50,P0-10 | Confirmed | Realtime auth on connect/join/send/reconnect; immediate revoke on membership/punish/block/session | Messaging | 8 | REQ-MSG-001 | Removed member cannot receive | P | integration | — |
| REQ-A11Y-001 | 52 | Confirmed | Accessibility: keyboard, focus, SR, contrast, reduced motion, default layout view | web | 3,4 | — | axe on chrome | P | a11y | — |
| REQ-TEST-001 | 53,P0-12 | Confirmed | CI with lockfile, typecheck, lint, unit, integration, migrations, authz, vuln/secret scan, build; mandatory safety scenarios | CI | 1 | — | CI green on main | P | ci | — |
| REQ-OPS-001 | 54 | Confirmed | Observability, backups tested, incident response, rollback | Infrastructure | 1,12 | — | Backup restore drill before launch | P | ops | — |
| REQ-BRAND-001 | 1 | Confirmed | Central branding config; no hardcoded placeholder product name | branding | 0,1 | — | UI uses branding package | D | unit | BRAND-NAME |
| REQ-STACK-001 | 48 | Confirmed | TS/Node modular monolith Next+Nest+workers+sandbox; PG Redis S3 CF Stripe | all | 0 | — | Stack unchanged without Decision Register | D | doc | STACK-CORE |

## Coverage notes

- Catalogue entries in this revision: **107** atomic/grouped requirements.
- Forum categories: REQ-FORUM-CAT-001..032 encode the full §15.1 catalogue.
- Additional fine-grained IDs may be added as modules are implemented; never delete IDs — mark superseded.
- Unresolved commercial items remain in [`DECISION_REGISTER.md`](DECISION_REGISTER.md).
