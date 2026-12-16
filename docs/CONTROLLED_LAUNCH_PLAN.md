# Controlled Launch Plan (Stages 0–7)

**Project:** Weblune (public) / Project Space (internal) · **Updated:** 2026-12-16  
**Status:** **Proposed plan — not approved.** Stage 1 private staging is **not** authorized. Staging database work and reported Railway deploys do not start Stage 1. Every stage transition requires an **explicit, recorded owner authorisation**. G01/G02 remain Not activated.  
**Related:** [`PRODUCTION_ACTIVATION_MATRIX.md`](PRODUCTION_ACTIVATION_MATRIX.md) · [`PRODUCTION_READINESS_REGISTER.md`](PRODUCTION_READINESS_REGISTER.md) · [`RAILWAY_DEPLOYMENT_RUNBOOK.md`](RAILWAY_DEPLOYMENT_RUNBOOK.md) · `docs/runbooks/` · `docs/CHILD_SAFETY.md`

> ## Rules of the plan
>
> 1. **Stages are cumulative gates, not a calendar.** Time-in-stage is a minimum observation period, not a promise.
> 2. **No single approval unlocks everything.** Finance activation (`FINANCE-PRODUCTION-ACTIVATION-GATE`) and public registration (`PUBLIC-REGISTRATION`) are **separate hard stops** and remain **Unset**.
> 3. **Passing CI or a stage checklist is not a production-readiness declaration.** Readiness is the owner's call on external evidence.
> 4. **Safety before scale.** Moderation, age gates, rate limits, audit and reporting capacity must exist for the stage's population *before* admitting it.
> 5. **Every stage has an immediate rollback** (§Rollback): close intake via maintenance flags, revoke outstanding invites, keep existing members safe.
> 6. **Minors:** the platform is 16+ with **Accepted** self-declared DOB registration (`AGE-REGISTRATION-SELF-DECLARED-16PLUS`). 16–17 accounts carry fail-closed protections. **Verified** age-assurance vendor activation (`AGE-ASSURANCE-PROVIDER` Unset) is required before adult-gated features; self-declaration never unlocks them. Legal counsel remains an external blocker wherever stronger assurance is required for public launch.
> 7. **Prohibited at every stage unless separately authorised:** real-money payments, public registration, advertising/marketing push, uncontrolled link sharing of invites.

---

## Stage overview

| Stage | Name | Population | Registration | Finance | Hosting |
|---|---|---|---|---|---|
| **0** | Local / CI baseline | Developers | Local only | Synthetic only | Docker/local. Staging DB C/C.1/C.2 complete; Railway staging reported; Vercel frontend not deployed; domains not connected. Stage 1 not authorized. |
| **1** | Private staging | Owner + named staff | Staff invites only | Disabled | Separate staging: Vercel web + Railway backends + managed Redis (see G01/G02/G04) |
| **2** | Closed alpha | Trusted invitees (placeholder cap ≈ 25) | Invite-only | Disabled | Staging-grade production env, `APP_ENV=production` |
| **3** | Invite beta | Placeholder cap ≈ 150 | Invite-only | Disabled | Production |
| **4** | Wide invite beta | Placeholder cap ≈ 1,000 | Invite-only (member invites allowed, capped) | Disabled | Production, moderation staffed |
| **5** | Referral beta | Placeholder cap ≈ 5,000 | Invite-only, higher caps | Disabled | Production, HA reviewed |
| **6** | Public registration | Open (throttled admission) | **`PUBLIC-REGISTRATION` owner decision** | Disabled unless Stage 7 gate separately met | Production |
| **7** | Commercial activation | As Stage 6 | Public | **`FINANCE-PRODUCTION-ACTIVATION-GATE` owner decision** | Production + validated payment providers |

Stages 6 and 7 are **independent decisions**; Stage 7 may follow or precede Stage 6 only if the owner so decides and all of its own prerequisites hold. They are listed in this order for planning.

---

## Stage 0 — Local / CI baseline *(current state)*

| Item | Detail |
|---|---|
| **Entry** | Repository state at `v0.15.0-final-platform-assurance` + `launch/railway-staging-preparation` artifacts |
| **What exists** | Local Docker infra; CI on PG 16/17, Redis 7.4, Mailpit; synthetic providers; `PUBLIC_REGISTRATION_ENABLED=false`; staging DB Stage C/C.1/C.2 complete; owner-reported Railway staging deploys; Railway/Vercel runbooks + samples |
| **What does not** | Stage 1 authorization; Vercel frontend deploy; connected hosting DNS; public networking; verified Railway SHAs |
| **Exit criteria** | Owner reviews Phase 13 acceptance + Railway prep report; answers or defers `OWNER_DECISION_PACKAGE_PHASE_13.md`; authorises building **Stage 1** |
| **Owner authorisation required** | Yes — to start any paid/hosted provisioning |
| **Rollback** | N/A (nothing hosted) |

## Stage 1 — Private staging (staff only)

| Item | Detail |
|---|---|
| **Purpose** | Prove the hosted topology and runbooks; no external users |
| **Entry criteria** | `HOST-PROVIDER` Accepted (Vercel+Railway); `BRAND-DOMAIN` / `SANDBOX-DOMAIN` Accepted; remaining: `REDIS-PROVIDER`, `INFRA-BUDGET` cap; prefer dedicated Railway workspace before production secrets; separate staging accounts/projects/credentials (PRR #2); hosted staging Postgres migrated per `SUPABASE_MIGRATION_RUNBOOK.md` (PRR #1) after backup + restore proof (PRR #3/#4) — staging C/C.1/C.2 schema is present, G03 still Not activated; managed Redis with Lua+pubsub (PRR #6 / G04); R2 staging buckets (PRR #7); staff MFA KMS (PRR #12/#13); email provider on staging (PRR #8); staging protection covering web, API, WebSockets, and sandbox. Stage 1 remains unauthorized. |
| **Enabled** | Staff accounts only; admin console; synthetic data; monitoring on staging (PRR #24 basics) |
| **Disabled** | Public registration; payments; real moderation vendors optional; adult features |
| **Verification** | Deployment rehearsal (`runbooks/DEPLOYMENT_REHEARSAL.md`); cookie/CSRF/IP-trust checks across Vercel↔API (`FINAL_SECURITY_AUDIT.md` R-01); production-like load smoke; alert test (stage down → alert received) |
| **Exit criteria** | Rehearsal evidence recorded; alerts verified end-to-end; no open High/Critical findings; backup restore drill on hosted staging passed; tabletop incident exercise recorded (PRR #23) |
| **Owner authorisation** | Written approval for Stage 2 |
| **Rollback** | Tear down or pause staging; no user impact |

## Stage 2 — Closed alpha (trusted invitees)

| Item | Detail |
|---|---|
| **Purpose** | Real people, tiny scale, find functional and safety gaps |
| **Entry criteria** | Stage 1 exit; **production environment** exists, separate from staging (PRR #2); hosted production migrated (PRR #1); production backups on with a verified restore (PRR #3–#5, ratified targets); incident runbooks owner-ratified (PRR #23); `LEGAL-TOS`, `LEGAL-PRIVACY`, `LEGAL-STANDARDS` **published after counsel review** (PRR #20–#22); `LEGAL-REPORT` SOP approved (PRR #16) — **a human on-call is named**; anti-bot activated (PRR #9); breached-password check enabled (PRR #10); live text/image moderation + **fail-closed malware scanning** active for **images** (PRR #28); **images-first** scope acknowledged by owner (PRR #34); invite-only registration implemented and tested; `PUBLIC_REGISTRATION_ENABLED=false` |
| **Enabled** | Invite-only registration (hashed single-use tokens, expiry, revocation, hard cap); 16+ age gate; email verification; core social (profiles, friends, feed, blogs); messaging only if adult–minor policy decided (PRR #17) else limited |
| **Disabled** | Adult-gated features until age assurance is active; payments; audio/video publication; public registration |
| **Population cap** | Placeholder **≈ 25**; hard-enforced server-side |
| **Operational requirements** | Daily moderation queue review; report triage SLA (owner-defined); on-call during stated hours |
| **Metrics to watch** | Moderation queue age, false-positive/negative samples, error rate, auth failures, outbox DLQ, abuse reports, support tickets; **no vanity metrics** |
| **Exit criteria** | ≥ owner-defined observation period with no unresolved safety incident; no data-loss incident; alert/paging proven under a real event or drill; user feedback triaged |
| **Rollback** | Set maintenance flags (registration/uploads), revoke open invites, disable invite issuance, optionally suspend new content; communicate with participants; restore from backup only for data corruption |

## Stage 3 — Invite beta

| Item | Detail |
|---|---|
| **Entry** | Stage 2 exit; staffing for moderation matches expected volume; punishment durations/escalation policy ratified (PRR #19) or explicitly deferred with owner-accepted interim rules |
| **Change** | Cap ≈ **150**; staff-issued invites only; member invites **not yet** |
| **Add** | Age-assurance vendor active if adult-gated features are to be offered (PRR #11) — otherwise adult-gated features stay off |
| **Exit** | Stable moderation workload; appeals process exercised; support loop proven; cost vs. budget reviewed (`INFRASTRUCTURE_BUDGET.md` assumptions replaced with measurements); load test on production-equivalent infra completed (PRR #25) |
| **Rollback** | As Stage 2; additionally pause invite issuance |

## Stage 4 — Wide invite beta

| Item | Detail |
|---|---|
| **Entry** | Stage 3 exit; staff permission matrix finalised (PRR #18); `MSG-ADULT-MINOR` and minor-visibility policies ratified (PRR #17); evidence/abuse retention windows set (PRR #15); external immutable audit archival decision made and either implemented or explicitly deferred with owner acceptance (PRR #14); Argon2id sizing confirmed under load |
| **Change** | Cap ≈ **1,000**; **member invites** enabled with per-member quotas, expiry, and revocation; invitation abuse signals monitored |
| **Required** | Second operator for moderation/on-call; status communication channel |
| **Exit** | No unresolved High incident; invite abuse within tolerance; moderation SLA met; external review of security posture scheduled/completed (owner choice) |
| **Rollback** | As above; lower cap; revoke member-invite capability |

## Stage 5 — Referral beta

| Item | Detail |
|---|---|
| **Entry** | Stage 4 exit; independent security/code review completed for non-finance surfaces (owner choice but strongly recommended); hosted HA posture reviewed against `RPO-RTO-TARGETS` (ratified); cost forecast refreshed |
| **Change** | Cap ≈ **5,000**; broader invite limits; community features per ratified policies; audio/video **still off** unless `MEDIA-AUDIO-VIDEO-PIPELINE` and `MEDIA-AUDIO-VIDEO-MODERATION` are decided and implemented |
| **Exit** | Sustained stable operation; moderation backlog bounded; recovery drill repeated; owner readiness review for public registration begins |
| **Rollback** | Reduce caps; pause referrals; maintenance flags |

## Stage 6 — Public registration *(separate owner decision: `PUBLIC-REGISTRATION`)*

| Item | Detail |
|---|---|
| **Entry** | **All PRR items #1–#26 satisfied with evidence** (register rule for public registration), plus items #27–#34 as applicable to enabled features; explicit owner sign-off recorded in `DECISION_REGISTER.md` (**Unset today**); config guard intentionally prevents `PUBLIC_REGISTRATION_ENABLED=true` in staging/production until the code gate is deliberately changed under that decision |
| **Change** | Public sign-up with throttled admission (daily/hourly caps), anti-bot required, email verification required, age gate, rate limits; waitlist optional |
| **Required** | Mature moderation & reporting capacity; CSAM/imminent-harm escalation path tested; legal contacts; status page; load test passed at expected peak ×N (owner-defined) |
| **Exit** | Owner-defined stability period |
| **Rollback** | Immediately flip registration maintenance flag; revert to invite-only |

## Stage 7 — Commercial activation *(separate owner decision: `FINANCE-PRODUCTION-ACTIVATION-GATE`)*

| Item | Detail |
|---|---|
| **Entry** | Complete **Phase 10 External Validation Milestone** (10 gates, all currently **Pending**): independent security/source review; Stripe sandbox; PayPal sandbox; BTC/LTC testnet; ETH Sepolia; Solana Devnet; independent chain-provider cross-checks; real Discord role sync; financial recovery/incident drills; **explicit activation approval** — **Unset hard stop**. Plus tax/legal review, real watch-only wallet configuration by owner (no keys in the platform), live rate feeds decision, refund/dispute policy, support processes |
| **Change** | Enable payment methods **one at a time**, starting with the lowest-risk; per-method caps; reconciliation monitoring; maintenance flag `finance_invoices` as kill switch |
| **Required** | Finance on-call; ledger reconciliation reviewed daily at first; alerts AL-13 live |
| **Exit** | Per-method owner acceptance |
| **Rollback** | Lock `finance_invoices`; disable the method; ledger remains append-only; manual reconciliation per `runbooks/FINANCIAL_DISCREPANCY.md` |

---

## Invite-only registration — requirements (Stage 2+; WS-P)

| Requirement | Detail |
|---|---|
| Token storage | Random high-entropy token; **only a SHA-256 digest stored** (like other opaque tokens) |
| Single use, expiry, revocation | One redemption; short TTL; revoke by issuer/staff; audit events |
| Caps | Global population cap; per-issuer quotas; per-IP/identity rate limits |
| Binding | Optional email-bound invites; redemption cannot bypass age gate, email verification, ToS consent, anti-bot |
| Privacy | Invite links never reveal issuer PII beyond a display name chosen by the issuer; no leaking whether an email is registered |
| Abuse | Invite farming detection (same issuer → many failed/banned invitees) feeds `AbuseSignalsService`; no automatic punishment without review |
| Maintenance | Governed by the `registration` maintenance capability |
| Flag | **`PUBLIC_REGISTRATION_ENABLED` stays `false`**; invite flow must be a distinct, separately guarded path |

## Go / no-go checklist (every stage transition)

- [ ] Exit criteria of the current stage met **with evidence** (links in the activation matrix).
- [ ] Entry criteria of the next stage met.
- [ ] Open High/Critical findings: none (or explicit owner risk acceptance recorded).
- [ ] Monitoring and paging verified within the last N days.
- [ ] Backup restore verified within the last N days.
- [ ] Moderation and on-call staffing confirmed for the next population.
- [ ] Rollback rehearsed.
- [ ] Budget cap and alerts set.
- [ ] Owner authorisation recorded (who, when, scope, cap).

## Kill switches and rollback tools (existing)

| Tool | Effect |
|---|---|
| `registration` maintenance capability | Blocks sign-ups (fail-closed default outside local/test) |
| `uploads` maintenance capability | Blocks media uploads |
| `finance_invoices` maintenance capability | Blocks invoice creation |
| Invite revocation / cap to 0 | Stops growth immediately |
| Account/punishment controls | Targeted enforcement |
| Backups | Data recovery (verified restore required) |
| Redeploy previous image | Only if schema-compatible (forward-only migrations) |

## Communications (templates to be drafted with the owner)

Participant onboarding (what the product is, 16+, rules), incident notice, maintenance notice, outage/status updates, security notice, and data-breach notification (legal review required; `LEGAL-REPORT`/breach SOP **Unset**). Drafts only; no sending in Phase 13.

## Classification

| Item | Classification |
|---|---|
| Stage definitions and gates | **Complete (documentation, Proposed)** |
| Stage 0 | **Current** |
| Stages 1–7 | **Not started — Blocked on owner decisions and external provisioning** |
