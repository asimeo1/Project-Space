import { HttpStatus } from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import {
  moderationFilterDictionaries,
  moderationFilterRules,
  moderationLinkAllowlist,
  platformSettings,
} from "@retro-social/db";
import {
  and,
  desc,
  eq,
  recordAuditLog,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import {
  DEFAULT_LINK_ALLOWLIST_ENTRIES,
  evaluateLinkPolicy,
  evaluateTextFilters,
  SYNTHETIC_BASELINE_POLICY_RULES,
  type FilterMatchStrategy,
  type FilterRuleAction,
  type FilterRuleDefinition,
  type LinkAllowlistEntry,
  type LinkContextScope,
  type ModerationSeverityClass,
  type ModerationViolationCategory,
} from "@retro-social/moderation";
import { AuthApiError } from "../auth/auth.errors.js";
import type { ValidatedSessionContext } from "../auth/session.service.js";
import { RbacService, type RbacRequestContext } from "../rbac/rbac.service.js";

const EMERGENCY_PUBLISH_SETTING_KEY = "moderation.emergency_publish_restriction";

export interface ActivePolicySnapshot {
  dictionaryId: string | null;
  dictionaryVersion: string;
  policyVersion: string;
  rules: FilterRuleDefinition[];
  linkAllowlist: LinkAllowlistEntry[];
  emergencyPublishRestrictionActive: boolean;
}

/**
 * Authorised Administration & Runtime Policy Service for:
 * - Versioned text-filter dictionaries & rules (draft / dry-run / activate / rollback)
 * - Centrally managed external link allowlist
 * - Emergency publish restriction kill-switch
 *
 * Security invariants (Phase 2 Sections 4, 8, 17):
 * - Sensitive policy mutations require `filters.activate` + recent MFA step-up + documented reason.
 * - Ordinary profanity (`ordinary_profanity_exempt`) can never be assigned a punishment action.
 * - Moderators (`filters.dry_run` only) cannot silently weaken critical rules or activate versions.
 * - Never auto-activates unapproved production dictionaries outside local/test synthetic baseline.
 */
export class ModerationPolicyService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly config: ServerConfig,
    private readonly rbacService: RbacService,
  ) {}

  /**
   * Ensure built-in Instagram/TikTok link allowlist rows exist in DB.
   * Does NOT activate unapproved production text dictionaries.
   */
  async ensureBuiltinLinkAllowlistSeeded(): Promise<void> {
    const existing = await this.dbHandle.db
      .select({ id: moderationLinkAllowlist.id })
      .from(moderationLinkAllowlist)
      .limit(1);
    if (existing.length > 0) return;

    for (const entry of DEFAULT_LINK_ALLOWLIST_ENTRIES) {
      await this.dbHandle.db
        .insert(moderationLinkAllowlist)
        .values({
          host: entry.host,
          label: entry.label ?? entry.host,
          allowedSchemes: [...entry.allowedSchemes],
          allowedPathPrefixes: [...entry.allowedPathPrefixes],
          disallowedPathPrefixes: [...(entry.disallowedPathPrefixes ?? [])],
          allowedContexts: [...entry.allowedContexts],
          isBuiltin: true,
          enabled: entry.enabled,
          policyVersion: 1,
          changeReason: "Initial built-in strict allowlist seed (Instagram & TikTok)",
        })
        .onConflictDoNothing({ target: moderationLinkAllowlist.host });
    }
  }

  /**
   * Load the currently active dictionary, rules, link allowlist, and emergency kill-switch.
   * Falls back to safe synthetic baseline rules ONLY in `local`/`test` when no DB dictionary is active.
   */
  async getActivePolicySnapshot(language: string = "en"): Promise<ActivePolicySnapshot> {
    const lang = language.toLowerCase();
    const [activeDict] = await this.dbHandle.db
      .select()
      .from(moderationFilterDictionaries)
      .where(
        and(
          eq(moderationFilterDictionaries.language, lang),
          eq(moderationFilterDictionaries.status, "active"),
        ),
      )
      .limit(1);

    let rules: FilterRuleDefinition[] = [];
    let dictionaryVersion = "unconfigured-empty";
    if (activeDict) {
      dictionaryVersion = activeDict.versionTag;
      const dbRules = await this.dbHandle.db
        .select()
        .from(moderationFilterRules)
        .where(eq(moderationFilterRules.dictionaryId, activeDict.id));
      rules = dbRules.map((r) => ({
        id: r.ruleKey,
        pattern: r.pattern,
        matchStrategy: r.matchStrategy as FilterMatchStrategy,
        category: r.category as ModerationViolationCategory,
        severity: r.severity as ModerationSeverityClass,
        action: r.action as FilterRuleAction,
        language: r.language,
        contextRequiredCues: r.contextRequiredCues,
        exceptions: r.exceptions,
        enabled: r.enabled,
        ...(r.notes ? { notes: r.notes } : {}),
      }));
    } else if (this.config.public.appEnv === "local") {
      dictionaryVersion = "synthetic-local-baseline-v1";
      rules = [...SYNTHETIC_BASELINE_POLICY_RULES];
    }

    const dbLinks = await this.dbHandle.db
      .select()
      .from(moderationLinkAllowlist)
      .where(eq(moderationLinkAllowlist.enabled, true));

    const linkAllowlist: LinkAllowlistEntry[] =
      dbLinks.length > 0
        ? dbLinks.map((l) => ({
            id: l.id,
            host: l.host,
            allowedSchemes: ["https"] as const,
            allowedPathPrefixes: l.allowedPathPrefixes,
            disallowedPathPrefixes: l.disallowedPathPrefixes,
            allowedContexts: l.allowedContexts as LinkContextScope[],
            enabled: l.enabled,
            label: l.label,
          }))
        : [...DEFAULT_LINK_ALLOWLIST_ENTRIES];

    const [emergencySetting] = await this.dbHandle.db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, EMERGENCY_PUBLISH_SETTING_KEY))
      .limit(1);
    const emergencyPublishRestrictionActive = Boolean(
      (emergencySetting?.value as { active?: boolean } | undefined)?.active,
    );

    const maxLinkVer = dbLinks.reduce((m, r) => Math.max(m, r.policyVersion), 1);
    return {
      dictionaryId: activeDict?.id ?? null,
      dictionaryVersion,
      policyVersion: `${dictionaryVersion}:links-v${maxLinkVer}`,
      rules,
      linkAllowlist,
      emergencyPublishRestrictionActive,
    };
  }

  async listDictionaries(
    actorSession: ValidatedSessionContext,
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "filters.dry_run" },
      ctx,
      now,
    );

    const dicts = await this.dbHandle.db
      .select()
      .from(moderationFilterDictionaries)
      .orderBy(desc(moderationFilterDictionaries.createdAt))
      .limit(50);

    const allRules = await this.dbHandle.db.select().from(moderationFilterRules);
    const rulesByDict = new Map<string, typeof allRules>();
    for (const r of allRules) {
      const list = rulesByDict.get(r.dictionaryId) ?? [];
      list.push(r);
      rulesByDict.set(r.dictionaryId, list);
    }

    return dicts.map((d) => ({
      ...d,
      rules: rulesByDict.get(d.id) ?? [],
      ruleCount: (rulesByDict.get(d.id) ?? []).length,
    }));
  }

  async createDraftDictionary(
    actorSession: ValidatedSessionContext,
    input: {
      versionTag: string;
      name: string;
      description?: string;
      language?: string;
      reason: string;
      rules?: Array<{
        ruleKey: string;
        pattern: string;
        matchStrategy: FilterMatchStrategy;
        category: ModerationViolationCategory;
        severity: ModerationSeverityClass;
        action: FilterRuleAction;
        contextRequiredCues?: string[];
        exceptions?: string[];
        enabled?: boolean;
        notes?: string;
      }>;
    },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "filters.activate", requireStepUp: true },
      ctx,
      now,
    );

    const reason = input.reason.trim();
    if (reason.length < 5) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "REASON_REQUIRED",
        message: "A documented reason (>= 5 characters) is required for dictionary changes.",
      });
    }

    for (const r of input.rules ?? []) {
      if (r.category === "ordinary_profanity_exempt" && r.action !== "allow") {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "ORDINARY_PROFANITY_PUNISHMENT_PROHIBITED",
          message: "Ordinary profanity rules cannot trigger punishment or blocking actions.",
        });
      }
    }

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [created] = await tx
        .insert(moderationFilterDictionaries)
        .values({
          versionTag: input.versionTag.trim(),
          name: input.name.trim(),
          description: input.description?.trim() ?? "",
          language: (input.language ?? "en").toLowerCase(),
          status: "draft",
          isSyntheticBaseline: false,
          createdByUserId: actorSession.userId,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      if (input.rules && input.rules.length > 0) {
        await tx.insert(moderationFilterRules).values(
          input.rules.map((r) => ({
            dictionaryId: created!.id,
            ruleKey: r.ruleKey.trim(),
            pattern: r.pattern.trim(),
            matchStrategy: r.matchStrategy,
            category: r.category,
            severity: r.severity,
            action: r.action,
            language: (input.language ?? "en").toLowerCase(),
            contextRequiredCues: r.contextRequiredCues ?? [],
            exceptions: r.exceptions ?? [],
            enabled: r.enabled ?? true,
            notes: r.notes?.trim() ?? null,
            createdByUserId: actorSession.userId,
            createdAt: now,
            updatedAt: now,
          })),
        );
      }

      await recordAuditLog(tx, {
        category: "admin.moderation.dictionary_created",
        actorUserId: actorSession.userId,
        outcome: "success",
        requestId: ctx.requestId,
        sourceContext: "admin_moderation_policy",
        meta: {
          dictionaryId: created!.id,
          versionTag: created!.versionTag,
          ruleCount: input.rules?.length ?? 0,
          reason,
        },
      });

      return created!;
    });
  }

  async addOrUpdateRule(
    actorSession: ValidatedSessionContext,
    dictionaryId: string,
    input: {
      ruleKey: string;
      pattern: string;
      matchStrategy: FilterMatchStrategy;
      category: ModerationViolationCategory;
      severity: ModerationSeverityClass;
      action: FilterRuleAction;
      contextRequiredCues?: string[];
      exceptions?: string[];
      enabled?: boolean;
      notes?: string;
      reason: string;
    },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "filters.activate", requireStepUp: true },
      ctx,
      now,
    );

    const reason = input.reason.trim();
    if (reason.length < 5) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "REASON_REQUIRED",
        message: "A documented reason (>= 5 characters) is required for rule modifications.",
      });
    }
    if (input.category === "ordinary_profanity_exempt" && input.action !== "allow") {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "ORDINARY_PROFANITY_PUNISHMENT_PROHIBITED",
        message: "Ordinary profanity rules cannot trigger punishment or blocking actions.",
      });
    }

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [dict] = await tx
        .select()
        .from(moderationFilterDictionaries)
        .where(eq(moderationFilterDictionaries.id, dictionaryId))
        .limit(1);
      if (!dict) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "DICTIONARY_NOT_FOUND",
          message: "Filter dictionary not found.",
        });
      }
      if (dict.status === "active") {
        throw new AuthApiError({
          statusCode: HttpStatus.CONFLICT,
          code: "ACTIVE_DICTIONARY_IMMUTABLE",
          message:
            "Active dictionaries cannot be mutated in place; create a new draft version, dry-run it, and activate.",
        });
      }

      const [existing] = await tx
        .select()
        .from(moderationFilterRules)
        .where(
          and(
            eq(moderationFilterRules.dictionaryId, dictionaryId),
            eq(moderationFilterRules.ruleKey, input.ruleKey.trim()),
          ),
        )
        .limit(1);

      let ruleRow;
      if (existing) {
        const [updated] = await tx
          .update(moderationFilterRules)
          .set({
            pattern: input.pattern.trim(),
            matchStrategy: input.matchStrategy,
            category: input.category,
            severity: input.severity,
            action: input.action,
            contextRequiredCues: input.contextRequiredCues ?? existing.contextRequiredCues,
            exceptions: input.exceptions ?? existing.exceptions,
            enabled: input.enabled ?? existing.enabled,
            notes: input.notes?.trim() ?? existing.notes,
            updatedAt: now,
          })
          .where(eq(moderationFilterRules.id, existing.id))
          .returning();
        ruleRow = updated!;
      } else {
        const [inserted] = await tx
          .insert(moderationFilterRules)
          .values({
            dictionaryId,
            ruleKey: input.ruleKey.trim(),
            pattern: input.pattern.trim(),
            matchStrategy: input.matchStrategy,
            category: input.category,
            severity: input.severity,
            action: input.action,
            language: dict.language,
            contextRequiredCues: input.contextRequiredCues ?? [],
            exceptions: input.exceptions ?? [],
            enabled: input.enabled ?? true,
            notes: input.notes?.trim() ?? null,
            createdByUserId: actorSession.userId,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        ruleRow = inserted!;
      }

      await recordAuditLog(tx, {
        category: "admin.moderation.filter_rule_updated",
        actorUserId: actorSession.userId,
        outcome: "success",
        requestId: ctx.requestId,
        sourceContext: "admin_moderation_policy",
        meta: {
          dictionaryId,
          ruleKey: ruleRow.ruleKey,
          severity: ruleRow.severity,
          action: ruleRow.action,
          enabled: ruleRow.enabled,
          reason,
        },
      });

      return ruleRow;
    });
  }

  /**
   * Dry-run test proposed or existing rules + link allowlist against synthetic examples before activation.
   */
  async dryRunRules(
    actorSession: ValidatedSessionContext,
    input: {
      sampleText: string;
      dictionaryId?: string;
      language?: string;
      linkContext?: LinkContextScope;
      proposedRules?: FilterRuleDefinition[];
    },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "filters.dry_run" },
      ctx,
      now,
    );

    const active = await this.getActivePolicySnapshot(input.language ?? "en");
    let rulesToTest = active.rules;
    let versionTag = active.dictionaryVersion;

    if (input.proposedRules && input.proposedRules.length > 0) {
      rulesToTest = input.proposedRules;
      versionTag = "dry-run-proposed";
    } else if (input.dictionaryId) {
      const [dict] = await this.dbHandle.db
        .select()
        .from(moderationFilterDictionaries)
        .where(eq(moderationFilterDictionaries.id, input.dictionaryId))
        .limit(1);
      if (!dict) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "DICTIONARY_NOT_FOUND",
          message: "Filter dictionary not found.",
        });
      }
      versionTag = dict.versionTag;
      const dbRules = await this.dbHandle.db
        .select()
        .from(moderationFilterRules)
        .where(eq(moderationFilterRules.dictionaryId, dict.id));
      rulesToTest = dbRules.map((r) => ({
        id: r.ruleKey,
        pattern: r.pattern,
        matchStrategy: r.matchStrategy as FilterMatchStrategy,
        category: r.category as ModerationViolationCategory,
        severity: r.severity as ModerationSeverityClass,
        action: r.action as FilterRuleAction,
        language: r.language,
        contextRequiredCues: r.contextRequiredCues,
        exceptions: r.exceptions,
        enabled: r.enabled,
      }));
    }

    const textResult = evaluateTextFilters({
      text: input.sampleText,
      rules: rulesToTest,
      dictionaryVersion: versionTag,
      language: input.language ?? "en",
    });

    const linkResult = evaluateLinkPolicy({
      content: input.sampleText,
      context: input.linkContext ?? "general_ugc",
      allowlistEntries: active.linkAllowlist,
      officialPlatformHosts: this.config.moderation.officialPlatformHosts,
    });

    return {
      isDryRun: true,
      dictionaryVersion: versionTag,
      textAssessment: textResult,
      linkAssessment: linkResult,
    };
  }

  /**
   * Activate a draft/archived dictionary version (archives prior active version atomically).
   * Requires `filters.activate` + recent MFA step-up + documented reason.
   * P2-REV-05: Blocks silent weakening/removal of active `critical` safety rules unless the
   * caller ALSO holds `incidents.manage` + recent MFA step-up + explicit `allowCriticalRuleRemoval`.
   */
  async activateDictionary(
    actorSession: ValidatedSessionContext,
    dictionaryId: string,
    reasonInput: string,
    ctx: RbacRequestContext,
    now: Date = new Date(),
    options?: { allowCriticalRuleRemoval?: boolean },
  ) {
    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "filters.activate", requireStepUp: true },
      ctx,
      now,
    );

    const reason = reasonInput.trim();
    if (reason.length < 5) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "REASON_REQUIRED",
        message: "A documented reason (>= 5 characters) is required to activate a dictionary.",
      });
    }

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [target] = await tx
        .select()
        .from(moderationFilterDictionaries)
        .where(eq(moderationFilterDictionaries.id, dictionaryId))
        .limit(1);
      if (!target) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "DICTIONARY_NOT_FOUND",
          message: "Filter dictionary not found.",
        });
      }

      const rules = await tx
        .select()
        .from(moderationFilterRules)
        .where(eq(moderationFilterRules.dictionaryId, target.id));
      if (rules.length === 0) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "DICTIONARY_EMPTY",
          message: "Cannot activate an empty dictionary version (fail-closed).",
        });
      }

      // P2-REV-05: Compare active dictionary's enabled critical rules against target dictionary
      const [priorActive] = await tx
        .select()
        .from(moderationFilterDictionaries)
        .where(
          and(
            eq(moderationFilterDictionaries.language, target.language),
            eq(moderationFilterDictionaries.status, "active"),
          ),
        )
        .limit(1);

      let weakenedCriticalKeys: string[] = [];
      if (priorActive && priorActive.id !== target.id) {
        const priorRules = await tx
          .select()
          .from(moderationFilterRules)
          .where(eq(moderationFilterRules.dictionaryId, priorActive.id));
        const targetByKey = new Map(rules.map((r) => [r.ruleKey, r]));
        weakenedCriticalKeys = priorRules
          .filter((r) => r.enabled && r.severity === "critical")
          .filter((r) => {
            const next = targetByKey.get(r.ruleKey);
            return (
              !next ||
              !next.enabled ||
              next.severity !== "critical" ||
              (r.action === "quarantine" && next.action !== "quarantine")
            );
          })
          .map((r) => r.ruleKey);

        if (weakenedCriticalKeys.length > 0) {
          if (!options?.allowCriticalRuleRemoval) {
            throw new AuthApiError({
              statusCode: HttpStatus.FORBIDDEN,
              code: "CRITICAL_SAFETY_RULE_REGRESSION",
              message:
                "Activating this dictionary would weaken or remove active critical safety rules; explicit incidents.manage override required.",
            });
          }
          await this.rbacService.assertAuthorized(
            actorSession,
            { permission: "incidents.manage", requireStepUp: true },
            ctx,
            now,
          );
        }
      }

      // Archive previously active dictionary for the same language.
      await tx
        .update(moderationFilterDictionaries)
        .set({ status: "archived", updatedAt: now })
        .where(
          and(
            eq(moderationFilterDictionaries.language, target.language),
            eq(moderationFilterDictionaries.status, "active"),
          ),
        );

      const [activated] = await tx
        .update(moderationFilterDictionaries)
        .set({
          status: "active",
          activatedByUserId: actorSession.userId,
          activatedAt: now,
          updatedAt: now,
        })
        .where(eq(moderationFilterDictionaries.id, target.id))
        .returning();

      await recordAuditLog(tx, {
        category: "admin.moderation.dictionary_activated",
        actorUserId: actorSession.userId,
        outcome: "success",
        requestId: ctx.requestId,
        sourceContext: "admin_moderation_policy",
        meta: {
          dictionaryId: activated!.id,
          versionTag: activated!.versionTag,
          language: activated!.language,
          ruleCount: rules.length,
          weakenedCriticalKeys,
          allowCriticalRuleRemoval: Boolean(options?.allowCriticalRuleRemoval),
          reason,
        },
      });

      return activated!;
    });
  }

  /**
   * Roll back an active dictionary to a prior archived version atomically.
   * P2-REV-05: Protects active critical safety rules from silent regression on rollback.
   */
  async rollbackDictionary(
    actorSession: ValidatedSessionContext,
    activeDictionaryId: string,
    rollbackToDictionaryId: string,
    reasonInput: string,
    ctx: RbacRequestContext,
    now: Date = new Date(),
    options?: { allowCriticalRuleRemoval?: boolean },
  ) {
    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "filters.activate", requireStepUp: true },
      ctx,
      now,
    );

    const reason = reasonInput.trim();
    if (reason.length < 5) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "REASON_REQUIRED",
        message: "A documented reason (>= 5 characters) is required for rollback.",
      });
    }

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [current] = await tx
        .select()
        .from(moderationFilterDictionaries)
        .where(eq(moderationFilterDictionaries.id, activeDictionaryId))
        .limit(1);
      const [target] = await tx
        .select()
        .from(moderationFilterDictionaries)
        .where(eq(moderationFilterDictionaries.id, rollbackToDictionaryId))
        .limit(1);

      if (!current || !target) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "DICTIONARY_NOT_FOUND",
          message: "Source or target filter dictionary not found.",
        });
      }
      if (current.language !== target.language) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "DICTIONARY_LANGUAGE_MISMATCH",
          message: "Rollback target must match the language of the active dictionary.",
        });
      }

      const currentRules = await tx
        .select()
        .from(moderationFilterRules)
        .where(eq(moderationFilterRules.dictionaryId, current.id));
      const targetRules = await tx
        .select()
        .from(moderationFilterRules)
        .where(eq(moderationFilterRules.dictionaryId, target.id));
      const targetByKey = new Map(targetRules.map((r) => [r.ruleKey, r]));
      const weakenedCriticalKeys = currentRules
        .filter((r) => r.enabled && r.severity === "critical")
        .filter((r) => {
          const next = targetByKey.get(r.ruleKey);
          return (
            !next ||
            !next.enabled ||
            next.severity !== "critical" ||
            (r.action === "quarantine" && next.action !== "quarantine")
          );
        })
        .map((r) => r.ruleKey);

      if (weakenedCriticalKeys.length > 0) {
        if (!options?.allowCriticalRuleRemoval) {
          throw new AuthApiError({
            statusCode: HttpStatus.FORBIDDEN,
            code: "CRITICAL_SAFETY_RULE_REGRESSION",
            message:
              "Rolling back to this dictionary would weaken or remove active critical safety rules; explicit incidents.manage override required.",
          });
        }
        await this.rbacService.assertAuthorized(
          actorSession,
          { permission: "incidents.manage", requireStepUp: true },
          ctx,
          now,
        );
      }

      await tx
        .update(moderationFilterDictionaries)
        .set({
          status: "rolled_back",
          rolledBackAt: now,
          rollbackReason: reason,
          updatedAt: now,
        })
        .where(eq(moderationFilterDictionaries.id, current.id));

      const [restored] = await tx
        .update(moderationFilterDictionaries)
        .set({
          status: "active",
          activatedByUserId: actorSession.userId,
          activatedAt: now,
          updatedAt: now,
        })
        .where(eq(moderationFilterDictionaries.id, target.id))
        .returning();

      await recordAuditLog(tx, {
        category: "admin.moderation.dictionary_rolled_back",
        actorUserId: actorSession.userId,
        outcome: "success",
        requestId: ctx.requestId,
        sourceContext: "admin_moderation_policy",
        meta: {
          rolledBackDictionaryId: current.id,
          restoredDictionaryId: restored!.id,
          restoredVersionTag: restored!.versionTag,
          weakenedCriticalKeys,
          allowCriticalRuleRemoval: Boolean(options?.allowCriticalRuleRemoval),
          reason,
        },
      });

      return restored!;
    });
  }

  async listLinkAllowlist(
    actorSession: ValidatedSessionContext,
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "filters.dry_run" },
      ctx,
      now,
    );
    await this.ensureBuiltinLinkAllowlistSeeded();
    return this.dbHandle.db
      .select()
      .from(moderationLinkAllowlist)
      .orderBy(desc(moderationLinkAllowlist.isBuiltin), moderationLinkAllowlist.host);
  }

  async upsertLinkAllowlistEntry(
    actorSession: ValidatedSessionContext,
    input: {
      host: string;
      label: string;
      allowedPathPrefixes?: string[];
      disallowedPathPrefixes?: string[];
      allowedContexts?: LinkContextScope[];
      enabled?: boolean;
      reason: string;
    },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "filters.activate", requireStepUp: true },
      ctx,
      now,
    );

    const reason = input.reason.trim();
    if (reason.length < 5) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "REASON_REQUIRED",
        message: "A documented reason (>= 5 characters) is required for link allowlist changes.",
      });
    }

    const cleanHost = input.host.trim().toLowerCase();
    // Strictly reject IP literals, shorteners, discord invites, and invalid hosts from ever being added.
    if (
      !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(
        cleanHost,
      ) ||
      cleanHost.endsWith(".local") ||
      cleanHost.endsWith(".internal") ||
      cleanHost.includes("discord.gg") ||
      cleanHost === "bit.ly" ||
      cleanHost === "tinyurl.com"
    ) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_ALLOWLIST_HOST",
        message: "Host is invalid or prohibited from the external link allowlist.",
      });
    }

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [existing] = await tx
        .select()
        .from(moderationLinkAllowlist)
        .where(eq(moderationLinkAllowlist.host, cleanHost))
        .limit(1);

      let entry;
      if (existing) {
        const [updated] = await tx
          .update(moderationLinkAllowlist)
          .set({
            label: input.label.trim(),
            allowedPathPrefixes: input.allowedPathPrefixes ?? existing.allowedPathPrefixes,
            disallowedPathPrefixes: input.disallowedPathPrefixes ?? existing.disallowedPathPrefixes,
            allowedContexts: input.allowedContexts ?? existing.allowedContexts,
            enabled: input.enabled ?? existing.enabled,
            policyVersion: existing.policyVersion + 1,
            changeReason: reason,
            updatedByUserId: actorSession.userId,
            updatedAt: now,
          })
          .where(eq(moderationLinkAllowlist.id, existing.id))
          .returning();
        entry = updated!;
      } else {
        const [inserted] = await tx
          .insert(moderationLinkAllowlist)
          .values({
            host: cleanHost,
            label: input.label.trim(),
            allowedSchemes: ["https"],
            allowedPathPrefixes: input.allowedPathPrefixes ?? ["/"],
            disallowedPathPrefixes: input.disallowedPathPrefixes ?? [],
            allowedContexts: input.allowedContexts ?? [
              "general_ugc",
              "profile_social",
              "official_announcement",
            ],
            isBuiltin: false,
            enabled: input.enabled ?? true,
            policyVersion: 1,
            changeReason: reason,
            createdByUserId: actorSession.userId,
            updatedByUserId: actorSession.userId,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        entry = inserted!;
      }

      await recordAuditLog(tx, {
        category: "admin.moderation.link_allowlist_updated",
        actorUserId: actorSession.userId,
        outcome: "success",
        requestId: ctx.requestId,
        sourceContext: "admin_moderation_policy",
        meta: {
          entryId: entry.id,
          host: entry.host,
          enabled: entry.enabled,
          policyVersion: entry.policyVersion,
          reason,
        },
      });

      return entry;
    });
  }

  async setEmergencyPublishRestriction(
    actorSession: ValidatedSessionContext,
    active: boolean,
    reasonInput: string,
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "incidents.manage", requireStepUp: true },
      ctx,
      now,
    );

    const reason = reasonInput.trim();
    if (reason.length < 5) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "REASON_REQUIRED",
        message: "A documented reason (>= 5 characters) is required for emergency restrictions.",
      });
    }

    return withTransaction(this.dbHandle.db, async (tx) => {
      const value = {
        active,
        reason,
        updatedByUserId: actorSession.userId,
        updatedAt: now.toISOString(),
      };
      const [existing] = await tx
        .select()
        .from(platformSettings)
        .where(eq(platformSettings.key, EMERGENCY_PUBLISH_SETTING_KEY))
        .limit(1);

      if (existing) {
        await tx
          .update(platformSettings)
          .set({ value, updatedAt: now })
          .where(eq(platformSettings.key, EMERGENCY_PUBLISH_SETTING_KEY));
      } else {
        await tx.insert(platformSettings).values({
          key: EMERGENCY_PUBLISH_SETTING_KEY,
          value,
          updatedAt: now,
        });
      }

      await recordAuditLog(tx, {
        category: "admin.moderation.emergency_publish_restriction_updated",
        actorUserId: actorSession.userId,
        outcome: "success",
        requestId: ctx.requestId,
        sourceContext: "admin_moderation_policy",
        meta: { active, reason },
      });

      return value;
    });
  }
}
