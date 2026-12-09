# Child Safety Architecture

## Scope

Platform is **16+**. Users aged **16–17 are minors**. No under-16 product. No NSFW/adult sections.  
Child safety is a launch blocker for public social features.

## Age Data Model (P0-05, Hardened in Phase 1B Revision 1 — P1B-04)

Separate fields — never collapse into one mutable flag; enforced by cross-field PostgreSQL CHECK constraints (`user_age_state_consistency_chk`) and deterministic server evaluation (`packages/db/src/age.ts`):

| Field | Allowed Values & Guarantees |
|---|---|
| `date_of_birth` | Restricted PII (`>= DATE '1900-01-01'`; future & impossible calendar dates rejected by deterministic validation); never exposed publicly |
| `age_eligibility` | `eligible_16_plus` \| `rejected_underage` \| `unresolved` |
| `age_band` | `underage` \| `minor_16_17` \| `adult` \| `unknown` — cached projection reconciled against DOB + explicit evaluation date |
| `age_assurance_status` | `self_declared` \| `pending_vendor` \| `verified` \| `failed` \| `manual_review` |
| `age_assurance_confidence` | `NULL` or integer `0..100` (DB CHECK enforced; missing `NULL` confidence is handled explicitly without inventing vendor scores and does **not** unlock `allowAdultCapabilities`; `verified` rejects low confidence `< 80`) |
| `verified_assurance_record_id` | Nullable UUID backed by composite FK `(verified_assurance_record_id, user_id, age_assurance_status) -> age_assurance_records(id, user_id, status) ON DELETE RESTRICT ON UPDATE RESTRICT` (required iff `age_assurance_status = 'verified'`) |
| `age_restrictions` | Explicit fail-closed JSON object — DB CHECK validates exact 5 keys, boolean type on every key (`COALESCE(jsonb_typeof(...),'') = 'boolean'`), and policy CHECK rejects any permissive flag whenever `manual_age_lock = true`, `age_eligibility <> 'eligible_16_plus'`, `age_band <> 'adult'`, or `age_assurance_status <> 'verified'` |
| `manual_age_lock` | Boolean override forcing fail-closed protective restrictions at both DB and application levels regardless of DOB or assurance |

### Cross-Field Consistency Invariants (DB-Enforced)

- `age_eligibility = 'rejected_underage'` **requires** `age_band = 'underage'`
- `age_eligibility = 'unresolved'` **requires** `age_band = 'unknown'`
- `age_eligibility = 'eligible_16_plus'` **requires** `age_band IN ('minor_16_17', 'adult')`
- `age_assurance_status IN ('failed', 'manual_review')` **cannot** pair with `age_eligibility = 'eligible_16_plus'` (`user_age_state_assurance_consistency_chk`)
- `age_assurance_status = 'verified'` **requires** a matching `'verified'` row in `age_assurance_records` belonging to the exact same `user_id` (`user_age_state_verified_record_chk` + `user_age_state_verified_assurance_fk`)
- Direct DB writes cannot set any permissive flag for minors, underage accounts, unresolved accounts, unverified adults, or `manual_age_lock = true` (`user_age_state_restrictions_policy_chk`)
- `age_assurance_records.status` constrained to `pending | verified | failed | manual_review | revoked` with `confidence` `0..100` and bounded `evidence_meta` (`<= 16 KB`).

### Authoritative Deterministic Calculation, Effective Permissions & Birthday Transitions

- Age calculation (`calculateAgeYears` / `evaluateAgeState`) ALWAYS accepts an explicit UTC evaluation date (`asOfDate`) — **never** relies on a time-dependent SQL CHECK constraint or stale cached `age_band`.
- **Effective permissions (`computeEffectiveAgePermissions`):** Never blindly trusts stored restriction flags or cached bands; recomputes age + assurance eligibility on `asOfDate` and intersects policy bounds with validated stored booleans so stored state can only further restrict, never escalate. `allowUnsolicitedAdultMessages` remains `false` by default even for verified adults until `MSG-ADULT-MINOR` is approved.
- **Leap-year birthdays (Feb 29):** In non-leap years, the conservative child-safety anniversary occurs on **March 1** (a user born `2008-02-29` remains 17 on `2026-02-28` and turns 18 on `2026-03-01`; in leap year `2024`, turns 16 on `2024-02-29`).
- **Reconciliation (`reconcileAgeState`):** Detects drift across `ageEligibility`, `ageBand`, `ageAssuranceStatus`, `verifiedAssuranceRecordId`, `manualAgeLock`, stored `ageRestrictions`, and `reconciledAt` so stale projections reconcile cleanly without unlocking adult capabilities for unverified accounts.

### Controlled DOB Modification (`validateDobCorrectionInput` vs `prepareControlledDobCorrection`)

- Users cannot freely change DOB after creation/verification to bypass minor protections.
- Input validation (`validateDobCorrectionInput`) is strictly separated from RBAC actor authorization: `prepareControlledDobCorrection` requires a `DobCorrectionAuthorizationProof` produced by future Phase 1C/1D authentication + RBAC authorization (`permission: "age.dob.correct"`), never fabricates missing confidence scores, and defaults unverified corrections to `manual_review` + `manualAgeLock = true`.
- Suspected misrepresentation → risk queue + protective defaults until resolved.

### Fail-Closed Defaults & Unverified Claims

- Missing assurance, `self_declared`, `pending_vendor`, `failed`, `manual_review`, `manualAgeLock`, underage, and minor (`16–17`) accounts ALL receive `DEFAULT_FAIL_CLOSED_AGE_RESTRICTIONS` (`allowAdultCapabilities: false`, `allowPublicShowcase: false`, `allowSearchIndexing: false`, `allowUnsolicitedAdultMessages: false`, `allowPublicSocialHandles: false`).
- Merely claiming a DOB aged 18+ (`self_declared` adult) does **not** grant `allowAdultCapabilities: true`.
- Under-16 detection always classifies as `rejected_underage` / `underage`.

## Proposed Protective Defaults (NOT final product law)

Recorded as **Proposed** in Decision Register (`SHOWCASE-ELIG`, `MSG-ADULT-MINOR`, etc.):

| Capability | Users 16–17 |
|---|---|
| Public landing page promotion | Disabled |
| Search-engine profile indexing | Disabled |
| Exact age or birth date display | Disabled |
| Unsolicited adult messages | Blocked |
| Public external social handles | Restricted |
| Age-targeted user search | Disabled |
| Child-safety reports | Priority handling |

Identity schema and permission checks in **Phase 1** support these flags while final adult-minor interaction policy remains unapproved.

## Adult ↔ Minor Communication

**Unresolved** (`MSG-ADULT-MINOR`) — Phase 8 launch blocker.  
Engineering stance until approved: no unrestricted unsolicited adult→minor messaging.

## Serious Incidents

Protect user → quarantine → critical incident → authorized T&S → lawful evidence → authority reporting when required.  
No auto-send of unverified AI accusations.  
CSAM → specialist path only.

## Testing (Verified in Phase 1B Revision 1)

- Under-16 rejection, exact 16th birthday, ages 16–17, exact 18th birthday (`age.test.ts`)
- Feb 29 leap-year handling in leap and non-leap years
- Future DOB and impossible calendar date rejection
- Contradictory age-state DB rejection (`23514 user_age_state_consistency_chk`)
- Empty `{}` restrictions DB rejection (`23514 user_age_state_restrictions_obj_chk`)
- Invalid confidence rejection (`<0`, `>100`, verified low confidence)
- Stale cached `minor_16_17` reconciliation on 18th birthday
- Missing/failed/manual_review/locked assurance & unverified adult fail-closed restrictions
- Controlled DOB correction validation

## Public Registration Gate

**Public registration remains disabled** until age-assurance policy (`AGE-ASSURANCE-PROVIDER`), relevant legal requirements, and protective defaults are approved (`PUBLIC-REGISTRATION` in Decision Register).

- No age-assurance vendor is selected and no identity documents are collected in Phase 1B.
- Local and restricted development may use **synthetic** test accounts.
- Do not introduce public messaging or other public social features during Phase 1.

## Blogs Subsystem Protections for Minors (16–17) (Phase 6 — planned)

Per `BLOGS_SPECIFICATION.md` §§3, 10, 12, and 15:
- All blog discovery surfaces (`Top Entries`, `Recent Entries`, `For You`, `Rising Blogs`, `Subscriptions`, `Friends' Blogs`, `Saved Blogs`) must enforce minor age restrictions and visibility rules consistently across search, caches, previews, recommendations, notifications, and direct URLs.
- Public, friends-only, and private blog visibility options remain subject to minor protective defaults (no search-engine indexing, no promotional showcase eligibility without approved policy, and restricted external links/handles).
- Child-safety reports on blog entries, comments, images, or interactions receive priority handling; universal safety moderation overrides any blog quality score.
