# Project Space — Communities Specification (Phase 8)

> Status: Implemented in Phase 8 (`phase-8-messaging-communities`). Replaces placeholder `/groups` links with full moderated classic retro communities, isolated community discussions, optional linked community chat, and a 13-view Communities Admin Portal.

## 1. Community Directory & Creation (`/groups`, `/groups/new`)

- **Directory (`/groups`):** Browse active communities with keyword search, category filter (seeded classic categories managed via `/admin/communities`), sort (`newest | members | active`), `My Communities`, and pending `Community Invitations`.
- **Honest Creation Eligibility Gate (`CommunityCreationEligibilityService`):**
  - Tracks `COMMUNITY-LEVEL` (Phase 9 Trust & Progression threshold — still **UNRESOLVED** in `docs/DECISION_REGISTER.md`).
  - In `staging` and `production`, `COMMUNITY_CREATION_ELIGIBILITY_MODE=local_trust_only` is forbidden at startup (`assertSafeNonLocalConfig`), and both env `creationEligibilityMode === 'phase9_progression_required'` **and** DB `app.community_config.eligibility_mode === 'phase9_progression_required'` fail closed with `PROGRESSION_SERVICE_NOT_YET_LAUNCHED` — **never fabricating XP, ranks, or levels**.
  - In local/test environments (`local_trust_only`), creation checks verified email, active account standing, minimum account age, and `maxOwnedCommunitiesPerUser`.
- **Membership Models:**
  - `public_open`: Visible in directory; eligible signed-in members can join directly.
  - `approval_required`: Visible in directory; applicants submit an optional moderated join note (`app.community_join_requests`) approved/declined by community staff.
  - `private_invite_only`: Hidden from public directory; non-members receive **404 Not Found** on `/v1/communities/:slug` and all sub-resources to prevent private community existence enumeration.

## 2. Community Hub (`/groups/[slug]`) & Declarative Themes

- **Protected Host Chrome (`data-protected-panel="community-chrome"`):** Global navigation, membership actions, moderation alerts, and safety report controls remain strictly inside protected host chrome and cannot be overridden by community styling.
- **Validated Declarative Theme Config (Zero Raw CSS/HTML):**
  - Community owners may choose strictly validated declarative theme fields (`backgroundColor`, `headerColor`, `accentColor`, `textColor`, `borderColor` matching strict `#RRGGBB` hex, and `borderStyle` enum `solid | double | ridge | dashed`) via `validateCommunityThemeConfig`.
  - Raw HTML, `<script>`, `url(...)`, `expression(...)`, and arbitrary CSS properties are rejected server-side with `422`.
- **8 Community Sub-Tabs:**
  1. `Overview` (welcome message, category, stats, recent announcements)
  2. `Announcements` (moderated pinned/published community announcements with member notification fan-out)
  3. `Discussions` (isolated community discussion board)
  4. `Group Chat` (optional linked `community_chat` conversation synchronized with active membership)
  5. `Members` (member roster, role promotion/demotion, remove/ban, ownership transfer, pending join requests, invitations)
  6. `Rules` (moderated community rules text)
  7. `Activity` (append-only community moderation & membership log)
  8. `Settings` (moderated profile/theme revision submission; active community stays live while edits undergo moderation)

## 3. Strict Isolation from Phase 7 Classic Forums

- Each community provisions a dedicated `app.forums` row with `scope_type = 'community'` and `community_id = <community.id>`, reusing the Phase 7 BBCode/moderation/topic/reply engine without duplicating schema.
- **Hard Isolation Invariant:** Every Phase 7 public forum query (`/v1/forums`, `/v1/forums/:slug`, `/v1/forums/recent`, `/v1/forums/unanswered`, `/v1/forums/search`, `/v1/forums/topics/:id`, `/v1/forums/my-topics`) strictly enforces `scope_type = 'platform'`. Community discussions can **never** leak into platform-wide Classic Forums or forum search results, and private community discussions return `404` to non-members.

## 4. Communities Admin Portal (`/admin/communities`, 13 Views)

Isolated Verdana Staff Portal with RBAC (`communities.*`):
1. Overview (live SQL metrics)
2. Communities Directory
3. Pending Communities
4. Community Revisions
5. Reported Communities
6. Member Inspector & Role Override
7. Community Status Controls (activate / restrict / quarantine / remove)
8. Categories Management (create / edit / toggle)
9. Invitations & Signals
10. Moderation Queue
11. Eligibility & Config (`app.community_config` versioning)
12. Analytics
13. Audit Logs
