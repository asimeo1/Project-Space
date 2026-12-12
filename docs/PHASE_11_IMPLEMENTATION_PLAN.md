# Phase 11 — Administrative Expansion Implementation Plan

**Status:** **Released** on `main` as `v0.13.0-admin-expansion` (release `c9fdf57`, CI `48938385098` 6/6; merge `906baf8` from verified `8a0fcb2`). Local migration `0025` (26 migrations, 221 `app` tables); NestJS Phase 11 admin APIs + Verdana UI delivered; Partial retained for platform config/central logs; hosted Supabase untouched; `FINANCE-PRODUCTION-ACTIVATION-GATE` remains Unset. See `docs/PHASE_11_ACCEPTANCE_REPORT.md`.  
**Baseline:** Phase 10 closed as implementation-complete (`v0.12.0-payments-implementation-complete` on `main`).  
**Immutable source:** `docs/ORIGINAL_MASTER_SPECIFICATION.md` §§33–41, §55 Phase 11; `docs/IMPLEMENTATION_ROADMAP.md`; `docs/REQUIREMENTS_CATALOGUE.md` (`REQ-ADM-001`, `REQ-AN-001`, `REQ-SEO-001`, related admin/RBAC IDs).  
**Date prepared:** 2026-12-12 · **Implementation progress:** 2026-12-12

---

## 1. Objective

Complete the administrative portal so every department required by the master specification is real, permission-scoped, audited, and free of fabricated metrics — without activating live payments, public registration, or hosted production infrastructure.

**Done when (roadmap):** Permission-scoped data; no fabricated metrics; private content inspection properly restricted; staff actions audited; Step-Up MFA on consequential writes.

---

## 2. Non-negotiable boundaries (carry forward)

- Do **not** set `FINANCE-PRODUCTION-ACTIVATION-GATE`.
- Do **not** enable any of the six live payment methods; keep fail-closed `503` outside `local`/`test`.
- Do **not** treat Phase 10 synthetic/local/CI verification as external provider verification (`PHASE-10-EXTERNAL-VALIDATION-MILESTONE` remains outstanding and parallel).
- Do **not** configure live payment credentials, real receiving wallets, Discord production bots, or hosted Supabase migrations.
- Do **not** deploy, enable `PUBLIC_REGISTRATION_ENABLED`, or invent final Decision Register values.
- Preserve opaque sessions, deny-by-default RBAC, investigation grants, append-only audit/security logs, and least-privilege DB roles.
- Never display passwords/secrets; sensitive PII requires grant + Step-Up MFA + `evidence_access_history`.
- Never fabricate analytics, health, billing, or queue metrics — unavailable ≠ zero.

---

## 3. Current admin surface (inventory)

Already present under isolated Verdana `/admin/*` (Phases 1F–10):

| Department | Route (representative) | Notes |
|---|---|---|
| Overview | `/admin` | Live counts; permission-filtered |
| Accounts / User management | `/admin/accounts` | Sensitive fields gated |
| Staff & Roles | `/admin/staff` | Anti-escalation, Last-Owner Protection |
| Trust & Safety | `/admin/trust-safety` | Policies + abuse signals |
| Moderation Cases | `/admin/cases` | Evidence grants |
| Enforcement Actions | `/admin/enforcements` | Multi-punishment engine |
| Appeals | `/admin/appeals` | Independent reviewer |
| Security Events | `/admin/security-events` | Allowlisted metadata |
| Audit Logs | `/admin/audit-logs` | Append-only honesty |
| System Health | `/admin/system-health` | Live PG/Redis/outbox |
| Universal Moderation + Filters + Media | `/admin/moderation*` | Phase 2 |
| Assets & Layouts | `/admin/assets`, `/admin/layouts` | Phase 5 |
| Content / Bulletins / Blogs (13 views) | `/admin/content`, `/admin/bulletins`, `/admin/blogs` | Phase 6 — `REQ-BLOG-021` largely delivered |
| Forums | `/admin/forums` | Phase 7 |
| Messaging & Communities | `/admin/messaging`, `/admin/communities` | Phase 8 |
| Progression | `/admin/progression` | Phase 9 |
| Themes | `/admin/themes` | Phase 9.5 |
| Finance (24 views) | `/admin/finance` | Phase 10 — **read/ops only; no force-success; live providers disabled** |

Phase 11 therefore focuses on **gaps and depth**, not rebuilding existing departments.

---

## 4. Scope workstreams

### 4.1 Critical Incident Management (`§37`, master Phase 11)

**Gap:** Ordinary moderation cases/reports exist; a distinct **critical incident** lifecycle does not.

Deliver:

- Schema: `critical_incidents`, timeline events, assignee history, legal-reporting status fields (no silent finalization of `LEGAL-REPORT`).
- API + Verdana views: create/assign/escalate/resolve/reopen; severity & policy category; affected accounts/content refs; evidence status; escalation; distinction from ordinary reports.
- Immediate internal alert path via existing outbox (local Mailpit only until `EMAIL-PROVIDER` configured).
- RBAC: `incidents.*` (refine vs existing `incidents.manage`); Step-Up MFA on escalate/resolve/legal-status changes.
- Tests: cannot confuse ordinary report with critical incident; unauthorized staff denied; audit immutability.

### 4.2 Conversation / Messaging Investigations (depth)

**Gap:** Phase 8 messaging admin + investigation grants exist; Phase 11 requires tighter **conversation investigation** UX and boundaries.

Deliver:

- Dedicated investigation workspace: case-bound grants only; target-scoped conversation/message metadata access; full body access only under active grant + Step-Up + immutable access history.
- Worker runtime remains denied `message_bodies` / `message_drafts` except documented investigation paths that never broaden least-privilege grants.
- Adult↔minor and legal-hold preservation unchanged (`MSG-ADULT-MINOR` stays Proposed until owner/legal final).

### 4.3 User Management Expansion (`§34`)

**Gap:** Accounts department exists; Phase 11 completes consequential actions and richer, permission-scoped inspection.

Deliver:

- Expand safe account dossier (subscription/entitlement **status** from Phase 10 read models — never live charge controls; XP/achievement summary; profile design history refs; punishment/report/appeal history).
- Admin actions already partially present: confirm remaining SOP actions (force password reset, require MFA, profile content removal, design restore) with confirmation + hierarchy + audit.
- Email/PII/IP history remain behind investigation grants; never plaintext secrets.

### 4.4 Staff Management Hardening (`§35.1`)

**Gap:** Role assign/revoke + staff list exist; invitation/onboarding and staff session governance need completion.

Deliver:

- Secure staff invite flow (no permanent known passwords; invitation tokens hashed; MFA enrolment mandatory before staff tier).
- Staff activity & active-session review UI; suspend staff; force MFA re-enrol.
- Preserve anti-self-assign/revoke, anti-escalation, Last-Owner Protection, age-eligibility for staff.

### 4.5 Creator Accounts (`§35.2–35.3`)

**Gap:** Official creator role/badge tooling incomplete.

Deliver:

- Official creator designation with platform-issued badge (not user-forgeable via HTML/CSS/images).
- Promotional tools scoped so creators **never** auto-gain moderation or private-user access.
- Decision Register: `CREATOR-ACCOUNT-POLICY` Proposed until owner acceptance.

### 4.6 Filtering System Administration depth (`§36`)

**Gap:** Phase 2 filter infra exists; Phase 11 completes dictionary/rule lifecycle UX.

Deliver:

- Full CRUD for word/phrase/pattern dictionaries, link allowlists, severity, exceptions, import/test/activate/rollback, false-positive review, detection stats.
- Versioned audited changes for punishment-related rules; no redeploy required for rule packs.
- Owner filter lists remain Unset (`FILTER-DICTS`) — infrastructure only.

### 4.7 Business Analytics (`§39`, `REQ-AN-001`)

Deliver:

- Aggregated privacy-conscious metrics: registrations, DAU/WAU/MAU, retention cohorts, feature adoption, subscription counts / provisional revenue aggregates from **ledger read models** (no private message content; no fabricated zeros).
- Explicit unavailable states when data/permission missing.
- Decision Register: `ANALYTICS-RETENTION-AND-EXPORT` Unset/Proposed; no PII exports without grant.

### 4.8 SEO Management (`§40`, `REQ-SEO-001`)

Deliver:

- Admin controls for titles, meta, canonical, Open Graph, sitemap, robots, indexing switches.
- Hard enforcement: private / minor-restricted / non-public content never indexed.
- Decision Register: `SEO-DEFAULTS-AND-INDEXING` Proposed.

### 4.9 Billing & Revenue Admin Views (`§27` / Phase 11 “Billing”)

**Critical clarity:** This is **read/ops expansion** of Financial Admin — **not** production payment activation.

Deliver:

- Deeper billing views composing Phase 10 ledger, invoices, entitlements, refunds, disputes, diagnostics (Views already 1–24) into business-facing summaries.
- Still zero force-success; still fail-closed live providers; still dual-approval / Step-Up.
- Must not advance `FINANCE-PRODUCTION-ACTIVATION-GATE`.

### 4.10 Notifications Admin (`§41` / department 28)

Deliver:

- Staff views for notification templates/channels/delivery health (outbox-backed); no fabricated delivery success rates.
- Respect privacy and minor defaults; no message-body leakage.

### 4.11 Platform Configuration & Central Logs (`§29–30`, `§38`)

Deliver:

- Owner/super-admin platform config console for **already-versioned** feature flags and provisional configs (`approved_for_production` remain false until owner ratification).
- Central logs UX unification (security + audit + outbox DLQ + worker health) with honesty about append-only-not-WORM.
- Landing / showcase / New Members admin controls if not already covered by discovery admin.

### 4.12 Overview Completeness (`§33.2`)

Deliver:

- Wire Overview cards for critical incidents, pending layout submissions, moderation queue health, infrastructure/security alerts using **live** probes only.
- Preserve “unavailable vs zero” semantics.

### 4.13 Blogs Admin Completeness Check (`REQ-BLOG-021`)

Phase 6 already delivered 13-view `/admin/blogs`. Phase 11 **audits and closes residual gaps** only (private inspection grants, ranking/AI config audit completeness, Featured vs organic labeling regressions). Do not rebuild.

---

## 5. Proposed architecture & migrations

- Continue modular NestJS admin modules under `apps/api/src/admin/` (or domain-specific `*/admin`).
- Isolated Verdana `/admin/*` shell; Courier New never used for staff portal.
- Additive forward migration(s) only (local/CI); hosted Supabase untouched until explicit owner approval.
- Least-privilege: extend `packages/db/src/roles.ts` carefully; append-only for incident/audit tables; no runtime `UPDATE`/`DELETE` on audit evidence.
- Reuse existing: `RbacPermissionGuard`, Step-Up MFA, CSRF, investigation grants, `evidence_access_history`, outbox email, Cache-Control `no-store`.

---

## 6. Decision Register items to add (Proposed / Unset — not invent finals)

| ID | Topic | Initial status |
|---|---|---|
| `CREATOR-ACCOUNT-POLICY` | Official creator privileges & badge issuance | Proposed |
| `CRITICAL-INCIDENT-SEVERITY-MATRIX` | Severity labels, SLA, escalation paths | Unset / Proposed |
| `ANALYTICS-RETENTION-AND-EXPORT` | Aggregate retention & export rules | Unset |
| `SEO-DEFAULTS-AND-INDEXING` | Default meta/sitemap/robots & privacy/minor indexing | Proposed |
| `STAFF-INVITE-ONBOARDING` | Invite token lifetime & MFA-before-staff-tier | Proposed |
| `NOTIFICATION-ADMIN-CHANNELS` | Staff-managed channels/templates | Proposed |

Existing Unset gates remain Unset: `STAFF-MATRIX`, `LEGAL-*`, `FILTER-DICTS`, `FINANCE-PRODUCTION-ACTIVATION-GATE`, Phase 10 external validation, etc.

---

## 7. Security & test plan

- Authz matrix tests for every new permission key (deny default; owner/super_admin/moderator boundaries).
- Investigation-boundary tests: no grant → no private content; grant scope mismatch → deny; access history append-only.
- Anti-fabrication tests: missing metrics surface `unavailable`, never `0` pretence.
- Incident vs report isolation tests.
- Creator cannot reach moderation/PII APIs.
- SEO indexer exclusion for private/minor content.
- Billing admin views cannot call force-settle / enable providers.
- Full local gates: `format:check`, `typecheck`, `lint`, `test`, `build`, `security:audit`, `security:secrets`, DB/API/Worker integration, Playwright admin E2E, 6/6 remote CI.
- Optional: Bugbot / Security Review before merge gate.

---

## 8. Suggested delivery sequence

1. **Foundation pass:** permission catalogue + Decision Register stubs + Overview honesty audit.
2. **Critical Incidents** (highest safety leverage).
3. **Conversation investigations depth** + User/Staff management completion.
4. **Filtering admin depth** + Creator accounts.
5. **Analytics + SEO + Notifications admin + Platform config/logs**.
6. **Billing/revenue read views** (explicitly non-activating) + Blogs admin gap closure.
7. **Closure audit, docs, merge tag** (e.g. future `v0.13.0-admin-expansion`) — only after owner acceptance.

Parallel (non-blocking for Phase 11 coding): Phase 10 External Validation Milestone remains owner-driven and separate.

---

## 9. Explicit out of scope for Phase 11

- Phase 12 hardening (WAF, load tests, legal/privacy/child-safety reviews, backup drills).
- Phase 13 launch / public registration.
- Live Stripe/PayPal/mainnet crypto/Discord activation.
- Hosted Supabase migration application.
- Finalizing unset legal, punishment, XP, pricing, or branding decisions.

---

## 10. Owner approval gate

Phase 11 implementation is on branch `phase-11-admin-expansion` (not merged). **Owner acceptance of the delivered workstreams** (see `docs/PHASE_11_ACCEPTANCE_REPORT.md`) is required before merge to `main`, tagging, or any hosted migration. Existing non-negotiable boundaries (§2) remain in force.
