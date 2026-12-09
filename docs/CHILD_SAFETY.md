# Child Safety Architecture

## Scope

Platform is **16+**. Users aged **16–17 are minors**. No under-16 product. No NSFW/adult sections.  
Child safety is a launch blocker for public social features.

## Age data model (P0-05)

Separate fields — never collapse into one mutable flag:

| Field | Meaning |
|---|---|
| `date_of_birth` | Self-declared DOB (restricted write) |
| `age_eligibility` | Server-calculated eligibility (`eligible_16_plus` / `rejected_underage`) |
| `age_band` | Current band: `minor_16_17` \| `adult` — **derived**, refreshed by job + on auth |
| `age_assurance_status` | `self_declared` \| `pending_vendor` \| `verified` \| `failed` \| `manual_review` |
| `age_assurance_confidence` | Optional numeric/qualitative |
| `age_restrictions` JSON/flags | Effective capability gates |

### Authoritative calculation

- Age band is computed from DOB + **server date** (not client).
- Nightly (and on login) reconciliation updates `age_band` when a minor turns 18.
- Stale band must not indefinitely keep an 18+ user as minor, nor allow DOB tampering to escape minors controls without review.

### DOB modification

- Users cannot freely change DOB after verification without triggering review.
- Staff DOB corrections require permission + audit + possible re-assurance.
- Suspected misrepresentation → risk queue + protective defaults until resolved.

### Unverified claims

- Until assurance policy says otherwise, `self_declared` minors still receive **minor protective defaults**.
- Underage detection at register rejects account creation.

## Proposed protective defaults (NOT final product law)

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

Identity schema and permission checks in **Phase 1** must support these flags even if messaging policy remains unresolved.

## Adult ↔ minor communication

**Unresolved** (`MSG-ADULT-MINOR`) — Phase 8 launch blocker.  
Engineering stance until approved: no unrestricted unsolicited adult→minor messaging.

## Serious incidents

Protect user → quarantine → critical incident → authorized T&S → lawful evidence → authority reporting when required.  
No auto-send of unverified AI accusations.  
CSAM → specialist path only.

## Testing

- Under-16 rejection  
- Minor defaults on create  
- Age-band transition 17→18  
- DOB change cannot silently bypass  
- Adult→minor DM gate when policy enabled  


## Public registration gate

**Public registration remains disabled** until age-assurance policy, relevant legal requirements, and protective defaults are approved (`PUBLIC-REGISTRATION` in Decision Register).

- Self-declared adult age does **not** automatically bypass all child-safety protections without appropriate assurance status.
- Local and restricted development may use **synthetic** test accounts.
- Do not introduce public messaging or other public social features during Phase 1.

## Blogs subsystem protections for minors (16–17) (Phase 6 — planned)

Per `BLOGS_SPECIFICATION.md` §§3, 10, 12, and 15:
- All blog discovery surfaces (`Top Entries`, `Recent Entries`, `For You`, `Rising Blogs`, `Subscriptions`, `Friends' Blogs`, `Saved Blogs`) must enforce minor age restrictions and visibility rules consistently across search, caches, previews, recommendations, notifications, and direct URLs.
- Public, friends-only, and private blog visibility options remain subject to minor protective defaults (no search-engine indexing, no promotional showcase eligibility without approved policy, and restricted external links/handles).
- Child-safety reports on blog entries, comments, images, or interactions receive priority handling; universal safety moderation overrides any blog quality score.
