import { eq } from "drizzle-orm";
import type { Database, Tx } from "./client.js";
import { permissions, rolePermissions, roles } from "./schema/rbac.js";

/**
 * Canonical Phase 1D Role Keys (`docs/ADMIN_PERMISSIONS.md` & Master Spec §35).
 * Pro Supporter is an entitlement, NOT a staff role.
 * Official Creator is a promotional badge role, NOT a staff role (zero moderation/PII permissions).
 */
export const ROLE_KEYS = {
  owner: "owner",
  superAdmin: "super_admin",
  admin: "admin",
  trustSafetyLead: "trust_safety_lead",
  moderator: "moderator",
  supportAgent: "support_agent",
  businessAnalyst: "business_analyst",
  contentManager: "content_manager",
  officialCreator: "official_creator",
  user: "user",
} as const;

export type RoleKey = (typeof ROLE_KEYS)[keyof typeof ROLE_KEYS];

/**
 * Staff roles requiring mandatory MFA, staff-tier sessions, and explicit RBAC enforcement.
 * Excludes `user` and `official_creator` (separation of ordinary/creator accounts and staff privileges).
 */
export const STAFF_ROLE_KEYS: readonly RoleKey[] = [
  ROLE_KEYS.owner,
  ROLE_KEYS.superAdmin,
  ROLE_KEYS.admin,
  ROLE_KEYS.trustSafetyLead,
  ROLE_KEYS.moderator,
  ROLE_KEYS.supportAgent,
  ROLE_KEYS.businessAnalyst,
  ROLE_KEYS.contentManager,
] as const;

export const STAFF_ROLE_KEY_SET: ReadonlySet<string> = new Set<string>(STAFF_ROLE_KEYS);

export function isStaffRoleKey(key: string): boolean {
  return STAFF_ROLE_KEY_SET.has(key);
}

/**
 * Role authority ranks used strictly for anti-escalation and self-promotion guards
 * (never for permission bypasses — all feature checks use explicit permission keys).
 */
export const ROLE_HIERARCHY_RANK: Record<RoleKey, number> = {
  owner: 100,
  super_admin: 90,
  admin: 80,
  trust_safety_lead: 70,
  moderator: 50,
  support_agent: 40,
  business_analyst: 30,
  content_manager: 30,
  official_creator: 10,
  user: 0,
};

export interface PermissionDefinition {
  key: string;
  description: string;
  /** True when the permission requires a recent MFA step-up window in addition to staff MFA session. */
  requiresStepUp?: boolean;
  /** When set, additionally requires an active case-based `investigation_access_grants` row. */
  requiresInvestigationScope?: InvestigationResourceScope;
}

export type InvestigationResourceScope =
  "moderation_evidence" | "private_messages" | "age_assurance_evidence" | "security_records";

/**
 * Explicit granular permission keys from `docs/ADMIN_PERMISSIONS.md`.
 * No wildcards (`*`) exist anywhere in the permission model.
 */
export const PERMISSION_DEFINITIONS: readonly PermissionDefinition[] = [
  { key: "users.lookup.basic", description: "Lookup username, account id, status, and level" },
  {
    key: "users.lookup.pii",
    description: "Inspect email and sensitive profile fields (audited)",
    requiresStepUp: true,
  },
  {
    key: "users.security.ip_history",
    description: "Inspect raw IP history under an active security investigation grant",
    requiresStepUp: true,
    requiresInvestigationScope: "security_records",
  },
  {
    key: "users.security.device_history",
    description: "Inspect device/session security metadata under an active security grant",
    requiresInvestigationScope: "security_records",
  },
  { key: "users.edit.limited", description: "Perform non-privileged profile corrections" },
  {
    key: "users.sessions.revoke",
    description: "Revoke active user sessions",
    requiresStepUp: true,
  },
  {
    key: "users.password.require_reset",
    description: "Require password reset for an account",
    requiresStepUp: true,
  },
  { key: "punishments.create.warning", description: "Issue a warning punishment" },
  { key: "punishments.create.mute", description: "Issue a mute punishment" },
  {
    key: "punishments.create.suspend",
    description: "Issue a suspension punishment",
    requiresStepUp: true,
  },
  {
    key: "punishments.create.terminate",
    description: "Terminate an account",
    requiresStepUp: true,
  },
  {
    key: "punishments.create.emergency",
    description: "Apply an emergency safety restriction",
    requiresStepUp: true,
  },
  {
    key: "punishments.reverse",
    description: "Reverse or lift a punishment",
    requiresStepUp: true,
  },
  {
    key: "punishments.restore_account",
    description: "Restore a terminated account",
    requiresStepUp: true,
  },
  { key: "reports.queue", description: "Review and process moderation reports" },
  {
    key: "investigations.conversation",
    description: "Access private messages strictly within an active case investigation grant",
    requiresStepUp: true,
    requiresInvestigationScope: "private_messages",
  },
  {
    key: "evidence.view",
    description: "Inspect age-assurance or safety evidence strictly within an active case grant",
    requiresStepUp: true,
    requiresInvestigationScope: "age_assurance_evidence",
  },
  {
    key: "evidence.export",
    description: "Export case evidence (requires active case grant + MFA step-up + audit)",
    requiresStepUp: true,
    requiresInvestigationScope: "age_assurance_evidence",
  },
  { key: "incidents.read", description: "View critical safety incident records and timelines" },
  { key: "incidents.create", description: "Create critical safety incident records" },
  { key: "incidents.assign", description: "Assign or reassign critical safety incident owners" },
  { key: "incidents.escalate", description: "Escalate critical safety incident severity/level" },
  { key: "incidents.resolve", description: "Resolve or reopen critical safety incidents" },
  {
    key: "incidents.legal_status",
    description: "Update legal reporting status and notes on critical incidents",
    requiresStepUp: true,
  },
  {
    key: "incidents.manage",
    description: "Manage critical safety incidents and case investigation grants",
    requiresStepUp: true,
  },
  { key: "filters.dry_run", description: "Test moderation filters in dry-run mode" },
  {
    key: "filters.activate",
    description: "Activate or rollback moderation filter versions",
    requiresStepUp: true,
  },
  {
    key: "filters.false_positive.review",
    description: "Review and resolve moderation filter false-positive samples",
  },
  {
    key: "creators.designate",
    description: "Designate or revoke official creator promotional status",
    requiresStepUp: true,
  },
  {
    key: "notifications.templates.manage",
    description: "Create, edit, and activate notification templates (activation requires step-up)",
    requiresStepUp: true,
  },
  {
    key: "notifications.channels.read",
    description: "Inspect notification channel enablement and non-secret config",
  },
  {
    key: "config.revisions.propose",
    description: "Propose platform configuration revisions for review",
  },
  {
    key: "config.revisions.approve",
    description: "Approve or reject proposed platform configuration revisions",
    requiresStepUp: true,
  },
  { key: "layouts.review", description: "Approve or reject submitted profile layouts" },
  { key: "content.remove", description: "Quarantine or remove reported public content" },
  {
    key: "staff.invite",
    description: "Create time-limited staff invitations",
    requiresStepUp: true,
  },
  {
    key: "launch.invites.manage",
    description: "Create, list, and revoke controlled-launch member invitations",
    requiresStepUp: true,
  },
  {
    key: "staff.roles.assign",
    description: "Assign or revoke staff roles within hierarchy and non-escalation limits",
    requiresStepUp: true,
  },
  {
    key: "staff.permissions.delegate",
    description: "Inspect and delegate permissions strictly <= actor permission set",
    requiresStepUp: true,
  },
  { key: "billing.read", description: "Read aggregated billing metrics" },
  {
    key: "billing.manage",
    description: "Perform billing administration operations",
    requiresStepUp: true,
  },
  { key: "analytics.aggregated", description: "Read aggregated non-PII business analytics" },
  {
    key: "platform.config",
    description: "Modify platform settings (step-up + audit required)",
    requiresStepUp: true,
  },
  { key: "seo.manage", description: "Manage SEO metadata and configuration" },
  { key: "assets.manage", description: "Manage creative asset library entries" },
  {
    key: "assets.revoke",
    description: "Security-revoke creative assets and trigger derived profile fallback",
    requiresStepUp: true,
  },
  { key: "layouts.feature", description: "Feature or unfeature community and official layouts" },
  {
    key: "layouts.revoke",
    description: "Security-revoke community/official layouts across derived profiles",
    requiresStepUp: true,
  },
  {
    key: "layouts.official.publish",
    description: "Create and publish Official Launch/Platform Layouts",
  },
  {
    key: "blogs.overview.read",
    description: "View Blogs department overview and aggregated blog analytics",
  },
  {
    key: "blogs.review",
    description: "Review pending or reported public blog entries and spam queue",
  },
  {
    key: "blogs.quality.inspect",
    description: "Inspect blog quality and ranking decisions without private-entry access",
  },
  {
    key: "blogs.categories.manage",
    description: "Manage centrally configured blog categories and Official Announcements",
  },
  {
    key: "blogs.ranking.config",
    description: "Edit versioned blog organic ranking parameters",
    requiresStepUp: true,
  },
  {
    key: "blogs.ai_quality.config",
    description: "Edit Blog Quality Engine weights and thresholds",
    requiresStepUp: true,
  },
  {
    key: "blogs.fraud.investigate",
    description: "Investigate blog engagement fraud and reverse manipulated Kudos/XP",
    requiresStepUp: true,
  },
  {
    key: "blogs.featured.manage",
    description: "Manage editorially featured blog entries (distinct from organic rank)",
  },
  {
    key: "blogs.official.publish",
    description: "Publish Official Announcements blog entries in staff-only category #41",
  },
  {
    key: "content.overview.read",
    description: "View Social Feed, Posts, Comments, and Hashtags administration overview",
  },
  {
    key: "content.moderate",
    description: "Moderate, quarantine, remove, or restore social posts and comments",
  },
  {
    key: "hashtags.manage",
    description: "Restrict, block, or restore platform hashtags",
  },
  {
    key: "bulletins.moderate",
    description: "Moderate, quarantine, remove, or restore community bulletins",
  },
  {
    key: "forums.overview.read",
    description: "View Forums administration department overview and queue metrics",
  },
  {
    key: "forums.categories.manage",
    description: "Create, edit, reorder, and archive forum category groups and forums",
    requiresStepUp: true,
  },
  {
    key: "forums.topics.moderate",
    description: "Moderate, archive, merge, split, quarantine, remove, or restore forum topics",
    requiresStepUp: true,
  },
  {
    key: "forums.replies.moderate",
    description: "Moderate, quarantine, remove, or restore forum replies",
    requiresStepUp: true,
  },
  {
    key: "forums.pin",
    description: "Pin or unpin topics within a forum board",
  },
  {
    key: "forums.lock",
    description: "Lock or unlock forum topics against new replies",
  },
  {
    key: "forums.move",
    description: "Move forum topics between eligible forums",
    requiresStepUp: true,
  },
  {
    key: "forums.official.publish",
    description: "Create official topics in staff-only forums such as Announcements",
  },
  {
    key: "forums.announce",
    description: "Publish or clear global forum announcements",
    requiresStepUp: true,
  },
  {
    key: "forums.signatures.moderate",
    description: "Inspect, approve, reject, or remove member forum signatures",
  },
  {
    key: "forums.reports.read",
    description: "Inspect confidential forum moderation reports linked to cases",
  },
  {
    key: "forums.analytics.read",
    description: "Read aggregated non-PII forum analytics and spam/abuse signal summaries",
  },
  {
    key: "forums.config.manage",
    description: "Manage forum platform policies and emoticon availability",
    requiresStepUp: true,
  },
  {
    key: "messaging.overview.read",
    description: "View Messaging administration department overview and non-content metrics",
  },
  {
    key: "messaging.reports.read",
    description:
      "Inspect reported messages, conversations, and group chats metadata without unrestricted plaintext access",
  },
  {
    key: "messaging.queue.review",
    description: "Review pending and quarantined messaging moderation items",
  },
  {
    key: "messaging.health.read",
    description: "Inspect real-time outbox delivery health and active socket metrics",
  },
  {
    key: "messaging.abuse.read",
    description: "Inspect aggregated messaging spam and invite abuse signals",
  },
  {
    key: "messaging.restrictions.manage",
    description: "Apply or lift messaging and real-time restrictions on accounts or conversations",
    requiresStepUp: true,
  },
  {
    key: "messaging.config.manage",
    description: "Update versioned messaging limits and operational policies",
    requiresStepUp: true,
  },
  {
    key: "messaging.retention.manage",
    description: "Manage messaging retention windows and legal holds",
    requiresStepUp: true,
  },
  {
    key: "messaging.audit.read",
    description: "Inspect messaging administration and case evidence access logs",
  },
  {
    key: "communities.overview.read",
    description: "View Communities administration department overview and queue counts",
  },
  {
    key: "communities.review",
    description: "Review pending communities, community revisions, and reported discussions",
  },
  {
    key: "communities.moderate",
    description: "Restrict, quarantine, remove, or restore communities and discussions",
    requiresStepUp: true,
  },
  {
    key: "communities.roles.inspect",
    description: "Inspect community membership rosters and intervene on rogue community roles",
  },
  {
    key: "communities.categories.manage",
    description: "Manage centrally configured community categories",
    requiresStepUp: true,
  },
  {
    key: "communities.abuse.read",
    description: "Inspect community invitation spam and creation abuse signals",
  },
  {
    key: "communities.config.manage",
    description: "Update versioned community creation eligibility and operational configuration",
    requiresStepUp: true,
  },
  {
    key: "communities.analytics.read",
    description: "Read aggregated non-PII community participation analytics",
  },
  {
    key: "communities.audit.read",
    description: "Inspect community moderation and administration audit logs",
  },
  {
    key: "communities.official.create",
    description: "Create official platform-curated communities",
  },
  {
    key: "progression.overview.read",
    description:
      "Read Phase 9 progression overview, analytics, and community eligibility inspector",
  },
  {
    key: "progression.ledger.read",
    description: "Inspect canonical append-only XP ledger entries and progression history",
  },
  {
    key: "progression.config.manage",
    description: "Publish versioned XP rules, level curves, ranks, and feature unlock policies",
    requiresStepUp: true,
  },
  {
    key: "progression.achievements.manage",
    description: "Create, edit, disable, retire, or schedule achievements and badge artwork",
    requiresStepUp: true,
  },
  {
    key: "progression.achievements.grant",
    description: "Grant special achievements or revoke fraudulently earned achievements (audited)",
    requiresStepUp: true,
  },
  {
    key: "progression.leaderboards.manage",
    description: "Rebuild leaderboard snapshots and manage account exclusions",
    requiresStepUp: true,
  },
  {
    key: "progression.fraud.review",
    description:
      "Inspect confidential progression fraud signals and resolve held suspicious awards",
    requiresStepUp: true,
  },
  {
    key: "progression.adjustments.create",
    description: "Create audited compensating XP ledger reversals and administrative adjustments",
    requiresStepUp: true,
  },
  {
    key: "progression.audit.read",
    description:
      "Inspect immutable progression configuration history and administrative audit logs",
  },
  {
    key: "themes.overview.read",
    description:
      "Inspect global theme registry, versioned manifests, asset provenance, and review status",
  },
  {
    key: "themes.manage",
    description:
      "Toggle global theme availability, activate/rollback theme versions, and update review metadata",
    requiresStepUp: true,
  },
  {
    key: "themes.assets.revoke",
    description: "Revoke global theme assets and trigger manifest invalidation and CDN purge hooks",
    requiresStepUp: true,
  },
  {
    key: "themes.audit.read",
    description: "Inspect append-only global theme administrative audit history",
  },
  // Phase 10: Narrowly scoped Financial Administration & Security RBAC (zero default moderator access)
  {
    key: "finance.overview.read",
    description: "Inspect authoritative financial overview metrics and provider/blockchain health",
  },
  {
    key: "finance.transactions.read",
    description: "Inspect individual verified transactions, ledger postings, and supporter totals",
  },
  {
    key: "finance.invoices.read",
    description: "Inspect payment invoices, attempts, and verification evidence",
  },
  {
    key: "finance.support.manage",
    description:
      "Triage and respond to member payment support cases without altering ledger balances",
  },
  {
    key: "finance.reconcile.execute",
    description:
      "Execute evidence-backed manual payment reconciliation and complimentary Pro grants (step-up MFA)",
    requiresStepUp: true,
  },
  {
    key: "finance.refunds.request",
    description: "Submit full or partial refund requests for independent approval (step-up MFA)",
    requiresStepUp: true,
  },
  {
    key: "finance.refunds.approve",
    description:
      "Approve and submit refunds or record externally verified crypto refunds (separation of duties, step-up MFA)",
    requiresStepUp: true,
  },
  {
    key: "finance.disputes.manage",
    description:
      "Manage payment disputes, chargeback evidence, and dispute resolution reconciliation",
    requiresStepUp: true,
  },
  {
    key: "finance.reports.read",
    description: "Query filtered financial reports and reconciliation summaries",
  },
  {
    key: "finance.reports.export",
    description: "Generate formula-safe audited financial CSV/JSON exports (step-up MFA)",
    requiresStepUp: true,
  },
  {
    key: "finance.products.configure",
    description: "Manage versioned Pro pricing, support presets, and product terms (step-up MFA)",
    requiresStepUp: true,
  },
  {
    key: "finance.rewards.configure",
    description:
      "Configure supporter milestones, reward bundles, and commercial quota versions (step-up MFA)",
    requiresStepUp: true,
  },
  {
    key: "finance.destinations.manage",
    description:
      "Propose and approve watch-only cryptocurrency receiving destinations (owner-level, dual approval, step-up MFA)",
    requiresStepUp: true,
  },
  {
    key: "finance.providers.configure",
    description:
      "Configure payment provider availability, maintenance switches, and confirmation policies (step-up MFA)",
    requiresStepUp: true,
  },
  {
    key: "finance.security.investigate",
    description:
      "Inspect confidential payment security signals, holds, and fraud escalations (step-up MFA)",
    requiresStepUp: true,
  },
  {
    key: "finance.audit.read",
    description: "Inspect immutable financial audit events and configuration approval history",
  },
  { key: "audit.read", description: "Inspect privileged administrative audit logs" },
  {
    key: "ops.logs.read",
    description:
      "Read redacted central operational logs (ops events + security events + audit logs, honestly labeled; not WORM)",
  },
  {
    key: "ops.infrastructure.read",
    description:
      "Read infrastructure health states (database, Redis, outbox, worker heartbeat) and maintenance flags",
  },
  {
    key: "ops.readiness.read",
    description:
      "Read the Production Readiness Register status derived from code and runtime configuration",
  },
  {
    key: "ops.maintenance.manage",
    description:
      "Set platform maintenance flags (restrictive only; cannot enable public registration or payments)",
    requiresStepUp: true,
  },
] as const;

export type PermissionKey = (typeof PERMISSION_DEFINITIONS)[number]["key"];

export const PERMISSION_MAP: ReadonlyMap<string, PermissionDefinition> = new Map(
  PERMISSION_DEFINITIONS.map((d) => [d.key, d]),
);

const ALL_PERMISSION_KEYS: readonly PermissionKey[] = PERMISSION_DEFINITIONS.map((d) => d.key);

export interface RoleSeedDefinition {
  key: RoleKey;
  name: string;
  description: string;
  /** Conservative proposed default permission bundle (Decision Register STAFF-MATRIX remains Proposed). */
  permissions: readonly PermissionKey[];
}

export const ROLE_DEFINITIONS: readonly RoleSeedDefinition[] = [
  {
    key: ROLE_KEYS.owner,
    name: "Owner",
    description:
      "Platform owner with full explicit permission bundle; case-based investigation rules still apply.",
    permissions: ALL_PERMISSION_KEYS,
  },
  {
    key: ROLE_KEYS.superAdmin,
    name: "Super Administrator",
    description:
      "Senior administrator excluding owner-only destructive platform configuration, receiving wallet controls, and maintenance-flag management (proposed default).",
    permissions: ALL_PERMISSION_KEYS.filter(
      (k) =>
        k !== "platform.config" &&
        k !== "finance.destinations.manage" &&
        k !== "ops.maintenance.manage",
    ),
  },
  {
    key: ROLE_KEYS.admin,
    name: "Administrator",
    description:
      "Operational administrator with moderation, staff coordination, and read-only audit oversight (proposed default).",
    permissions: [
      "users.lookup.basic",
      "users.lookup.pii",
      "users.edit.limited",
      "users.sessions.revoke",
      "users.password.require_reset",
      "punishments.create.warning",
      "punishments.create.mute",
      "punishments.create.suspend",
      "punishments.reverse",
      "reports.queue",
      "incidents.read",
      "incidents.create",
      "incidents.assign",
      "incidents.escalate",
      "incidents.resolve",
      "incidents.legal_status",
      "incidents.manage",
      "filters.dry_run",
      "filters.false_positive.review",
      "creators.designate",
      "notifications.templates.manage",
      "notifications.channels.read",
      "config.revisions.propose",
      "config.revisions.approve",
      "layouts.review",
      "layouts.feature",
      "layouts.revoke",
      "layouts.official.publish",
      "assets.manage",
      "assets.revoke",
      "content.remove",
      "staff.invite",
      "launch.invites.manage",
      "staff.roles.assign",
      "analytics.aggregated",
      "seo.manage",
      "blogs.overview.read",
      "blogs.review",
      "blogs.quality.inspect",
      "blogs.categories.manage",
      "blogs.featured.manage",
      "blogs.official.publish",
      "content.overview.read",
      "content.moderate",
      "hashtags.manage",
      "bulletins.moderate",
      "forums.overview.read",
      "forums.categories.manage",
      "forums.topics.moderate",
      "forums.replies.moderate",
      "forums.pin",
      "forums.lock",
      "forums.move",
      "forums.official.publish",
      "forums.announce",
      "forums.signatures.moderate",
      "forums.reports.read",
      "forums.analytics.read",
      "messaging.overview.read",
      "messaging.reports.read",
      "messaging.queue.review",
      "messaging.health.read",
      "messaging.abuse.read",
      "messaging.restrictions.manage",
      "messaging.audit.read",
      "communities.overview.read",
      "communities.review",
      "communities.moderate",
      "communities.roles.inspect",
      "communities.categories.manage",
      "communities.abuse.read",
      "communities.analytics.read",
      "communities.audit.read",
      "communities.official.create",
      "progression.overview.read",
      "progression.ledger.read",
      "progression.leaderboards.manage",
      "progression.audit.read",
      "themes.overview.read",
      "themes.manage",
      "themes.assets.revoke",
      "themes.audit.read",
      "audit.read",
      "ops.logs.read",
      "ops.infrastructure.read",
      "ops.readiness.read",
      "ops.maintenance.manage",
    ],
  },
  {
    key: ROLE_KEYS.trustSafetyLead,
    name: "Trust & Safety Lead",
    description:
      "Trust and safety leadership with case-gated investigation, punishment, filter activation, and incident authority (proposed default).",
    permissions: [
      "users.lookup.basic",
      "users.lookup.pii",
      "users.security.ip_history",
      "users.security.device_history",
      "users.sessions.revoke",
      "punishments.create.warning",
      "punishments.create.mute",
      "punishments.create.suspend",
      "punishments.create.terminate",
      "punishments.create.emergency",
      "punishments.reverse",
      "reports.queue",
      "investigations.conversation",
      "evidence.view",
      "evidence.export",
      "incidents.read",
      "incidents.create",
      "incidents.assign",
      "incidents.escalate",
      "incidents.resolve",
      "incidents.legal_status",
      "incidents.manage",
      "filters.dry_run",
      "filters.activate",
      "filters.false_positive.review",
      "assets.revoke",
      "layouts.revoke",
      "content.remove",
      "blogs.overview.read",
      "blogs.review",
      "blogs.fraud.investigate",
      "content.overview.read",
      "content.moderate",
      "hashtags.manage",
      "bulletins.moderate",
      "forums.overview.read",
      "forums.topics.moderate",
      "forums.replies.moderate",
      "forums.lock",
      "forums.signatures.moderate",
      "forums.reports.read",
      "forums.analytics.read",
      "messaging.overview.read",
      "messaging.reports.read",
      "messaging.queue.review",
      "messaging.health.read",
      "messaging.abuse.read",
      "messaging.restrictions.manage",
      "messaging.retention.manage",
      "messaging.audit.read",
      "communities.overview.read",
      "communities.review",
      "communities.moderate",
      "communities.roles.inspect",
      "communities.abuse.read",
      "communities.analytics.read",
      "communities.audit.read",
      "progression.overview.read",
      "progression.ledger.read",
      "progression.achievements.grant",
      "progression.leaderboards.manage",
      "progression.fraud.review",
      "progression.adjustments.create",
      "progression.audit.read",
      "themes.assets.revoke",
      "themes.audit.read",
      "audit.read",
      "ops.logs.read",
      "ops.readiness.read",
    ],
  },
  {
    key: ROLE_KEYS.moderator,
    name: "Moderator",
    description:
      "Frontline content moderation without PII/IP/evidence export or staff management permissions (proposed default).",
    permissions: [
      "users.lookup.basic",
      "punishments.create.warning",
      "punishments.create.mute",
      "reports.queue",
      "incidents.read",
      "filters.dry_run",
      "filters.false_positive.review",
      "content.remove",
      "content.overview.read",
      "content.moderate",
      "bulletins.moderate",
      "blogs.review",
      "forums.overview.read",
      "forums.topics.moderate",
      "forums.replies.moderate",
      "forums.pin",
      "forums.lock",
      "forums.move",
      "forums.signatures.moderate",
      "forums.reports.read",
      "messaging.overview.read",
      "messaging.reports.read",
      "messaging.queue.review",
      "communities.overview.read",
      "communities.review",
      "communities.moderate",
      "communities.roles.inspect",
      "progression.overview.read",
    ],
  },
  {
    key: ROLE_KEYS.supportAgent,
    name: "Support Agent",
    description:
      "Account support with basic lookup, session revocation, and non-privileged profile/payment support help (proposed default).",
    permissions: [
      "users.lookup.basic",
      "users.edit.limited",
      "users.sessions.revoke",
      "progression.ledger.read",
      "finance.invoices.read",
      "finance.support.manage",
    ],
  },
  {
    key: ROLE_KEYS.businessAnalyst,
    name: "Business Analyst",
    description:
      "Aggregated non-PII business metrics and billing/financial read access only (proposed default).",
    permissions: [
      "analytics.aggregated",
      "billing.read",
      "blogs.overview.read",
      "forums.overview.read",
      "forums.analytics.read",
      "communities.overview.read",
      "communities.analytics.read",
      "progression.overview.read",
      "finance.overview.read",
      "finance.reports.read",
    ],
  },
  {
    key: ROLE_KEYS.contentManager,
    name: "Content Manager",
    description:
      "Creative assets, layouts review, SEO, and editorial blog curation without investigations or user PII (proposed default).",
    permissions: [
      "layouts.review",
      "layouts.feature",
      "layouts.official.publish",
      "seo.manage",
      "creators.designate",
      "notifications.templates.manage",
      "notifications.channels.read",
      "config.revisions.propose",
      "assets.manage",
      "blogs.overview.read",
      "blogs.categories.manage",
      "blogs.featured.manage",
      "blogs.official.publish",
      "hashtags.manage",
      "forums.overview.read",
      "forums.categories.manage",
      "forums.pin",
      "forums.official.publish",
      "forums.announce",
      "communities.overview.read",
      "communities.categories.manage",
      "communities.official.create",
      "progression.overview.read",
      "progression.achievements.manage",
      "themes.overview.read",
    ],
  },
  {
    key: ROLE_KEYS.officialCreator,
    name: "Official Creator",
    description:
      "Promotional creator badge role with zero moderation, staff, or private-user permissions.",
    permissions: [],
  },
  {
    key: ROLE_KEYS.user,
    name: "Regular User",
    description: "Ordinary platform member with zero administrative permissions.",
    permissions: [],
  },
] as const;

/**
 * Idempotently seeds all canonical Phase 1D permissions, roles, and role_permissions bundles.
 * Safe to invoke inside a DB transaction during CLI bootstrap or integration setup.
 */
export async function seedRbacCatalogue(db: Database | Tx): Promise<void> {
  for (const perm of PERMISSION_DEFINITIONS) {
    await db
      .insert(permissions)
      .values({ key: perm.key, description: perm.description })
      .onConflictDoUpdate({
        target: permissions.key,
        set: { description: perm.description },
      });
  }

  for (const roleDef of ROLE_DEFINITIONS) {
    await db
      .insert(roles)
      .values({
        key: roleDef.key,
        name: roleDef.name,
        description: roleDef.description,
      })
      .onConflictDoUpdate({
        target: roles.key,
        set: {
          name: roleDef.name,
          description: roleDef.description,
        },
      });

    const [roleRow] = await db
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.key, roleDef.key))
      .limit(1);

    if (!roleRow) {
      throw new Error(`Failed to resolve role row for key "${roleDef.key}"`);
    }

    for (const permKey of roleDef.permissions) {
      await db
        .insert(rolePermissions)
        .values({
          roleId: roleRow.id,
          permissionKey: permKey,
        })
        .onConflictDoNothing();
    }
  }
}
