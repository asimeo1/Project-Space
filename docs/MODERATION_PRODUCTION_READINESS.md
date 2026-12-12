# Moderation Production Readiness

**Status: NOT production-ready. Synthetic adapters are local-only; every unconfigured path fails closed; nothing is ever
silently allowed.** Open owner decisions (all `Unset` in `docs/DECISION_REGISTER.md`): `MOD-AI-PROVIDER`,
`MOD-OCR-IMAGE-MALWARE`, `MOD-VENDOR`, `MOD-FILTER-DICTIONARIES`, `MEDIA-RETENTION-WINDOWS`, `BLOG-QUALITY-AI-PROVIDER`,
`LEGAL-REPORT`. Tracked as Production Readiness Register items #11, #16, #28, #32. Policy source of truth:
`docs/MODERATION_POLICY.md`, `docs/MODERATION_THREAT_MODEL.md`, `docs/CHILD_SAFETY.md`.

## 1. Provider modes

`MODERATION_PROVIDER_MODE` / `BLOG_QUALITY_PROVIDER_MODE` ∈ `unconfigured | synthetic_local_adapter | external_configured`
(`packages/config/src/server.ts`).

| `APP_ENV` | Default | `synthetic_local_adapter` | `external_configured` |
|---|---|---|---|
| `local` | `synthetic_local_adapter` | allowed (adapters tagged `isSimulated: true`) | allowed to be set, but see gap G1 |
| `test` | `unconfigured` | not selected by `createModerationProviderSuite` (requires `appEnv === "local"`) | see gap G1 |
| `staging` / `production` | `unconfigured` | **config load fails** (`MODERATION_PROVIDER_MODE=synthetic_local_adapter is forbidden in staging/production`; same for blog quality) | see gap G1 |

`createModerationProviderSuite` (`apps/api/src/moderation/moderation-gateway.service.ts`) returns the four synthetic
adapters **only** when mode is `synthetic_local_adapter` **and** `appEnv === "local"`. In every other case it returns
`UnconfiguredSecondaryAiProvider`, `UnconfiguredOcrProvider`, `UnconfiguredImageModerationProvider` and
`UnconfiguredMalwareScanProvider`, each of which throws `ModerationProviderUnavailableError` (`PROVIDER_UNAVAILABLE`).

## 2. Fail-closed contract (what happens when a provider is unconfigured/down)

Implemented in `packages/moderation/src/pipeline.ts`; applied identically to every UGC surface through the single universal
pipeline.

| Situation | Outcome | User punished? |
|---|---|---|
| OCR / image / malware provider unconfigured, outage, timeout, or malformed (Zod-rejected) response | `targetState: quarantined`, `requiresHumanReview: true`, reason `infrastructure_failure:<code>` | **No** |
| Secondary AI provider unconfigured / outage / timeout / malformed | `targetState: pending_human_review`, never auto-approved | **No** |
| Critical safety classification | Immediate protective quarantine, `critical` review priority | Via case workflow only |
| Suspected CSAM | Bypasses general-purpose AI entirely; specialist escalation path; nothing auto-submitted to authorities | Via case workflow only |
| Low-confidence OCR alone | Uncertain → human review; never a definitive violation | No |

Invariants (enforced by the pipeline and tested in `packages/moderation` and the Phase 2 integration suites):

1. **Never silent allow.** An unassessed item cannot reach `approved`/published state. The only paths to publication are a
   completed assessment with a passing verdict, or a human reviewer decision.
2. **Infrastructure failure ≠ user fault.** Outages produce `system_fail_closed` job outcomes, `shouldCreateCase: false`,
   `recommendedEnforcementAction: "none"`.
3. **AI is advisory.** AI output is Zod-validated, wrapped in an untrusted-content envelope (prompt-injection detection),
   invoked only for defined escalations, and can never execute privileged actions.
4. **Synthetic is visibly synthetic.** `isSimulated` propagates to the job/outcome; synthetic results are never presented
   as production assurance.
5. **Dictionaries are DB-versioned** (`draft/active/archived/rolled_back`), dry-run before activation, step-up MFA to
   activate. The synthetic baseline dictionary is used only when `APP_ENV=local`. Ordinary profanity stays non-punishable
   without targeting abuse.
6. **Child safety defaults are fail-closed**: 16+ only, protective minor defaults, adult→minor DM unrestricted access is
   **not** enabled (`MSG-ADULT-MINOR` unresolved).

## 3. Blog quality AI

Deterministic pre-checks run everywhere. The external provider is `unconfigured` (fail-closed) outside local
(`packages/moderation/src/blogs/quality-provider.ts`); a synthetic provider exists for local only and is config-blocked in
staging/production. Low quality alone triggers no account punishment.

## 4. Known gaps (honest list)

| ID | Gap | Impact | Required action |
|---|---|---|---|
| G1 | `external_configured` has **no real adapter implementation**. `createModerationProviderSuite` falls back to the `Unconfigured*` providers, so behaviour is still fail-closed, **but** the admin moderation status (`providerStatus.*.status`) labels each provider `"configured"` when `providerMode === "external_configured"` regardless of the actual provider object | Status text could overstate readiness (still fail-closed in behaviour) | Derive status from the actual provider instance, or reject `external_configured` at config load until an adapter exists. Do **not** treat the label as evidence. |
| G2 | No production AI / OCR / image / malware / CSAM-hash vendors selected or contracted | All media and AI-dependent assessments quarantine/hold | Owner vendor decisions + DPA + privacy review |
| G3 | No approved production dictionaries | Text filter limited to local synthetic baseline | `MOD-FILTER-DICTIONARIES` approval and governance |
| G4 | Human-review capacity is unplanned | Fail-closed holds accumulate into a review backlog in production | Staffing/SLA plan; backlog alerting (no alert delivery exists yet, PRR #24) |
| G5 | Legal reporting SOP (CSAM / imminent harm) not approved | Escalation records exist; nothing is auto-submitted | `LEGAL-REPORT` |
| G6 | Retention windows for evidence/quarantined media unset | Local default 30 days; purge worker blocked in staging/production | `RETENTION`, `SAFETY-EVIDENCE-RETENTION`, `MEDIA-RETENTION-WINDOWS` |

## 5. Operator guidance

- A quarantine/`pending_human_review` surge in staging/production is **expected** while providers are unconfigured; it is
  the safe behaviour, not an incident. Do not "fix" it by enabling synthetic mode (config validation will refuse to boot).
- Never set `MODERATION_PROVIDER_MODE=external_configured` until a real adapter, vendor contract, and review exist (see G1).
- Phase 12 consoles (`/admin/readiness`, `/admin/infrastructure`) report moderation as `fail_closed` / `partial_local` /
  `external_pending` only; no status means "ready". Phase 12 changes no moderation behaviour.

## 6. Exit criteria (all currently unmet)

1. Accepted `MOD-AI-PROVIDER`, `MOD-OCR-IMAGE-MALWARE`/`MOD-VENDOR`, `MOD-FILTER-DICTIONARIES`, `BLOG-QUALITY-AI-PROVIDER`.
2. Real adapters implemented behind the existing interfaces with timeouts, circuit breaking, and the same Zod validation;
   G1 closed.
3. Vendor outage drill proving quarantine (not publication) end to end in staging.
4. Approved legal reporting SOP and specialist CSAM path exercised in a tabletop.
5. Review-queue staffing, SLA, and backlog alerting in place.
6. Independent security review of the moderation pipeline and prompt-injection defences.
