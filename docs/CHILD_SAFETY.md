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
| `age_assurance_confidence` | `NULL` or integer `0..100` (DB CHECK enforced; `verified` rejects low confidence `< 80`) |
| `age_restrictions` | Explicit fail-closed JSON object (all 5 protective flags required by DB CHECK — empty `{}` is rejected and **never** treated as unrestricted) |
| `manual_age_lock` | Boolean override forcing fail-closed protective restrictions regardless of DOB or assurance |

### Cross-Field Consistency Invariants (DB-Enforced)

- `age_eligibility = 'rejected_underage'` **requires** `age_band = 'underage'`
- `age_eligibility = 'unresolved'` **requires** `age_band = 'unknown'` (used on `failed` or `manual_review` assurance)
- `age_eligibility = 'eligible_16_plus'` **requires** `age_band IN ('minor_16_17', 'adult')`
- `age_assurance_records.status` constrained to `pending | verified | failed | manual_review | revoked` with `confidence` `0..100` and bounded `evidence_meta` (`<= 16 KB`).

### Authoritative Deterministic Calculation & Birthday Transitions

- Age calculation (`calculateAgeYears` / `evaluateAgeState`) ALWAYS accepts an explicit UTC evaluation date (`asOfDate`) — **never** relies on a time-dependent SQL CHECK constraint or stale cached `age_band`.
- **Leap-year birthdays (Feb 29):** In non-leap years, the conservative child-safety anniversary occurs on **March 1** (a user born `2008-02-29` remains 17 on `2026-02-28` and turns 18 on `2026-03-01`; in leap year `2024`, turns 16 on `2024-02-29`).
- **Reconciliation (`reconcileAgeState`):** Scheduled jobs and login flows recompute `age_band` against current UTC date so stale `minor_16_17` bands transition cleanly on the 18th birthday — **without** automatically unlocking unrestricted adult capabilities for unverified self-declared accounts.

### Controlled DOB Modification (`prepareControlledDobCorrection`)

- Users cannot freely change DOB after creation/verification to bypass minor protections.
- Staff DOB corrections require an authorized `actorUserId`, an explicit audit `reason` (`>= 8` chars), valid calendar DOB, and automatically transition the account to `manual_review` + `manualAgeLock = true` unless backed by verified assurance.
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
