# Age Assurance Architecture (Phase 13+)

**Project:** Project Space · **Branch:** `launch/railway-staging-preparation` · **Updated:** 2026-12-13  
**Status:** **Registration model Accepted** (`AGE-REGISTRATION-SELF-DECLARED-16PLUS`). **Vendor path Unset** (`AGE-ASSURANCE-PROVIDER`). Provider-independent session/callback design remains Proposed for future legal/adult-only needs. Not legal advice.  
**Related:** PRR #11, #17, #29 · `docs/CHILD_SAFETY.md` · `docs/AUTHENTICATION_ARCHITECTURE.md` · `docs/AUTHENTICATION_THREAT_MODEL.md` · Decision Register

> ## Principles that must hold regardless of vendor
>
> 1. **Date of birth is a declaration, not verification.** A DOB-only result never yields `verified`.
> 2. **The platform minimum is 16+ and is enforced server-side**, independent of any vendor. **Owner policy:** registration = self-declared DOB + server 16+ gate.
> 3. **Fail closed.** Unknown, pending, failed, unsupported, or unconfigured ⇒ adult capabilities stay restricted. **Do not** grant `allowAdultCapabilities` from self-declaration.
> 4. **No peer exposure of DOB.** Other users never see DOB or exact age; only the minimum derived signal needed for safety policy.
> 5. **Data minimisation.** Store the vendor's *result* and non-reversible references, not ID images, biometric templates, or document numbers.
> 6. **Unverified changes never relax gates.** Members have **no self-service DOB change**. Staff-only `age.dob.correct` + audit; corrections cannot relax restrictions without verified evidence.
> 7. **Synthetic adapters are local/test only** and rejected by configuration in staging/production.
> 8. **Underage account reports** use dedicated category `underage_account` (not CSAM `child_exploitation`); human review only — **never auto-ban** on report alone.

---

## 1. What exists at baseline (`ced9f33`)

| Element | Location | State |
|---|---|---|
| Calendar-aware age evaluation | `packages/db/src/age.ts` (`EvaluatedAgeState`, `AgeBand`: `underage`/`minor_16_17`/`adult`/`unknown`; `AgeEligibility`: `eligible_16_plus`/`rejected_underage`/`unresolved`) | Implemented, tested (`age.test.ts`) |
| Assurance status vocabulary | `packages/shared/src/index.ts` — `AgeAssuranceStatus`: `self_declared`, `pending_vendor`, `verified`, `failed`, `manual_review` | Implemented |
| Provider interface | `apps/api/src/auth/providers/security-boundaries.ts` — `AgeAssuranceProvider.assessInitialRegistration({ dateOfBirth })` returning `AgeAssuranceAssessment` | Implemented; **registration-time only** |
| Default provider | `DobOnlyAgeAssuranceProvider` — never grants `verified` from DOB alone | Implemented |
| Local stub | `LocalTestAgeAssuranceStub` — throws if `APP_ENV` is not local/test | Implemented |
| Persistence | `age_assurance_records`, `user_age_state` with consistency constraints; composite FK | Implemented (migrations up to `0026`; hosted at `0000`–`0003`) |
| Restriction flags | `AGE_RESTRICTION_KEYS`; fail-closed `allowAdultCapabilities: false` | Implemented |
| Staff age guard | Staff must be age-eligible | Implemented |
| Minor protections | Profile/discovery/showcase/friend-request guards (`403 FRIEND_REQUEST_MINOR_PROTECTED`) | Implemented |
| Adult-only features gated on age | Layout submission, leaderboards opt-in, payments/supporter recognition (`PAYMENT-ADULT-ELIGIBILITY-POLICY` Proposed) | Implemented locally |

**Gap at baseline:** the provider contract covers only the *initial registration assessment*. There is no vendor session / redirect / callback / webhook model, no user flow to **upgrade** from `self_declared` to `verified`, and no unsupported-region or retry path. Phase 13 defines that model (below) and implements the provider-independent part with synthetic adapters only.

## 2. Target model (provider-independent)

### 2.1 State machine (per verification attempt)

```
                 ┌──────────────┐  user declines / no vendor
  self_declared ─┤  (default)   ├──────────────────────────────► stays self_declared
                 └──────┬───────┘
                        │ user initiates
                        ▼
                 pending_vendor ──timeout/expiry──► failed (reason: expired)
                    │      │
        vendor ok   │      │ vendor reject / mismatch
                    ▼      ▼
                verified  failed ──retry (bounded)──► pending_vendor
                    │
    inconclusive    ▼
  pending_vendor ─► manual_review ──staff decision──► verified | failed
```

- `verified` is reachable **only** through a signed vendor result (or an authorised manual-review decision with audit), never from a client claim or DOB alone.
- `unsupported` (vendor cannot serve the user's region/document) is represented as `failed` with a **reason code** (not a new top-level status) so existing constraints stay valid; reason codes are enumerated in code, not free text.
- Retries are **rate-limited and capped**; each attempt is a new session with a fresh nonce.

### 2.2 Components

| Component | Responsibility | Trust |
|---|---|---|
| `AgeAssuranceProvider` (extended) | `createSession`, `parseCallback`/`verifyWebhook`, `fetchResult`, `describeCapabilities` | Provider-specific adapter behind the interface |
| Session store | Short-lived record: `user_id`, nonce, expiry, provider key, state | Server-only; nonce single-use |
| Callback endpoint | Receives vendor redirect/webhook; **authenticates the vendor** (signature/secret) before any state change; idempotent on vendor reference | Untrusted input until verified |
| Result mapper | Maps vendor result → `AgeAssuranceStatus` + derived band + evidence reference; **never** stores raw documents | Deterministic |
| Policy gate | Existing account-eligibility/age services consume `user_age_state`; unchanged contract | Authoritative |
| Audit/security events | `strict()` allow-listed event schema; no DOB/PII in metadata | Append-only |
| Admin view | Counts by status, vendor health, manual-review queue; **no fabricated metrics** | RBAC + MFA |

### 2.3 Session / callback data contract (provider-neutral)

| Field | Notes |
|---|---|
| `sessionId` | Platform-generated opaque id; **not** guessable |
| `userId` | Bound at creation; callback must match |
| `nonce` / `state` | Single-use; bound to session; verified on callback (CSRF/replay) |
| `providerKey` | Enum from config; `local_test_stub` rejected in staging/production |
| `purpose` | e.g. `adult_verification` (never free text) |
| `expiresAt` | Short TTL (proposed ≤ 30 minutes; **Proposed**) |
| `vendorReference` | Opaque vendor id stored for support/reconciliation (unique per provider) |
| `result` | `{ status, ageBand?, reasonCode?, assuranceLevel?, evaluatedAt }` — **no** raw document data |

Redirect targets are fixed server-side per environment (no open redirect; reuse `sanitizeSafeRedirectPath` semantics). Webhooks require provider signature verification and timestamp tolerance before processing.

## 3. User flows (no peer DOB exposure)

1. **Declare** — registration collects DOB (already implemented); account is `self_declared`; adult-restricted features remain off.
2. **Explain** — in-product page states what verification is for, which features it unlocks, who processes data, retention, and that declining is allowed (remaining on a restricted tier). Copy requires owner/legal approval (draft only in Phase 13).
3. **Initiate** — authenticated, rate-limited `POST` creates a session and returns the vendor hand-off.
4. **Pending** — user sees "pending"; polling is bounded; no inference leaks to others.
5. **Success** — band recorded; adult capabilities become *eligible* (other policies, e.g. `PAYMENT-ADULT-ELIGIBILITY-POLICY`, still apply).
6. **Fail / Unsupported** — neutral message; retry limits; alternative path (manual review) only if the owner approves one.
7. **DOB edits** — by default **locked after registration**. A correction requires authorised proof (`DobCorrectionAuthorizationProof` exists in `packages/db/src/age.ts`) and cannot relax restrictions without verified evidence.

## 4. Minor-safety invariants (16–17)

- 16–17 accounts keep minor-protected profile visibility, discovery/showcase exclusion, friend-request guard, and messaging policy (`MSG-ADULT-MINOR` Proposed).
- No age signal may be exposed to other users beyond what a policy explicitly needs (e.g. "may interact?" boolean evaluated server-side).
- Moving *from* adult to minor (e.g. correction) immediately applies minor protections and revokes adult-only entitlements/opt-ins (leaderboards, layout submission).
- Staff accounts must be age-eligible; verification state cannot be edited by self-service.

## 5. Provider shortlist (Proposed; **no vendor selected**)

| Candidate | Type (general) | Evaluation status |
|---|---|---|
| **Yoti** | Digital identity / age estimation & document verification | Not contacted; pricing **Unknown**; capabilities/regions/DPA **unverified** |
| **Persona** | Identity verification platform (workflows, document/selfie) | Not contacted; pricing **Unknown**; **unverified** |
| **Veriff** | Identity verification (document + biometric) | Not contacted; pricing **Unknown**; **unverified** |

The interface is vendor-agnostic so a different vendor (or several) can be substituted. Selection criteria: data minimisation (result-only retention), regional coverage for target users incl. 16–17-year-olds' available documents, age-estimation vs document trade-offs, sub-processors/DPA, deletion SLAs, webhook signing, sandbox availability, cost model per verification, accessibility, and ability to avoid storing biometrics on our side.

**Open policy questions (owner/legal):** Is verification mandatory for adult-only features or opt-in? Is age *estimation* acceptable, or documents only? How are 16–17-year-olds without ID handled? Retention of vendor references? Appeals path? Jurisdictional rules for the launch regions?

## 6. Security and privacy requirements for any adapter

- Webhook/callback signature verification, replay protection, idempotency by `vendorReference`.
- Timeouts, bounded retries, circuit-breaker; vendor outage ⇒ `pending_vendor`/`failed`, **never** auto-`verified`.
- Redacted logs (no DOB, names, document numbers, selfies, vendor tokens).
- Secrets in the platform secret store; separate keys per environment; never exposed to the browser or `NEXT_PUBLIC_*`.
- Data-processing record for the vendor (purpose, categories, retention, location).
- `APP_ENV` guard: synthetic adapters throw outside local/test; config rejects them in staging/production.

## 7. Required tests (Phase 13 local scope)

| Test | Asserts |
|---|---|
| DOB-only never verified | `DobOnlyAgeAssuranceProvider` cannot yield `verified` |
| Synthetic adapter refused | Staging/production config rejects `local_test_stub`; adapter throws |
| Callback authenticity | Unsigned/expired/replayed/unknown-session callbacks change nothing |
| Cross-user binding | A callback for user A cannot verify user B |
| Idempotency | Duplicate vendor reference does not double-apply or double-audit |
| Unverified DOB change | Cannot reduce restrictions; adult gates unchanged |
| 16–17 regression | Existing minor guards remain (friend-request guard, discovery exclusion, adult-only features) |
| Outage | Vendor error ⇒ not verified; adult capabilities stay restricted |
| No PII in events | Security-event schemas reject DOB/document fields |

## 8. Owner registration policy vs verified unlock

| Layer | Decision | Effect |
|---|---|---|
| Registration | **Accepted** `AGE-REGISTRATION-SELF-DECLARED-16PLUS` | Collect DOB; reject `<16` (`AGE_INELIGIBLE`); store `self_declared`; never claim `verified` in session/API from DOB alone |
| Verified adult unlock | **Unset** `AGE-ASSURANCE-PROVIDER` | Payments, showcases, New Members, verified-adult messaging, and other gates needing `verified` + assurance record + confidence ≥80 stay **fail-closed** |
| Legal | **External blocker** | Wherever jurisdictions require stronger assurance than self-declaration, counsel must clear before public launch / adult feature activation |

Provider-independent session/callback machinery remains in the architecture so a future vendor can be added without rewriting account eligibility.

## 9. Activation prerequisites (vendor path — not done)

Owner selects vendor (`AGE-ASSURANCE-PROVIDER`); DPA/sub-processor review; legal sign-off on flows and copy; sandbox integration test against the real vendor; production credentials in secret store; owner activation approval recorded in `PRODUCTION_ACTIVATION_MATRIX.md`. **Until then: PRR #11 remains a Blocker for verified adult features and for public registration where stronger assurance is legally required.** Self-declared 16+ registration itself is Accepted as the product model and is already enforced in local/CI code.

## 10. Classification

| Capability | Classification |
|---|---|
| Self-declared DOB + server 16+ registration gate | **Accepted policy; complete locally** |
| Fail-closed restrictions (`allowAdultCapabilities` only when `verified`) | **Complete locally** |
| Provider-independent session/callback model | **Partial** (design + local synthetic where landed) |
| Real vendor verification | **Missing / Blocked** (owner decision, vendor, legal) |
| Age verification in production | **Not available** |
