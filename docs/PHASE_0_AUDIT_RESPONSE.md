# Phase 0 Audit Response (Revision 1)

**Review decision received:** Conditional architectural approval — corrections required before Phase 1.  
**Phase 1 status after this response:** **Still paused** — awaiting owner ACK on revision-1 package.

Internal codename: Project Space. Public brand unset.

---

## Correction log

### P0-01 — Original requirements preservation

| Field | Value |
|---|---|
| Finding | Curated MASTER_SPEC lost atomic detail vs 58-section original |
| Correction | Added immutable `ORIGINAL_MASTER_SPECIFICATION.md` (verbatim from owner prompt transcript); `REQUIREMENTS_CATALOGUE.md` with stable IDs including landing/forum/layout/asset/admin details |
| Files | `docs/ORIGINAL_MASTER_SPECIFICATION.md`, `docs/REQUIREMENTS_CATALOGUE.md`, `docs/MASTER_SPECIFICATION.md`, `docs/PRODUCT_REQUIREMENTS.md`, `docs/REQUIREMENTS_TRACEABILITY.md` |
| Decision | Curated overview retained; original is immutable source |
| Limitations | Catalogue is extensive but may gain more atomic IDs during implementation; IDs never deleted |
| Phase | 0 (docs) |
| Acceptance | Verbatim original present with §§1–58; catalogue covers audit checklist items |
| Evidence | File sizes/section headers; REQ-LAND-*, REQ-FORUM-CAT-*, REQ-LAY-*, etc. |

### P0-02 — Authentication architecture

| Field | Value |
|---|---|
| Finding | Cookie sessions vs refresh-token schema ambiguity |
| Correction | Selected **opaque server-managed sessions**; documented full lifecycle, CSRF, tokens, MFA, owner bootstrap, trust boundary |
| Files | `docs/AUTHENTICATION_ARCHITECTURE.md`, `docs/DATABASE_SCHEMA.md`, `docs/API_SPECIFICATION.md`, `docs/SECURITY_ARCHITECTURE.md` |
| Decision | AUTH-SESSION-MODEL Accepted — no browser JWT/refresh in Phase 1 |
| Limitations | Absolute/idle TTL proposed defaults still configurable |
| Phase | Design now; implement Phase 1C–1E |
| Acceptance | Auth doc resolves ambiguity; schema uses `sessions.token_hash` without refresh tokens |
| Evidence | AUTH doc + schema sessions section |

### P0-03 — Local infrastructure security

| Field | Value |
|---|---|
| Finding | Docker ports not localhost-bound; weak/latest images; Redis no auth |
| Correction | Bind `127.0.0.1`; pin images; Redis password; healthchecks; local-only credential labels; `.env.example` aligned; prod rejection note |
| Files | `docker-compose.yml`, `.env.example`, `docs/SECURITY_ARCHITECTURE.md` |
| Decision | Local-only compose; production separate |
| Limitations | Developers must still use host firewalls; compose is not prod |
| Phase | 0 immediate |
| Acceptance | Ports show 127.0.0.1; no `:latest`; healthchecks present |
| Evidence | `docker-compose.yml` |

### P0-04 — Administrative permissions

| Field | Value |
|---|---|
| Finding | Over-broad Owner/SuperAdmin; insufficient privilege separation |
| Correction | Deny-by-default permission keys; case-based investigations; step-up; dual-approval hooks with sole-owner exception; last-owner protection; tamper-evident audit |
| Files | `docs/ADMIN_PERMISSIONS.md` |
| Decision | ADMIN-DENY-DEFAULT Accepted |
| Limitations | Exact key→role matrix refinable (STAFF-MATRIX) |
| Phase | Design 0; implement 1D/1F |
| Acceptance | Doc lists keys, prohibitions, case grants |
| Evidence | ADMIN_PERMISSIONS.md |

### P0-05 — Child safety & age architecture

| Field | Value |
|---|---|
| Finding | DOB vs age_band consistency; policy gaps |
| Correction | Separated DOB, eligibility, band, assurance status; transition/misrepresentation controls; proposed defaults table marked Proposed |
| Files | `docs/CHILD_SAFETY.md`, `docs/DATABASE_SCHEMA.md`, `docs/DECISION_REGISTER.md` |
| Decision | CHILD-DEFAULTS-PROPOSED recorded — **not** silently approved as final |
| Limitations | MSG-ADULT-MINOR and AGE-ASSURANCE-PROVIDER remain Unresolved |
| Phase | Identity support Phase 1; messaging policy before Phase 8 |
| Acceptance | Schema+doc support flags; defaults labeled Proposed |
| Evidence | CHILD_SAFETY.md + age_assurance_records |

### P0-06 — Profile sandbox architecture

| Field | Value |
|---|---|
| Finding | Stub renderer; insufficient trust-boundary detail |
| Correction | Documented separate registrable domain preference, cookies, iframe sandbox, CSP, allowlists, budgets, phishing/badge controls, credential-free delivery, admin preview isolation, test cases |
| Files | `docs/PROFILE_CUSTOMISATION.md`, `docs/SECURITY_ARCHITECTURE.md`, `docs/ARCHITECTURE.md` |
| Decision | SANDBOX-DOMAIN Proposed |
| Limitations | Not implemented (correct for Phase 0) |
| Phase | Implement Phase 4 |
| Acceptance | Architecture specifies browser/deploy controls beyond folder split |
| Evidence | PROFILE_CUSTOMISATION sandbox section |

### P0-07 — Moderation failure handling

| Field | Value |
|---|---|
| Finding | Insufficient fail-closed / outage behaviour |
| Correction | Fail-closed matrix; retries; DLQ; circuit breakers; idempotency; queue monitoring; AI escalation mandatory when criteria met; CSAM specialist path |
| Files | `docs/MODERATION_POLICY.md` |
| Decision | MOD-FAIL-CLOSED Accepted |
| Limitations | Vendors unset |
| Phase | Phase 2 |
| Acceptance | Doc forbids publish-on-provider-failure |
| Evidence | MODERATION_POLICY reliability section |

### P0-08 — Punishment consistency

| Field | Value |
|---|---|
| Finding | user.status vs punishments race; reverse side-effects |
| Correction | Overlapping punishments; precedence; effective restriction recompute; independent reversal; transactional/idempotent ops |
| Files | `docs/PUNISHMENT_MATRIX.md`, `docs/DATABASE_SCHEMA.md`, `docs/ARCHITECTURE.md` |
| Decision | PUNISH-PRECEDENCE Accepted; durations still Unresolved |
| Limitations | Exact hours/days unset |
| Phase | Phase 2 |
| Acceptance | Mute reverse must not lift suspension (test planned) |
| Evidence | PUNISHMENT_MATRIX.md |

### P0-09 — Database design completeness

| Field | Value |
|---|---|
| Finding | Missing tokens, consent, age assurance, grants, outbox, etc. |
| Correction | Expanded conceptual schema with phase tags; P1 vs deferred tables identified |
| Files | `docs/DATABASE_SCHEMA.md` |
| Decision | Design-now / implement-by-phase |
| Limitations | No Drizzle migrations yet (Phase 1B) |
| Phase | 1B+ |
| Acceptance | Listed entities present in schema doc |
| Evidence | DATABASE_SCHEMA.md |

### P0-10 — Real-time authorization

| Field | Value |
|---|---|
| Finding | Authz only at connect insufficient |
| Correction | Authz on connect/join/send/reconnect; revocation list; outbox |
| Files | `docs/ARCHITECTURE.md`, `docs/API_SPECIFICATION.md` |
| Decision | DB authoritative membership |
| Limitations | Implementation Phase 8 |
| Phase | 8 |
| Acceptance | Doc requires post-revocation disconnect |
| Evidence | ARCHITECTURE realtime section |

### P0-11 — Security timing

| Field | Value |
|---|---|
| Finding | Fundamentals deferred too late |
| Correction | Phase 1 rate limits + secure config; Phase 12 = hardening only |
| Files | `docs/ARCHITECTURE.md`, `docs/IMPLEMENTATION_ROADMAP.md`, `docs/PHASE_1_IMPLEMENTATION_PLAN.md` |
| Decision | Accepted |
| Limitations | Exact limit numbers tunable |
| Phase | 1+ |
| Acceptance | Phase 1 plan includes auth rate limits |
| Evidence | PHASE_1_IMPLEMENTATION_PLAN.md |

### P0-12 — CI and testing

| Field | Value |
|---|---|
| Finding | No CI/lockfile; tests not run |
| Correction | Phase 1A establishes CI+lockfile before substantial auth; expanded acceptance tests |
| Files | `docs/TESTING_STRATEGY.md`, `docs/PHASE_1_IMPLEMENTATION_PLAN.md` |
| Decision | CI-first within Phase 1 |
| Limitations | **Still no CI workflows or lockfile in repo until Phase 1 starts** — documented as pending implementation, not claimed done |
| Phase | 1A |
| Acceptance | Will be verified when Phase 1 executes |
| Evidence | Plan docs only (honest) |

---

## Remaining unresolved (not silently approved)

- Brand name/domain/logo  
- Subscription pricing  
- XP/levels/ranks/achievements catalogues  
- Community create level  
- Punishment **durations** / escalation thresholds  
- Filter dictionaries; moderation/AI/age-assurance vendors  
- Adult↔minor messaging **final** policy  
- Legal ToS/Privacy/Standards/reporting/retention  
- Hosting provider & verified infra prices  
- SANDBOX-DOMAIN final DNS choice  

## Cross-cutting additions delivered

- Data protection / ops notes in ARCHITECTURE  
- Cost model with verification disclaimer  
- Cursor rules updated for requirements preservation + security  

## Phase 1

Detailed milestone plan: `docs/PHASE_1_IMPLEMENTATION_PLAN.md` (1A–1G).  
**Do not implement until explicit owner approval.**
