# Moderation Evaluation Report (Phase 13)

**Project:** Project Space · **Branch:** `phase-13-final-platform-assurance` · **Prepared:** 2026-12
**Status:** **Evaluation framework + provider shortlist. No vendor selected, contacted, or tested.** `MOD-AI-PROVIDER`, `MOD-OCR-IMAGE-MALWARE`, `MOD-FILTER-DICTIONARIES` remain **Unset**.
**Related:** PRR #16, #28, #34 · `docs/MODERATION_POLICY.md` · `docs/MODERATION_THREAT_MODEL.md` · `docs/MODERATION_PRODUCTION_READINESS.md` · `docs/PUNISHMENT_MATRIX.md` · `docs/CHILD_SAFETY.md`

> ## Honesty notes
>
> - **No accuracy figure in this report describes real-world performance.** The only evaluation corpus available to Phase 13 is **synthetic**. A synthetic corpus measures plumbing, schema handling, fail-closed behaviour and regression stability — **not** precision, recall, or fairness on real user content, and **not** multilingual quality on natural language.
> - **No "results" are reported** unless they were actually produced. Where this report says a test *should* be run, it has **not** been run.
> - Vendor capabilities, languages, pricing, data-retention terms and availability are **`Unverified` / `Unknown`** (no live docs were fetched for this document). A vendor named here is a **candidate, not an endorsement**.
> - Nothing here is legal advice. CSAM handling in particular has legal reporting obligations that depend on jurisdiction and hosting arrangement; counsel must define the SOP (`LEGAL-REPORT` Unset).
> - Moderation outcomes affecting accounts always keep human review/appeals; ordinary profanity alone never auto-punishes.

---

## 1. Current system (baseline `ced9f33`, repository facts)

### 1.1 Architecture

| Layer | Component | Path | Behaviour |
|---|---|---|---|
| Deterministic prefilters | Text filter (normalisation, versioned DB dictionaries, match strategies, hard caps) | `packages/moderation/src/text-filter.ts` | Pure/versioned; ordinary profanity exempt |
| | Universal link policy (IDN/SSRF/shortener/Discord-invite/allowlist) | `packages/moderation/src/link-policy.ts` | Deterministic |
| | Media sanitiser (magic bytes, MIME allowlist, re-encode, EXIF strip) | `packages/moderation/src/media.ts` | Deterministic |
| Orchestration | `runUniversalModerationPipeline` | `packages/moderation/src/pipeline.ts` | Combines prefilters + providers → `UnifiedModerationOutcome`; separates infrastructure failure from policy violation |
| Provider boundary | `SecondaryAiModerationProvider`, `OcrProvider`, `ImageModerationProvider`, `MalwareScanProvider`; strict Zod response validation; prompt-injection wrapper (`wrapUntrustedContentForAssessment`, `detectPromptInjectionAttempt`) | `packages/moderation/src/providers.ts` | Untrusted content isolated; invalid provider output rejected |
| Provider modes | `unconfigured` / `synthetic_local_adapter` / `external_configured` | `providers.ts`; env `MODERATION_PROVIDER_MODE` | `synthetic_local_adapter` hard-blocked outside `APP_ENV=local`; staging/prod default `unconfigured_fail_closed` |
| Gateway / worker | `ModerationGatewayService`, `ModerationJobProcessor` | `apps/api/src/moderation/moderation-gateway.service.ts`, `apps/worker/src/moderation-processor.ts` | Async jobs, timeouts (`MODERATION_JOB_TIMEOUT_MS`), batch size |
| Lifecycle | 8-state FSM; 19 content types; allowed transitions | `packages/moderation/src/types.ts` (`MODERATION_LIFECYCLE_STATES`, `ALLOWED_LIFECYCLE_TRANSITIONS`, `MODERATION_CONTENT_TYPES`) | Quarantined/pending never publicly accessible (`isPubliclyAccessibleModerationState`) |
| Policy mapping | Violation → severity/priority/enforcement/capability | `packages/moderation/src/types.ts` (`MODERATION_VIOLATION_CATEGORIES`, `CRITICAL_SAFETY_CATEGORIES`), `apps/api/src/safety/moderation-policy.ts` | Critical never forces identical punishment or auto-terminate |
| Decisions | Append-only `moderation_decisions`; cases; appeals | `packages/db/src/schema/moderation.ts`, `apps/api/src/safety/*` | Immutable audit (DB-permission level; not WORM) |
| Admin | Filter dictionaries (CRUD, dry-run tester, activation/rollback), false-positive admin (Phase 11), moderation queue | `apps/api/src/admin/phase11/filter-false-positive.*`, `apps/api/src/moderation/*` | Staff RBAC + MFA |

### 1.2 Pipeline invariants (stated in `pipeline.ts`; to be preserved)

1. **Fail closed** on required-provider outage, timeout, or schema violation.
2. **Infrastructure failure ≠ violation:** users are never punished because a provider was down.
3. **Ordinary profanity alone ⇒ approved** (`ordinary_profanity_exempt`).
4. **Critical safety categories ⇒ immediate quarantine with `critical` priority;** never a single forced punishment; never account auto-termination.
5. **Low-confidence OCR alone ⇒ human review**, not a definitive violation.
6. **Suspected CSAM ⇒ `specialist_csam_escalation`, never sent to a general-purpose AI.**

## 2. Gaps relevant to Phase 13 (honest)

| # | Gap | Impact |
|---|---|---|
| MG1 | No production provider configured for any of text-AI, OCR, image classification, malware scanning | Staging/production UGC cannot be published; correct fail-closed state |
| MG2 | Dictionaries are not owner-approved; no production wordlists (EN/BG/JA) | Text filter blind to real abuse patterns; false positives untested |
| MG3 | No real-data evaluation; only synthetic adapters | Unknown precision/recall |
| MG4 | Multilingual (EN/BG/JA) and obfuscation handling is untested on natural text | Bulgarian (Cyrillic), Japanese (no whitespace; kana/kanji/fullwidth) and leetspeak/homoglyph evasion are known hard cases |
| MG5 | CSAM specialist hash-matching vendor/legal path unset | Legal exposure; PRR #16 |
| MG6 | Audio/video moderation absent | Hence images-first launch (Proposed) |
| MG7 | Messaging content moderation scope vs. encrypted message storage (Phase 8) needs explicit policy (server-side moderation disclosed in privacy policy) | Privacy/legal alignment |
| MG8 | Provider health/decision admin views may be incomplete | Operators need visibility into fail-closed holds |

## 3. Evaluation harness (Phase 13 scope: synthetic only)

**Purpose:** regression-protect the pipeline and the plumbing; give vendors a *contract test suite* to pass before any live evaluation.

| Component | Design |
|---|---|
| Corpus | Hand-authored **synthetic** items only — no scraped, user, or real abusive content. Benign text, borderline text, **placeholder tokens** standing in for slurs/violations (e.g. `[[TERM_A]]`), encoded obfuscations of those placeholders, and labelled expected outcomes. Real abusive strings are **not** committed to the repository |
| Languages | EN, BG (Cyrillic), JA (hiragana/katakana/kanji, fullwidth/halfwidth, no spaces). Items authored by a fluent reviewer where possible; **otherwise flagged "machine-assisted, unreviewed"** |
| Obfuscation set | Case/width folding, zero-width characters, homoglyph substitution (Latin/Cyrillic look-alikes — important for BG), leetspeak, spacing/punctuation insertion, repeated letters, mixed scripts, Unicode normalisation forms |
| Contexts | Item-level `contentType` coverage across the 19 types; minor-context (`MinorProtectionContext`) variants |
| Metrics | Per-category confusion counts on the **synthetic** set; fail-closed behaviour; latency; schema-violation handling; determinism (same input + same dictionary version ⇒ same output) |
| Outage tests | Provider timeout, malformed JSON, schema violation, prompt-injection payload inside content, empty response, oversize response ⇒ expected `isInfrastructureFailure` and **no punishment** |
| Contract tests for adapters | For each provider interface: valid response accepted; invalid rejected; timeouts bounded; PII/secret redaction in logs; idempotent retry |
| Reporting | Counts and per-language breakdown with an explicit **"synthetic — not representative"** banner; no single headline accuracy number |
| Gate | Harness must pass in CI **offline**; it must never call a real vendor |

**What synthetic evaluation cannot show:** real prevalence, adversarial adaptation by users, cultural/dialect coverage, fairness across groups, vendor drift over time, or true false-positive burden on staff. Those require a **consented/representative evaluation** run **after** owner approval and DPA, on staging, with human labelling and privacy controls.

## 4. Provider categories and candidates (all `Unverified`; pricing `Unknown`)

> Selection criteria (every category): languages incl. **Bulgarian and Japanese**; category taxonomy mapping to `MODERATION_VIOLATION_CATEGORIES`; confidence outputs; latency/timeouts; data retention and **training-on-customer-data** policy; DPA/sub-processors; region; rate limits; cost model; ability to **disable storage**; outage behaviour; API stability; abuse-handling obligations when sending potentially illegal content.

### 4.1 Text / AI moderation

| Candidate | Notes (general knowledge; verify) |
|---|---|
| General-purpose LLM moderation endpoints (e.g. OpenAI moderation, Anthropic/Google/other LLMs via prompt) | Flexible; multilingual quality varies; must be wrapped by the existing prompt-injection isolation; **never** send suspected CSAM; cost/latency per call |
| Dedicated moderation APIs (e.g. Azure AI Content Safety, Google/AWS text classification services) | Category taxonomies; multilingual coverage **Unverified** for BG/JA |
| Jigsaw/Perspective-style toxicity scoring | Availability/continuity **Unverified** — do not plan on it without checking current status |
| Self-hosted open models | Control and privacy; operational and evaluation burden; **no accuracy claims** |

Recommendation (Proposed): keep deterministic filters as the first line; use **one** secondary AI provider behind `SecondaryAiModerationProvider` for escalations only (cost control), with human review for anything affecting an account. **No vendor is recommended in this report** until a representative evaluation exists.

### 4.2 Image moderation and OCR

| Candidate | Notes |
|---|---|
| Cloud vision moderation (Google Vision SafeSearch, AWS Rekognition moderation labels, Azure AI Content Safety images) | Taxonomy differences; adult/violence labels; regional processing |
| Specialist vendors (e.g. Hive, Sightengine and similar) | Often richer categories; pricing **Unknown**; DPA required |
| OCR (cloud OCR or self-hosted Tesseract-class) | Needed for text-in-image evasion; low-confidence OCR must only route to human review (pipeline invariant) |

### 4.3 CSAM-specialist / hash matching (legal-gated)

| Candidate | Notes |
|---|---|
| Hash-matching programmes (e.g. PhotoDNA-class, NCMEC-linked or Thorn-class tools, Cloudflare's CSAM scanning tool for sites using its CDN) | Typically require **application/approval and legal agreements**; availability, eligibility and obligations are **Unverified**. Must be selected **with counsel**; reporting duties (`LEGAL-REPORT`) attach |
| Policy | Never route suspected CSAM to general-purpose AI (pipeline invariant); preserve evidence under legal hold; restricted staff access; immediate quarantine |

### 4.4 Malware / AV for uploads

| Candidate | Notes |
|---|---|
| Self-hosted **ClamAV** worker | No per-scan fee; signature updates; compute/ops burden; images are re-encoded server-side already (reduces but does not eliminate risk) |
| Hosted scanning APIs (e.g. VirusTotal-class) | **Do not upload user files to a third party without privacy review** — many such services share uploaded samples; unsuitable by default |
| Policy | **Fail-closed:** no scanner configured ⇒ upload not promoted/published |

## 5. Decision schema and severity mapping — review checklist

| Check | Expected | Status (Phase 13) |
|---|---|---|
| Every decision stores: content id/type, policy/dictionary version, provider name+version, verdict, severity class, priority, categories, confidences, reason codes, `isInfrastructureFailure`, actor (system/staff), timestamps | Complete, append-only | **To be confirmed against `moderation_decisions` schema and recorded in acceptance report** (not asserted here) |
| Verdict ∈ {`allow`,`review`,`block`,`quarantine`}; severity ∈ {`non_actionable`,`moderate`,`critical`} | Matches `types.ts` | ✔ (repository facts) |
| Critical categories (`CRITICAL_SAFETY_CATEGORIES`) → quarantine + `critical` priority + specialist path | ✔ per pipeline docs | Verify with tests |
| Severity → enforcement mapping avoids identical punishments for all critical cases; no auto-terminate | ✔ per `moderation-policy.ts` | Durations **Unset** |
| Provider failure → no punishment | ✔ per pipeline docs | Verify with outage tests |
| Reversibility: appeals restore content/state | Partial (content restoration deferred to later phases per register) | Check current state |
| Audit: every automated decision linkable to a case/appeal | ✔ design | Verify |

## 6. Operator visibility (admin)

Needed views (may already exist partially — confirm in acceptance report; add only what is missing, no parallel system):

1. **Automated decisions list** with filters (content type, verdict, category, provider, infra-failure) and per-item inspect (inputs redacted).
2. **Provider health:** configured mode, last success/failure, timeout rate, queue lag — **real probe data only; absent data shown as absent**.
3. **Fail-closed holds:** count and age of items held due to provider outage (must alert: AL-11).
4. **False-positive review loop:** overturned-decision rates feeding dictionary tuning (Phase 11 false-positive admin exists).
5. **Dictionary version/activation history** with rollback.

## 7. Risks specific to moderation

| Risk | Mitigation |
|---|---|
| Over-blocking multilingual content (BG/JA) → user harm/chilling | Deterministic filters scoped narrowly; human review for low confidence; measure on representative data before enabling auto-block |
| Under-blocking obfuscated abuse | Normalisation (width, zero-width, homoglyph) + AI escalation; continuous dictionary maintenance |
| Prompt injection via content | Existing isolation wrapper + strict response schemas; never execute provider output |
| Cost blow-up from AI calls | Escalation-only; caching by content hash; quotas; alert AL-19 |
| Privacy of third-party processing | DPA; minimise payload; no training-on-data; disclosure in privacy policy (`LEGAL-PRIVACY`) |
| Staff exposure to harmful content | Blurred/no-thumbnail queue (exists); rotation/wellbeing policy (owner/HR) |
| Legal reporting failures | `LEGAL-REPORT` SOP + named contact before any UGC goes live |
| Bias / disparate impact | Representative evaluation with group-sliced error rates before production; ongoing audit |

## 8. Recommended path to activation (all owner-gated)

1. Owner ratifies **images-first** scope and moderation-provider shortlist (Proposed).
2. Counsel defines CSAM/imminent-harm reporting SOP and hash-matching pathway.
3. Obtain vendor sandbox/trial access under DPA; **no real user data**.
4. Build a **representative evaluation set** with consent and ethics controls; human-label with a trained reviewer team; include EN/BG/JA.
5. Run adapters through contract tests, then evaluation; record real metrics here (replace "Not run").
6. Owner approves dictionaries and thresholds; set `MODERATION_PROVIDER_MODE=external_configured` on **staging**; run outage drills.
7. Activate on production under Controlled Launch Stage 2 with human moderation staffing.

## 9. Results ledger

| Evaluation | Run? | Result |
|---|---|---|
| Synthetic corpus harness (EN/BG/JA + obfuscation) | **Per acceptance report** (offline CI) | Plumbing/regression only |
| Provider adapter contract tests | **Per acceptance report** (mock servers) | Contract compliance only |
| Real-data multilingual accuracy | **Not run** | — |
| Vendor comparison on representative data | **Not run** | — |
| Fairness/bias slicing | **Not run** | — |
| CSAM hash-matching pathway | **Not started** | Legal-gated |
| Malware scanner efficacy | **Not run** | — |

## 10. Classification

| Item | Classification |
|---|---|
| Pipeline, filters, link policy, media sanitiser, lifecycle, fail-closed boundaries | **Complete locally** |
| Synthetic evaluation harness | **Partial / per acceptance report** |
| Live providers & dictionaries | **Missing / Blocked** (owner, legal, vendor) |
| Real-world accuracy claims | **None — not evaluated** |
| PRR #28 | **Blocker remains** |
