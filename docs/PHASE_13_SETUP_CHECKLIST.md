# Phase 13 Setup Checklist (Owner-Executable, Sequential)

**Project:** Project Space · **Branch:** `phase-13-final-platform-assurance` · **Prepared:** 2026-12
**Style:** numbered, sequential, owner-executable steps in the "§98" checklist style: each step has an **Owner action**, a **Where**, a **Verify** condition and an **Evidence** line to fill in. (Note: the original master specification has 58 sections; "§98" here is a style label, not a spec section reference.)
**Status:** **Nothing in this checklist has been executed.** All boxes are unchecked. This document is **not** a production-readiness statement and does **not** authorise any activation.

> ## Ground rules
>
> 1. **Agents do not execute hosted steps.** Every item below is performed by the owner (or a person the owner designates). Nothing here has been done as part of Phase 13.
> 2. **Order matters.** Do not skip ahead; later steps assume earlier evidence exists. Dependencies are stated per part.
> 3. **Staging first, production separate.** Complete each part on **staging**, record evidence, then repeat for **production** only after separate approval. Staging and production never share credentials, accounts, projects or buckets.
> 4. **Secrets never go in Git, chat, tickets, Vercel `NEXT_PUBLIC_*` or screenshots.** Record only *names*, creation dates and rotation dates in `SECRETS_INVENTORY.md`.
> 5. **Defaults are Proposed, not Accepted:** Vercel (web) · Fly.io (API, worker, sandbox renderer) · Supabase Postgres · Resend (email) · Cloudflare R2 (storage) · Sentry + Better Stack (monitoring). Finance activation and public registration are **Unset** and stay **off**.
> 6. **Prices, limits, dashboard labels and DNS record shapes are Unverified** here. Confirm in the vendor's live documentation before acting. Do not spend money until Step 1.5 is signed.
> 7. **Stop conditions:** if any Verify step fails, stop, record the failure, and do not proceed. Never "work around" a failing guard (`APP_ENV` config checks, DB target guard, TLS verification).
> 8. **Never enable** `PUBLIC_REGISTRATION_ENABLED=true`, any live payment method, the Discord bot, or retention purge in staging/production as part of this checklist.

Legend: `[ ]` not done · Evidence = date · operator · link/ticket id (no secrets).

---

## Part 1 — Decisions and accounts (no technical change)

Reference: `OWNER_DECISION_PACKAGE_PHASE_13.md`, `DECISION_REGISTER.md`.

- [ ] **1.1 Record decisions in the Decision Register.** Owner action: decide (Accept/Reject/Defer) `HOST-PROVIDER`, `EMAIL-PROVIDER`, `STORAGE`, `MONITORING-STACK`, `INFRA-BUDGET`, `BRAND-DOMAIN` (or an internal hostname plan), `SANDBOX-DOMAIN`, `HOSTED-MIGRATION-APPROVAL` (to be registered as Unset first). Where: `docs/DECISION_REGISTER.md`. Verify: each has a dated row. Evidence: ______
- [ ] **1.2 Confirm hard stops remain Unset.** Verify `FINANCE-PRODUCTION-ACTIVATION-GATE` and `PUBLIC-REGISTRATION` are still `Unset`. Evidence: ______
- [ ] **1.3 Confirm images-first launch scope** (or explicitly decide otherwise): `MEDIA-AUDIO-VIDEO-PIPELINE` — audio/video publication stays refused (`503 MEDIA_AV_PIPELINE_UNCONFIGURED`). Evidence: ______
- [ ] **1.4 Choose and record a budget cap** using `INFRASTRUCTURE_BUDGET.md` (all prices there are Unknown until verified live). Evidence: ______
- [ ] **1.5 Sign the budget approval** (date, amount ceiling, who may purchase). Evidence: ______
- [ ] **1.6 Create separate, MFA-protected accounts** per vendor with hardware-key or app-based MFA for every human: Vercel, Fly.io, Supabase (existing), Cloudflare, Resend, Sentry, Better Stack, GitHub org. Verify: each vendor has distinct **staging** and **production** projects/orgs/keys. Evidence: ______
- [ ] **1.7 Name the people.** On-call human for safety/security incidents; secret custodian; backup owner. Needed for `LEGAL-REPORT` and PRR #23. Evidence: ______

## Part 2 — Local verification before touching anything hosted

Reference: `TESTING_STRATEGY.md`, `PHASE_13_ACCEPTANCE_REPORT.md`.

- [ ] **2.1 Check out the commit you intend to deploy** and record its full SHA. Evidence: ______
- [ ] **2.2 Run the full local suite** (`pnpm install --frozen-lockfile`, lint, typecheck, unit, DB integration, API integration, build). Verify: all green; remote CI green for the same SHA. Evidence: ______
- [ ] **2.3 Review `FINAL_SECURITY_AUDIT.md`** open items and residual risks; accept or defer each in writing. Evidence: ______

## Part 3 — Supabase (database)

Reference: `SUPABASE_MIGRATION_RUNBOOK.md`, `DATABASE_MIGRATION_RUNBOOK.md`, `runbooks/BACKUP_RESTORE.md`. **Hosted is at `0000`–`0003`; pending are `0004`–`0027`.** Do **staging** first.

- [ ] **3.1 Create a separate staging Supabase project** (do not reuse the baseline project for staging unless the owner decides so explicitly). Evidence: ______
- [ ] **3.2 Create the four roles with distinct strong passwords:** `retro_migrator`, `retro_api_runtime`, `retro_worker_runtime`, `retro_ops_readonly`. Verify with role probes from the runbook. Evidence: ______
- [ ] **3.3 Pin the CA and verify TLS** (`sslmode=verify-full`). Verify: connecting with a wrong CA fails. Evidence: ______
- [ ] **3.4 Take a verified backup** and perform a restore drill into a scratch instance, rebuilding ownership/privileges. Verify: 4-role probes pass on the restored copy. Evidence: ______
- [ ] **3.5 Local upgrade rehearsal** against a disposable DB: baseline `0000`–`0003` → `0027`; `pnpm db:status` shows the expected rows and unchanged baseline hashes. Evidence: ______
- [ ] **3.6 Record `HOSTED-MIGRATION-APPROVAL`** with commit SHA and change record. Evidence: ______
- [ ] **3.7 Apply migrations on staging** with `retro_migrator` (session pooler or direct, **never** transaction mode 6543): `pnpm db:status` → `pnpm db:migrate` → `pnpm db:status`. Verify: journal and table counts match the acceptance report; baseline hashes unchanged. Evidence: ______
- [ ] **3.8 Post-migration verification:** role grants, append-only audit tables (no `UPDATE`/`DELETE` for runtime roles), RLS/ownership as documented. Evidence: ______
- [ ] **3.9 Enable backups (PITR/logical)** per `BACKUP-RETENTION` once ratified; record RPO/RTO measured in 3.4. Evidence: ______
- [ ] **3.10 Repeat 3.1–3.9 for production** only after Stage 1 exit approval. Evidence: ______

## Part 4 — Managed Redis

Reference: `runbooks/REDIS_MANAGED_EVALUATION.md`.

- [ ] **4.1 Provision staging Redis** supporting TLS, AUTH, Lua scripting and persistence. Serverless/Lua-less offerings are **not acceptable**. Evidence: ______
- [ ] **4.2 Run the repository's Redis contract/rate-limit tests against it.** Verify: pass; with Redis unreachable the API returns `503` (fail closed). Evidence: ______
- [ ] **4.3 Set `RATE_LIMIT_KEY_SECRET`** (≥ 32 chars, different from `SESSION_SECRET`) in the secret store. Evidence: ______

## Part 5 — Cloudflare R2 (object storage)

Reference: `STORAGE_PROVIDER_EVALUATION.md`.

- [ ] **5.1 Create staging buckets:** quarantine, approved, assets-public, evidence, backups (separate account or bucket for backups). Evidence: ______
- [ ] **5.2 Create scoped tokens** per bucket/role (least privilege). Store as `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` in Fly.io secrets only. Evidence: ______
- [ ] **5.3 Verify quarantine has no public route** and signed-URL behaviour. Evidence: ______
- [ ] **5.4 Run the storage adapter contract test** with synthetic images. Evidence: ______
- [ ] **5.5 Set lifecycle windows** only after `MEDIA-RETENTION-WINDOWS` is decided. Evidence: ______

## Part 6 — Fly.io (API, worker, sandbox renderer)

Reference: `PRODUCTION_ACTIVATION_MATRIX.md` G02; `deploy/fly/*.fly.toml.sample`; `runbooks/DEPLOYMENT_REHEARSAL.md`.

- [ ] **6.1 Create separate staging and production Fly.io orgs/apps** for `api`, `worker`, `sandbox`. Copy the `.fly.toml.sample` files, replace placeholders, do **not** commit real values. Evidence: ______
- [ ] **6.2 Inject host-managed secrets per app** (see `SECRETS_INVENTORY.md`): database URLs (distinct role per app), Redis URL, session material, sandbox signing material, object-storage credentials, envelope-encryption material. Verify: `APP_ENV=staging` boots only with non-local providers. Evidence: ______
- [ ] **6.3 Sandbox renderer on a separate registrable domain** (`SANDBOX-DOMAIN`); it receives no DB/Redis credentials. Evidence: ______
- [ ] **6.4 Deploy API, then worker (1 instance), then sandbox.** Verify: `/v1/health/ready` OK; worker heartbeat visible. Evidence: ______
- [ ] **6.5 Confirm `PUBLIC_REGISTRATION_ENABLED=false`** and `RETENTION_PURGE_ENABLED` not enabled. Evidence: ______

## Part 7 — Vercel (web)

Reference: `VERCEL_DEPLOYMENT_RUNBOOK.md`, `vercel.json`.

- [ ] **7.1 Create a staging Vercel project for `apps/web`** (monorepo root settings per the runbook). Evidence: ______
- [ ] **7.2 Set only non-secret environment variables**; run the no-secret bundle scan (`NEXT_PUBLIC_*` audit). Evidence: ______
- [ ] **7.3 Point the `/api/*` rewrite at the staging API.** Preview deployments must use a **non-production** API; never add wildcard credentialed CORS. Evidence: ______
- [ ] **7.4 Verify headers:** global baseline (nosniff, frame protections, `Referrer-Policy`, `Permissions-Policy`) on a sample of routes; `Cache-Control: no-store` on sensitive routes. Evidence: ______
- [ ] **7.5 Verify cookie/CSRF/client-IP semantics through the Vercel→Fly proxy hop** (`FINAL_SECURITY_AUDIT.md` R-01): host-only cookies, rate-limit keying, forwarded-header trust. Evidence: ______

## Part 8 — Cloudflare edge and DNS (when a domain exists)

- [ ] **8.1 Decide the domain plan** (`BRAND-DOMAIN`); do not use a placeholder public name. Evidence: ______
- [ ] **8.2 Configure DNS records** for web, API (if exposed), sandbox domain, email sending subdomain. Evidence: ______
- [ ] **8.3 Enable TLS (full/strict), WAF baseline, rate rules**; decide admin-path access restriction (`FINAL_SECURITY_AUDIT.md` R-12). Evidence: ______
- [ ] **8.4 Turnstile site/secret keys** per environment; set `ANTIBOT_*` (hostname binding). Verify: challenge pass/fail tests. Evidence: ______

## Part 9 — Resend (email)

Reference: `RESEND_SETUP_RUNBOOK.md`. Requires 8.1.

- [ ] **9.1 Add the sending subdomain** in Resend; add SPF/DKIM (and bounce MX if required) records exactly as the dashboard shows. Verify: dashboard shows **Verified**. Evidence: ______
- [ ] **9.2 Create a scoped, per-environment sending API key**; store as `RESEND_API_KEY` only in Fly.io API and worker secrets. Evidence: ______
- [ ] **9.3 Add DMARC `p=none`** with an aggregate mailbox; plan escalation after report review. Evidence: ______
- [ ] **9.4 Set `EMAIL_PROVIDER=resend` and `EMAIL_FROM_ADDRESS`** on staging only. Verify: verification and recovery test mails arrive with aligned SPF/DKIM; idempotency drill passes; DLQ alert drill passes. Evidence: ______
- [ ] **9.5 Confirm rollback:** unset provider ⇒ outbox queues, nothing sent. Evidence: ______

## Part 10 — Monitoring and alerting

Reference: `MONITORING_PROVIDER_EVALUATION.md`.

- [ ] **10.1 Create Sentry and Better Stack projects** (staging, production separately). Evidence: ______
- [ ] **10.2 Verify PII scrubbing; session replay off.** Evidence: ______
- [ ] **10.3 Create external heartbeat/uptime checks** for web, API ready, worker heartbeat. Evidence: ______
- [ ] **10.4 Wire paging** to the named on-call human; perform a deliberate outage drill and record time-to-notify. Evidence: ______

## Part 11 — Safety providers (before any invitee)

Reference: `MODERATION_EVALUATION_REPORT.md`, `AGE_ASSURANCE_ARCHITECTURE.md`.

- [ ] **11.1 Select moderation vendor(s), obtain DPA, approve dictionaries.** Evaluate on **consented, representative** data. Evidence: ______
- [ ] **11.2 Select and configure malware/image scanning; verify fail-closed** (scanner down ⇒ content held). Evidence: ______
- [ ] **11.3 Select age-assurance vendor, DPA, legal copy.** Run sandbox verification and the negative tests. Evidence: ______
- [ ] **11.4 Provision KMS/secret store** for MFA, outbox, messaging and finance keys (`MFA-KMS-PROVIDER`, `OUTBOX-KMS-PROVIDER` Unset). Hosted config fails closed until done. Evidence: ______
- [ ] **11.5 Design/implement audit tamper-evidence (WORM/hash chain)** or record owner-accepted risk. Evidence: ______

## Part 12 — Legal and policy

Reference: `legal/DRAFT_POLICY_PACK.md`, `DATA_PROCESSING_INVENTORY.md`. **Drafts are not legal advice.**

- [ ] **12.1 Engage counsel;** answer the questions lists. Evidence: ______
- [ ] **12.2 Publish counsel-approved** Terms, Privacy, Community Standards (PRR #20–#22). Evidence: ______
- [ ] **12.3 Approve the legal reporting SOP** (`LEGAL-REPORT`) and name the on-call human. Evidence: ______
- [ ] **12.4 Ratify retention windows** (`RETENTION` and related). Evidence: ______
- [ ] **12.5 Ratify incident runbooks and run a tabletop exercise** (PRR #23). Evidence: ______

## Part 13 — Staging rehearsal and Stage 1 exit

Reference: `CONTROLLED_LAUNCH_PLAN.md` Stage 1; `PRODUCTION_ACTIVATION_MATRIX.md`.

- [ ] **13.1 Staff-only accounts created via the owner bootstrap path** (never public registration); MFA enforced. Evidence: ______
- [ ] **13.2 Enable invite-only registration on staging** (`INVITE_ONLY_REGISTRATION_ENABLED=true`; `PUBLIC_REGISTRATION_ENABLED` stays `false`). Issue a test invite through the staff-authenticated admin API (`/admin/launch-invites`; there is no admin UI page for invites at this baseline); redeem it with a test account; confirm it cannot bypass age assurance, email verification, anti-bot or terms. Verify revoke and cap behaviour. Evidence: ______
- [ ] **13.3 Production-like load smoke** and alert test. Evidence: ______
- [ ] **13.4 Fill the evidence log** in `PRODUCTION_ACTIVATION_MATRIX.md` for each gate activated on staging (G01–G14, G17). Evidence: ______
- [ ] **13.5 Written owner approval** to proceed to Stage 2 (or an explicit decision to stop). Evidence: ______

## Part 14 — Production (separate approval)

- [ ] **14.1 Repeat Parts 3–11 for production** with distinct credentials; no production data in staging. Evidence: ______
- [ ] **14.2 Re-confirm hard stops:** `PUBLIC_REGISTRATION_ENABLED=false`; finance disabled; Discord disabled. Evidence: ______
- [ ] **14.3 Start Stage 2 (closed alpha)** only after its entry criteria in `CONTROLLED_LAUNCH_PLAN.md` are met and recorded. Evidence: ______

## Explicitly out of scope of this checklist

- Enabling public registration (Stage 6; owner decision `PUBLIC-REGISTRATION`).
- Enabling payments, crypto, Discord (Stage 7; `FINANCE-PRODUCTION-ACTIVATION-GATE`; Phase 10 external validation gates).
- Audio/video publication.
- Independent penetration test and code review (recommended before any public launch; not performed).

## Status

| Item | State |
|---|---|
| Checklist | **Authored; zero steps executed** |
| Production readiness | **Not claimed** |
