# Phase 2 Moderation Infrastructure Threat Model

**Project:** Project Space  
**Scope:** Universal Safety & Moderation Infrastructure (`@retro-social/moderation`, `apps/api/src/moderation`, `apps/worker/src/moderation-processor.ts`, `apps/worker/src/retention-purge.ts`, `packages/db/migrations/0009_phase2_universal_moderation.sql`, `/admin/moderation*`).  
**Baseline:** Branched from `v0.2.0-platform-foundation` (local & isolated CI only; hosted Supabase untouched; `PUBLIC_REGISTRATION_ENABLED=false`).

---

## 1. Security Boundaries & Trust Assumptions

- **Untrusted Inputs:** All user-submitted text, HTML/CSS profile snippets, display text, URLs, filenames, MIME headers, uploaded binary payloads, and OCR-extracted text are strictly untrusted data.
- **Fail-Closed Principle:** Whenever a required scanner, secondary AI provider, OCR provider, image classifier, or object-storage dependency is unconfigured, timed out, unreachable, or returns schema-invalid output, content MUST NOT become publicly visible (`lifecycle_state !== 'approved'`). Infrastructure failures are explicitly distinguished (`is_infrastructure_failure = true`) and NEVER trigger user punishment or violation cases.
- **No Unchecked AI Authority:** Secondary AI providers return schema-validated Zod recommendations only. AI outputs can never grant staff permissions, mutate filter rules, override deterministic link/magic-byte controls, or execute irreversible account termination without human review.
- **Least-Privilege Runtime Separation:**
  - `retro_api_runtime` cannot `UPDATE` or `DELETE` `app.moderation_decisions`, `app.audit_logs`, `app.security_events`, or `app.evidence_access_history`.
  - `retro_worker_runtime` has strictly scoped table/column access for moderation jobs, revisions, decisions, media objects/derivatives, and retention purge — zero access to `credentials`, `mfa_factors`, `user_emails`, `sessions.token_hash`, or `investigation_access_grants`.

---

## 2. Threat Matrix & Mitigations

| # | Threat / Attack Vector | Mitigation Implemented in Phase 2 | Verification Coverage |
|---|---|---|---|
| **T-01** | **Moderation bypass via alternate endpoints, edits, or imports** | Single centralised `ModerationGatewayService` + `app.moderation_items`/`moderation_item_revisions`. Every revision increments `current_revision_number` and immediately resets `lifecycle_state` to `pending_automated_assessment`, revoking public visibility until reassessed. | `phase2-moderation.integration.test.ts` (edit-after-approval test) |
| **T-02** | **Stale worker verdict approving a newer malicious revision** | Worker claims jobs with `(item_id, revision_number)` and locks `app.moderation_items FOR UPDATE` before committing; if `current_revision_number !== job.revision_number`, stale job is marked `cancelled` (`STALE_REVISION_SKIPPED`) and speculative approved derivatives are deleted from S3. | `moderation-processor.integration.test.ts` (rev 1 vs rev 2 race test) |
| **T-03** | **ReDoS & CPU exhaustion via crafted text inputs** | Zero user-supplied regex execution. Linear-time bounded normalization (`MAX_TEXT_INPUT_CHARS = 65_536`, `MAX_RULES_PER_EVALUATION = 500`, `MAX_PATTERN_LENGTH = 200`). Benchmarked worst-case 64 KiB obfuscated Unicode at p95 `13.1 ms` locally. | `moderation.test.ts`, `scripts/benchmark-phase2-moderation.mjs` |
| **T-04** | **Text-filter evasion (confusables, zero-width, leetspeak, spacing)** | Dedicated `NormalizedTextRepresentation` (NFKC, casefold, invisible/zero-width/bidi stripping, Cyrillic/Greek confusable mapping, leetspeak fold, repeated-char collapse, spacing-evasion collapse) evaluated separately while preserving original user text verbatim. | `moderation.test.ts` |
| **T-05** | **Ordinary profanity false-positive punishment** | Explicit `ordinary_profanity_exempt` classification + DB CHECK constraint preventing punishment actions (`reject`/`quarantine`) on `ordinary_profanity_exempt` rules; contextual cues & safety-report exceptions distinguish ordinary swearing (`shit`, `fuck`, `bitch`) from targeted abuse. | `moderation.test.ts`, `moderation-processor.integration.test.ts`, `phase2-moderation.integration.test.ts` |
| **T-06** | **Prompt injection & malformed external AI responses** | `wrapUntrustedContentForAssessment` delimits user text as untrusted JSON data, detects injection patterns (`PROMPT_INJECTION_SIGNAL`), and validates every provider response strictly with Zod schemas; invalid/malformed responses fail closed without punishing users. | `moderation.test.ts`, `phase2-moderation.integration.test.ts` |
| **T-07** | **Link allowlist bypass, SSRF & tracking-pixel exfiltration** | Standards-based URL parsing, HTTPS-only, canonical host matching (Instagram, TikTok, configured official hosts only), rejection of userinfo (`user@host`), non-standard ports, IP literals, localhost/link-local (`169.254.169.254`), IDN/punycode lookalikes, URL shorteners, Discord invites, nested redirect params, misleading Markdown display text, and HTML/CSS `url(...)`/`@import` smuggling. Zero server-side URL fetching. | `moderation.test.ts`, `phase2-moderation.integration.test.ts` |
| **T-08** | **MIME spoofing, SVG XSS, decompression bombs & EXIF GPS leakage** | Strict magic-byte detection (JPEG/PNG/WebP only; SVG/HTML/XML/scripts & complex GIF/animated WebP rejected conservatively). `sharp` decodes with `limitInputPixels: 25_000_000`, max `4096×4096`, max `10 MiB`, strips ALL EXIF/GPS/XMP/IPTC metadata, and re-encodes fresh WebP display/thumbnail derivatives. | `moderation.test.ts`, `moderation-processor.integration.test.ts`, `phase2-moderation.integration.test.ts` |
| **T-09** | **Quarantine object exposure & cross-account media access** | Dual-bucket S3 separation (`quarantine` vs `approved`), zero public bucket policies, server-generated opaque keys, short-lived presigned URLs, ownership checks on upload completion, and `canAccessModeratedResource` enforcing `lifecycle_state === 'approved'`, visibility scope (`public`/`friends_only`/`private`/`group_member`), and hiding public media when owner is suspended/terminated. | `phase2-moderation.integration.test.ts` |
| **T-10** | **Prohibited media exposure in admin portal** | `listAdminMediaQueue` strips raw quarantine keys and signed URLs; `/admin/moderation/media` NEVER renders inline thumbnails or previews of quarantined/prohibited media (`previewBlockedReason`). | `phase2-moderation.integration.test.ts` |
| **T-11** | **Suspected CSAM routed to general-purpose AI** | Any CSAM/CSAE signal routes immediately to `specialist_csam_escalation = true`, protective quarantine, and critical case priority — bypassing general-purpose AI providers completely. | `moderation.test.ts`, `phase2-moderation.integration.test.ts` |
| **T-12** | **Duplicate worker deliveries causing duplicate punishments** | Idempotent `dedupe_key` unique constraints on `moderation_jobs` and `moderation_decisions` (`ON CONFLICT DO NOTHING`), plus row-locked case creation checking `linked_case_id IS NULL`. | `moderation-processor.integration.test.ts` |
| **T-13** | **Unauthorised policy weakening or audit tampering** | Dictionary activation, rollback, link allowlist changes, emergency publish kill-switch, and legal holds require granular RBAC permissions + fresh MFA step-up + documented reasons + append-only `audit_logs`. Runtime DB roles have zero `UPDATE`/`DELETE` on `moderation_decisions`. | `roles.integration.test.ts`, `phase2-moderation.integration.test.ts` |
| **T-14** | **Premature deletion of legally held evidence / untracked S3 orphans** | `RetentionPurgeWorker` filters `WHERE legal_hold = false`, deletes S3 objects BEFORE stamping `quarantine_deleted_at` / `upload_state = 'purged'`, and writes an append-only `retention.purge.executed` audit log. | `moderation-processor.integration.test.ts` |
| **T-15** | **Minor PII leakage to external moderation providers** | Privacy-minimised `MinorProtectionContext` passes only coarse `ageBand` (`minor_16_17 | adult | unknown`) and boolean `minorInvolved` — NEVER raw DOB or age-assurance evidence. | `moderation.test.ts`, `moderation-gateway.service.ts` |

---

## 3. Residual Pre-Production Risks (Tracked in Production Readiness Register)

1. **External AI / OCR / Image / Malware Providers Unconfigured:** Staging and production default to fail-closed `unconfigured_fail_closed` adapters (`MODERATION_PROVIDER_MODE=synthetic_local_adapter` is hard-blocked outside `APP_ENV=local`). Real vendor selection and legal data-processing agreements remain pre-production gates.
2. **Database Append-Only vs Cryptographic WORM Archival:** PostgreSQL role separation prevents runtime tampering of `moderation_decisions` and `audit_logs`, but external WORM/Object-Lock log shipping is still required prior to production launch.
3. **Production Object Storage & CDN Signed Access:** Local S3Mock is strictly local/CI-only; private R2/S3 buckets with IAM policies, bucket-level Block Public Access, and TLS endpoint verification are required for staging/production.
4. **Future Feature Integration (Phases 3–10):** Future profiles, posts, comments, blogs, forums, groups, and messaging modules MUST invoke `ModerationGatewayService` and `MediaQuarantineService` rather than persisting user content directly.
