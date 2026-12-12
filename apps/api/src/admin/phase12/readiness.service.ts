import type { ServerConfig } from "@retro-social/config";
import type { ValidatedSessionContext } from "../../auth/session.service.js";
import { RbacService, type RbacRequestContext } from "../../rbac/rbac.service.js";

/**
 * Phase 12 Production Readiness Register view (`GET /v1/admin/readiness`).
 *
 * Source of truth: `docs/PRODUCTION_READINESS_REGISTER.md` items #1-#36, encoded below as CODE
 * CONSTANTS plus a handful of runtime-config observations. There is deliberately NO status that
 * means "ready" / "green" / "verified": nothing here can be satisfied by this API. Items stay
 * blockers until the owner records external evidence in the register itself.
 */

export const READINESS_STATUSES = [
  "implemented_local",
  "partial_local",
  "fail_closed",
  "not_configured",
  "owner_decision_required",
  "external_pending",
] as const;
export type ReadinessStatus = (typeof READINESS_STATUSES)[number];

export type GateLevel = "blocker" | "non_blocker";

export interface ReadinessItem {
  id: number;
  title: string;
  status: ReadinessStatus;
  /** Gate classification from the register: staging / production deploy / public registration. */
  gates: { staging: GateLevel; production: GateLevel; publicRegistration: GateLevel };
  /** What exists in code today (static) and/or what runtime configuration shows (dynamic). */
  evidence: string;
  /** Present only when a runtime-config observation influenced `status`. */
  runtimeObservation?: string;
  decisionRefs: readonly string[];
}

export type ReadinessConfig = Pick<
  ServerConfig,
  "publicRegistrationEnabled" | "redisUrl" | "s3" | "moderation" | "messaging" | "retention"
> & {
  public: Pick<ServerConfig["public"], "appEnv" | "sandboxOrigin">;
  auth: Pick<
    ServerConfig["auth"],
    "email" | "antiBot" | "breachedPassword" | "ageAssurance" | "mfa" | "outboxEncryption"
  >;
};

type G = readonly [GateLevel, GateLevel, GateLevel];
const B = "blocker" as const;
const N = "non_blocker" as const;

interface StaticItem {
  id: number;
  title: string;
  gates: G;
  status: ReadinessStatus;
  evidence: string;
  decisionRefs: readonly string[];
}

/** Static register encoding. Statuses here are the honest default; a few are refined at runtime. */
const STATIC_ITEMS: readonly StaticItem[] = [
  {
    id: 1,
    title: "Hosted migrations (0004–0026)",
    gates: [B, B, B],
    status: "owner_decision_required",
    evidence:
      "Hosted Supabase remains on the approved v0.1.0-foundation baseline (0000–0003). Migrations 0004–0026 are verified local/CI only; hosted migration requires explicit owner approval under retro_migrator.",
    decisionRefs: ["HOSTED-MIGRATION-APPROVAL"],
  },
  {
    id: 2,
    title: "Separate production environment",
    gates: [N, B, B],
    status: "not_configured",
    evidence: "No separate staging/production accounts or networks are provisioned.",
    decisionRefs: ["HOST-PROVIDER", "INFRA-BUDGET"],
  },
  {
    id: 3,
    title: "Backup retention",
    gates: [N, B, B],
    status: "not_configured",
    evidence: "No automated encrypted backups or PITR are activated.",
    decisionRefs: [],
  },
  {
    id: 4,
    title: "Restore verification (ownership & privileges)",
    gates: [N, B, B],
    status: "external_pending",
    evidence:
      "Logical restore verified on PG 17.12; full ownership + 4-role negative-probe restore drill not yet run.",
    decisionRefs: [],
  },
  {
    id: 5,
    title: "Recovery objectives (RPO / RTO)",
    gates: [N, B, B],
    status: "owner_decision_required",
    evidence: "Formal RPO/RTO targets and failover runbooks are not ratified.",
    decisionRefs: [],
  },
  {
    id: 6,
    title: "Hosted Redis",
    gates: [B, B, B],
    status: "not_configured",
    evidence:
      "Local Docker Redis only; TLS-authenticated hosted Redis with persistence/HA not provisioned. Rate limiter fails closed (503) if Redis is unavailable.",
    decisionRefs: [],
  },
  {
    id: 7,
    title: "Object storage (S3-compatible)",
    gates: [B, B, B],
    status: "partial_local",
    evidence:
      "Local S3Mock only; private quarantine bucket + signed URLs on a hosted provider are not provisioned.",
    decisionRefs: ["STORAGE"],
  },
  {
    id: 8,
    title: "Transactional email provider",
    gates: [B, B, B],
    status: "not_configured",
    evidence:
      "local_mailpit is hard-blocked outside APP_ENV=local; production provider is unconfigured. Delivery is at-least-once via outbox, not exactly-once.",
    decisionRefs: ["EMAIL-PROVIDER"],
  },
  {
    id: 9,
    title: "Anti-bot protection",
    gates: [B, B, B],
    status: "not_configured",
    evidence:
      "Provider-independent interface + Turnstile adapter exist; no vendor activated; local stub blocked outside local.",
    decisionRefs: ["ANTIBOT-PROVIDER"],
  },
  {
    id: 10,
    title: "Breached-password checking",
    gates: [N, B, B],
    status: "not_configured",
    evidence: "BreachedPasswordChecker interface wired; no external k-anonymity provider enabled.",
    decisionRefs: [],
  },
  {
    id: 11,
    title: "Age assurance",
    gates: [N, B, B],
    status: "fail_closed",
    evidence:
      "Server-side 16+ DOB gate and fail-closed adult restrictions implemented; production vendor unconfigured, local stub blocked outside local.",
    decisionRefs: ["AGE-ASSURANCE-PROVIDER"],
  },
  {
    id: 12,
    title: "MFA KMS / HSM",
    gates: [B, B, B],
    status: "fail_closed",
    evidence:
      "LocalVersionedMfaKeyProvider hard-blocked outside local; UnconfiguredKmsMfaKeyProvider fails closed (503) in staging/production.",
    decisionRefs: ["MFA-KMS-PROVIDER"],
  },
  {
    id: 13,
    title: "Encryption key rotation (MFA & outbox)",
    gates: [B, B, B],
    status: "not_configured",
    evidence:
      "Multi-version decryption supported; no rotation schedule or re-encryption runbook established.",
    decisionRefs: [],
  },
  {
    id: 14,
    title: "Immutable audit archival",
    gates: [N, B, B],
    status: "not_configured",
    evidence:
      "Database-grant append-only only (INSERT+SELECT for runtime roles). No hash chain and no external WORM/Object-Lock archival; DB logs are NOT tamper-proof.",
    decisionRefs: [],
  },
  {
    id: 15,
    title: "Evidence & abuse-signal retention",
    gates: [N, B, B],
    status: "owner_decision_required",
    evidence:
      "Bounded local retention worker with legal-hold preservation exists and is blocked in staging/production; final legal retention windows are unset.",
    decisionRefs: [
      "RETENTION",
      "SAFETY-EVIDENCE-RETENTION",
      "ABUSE-SIGNAL-RETENTION",
      "AUTH-TELEMETRY-RETENTION",
    ],
  },
  {
    id: 16,
    title: "Legal reporting procedures (CSAM / imminent harm)",
    gates: [N, B, B],
    status: "owner_decision_required",
    evidence:
      "Incident classification and legal-hold fields exist (record-only); no authority-reporting SOP approved. Nothing is ever auto-submitted.",
    decisionRefs: ["LEGAL-REPORT"],
  },
  {
    id: 17,
    title: "Final adult–minor interaction policies",
    gates: [N, B, B],
    status: "owner_decision_required",
    evidence:
      "Fail-closed minor defaults implemented; final adult↔minor messaging and showcase policies remain proposed.",
    decisionRefs: [
      "MSG-ADULT-MINOR",
      "CHILD-DEFAULTS-PROPOSED",
      "SHOWCASE-ELIG",
      "PROFILE-ADULT-MINOR-FRIENDS",
    ],
  },
  {
    id: 18,
    title: "Final staff permission matrix",
    gates: [N, B, B],
    status: "owner_decision_required",
    evidence:
      "Deny-by-default RBAC implemented; default role bundles are marked Proposed pending owner sign-off.",
    decisionRefs: ["STAFF-MATRIX", "RBAC-DEFAULT-PERMISSION-MATRIX"],
  },
  {
    id: 19,
    title: "Punishment duration & escalation policies",
    gates: [N, B, B],
    status: "owner_decision_required",
    evidence: "Precedence engine implemented; final durations/thresholds are unset.",
    decisionRefs: ["PUNISH-DURATIONS", "PUNISH-ESCALATION"],
  },
  {
    id: 20,
    title: "Privacy policy",
    gates: [N, B, B],
    status: "owner_decision_required",
    evidence:
      "legal_policies / legal_consent_records operational; no legally reviewed Privacy Policy published.",
    decisionRefs: ["LEGAL-PRIVACY"],
  },
  {
    id: 21,
    title: "Terms of service",
    gates: [N, B, B],
    status: "owner_decision_required",
    evidence: "Consent recording operational; no legally reviewed Terms published.",
    decisionRefs: ["LEGAL-TOS"],
  },
  {
    id: 22,
    title: "Community standards",
    gates: [N, B, B],
    status: "owner_decision_required",
    evidence: "Policy taxonomy hooks exist; no approved public Community Standards.",
    decisionRefs: ["LEGAL-STANDARDS"],
  },
  {
    id: 23,
    title: "Incident response runbooks",
    gates: [N, B, B],
    status: "owner_decision_required",
    evidence:
      "Event/audit logging and incident records exist; security/safety IR, key-compromise and breach-notification SOPs are not ratified.",
    decisionRefs: [],
  },
  {
    id: 24,
    title: "Monitoring & alerting",
    gates: [B, B, B],
    status: "partial_local",
    evidence:
      "Live DB/Redis/outbox probes, structured ops events and this Phase 12 console exist. No metrics stack, uptime monitor, alert delivery channel, or paging is deployed.",
    decisionRefs: [],
  },
  {
    id: 25,
    title: "Production load testing",
    gates: [N, B, B],
    status: "external_pending",
    evidence: "Only bounded local workstation benchmarks; not production capacity estimates.",
    decisionRefs: [],
  },
  {
    id: 26,
    title: "Branding & domain decisions",
    gates: [N, B, B],
    status: "owner_decision_required",
    evidence:
      "Brand strings are centralised; public name, production domain, sandbox eTLD+1 and visual identity are unset.",
    decisionRefs: ["BRAND-NAME", "BRAND-DOMAIN", "BRAND-LOGO", "SANDBOX-DOMAIN"],
  },
  {
    id: 27,
    title: "Public registration approval",
    gates: [N, N, B],
    status: "fail_closed",
    evidence:
      "PUBLIC_REGISTRATION_ENABLED defaults false and is hard-rejected if true in staging/production. Requires explicit owner sign-off after #1–#26.",
    decisionRefs: ["PUBLIC-REGISTRATION"],
  },
  {
    id: 28,
    title: "Production moderation providers & dictionaries",
    gates: [B, B, B],
    status: "fail_closed",
    evidence:
      "Provider interfaces and local synthetic adapters exist; synthetic mode is blocked outside local. No production AI/OCR/image/malware vendors or approved dictionaries.",
    decisionRefs: [
      "MOD-AI-PROVIDER",
      "MOD-OCR-IMAGE-MALWARE",
      "MOD-FILTER-DICTIONARIES",
      "MEDIA-RETENTION-WINDOWS",
    ],
  },
  {
    id: 29,
    title: "Public showcases, media CDN & profile defaults",
    gates: [B, B, B],
    status: "not_configured",
    evidence:
      "Showcases implemented locally; hosted S3/R2 lifecycle/CDN delivery and production age-assurance vendor are not provisioned.",
    decisionRefs: ["STORAGE", "AGE-ASSURANCE-PROVIDER"],
  },
  {
    id: 30,
    title: "Separate untrusted sandbox domain & signing-secret rotation",
    gates: [B, B, B],
    status: "partial_local",
    evidence:
      "Zero-privilege sandbox renderer, CSP and signed bundles verified locally; production needs a dedicated separate eTLD+1 and managed secret rotation.",
    decisionRefs: ["SANDBOX-DOMAIN", "BRAND-DOMAIN", "STUDIO-IMPORT-RETENTION"],
  },
  {
    id: 31,
    title: "Licensed stock backgrounds, WOFF2 webfonts & asset CDN",
    gates: [B, B, B],
    status: "owner_decision_required",
    evidence:
      "Original retro assets and layouts run locally; photorealistic stock, WOFF2 licensing, hosted CDN and layout policies are pending owner decisions.",
    decisionRefs: [
      "ASSET-PHOTOREAL-LICENSING",
      "ASSET-WOFF2-LICENSING",
      "ASSET-ENTITLEMENT-TIERS",
      "LAYOUTS-MINOR-PUBLISHING",
      "LAYOUTS-HUMAN-REVIEW-POLICY",
    ],
  },
  {
    id: 32,
    title: "Blog Quality AI provider, social limits & minor-content policy",
    gates: [B, B, B],
    status: "fail_closed",
    evidence:
      "Deterministic pre-checks and a synthetic local provider exist; the external provider fails closed outside local. Weights, thresholds and retention windows need owner confirmation.",
    decisionRefs: [
      "BLOG-QUALITY-WEIGHTS",
      "BLOG-RANKING-WEIGHTS",
      "BLOG-AI-THRESHOLDS",
      "MINOR-CONTENT-VISIBILITY",
    ],
  },
  {
    id: 33,
    title: "Production progression rule & unlock approval",
    gates: [B, B, B],
    status: "owner_decision_required",
    evidence:
      "Rules with approved_for_production=false fail closed in staging/production until the owner ratifies XP amounts, level curve, ranks and thresholds.",
    decisionRefs: ["XP-AMOUNTS", "XP-LEVELS", "XP-RANKS", "COMMUNITY-LEVEL", "ACHIEVEMENTS"],
  },
  {
    id: 34,
    title: "Global themes, modular profiles & portfolio AV pipeline",
    gates: [B, B, B],
    status: "fail_closed",
    evidence:
      "Implemented and verified locally. Local FFmpeg adapter is restricted to APP_ENV=local; staging/production fail closed (503 MEDIA_AV_PIPELINE_UNCONFIGURED). Provisional policies are not production-approved.",
    decisionRefs: [
      "MEDIA-AUDIO-VIDEO-PIPELINE",
      "MEDIA-AUDIO-VIDEO-MODERATION",
      "MEDIA-ANIMATED-POLICY",
      "PORTFOLIO-STORAGE-QUOTAS",
    ],
  },
  {
    id: 35,
    title: "Live payment providers, crypto watchers, Discord bot & finance activation",
    gates: [B, B, B],
    status: "fail_closed",
    evidence:
      "Implementation-complete but NOT production-activated. All six payment methods are disabled fail-closed (503) outside local/test. External sandbox/testnet validation and owner activation approval are pending. This console cannot activate finance.",
    decisionRefs: ["FINANCE-PRODUCTION-ACTIVATION-GATE", "PHASE-10-EXTERNAL-VALIDATION-MILESTONE"],
  },
  {
    id: 36,
    title: "Phase 11 administrative expansion (plus Phase 12 ops console)",
    gates: [B, B, B],
    status: "partial_local",
    evidence:
      "Admin departments implemented locally. Central logs/infrastructure/readiness/maintenance views exist but remain Partial: no external log sink or alert delivery, and maintenance flags are enforced only on registration, uploads and invoice creation (not on all write paths).",
    decisionRefs: [
      "CRITICAL-INCIDENT-SEVERITY-MATRIX",
      "ANALYTICS-RETENTION-AND-EXPORT",
      "SEO-DEFAULTS-AND-INDEXING",
      "NOTIFICATION-ADMIN-CHANNELS",
    ],
  },
];

function isLocalHostUrl(raw: string): boolean {
  try {
    const h = new URL(raw).hostname;
    return h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]";
  } catch {
    return false;
  }
}

/**
 * Refines a few static statuses with runtime configuration. A runtime refinement may only report
 * what is observable (e.g. a provider is selected) and still never produces a "ready" state.
 */
function applyRuntime(item: StaticItem, cfg: ReadinessConfig): ReadinessItem {
  const base: ReadinessItem = {
    id: item.id,
    title: item.title,
    status: item.status,
    gates: { staging: item.gates[0], production: item.gates[1], publicRegistration: item.gates[2] },
    evidence: item.evidence,
    decisionRefs: item.decisionRefs,
  };
  const observe = (status: ReadinessStatus, observation: string): ReadinessItem => ({
    ...base,
    status,
    runtimeObservation: observation,
  });

  switch (item.id) {
    case 6:
      return isLocalHostUrl(cfg.redisUrl)
        ? observe("not_configured", "REDIS_URL points at a local host; no hosted Redis configured.")
        : observe(
            "external_pending",
            "REDIS_URL points at a non-local host; TLS/HA/persistence are not verified here.",
          );
    case 7:
      return isLocalHostUrl(cfg.s3.endpoint)
        ? observe("partial_local", "S3 endpoint is a local S3Mock; not production storage.")
        : observe(
            "external_pending",
            "A non-local S3 endpoint is configured; bucket policy, quarantine and signed URLs are not verified here.",
          );
    case 8:
      return cfg.auth.email.provider === "unconfigured"
        ? observe("not_configured", "EMAIL_PROVIDER=unconfigured.")
        : cfg.auth.email.provider === "postmark"
          ? observe(
              "external_pending",
              "EMAIL_PROVIDER=postmark selected; SPF/DKIM/DMARC and bounce handling are unverified.",
            )
          : observe(
              "fail_closed",
              `EMAIL_PROVIDER=${cfg.auth.email.provider} is a local/test adapter, blocked outside local.`,
            );
    case 9:
      return cfg.auth.antiBot.provider === "turnstile"
        ? observe(
            "external_pending",
            "ANTIBOT_PROVIDER=turnstile selected; vendor activation is unverified.",
          )
        : cfg.auth.antiBot.provider === "local_test"
          ? observe("fail_closed", "ANTIBOT_PROVIDER=local_test is blocked outside local.")
          : observe("not_configured", "ANTIBOT_PROVIDER=unconfigured.");
    case 10:
      return cfg.auth.breachedPassword.mode === "hibp_k_anonymity"
        ? observe(
            "external_pending",
            "Breached-password mode is hibp_k_anonymity; provider reachability is unverified.",
          )
        : observe("not_configured", "Breached-password mode is disabled_local.");
    case 11:
      return observe(
        "fail_closed",
        `AGE_ASSURANCE_PROVIDER=${cfg.auth.ageAssurance.provider}; no production vendor.`,
      );
    case 12:
      return cfg.auth.mfa.encryptionProvider === "kms_unconfigured"
        ? observe("fail_closed", "MFA encryption provider is kms_unconfigured (fails closed).")
        : observe(
            "partial_local",
            "MFA encryption uses the local key ring; hard-blocked in staging/production.",
          );
    case 15:
      return observe(
        "owner_decision_required",
        `RETENTION_PURGE_ENABLED=${cfg.retention.purgeEnabled}; legal retention windows remain unset.`,
      );
    case 27:
      return cfg.publicRegistrationEnabled
        ? observe(
            "owner_decision_required",
            "WARNING: PUBLIC_REGISTRATION_ENABLED=true observed. This must be false until owner sign-off after #1–#26.",
          )
        : observe("fail_closed", "PUBLIC_REGISTRATION_ENABLED=false.");
    case 28:
      return cfg.moderation.providerMode === "external_configured"
        ? observe(
            "external_pending",
            "MODERATION_PROVIDER_MODE=external_configured; vendors/dictionaries unverified.",
          )
        : cfg.moderation.providerMode === "synthetic_local_adapter"
          ? observe(
              "partial_local",
              "MODERATION_PROVIDER_MODE=synthetic_local_adapter (local only).",
            )
          : observe("fail_closed", "MODERATION_PROVIDER_MODE=unconfigured (fail-closed).");
    case 30:
      return !cfg.public.sandboxOrigin
        ? observe("not_configured", "SANDBOX_ORIGIN is not set.")
        : isLocalHostUrl(cfg.public.sandboxOrigin)
          ? observe("partial_local", "Sandbox origin is local; no separate production eTLD+1.")
          : observe(
              "external_pending",
              "A non-local sandbox origin is configured; domain separation and key rotation are unverified here.",
            );
    case 32:
      return cfg.moderation.blogQualityProviderMode === "external_configured"
        ? observe(
            "external_pending",
            "Blog quality provider is external_configured; unverified here.",
          )
        : cfg.moderation.blogQualityProviderMode === "synthetic_local_adapter"
          ? observe("partial_local", "Blog quality provider is the synthetic local adapter.")
          : observe("fail_closed", "Blog quality provider is unconfigured (fail-closed).");
    default:
      return base;
  }
}

export function buildReadinessItems(cfg: ReadinessConfig): ReadinessItem[] {
  return STATIC_ITEMS.map((i) => applyRuntime(i, cfg));
}

/** Explicit non-claims included in every response. */
const READINESS_DISCLAIMERS = [
  "This view is derived from code constants and runtime configuration. It cannot mark any item as satisfied by external evidence.",
  "No status in this list means 'ready' or 'verified'. Production and public-registration gates remain blocked until the owner records evidence in docs/PRODUCTION_READINESS_REGISTER.md.",
  "Phase 10 payment activation, public registration and hosted migrations remain owner-gated and cannot be changed from the admin console.",
] as const;

export class ReadinessService {
  constructor(
    private readonly rbacService: RbacService,
    private readonly config: ReadinessConfig,
  ) {}

  async getReadiness(
    actor: ValidatedSessionContext,
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(actor, { permission: "ops.readiness.read" }, ctx, now);
    const items = buildReadinessItems(this.config);

    const byStatus = Object.fromEntries(READINESS_STATUSES.map((s) => [s, 0])) as Record<
      ReadinessStatus,
      number
    >;
    for (const i of items) byStatus[i.status] += 1;

    const countBlockers = (gate: keyof ReadinessItem["gates"]) =>
      items.filter((i) => i.gates[gate] === "blocker").length;

    return {
      generatedAt: now.toISOString(),
      environment: this.config.public.appEnv,
      source: "code_constants_and_runtime_config",
      registerReference: "docs/PRODUCTION_READINESS_REGISTER.md",
      itemCount: items.length,
      summary: {
        byStatus,
        blockers: {
          staging: countBlockers("staging"),
          production: countBlockers("production"),
          publicRegistration: countBlockers("publicRegistration"),
        },
        // No item can be satisfied by this API, so these are always false by construction.
        stagingReady: false,
        productionReady: false,
        publicRegistrationReady: false,
      },
      disclaimers: READINESS_DISCLAIMERS,
      items,
    };
  }
}
