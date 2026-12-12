# Storage Provider Evaluation

**Project:** Project Space · **Branch:** `phase-13-final-platform-assurance` · **Prepared:** 2026-12
**Status:** **Evaluation / recommendation (Proposed).** `STORAGE` (Cloudflare R2) is **Proposed**, not Accepted. No bucket exists, no account was created, no pricing was verified from live pages for this document.
**Related:** PRR #7, #29, #31, #34 · `docs/ASSET_ARCHITECTURE_AND_LICENSING.md` · `docs/MEDIA_PRODUCTION_READINESS.md` · `docs/MODERATION_THREAT_MODEL.md`

> ## Honesty notes
>
> - **Pricing and limits are `Unknown` unless stated as a repository fact.** Descriptions of vendor features below are from general knowledge and are **`Unverified`** against live vendor documentation as of 2026-12. Verify before any decision.
> - **Recommendation:** **Cloudflare R2** behind the existing S3 abstraction — **Proposed only**. Nothing is purchased or provisioned.
> - Storage choice does **not** close PRR #7 until buckets exist, access controls are verified, and moderation/AV gates are live.

---

## 1. Requirements derived from the codebase

| # | Requirement | Source |
|---|---|---|
| S1 | **S3-compatible API**, used through the existing S3 client config (`S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET_QUARANTINE`, `S3_BUCKET_APPROVED`, `S3_FORCE_PATH_STYLE`) | `packages/config/src/server.ts` |
| S2 | **Two separate buckets** per environment: private **quarantine** and **approved**; uploads land in quarantine; promotion only after moderation | `packages/moderation/src/media.ts` (`S3StorageConfig`), `apps/api/src/moderation/media-quarantine.service.ts` |
| S3 | Server-side sanitisation (magic-byte detect, re-encode, EXIF strip) *before* promotion; derivatives revocable | `packages/moderation/src/media.ts` |
| S4 | **Signed URLs** or API-streamed access for private objects; **live revocation checks** for assets (e.g. `/v1/studio/assets/:slug/file`) | `apps/api/src/studio/studio-assets.service.ts` |
| S5 | **Evidence** objects (moderation/legal) separated, access-logged, legal-hold aware | `evidence_access_history`, `retention-purge.ts` |
| S6 | **Retention purge** deletes objects with legal-hold preservation (`RetentionMediaStorageDeleter`) | `apps/worker/src/retention-purge.ts` |
| S7 | Config rejects loopback/non-HTTPS storage in staging/production; S3Mock is local only | `packages/config/src/server.ts` |
| S8 | Public asset/theme CDN delivery (1,285 original assets; WOFF2 webfonts pending licences) | `ASSET_ARCHITECTURE_AND_LICENSING.md` |
| S9 | Backups of DB logical dumps in a **separate account/bucket** with object-lock/versioning if available | `BACKUP-RETENTION` (Proposed) |
| S10 | Images-first launch; audio/video storage + transcoding **not** in launch scope (Proposed, needs owner ACK) | `MEDIA-AUDIO-VIDEO-PIPELINE` Unset |
| S11 | Lifetime Pro quota sustainability (storage per user over time) | `PROPOSED_PRO_COMMERCIAL_QUOTAS` in `packages/shared/src/payments.ts` (Provisional) |

## 2. Options compared

| Criterion | **Cloudflare R2** (Proposed) | **Supabase Storage** | **AWS S3 (+CloudFront)** | Other S3-compatible (e.g. Backblaze B2, Tigris) |
|---|---|---|---|---|
| S3-compatible API | Yes (per vendor; **Unverified** feature gaps vs S3) | Provides S3-compatible endpoint (**Unverified** feature coverage) | Native | Yes (varies) |
| Fits existing `S3_*` config without code change | **Likely yes** (endpoint + region `auto`; verify path-style/`forcePathStyle` behaviour) | Possible; but couples storage to Supabase project/keys | Yes | Likely |
| Couples to the DB vendor | **No** | **Yes** (single-vendor blast radius; Supabase is only planned as Postgres) | No | No |
| Egress charges | Marketed as **no egress fees**; **Unverified here** | **Unknown** | Charged (**Unknown** rates here) | Varies |
| Storage / operation pricing | **Unknown** (not verified) | **Unknown** | **Unknown** | **Unknown** |
| CDN integration | Native with Cloudflare (Accepted `CDN-WAF`), custom domain public buckets | Supabase CDN | CloudFront (extra service) | Varies |
| Private objects + signed URLs | Supported via S3 presigned URLs (**verify R2 constraints, e.g. custom-domain limits**) | Signed URLs supported (**Unverified**) | Native | Varies |
| Per-bucket scoped tokens | Supported at token/bucket scope (**verify granularity**) | Project-level keys; RLS-style policies (**Unverified**; project does not use Supabase RLS for authz) | IAM (fine-grained, complex) | Varies |
| Object lock / versioning (WORM-like) | **Unverified** support level | **Unverified** | Mature (S3 Object Lock) | Varies |
| Lifecycle rules (quarantine expiry) | Supported (**verify rule types**) | **Unverified** | Mature | Varies |
| Data location / residency controls | Jurisdiction options exist (**Unverified**) | Region tied to project | Many regions | Varies |
| Operational complexity | Low–Medium | Low (if already on Supabase) | Medium–High | Low–Medium |
| Lock-in risk | Low (S3 API; egress cheap) | Medium | Medium | Low |
| Compliance docs/DPA | **Unverified** | **Unverified** | Mature | **Unverified** |

## 3. Recommendation (Proposed, not Accepted)

**Cloudflare R2**, accessed through the existing S3 abstraction, with:

1. **Environment separation:** distinct buckets (and distinct API tokens) for staging and production.
2. **Per-environment bucket set (minimum five):**

| Bucket (logical) | Visibility | Contents | Access |
|---|---|---|---|
| `quarantine` | **Private**, no public domain | Raw uploads pending moderation | API write token; worker read; **no CDN** |
| `approved` | Private origin, public only via signed URL or API streaming for user content | Sanitised originals/derivatives | API/worker; CDN-fronted for **public** derivatives only |
| `assets-public` | Public via CDN | Official first-party assets, themes, achievement art (no user data) | Write by deploy/seed job only |
| `evidence` | **Private**, strict token, access-logged | Moderation/legal evidence | Dedicated token; staff-access through audited API only; legal-hold aware |
| `backups` | **Private, separate account/credentials** | Encrypted DB logical dumps | Backup job write-only; restore job read; object-lock/versioning if supported |

3. **Signed URL policy:** short TTL; bound to the requesting user/purpose by the API; revocation honoured because private content is mediated by the API (or URL TTL is short enough that revocation lag is acceptable — owner decision). Public derivatives must be removable (purge CDN cache on revocation; `apps/api/src/themes/cdn-purge.adapter.ts` exists as the adapter point).
4. **No public listing**; random, non-guessable keys; no user-controlled path segments.
5. **CORS** on buckets limited to required origins only (never `*` for credentialed access).
6. **Server-side sanitisation remains mandatory** regardless of provider. R2 does not scan content.
7. **Malware/AV is fail-closed:** no object leaves `quarantine` without a configured scanner decision. With no scanner configured in staging/production, publication of user media is refused (`MOD-OCR-IMAGE-MALWARE` Unset).
8. **Lifecycle:** quarantine objects expire per `MEDIA-RETENTION-WINDOWS` (**Unset**); no automatic deletion rules until the owner sets windows; legal-hold items excluded from deletion.

**Why not Supabase Storage:** it would couple media to the same vendor/project as the database (larger blast radius, shared key hygiene), while the architecture deliberately uses Supabase **only as Postgres**. **Why not AWS S3:** strongest controls (Object Lock, IAM) but higher operational complexity and egress cost exposure for a small team; remains the fallback if R2's object-lock/compliance posture proves insufficient for the **backups/evidence** buckets (a split arrangement is allowed: R2 for media, S3 for evidence/backups).

## 4. Unknowns to resolve before decision (owner/engineering)

| # | Question | How to resolve |
|---|---|---|
| U1 | Current R2 pricing (storage, Class A/B operations, free tier) and egress terms | Read live pricing page; screenshot and date it in `INFRASTRUCTURE_BUDGET.md` |
| U2 | Does R2 support the exact S3 operations the code uses (multipart, presign, copy, delete, conditional put, ACL absence) | Run adapter contract tests against a **staging** bucket |
| U3 | Presigned URL behaviour with custom domains (Cloudflare restricts presigned URLs to the S3 API domain at time of writing — **Unverified**) | Test; may force API-mediated streaming for private content |
| U4 | Object lock / retention (WORM) availability for `evidence` and `backups` | Verify; else use S3 for those buckets |
| U5 | Jurisdiction/residency options matching EU users | Verify; legal review |
| U6 | Token scoping (per-bucket, read vs write vs list) | Verify; define one token per role |
| U7 | DPA/sub-processor and abuse-handling terms (CSAM reporting obligations when hosting UGC) | Counsel; ties to `LEGAL-REPORT` (Unset) |
| U8 | Rate limits / throttling | Verify |

## 5. Media pipeline implications

| Capability | Status | Notes |
|---|---|---|
| Images (JPEG/PNG/WebP) upload → quarantine → sanitise → moderation → promote | **Complete locally** (S3Mock) | Provider-independent |
| Animated GIF/WebP | Provisional (`MEDIA-ANIMATED-POLICY` Proposed) | Larger storage/egress |
| Audio/video | Local FFmpeg probing only; production pipeline fail-closed | **Images-first launch** is Proposed; product surfaces stay; production publication refused until `MEDIA-AUDIO-VIDEO-PIPELINE` + `MEDIA-AUDIO-VIDEO-MODERATION` are decided |
| Transcoding/streaming | Not provisioned | Would add compute + storage + CDN cost (**Unknown**) |
| Backup of media | Not defined | R2 object versioning/replication **Unverified**; decide whether media is backed up or reproducible |

## 6. Quota and sustainability (Lifetime Pro) — model only

The Pro price ($5 provisional one-time) is **not** changed here. Storage cost grows with retained user media over the user's lifetime while revenue is one-time, so quotas must be conservative.

Formula for owner review (all inputs **Unknown** until verified):

```
monthly_storage_cost ≈ (Σ user_bytes_stored × price_per_GB_month) + (operations × op_price) + (egress × egress_price)
lifetime_cost_per_pro_user ≈ quota_GB × price_per_GB_month × expected_months_active  (+ egress if not free)
break_even_check: lifetime_cost_per_pro_user  <  net_proceeds_per_pro_user (after processor fees)
```

Illustrative arithmetic using **placeholder** inputs (not real prices) is deliberately **not** shown to avoid anchoring on unverified numbers. Provisional quota bundles are in `packages/shared/src/payments.ts` (`STANDARD_COMMERCIAL_QUOTAS`, `PROPOSED_PRO_COMMERCIAL_QUOTAS`); portfolio limits (12 collections/user, 60 items/collection, 8 attachments/item) are local provisional caps. See `INFRASTRUCTURE_BUDGET.md` §6 for sensitivity.

## 7. Verification plan (staging, owner-approved)

1. Create staging buckets/tokens; run adapter contract tests (put/get/head/delete/copy/presign) and the moderation promotion flow end-to-end with **synthetic** images.
2. Confirm quarantine bucket has no public access and no CDN route; confirm approved/public separation.
3. Confirm signed URL TTL and revocation behaviour; confirm CDN purge adapter path.
4. Confirm retention-purge deleter honours legal-hold with real object listing.
5. Record results; only then consider production buckets.

## 8. Decision-register mapping

| Register ID | Current | Phase 13 note |
|---|---|---|
| `STORAGE` | Proposed (R2) | Remains **Proposed**; this document is supporting evaluation |
| `STORAGE-ABSTRACTION` | Accepted (per repo usage) | Unchanged |
| `MEDIA-RETENTION-WINDOWS` | Unset | Required before lifecycle rules |
| `MOD-OCR-IMAGE-MALWARE` | Unset | AV fail-closed until chosen |
| `MEDIA-AUDIO-VIDEO-PIPELINE` | Unset | Images-first Proposed, needs owner ACK |

## 9. Classification

| Item | Classification |
|---|---|
| S3-abstraction, quarantine/approved split, sanitisation | **Complete locally** |
| R2 compatibility | **Externally unverified** |
| Hosted buckets / signed-URL behaviour | **Not done — Blocked on owner** |
| Production AV publication | **Blocked (fail-closed)** |
