# Admin Permissions Model

**Status:** Expanded after Phase 0 audit (P0-04). Final role bundles still refinable (`STAFF-MATRIX`).

## Principles

1. **Deny by default** — missing permission ⇒ deny.
2. Roles are **permission bundles**, never hardcoded `if (role === 'Owner')` bypasses in feature code (Owner still receives a full bundle explicitly).
3. Higher organisational authority does **not** imply unrestricted private evidence browsing.
4. Investigations are **case-based** with documented purpose — including for Owner/SuperAdmin.
5. **Step-up authentication** (recent MFA) for consequential actions.
6. Support **dual approval** hooks for exceptionally sensitive actions without blocking solo-owner ops (auto-approve when only one Owner exists; require second approver when configured).
7. Tamper-evident **audit logging** for sensitive privileged operations.
8. Immediate effect on **role/permission revocation** (sessions may require re-auth for admin).

## Roles (bundles)

Owner · SuperAdmin · Admin · TrustSafetyLead · Moderator · SupportAgent · BusinessAnalyst · ContentManager · OfficialCreator · User  

Pro Supporter is an **entitlement**, not a staff role.

## Granular permission keys

| Key | Description |
|---|---|
| `users.lookup.basic` | Username/id/status/level |
| `users.lookup.pii` | Email and sensitive profile fields |
| `users.security.ip_history` | Raw IP history |
| `users.security.device_history` | Device/session security signals |
| `users.edit.limited` | Non-privileged profile corrections |
| `users.sessions.revoke` | Revoke user sessions |
| `users.password.require_reset` | Force reset |
| `punishments.create.warning` | Warn |
| `punishments.create.mute` | Mute |
| `punishments.create.suspend` | Suspend |
| `punishments.create.terminate` | Terminate |
| `punishments.create.emergency` | Emergency restriction |
| `punishments.reverse` | Reverse/lift |
| `punishments.restore_account` | Restore terminated |
| `reports.queue` | Handle reports |
| `investigations.conversation` | Case-granted conversation access |
| `evidence.view` | View evidence in case |
| `evidence.export` | Export evidence (step-up + audit) |
| `incidents.manage` | Critical incidents |
| `filters.dry_run` | Test filters |
| `filters.activate` | Activate/rollback filter versions |
| `layouts.review` | Approve/reject layouts |
| `content.remove` | Quarantine/remove content |
| `staff.invite` | Invite staff |
| `staff.roles.assign` | Assign roles |
| `staff.permissions.delegate` | Delegate permissions ≤ own set |
| `billing.read` | Billing analytics |
| `billing.manage` | Billing operations |
| `analytics.aggregated` | Aggregated business metrics |
| `platform.config` | Platform settings |
| `seo.manage` | SEO department |
| `assets.manage` | Creative asset library admin |
| `blogs.overview.read` | Blogs department overview and aggregated blog analytics |
| `blogs.review` | Review pending/reported blogs and spam queue (public/reported scope) |
| `blogs.quality.inspect` | Inspect quality and ranking decisions without unrestricted private-entry access |
| `blogs.categories.manage` | Manage centrally configured blog categories and Official Announcements |
| `blogs.ranking.config` | Edit versioned organic ranking weights and parameters (audited) |
| `blogs.ai_quality.config` | Edit Blog Quality Engine weights and thresholds (audited) |
| `blogs.fraud.investigate` | Investigate engagement fraud and reverse manipulated Kudos/XP |
| `blogs.featured.manage` | Manage editorially featured blog entries (distinct from organic rank) |
| `audit.read` | Read audit logs |

### Proposed role bundles (summary)

| Role | Bundle highlights |
|---|---|
| Owner | Full explicit grant of all keys + dual-approval bypass when sole owner |
| SuperAdmin | All except optional owner-only destructive org controls as configured |
| TrustSafetyLead | reports, punishments (incl terminate), investigations, evidence view/export, filters activate, incidents |
| Moderator | reports, content.remove, warn/mute; suspend only with lead policy; no IP export; no evidence export |
| SupportAgent | users.lookup.basic (+ limited pii), appeals intake, sessions.revoke |
| BusinessAnalyst | analytics.aggregated only |
| ContentManager | layouts.review, assets, seo, landing copy — no investigations |
| OfficialCreator | No moderation/PII permissions |

## Hard prohibitions

- Self-promotion to a higher role
- Granting permissions the actor does not hold
- Assigning Owner role without emergency/owner procedure
- Removing/demoting the **last remaining Owner**
- Unrestricted conversation browsing without `investigation_access_grants` row
- Using revoked permissions (enforced every request)

## Case-based investigations

1. Open/link a moderation case or incident  
2. Record purpose  
3. Create time-boxed `investigation_access_grants`  
4. Access only granted conversations/evidence  
5. Every view/export writes `evidence_access_history`  
6. Grant expiry or revoke ends access even for Owner  

## Step-up & dual approval

| Action | Step-up MFA | Dual approval when ≥2 owners/leads configured |
|---|---|---|
| Terminate | Yes | Recommended |
| Evidence export | Yes | Recommended |
| Filter activate (punitive) | Yes | Optional |
| Role assign (Admin+) | Yes | Recommended |
| Platform config destructive | Yes | Recommended |
| Asset revocation (`assets.revoke`, Phase 5) | Yes | Optional |
| Community layout revocation (`layouts.revoke`, Phase 5) | Yes | Optional |
| Blog Quality AI config publish (`blogs.ai_quality.config`, Phase 6) | Yes | Recommended |
| Blog Ranking config publish (`blogs.ranking.config`, Phase 6) | Yes | Recommended |
| Blog engagement fraud resolution (`blogs.fraud.investigate`, Phase 6) | Yes | Optional |

### Phase 5 Creative Governance Permissions
- `assets.manage` — inspect/update curated asset catalog status, category, and curation metadata (`/admin/assets`)
- `assets.revoke` — Step-Up MFA atomic asset revocation with immediate binary cutoff, bundle invalidation, and Standard Profile fallback propagation
- `layouts.review` — review `pending_human_review` community layout submissions in isolated sandbox preview (`admin_layout_preview`), approve, reject, or quarantine (`/admin/layouts`)
- `layouts.feature` — toggle featured/editor's choice placement on published community layouts
- `layouts.revoke` — Step-Up MFA atomic revocation of compromised layouts with blast-radius fallback propagation
- `layouts.official.publish` — publish/manage Official Launch Layouts under platform curation

### Phase 6 Social Content, Blogs & Bulletins Permissions
- `content.overview.read` — inspect live DB counts and recent posts/comments/hashtags (`/admin/content`)
- `content.moderate` — remove, quarantine, or restore posts and comments with mandatory audit reason and immediate `RemovalPropagationService` execution
- `hashtags.manage` — set hashtag status (`active`, `restricted`, `blocked`) with mandatory audit reason
- `bulletins.moderate` — inspect and remove, quarantine, expire, or restore bulletins (`/admin/bulletins`)
- `blogs.overview.read`, `blogs.review`, `blogs.quality.inspect`, `blogs.categories.manage`, `blogs.ranking.config` (Step-Up MFA), `blogs.ai_quality.config` (Step-Up MFA), `blogs.fraud.investigate` (Step-Up MFA), `blogs.featured.manage`, `blogs.official.publish` — full 13-view `/admin/blogs` governance department (`packages/db/src/rbac-catalogue.ts`).

### Phase 8 Messaging & Communities Permissions
- **Messaging Administration (`/admin/messaging`, 12 views):**
  - `messaging.overview.read` — read live SQL messaging/IM/group metrics, abuse signals, and user messaging lookup
  - `messaging.moderate` — moderate reported messages/conversations, lock/quarantine/remove/restore threads with mandatory audit reason
  - `messaging.config.manage` — publish versioned `app.messaging_config` policy updates (Step-Up MFA)
  - `messaging.legal_hold.manage` — place or lift preservation legal holds on messages or conversations (Step-Up MFA)
  - `investigations.conversation` — **strict separation of duties**: granted ONLY to `trust_safety_lead` (denied to `moderator` and `admin`), requires fresh Step-Up MFA + an active target-bound `investigation_access_grants` (`scope = 'private_messages'`) row + bounded anchor window, and writes an immutable `evidence_access_history` (`action = 'view'`) entry on every read.
- **Communities Administration (`/admin/communities`, 13 views):**
  - `communities.overview.read` — inspect live community metrics, directory, pending queue, revisions, reports, invitations, analytics, and member inspector
  - `communities.moderate` — activate, restrict, quarantine, or remove communities, review revisions, and override community member roles with mandatory audit reason
  - `communities.categories.manage` — create, edit, or toggle official community categories
  - `communities.config.manage` — publish versioned `app.community_config` creation eligibility & limit policies (Step-Up MFA)

### Phase 9 Progression & Trust Permissions (`/admin/progression`, 16 views)
- `progression.overview.read` — inspect live progression dashboard metrics, rules, curves, ranks, unlocks, and artwork catalogue
- `progression.ledger.read` — inspect user progression lookup, XP ledger history, pending 48h holds, and reconciliation status
- `progression.config.manage` — publish versioned XP rule sets, non-regressive level curves, rank metadata, feature unlock rules, and trigger reconciliation (Step-Up MFA)
- `progression.achievements.manage` — activate, disable, retire, or tune achievement catalogue entries (Step-Up MFA)
- `progression.achievements.grant` — grant or revoke individual user achievements with mandatory reason & anti-self-grant enforcement (Step-Up MFA)
- `progression.leaderboards.manage` — refresh snapshots or exclude users from public leaderboards (Step-Up MFA)
- `progression.fraud.review` — review and resolve progression anti-farming signals (shared IP is review-only, never auto-punished; Step-Up MFA for XP invalidation/freeze)
- `progression.adjustments.create` — create bounded `[-5000, +5000]` XP manual ledger adjustments with mandatory reason & anti-self-award enforcement (Step-Up MFA)
- `progression.audit.read` — inspect immutable `app.progression_admin_actions` audit log

Solo-owner mode: dual approval skipped with audit note `sole_owner_auto_approve`.

## Emergency administrator recovery

- Documented offline recovery using break-glass credentials stored separately
- Break-glass use: immediate alert + mandatory post-incident review
- Cannot silently create public `/admin/register`

## MFA

Mandatory for every staff role before admin route access.

## Audit

Append-only `audit_logs` with hash-chaining or WORM storage target for sensitive classes (`evidence.*`, `punishments.*`, `staff.*`, `filters.activate`, `blogs.ranking.config`, `blogs.ai_quality.config`, `blogs.fraud.*`).

## Blogs administration department (Phase 6 — implemented)

13 views (`BLOGS_SPECIFICATION.md` §13) implemented in `/admin/blogs` and `/v1/admin/blogs/*`: Overview, Review Queue, Spam/Low-Quality Queue, All Blogs, Quality Inspector, Quality AI Config (Step-Up MFA), Ranking Config (Step-Up MFA), Engagement Fraud Signals (Step-Up MFA), Featured Blogs, Categories (41), Reading Aggregates, Scheduled & Official Queue, and Audit Trail. All views enforce deny-by-default `blogs.*` permissions, audit all configuration edits, preserve restricted access to private blog entries (case-based investigation only), and clearly distinguish `[Editorial Pick]` featured entries from organic rankings.
