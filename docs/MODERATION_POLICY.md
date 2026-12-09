# Moderation Policy & Engine

## Principles

1. One universal moderation architecture for all surfaces.
2. Minimize exposure: quarantine immediately when credible harm is detected.
3. Ordinary profanity is allowed; context matters.
4. AI never executes privileged actions.
5. Transparent enforcement notices; no contradictory duplicates.
6. Paying subscribers get no moderation immunity.

## Scope (all UGC)

Messages, posts, comments, captions, hashtags, usernames, bios, avatars, banners, profile HTML/CSS, layouts, forums, signatures, blogs, bulletins, communities, assets, GIFs, image text, etc.

## Offence classes

### Allowed ordinary language
Normal swear words alone do not trigger punishment.

### Moderate
Bullying, targeted attacks, repeated hostility, non-critical harassment → progressive mutes per configurable matrix.

### Critical
NSFW/sexual content, hate/discrimination, sexual harassment, doxxing/threats to dox, extortion, credible violent threats, grooming, child exploitation, illegal drug distribution, criminal recruitment, malicious coordinated abuse, serious illegal activity.

Critical = urgency class, not one identical punishment for all.

## Contextual exemptions

Do not punish for: reporting abuse, seeking help, safety education, legitimate news discussion, authorized quoting in reports, innocent substrings, non-sexual medical discussion.

## Pipeline

```mermaid
flowchart LR
  ingest[Ingest] --> normalize[Normalize_Text]
  normalize --> links[Link_Policy]
  links --> filters[Filter_Rules]
  filters --> media[Media_OCR_Classifiers]
  media --> ai[Secondary_AI_Optional]
  ai --> enforce[Enforcement_Service]
  enforce --> state[Content_State]
  enforce --> punish[Punishments]
  enforce --> notify[Notifications]
  enforce --> audit[Audit]
```

## Content states

`draft` → `pending` → `approved` → `published` → (`quarantined` | `rejected` | `removed` | `restored`)

Unapproved media: no public URL.

## Link policy

**Allowed user-posted links:** validated official Instagram, validated official TikTok, explicitly approved platform pages.

**Discord:** handle in profile field only — no invite URLs.

**Blocked:** arbitrary external links, shorteners, Telegram, YouTube, personal sites, unapproved invites/file hosts, misleading domains, encoded redirects, QR/link smuggling in HTML/CSS/images.

Parse URLs properly; do not substring-match “instagram”.

## Filtering system (admin)

Rules stored in DB (not hardcoded dictionaries in source):

- id, category, language, pattern, match strategy, severity, confidence, enforcement recommendation, context, exceptions, enabled, version, audit

Imports: dedupe, conflict detection, dry-run, review, rollback.

Evasion resistance: Unicode normalisation, confusables, zero-widths, spacing, repetition, leetspeak — balanced against false positives.

## Image / multimodal

Classifiers + OCR + animated-frame sampling. Secondary AI returns structured recommendation only. Suspected CSAM → specialist path, not general-purpose AI.

## Quarantine propagation

Remove from feeds, search, profiles, conversations, notification previews, caches, direct media URLs where possible. Redact quotes. Realtime removal events. Evidence retained separately.

## Reports

Configurable categories; reporter identity protected; anti-mass-report controls; central queue with safe viewers.

## Human review

Required for uncertain cases and consequential permanent actions. Critical suspected content may quarantine before review completes.

## Reliability & failure handling (P0-07)

Mandatory moderation checks are **fail-closed**.

| Failure | Behaviour |
|---|---|
| Primary image/text provider down/timeout | Content stays `pending` or `quarantined`; **not** published |
| Secondary AI down when escalation criteria met | Hold for human review; do not auto-approve |
| Worker crash mid-job | At-least-once redelivery; idempotent decision keys |
| Duplicate job delivery | Idempotent upsert on `moderation_decisions.dedupe_key` |
| Redis unavailable | Degrade writes that require queue: reject or pending; alert; do not silently skip checks |
| Filter rule config error | Block activation; keep prior active version; dry-run required |
| Previously approved content later prohibited | Quarantine, revoke URLs, recompute affected profiles/layouts, notify innocents |

### Controls

- Retry with exponential backoff + max attempts  
- Dead-letter queues for exhausted jobs  
- Circuit breakers per provider  
- Explicit provider timeouts  
- Moderation queue depth/age monitoring + alerts  
- Decision + filter **rule version** stamped on each decision  
- Human review fallback queues  
- Emergency publication restrictions (platform config kill-switch)  
- Documented recovery runbooks after outages  

### Secondary AI

Invoked for **defined escalation criteria** (uncertain primary result, user reports on missed content, critical categories needing context).  
AI output is advisory structured JSON only. Deterministic Enforcement Service applies actions.  
**Never** send suspected CSAM to general-purpose AI — specialist handling + lawful reporting dependencies.

## Compromised approved assets

Immediate unpublish from discovery; revoke assets; identify versions/profiles; quarantine; restore safe versions; notify; preserve evidence; no automatic punishment of innocent appliers.

## Blogs subsystem integration (Phase 6 — planned)

- Every blog entry, title, cover/inline image, hashtag, comment, reply, published revision, and report passes through this universal moderation engine (`BLOGS_SPECIFICATION.md` §12).
- The **Blog Quality Engine** is strictly separate from universal safety moderation and **never overrides safety decisions**.
- Low quality alone must **not** trigger account punishment; confirmed spam and repeat abuse follow the central `PUNISHMENT_MATRIX.md` enforcement policy.
- Mandatory safety moderation remains **fail-closed**. A Blog Quality Engine or AI quality-provider outage never bypasses safety moderation; instead, a separate quality-outage fallback prevents unassessed entries from entering quality-ranked discovery.
- Published blog revisions must re-enter applicable moderation before public display; drafts remain private and unexposed.
- Prohibited blog content must be purged from all public surfaces (discovery feeds, search, caches, recommendations, previews, direct URLs) with lawful, restricted evidence retention.
