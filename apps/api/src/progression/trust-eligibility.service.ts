import type { ServerConfig } from "@retro-social/config";
import {
  communities,
  communityConfig,
  communityMembers,
  computeEffectiveAgePermissions,
  featureUnlockRules,
  progressionFraudSignals,
  userAgeState,
  userProgressionState,
  users,
  type AgeAssuranceStatus,
  type AgeBand,
  type AgeEligibility,
} from "@retro-social/db";
import { and, asc, desc, eq, inArray, ne, sql, type DbHandle } from "@retro-social/db/client";
import { AccountEnforcementService } from "../safety/account-enforcement.service.js";
import { ProgressionLedgerService } from "./progression-ledger.service.js";

export interface EligibilityCheckItem {
  code: string;
  label: string;
  passed: boolean;
  message: string;
}

export interface FeatureEligibilityEvaluation {
  unlockKey: string;
  name: string;
  description: string;
  eligible: boolean;
  approvedForProduction: boolean;
  currentLevel: number;
  requiredLevel: number;
  accountAgeDays: number;
  requiredAccountAgeDays: number;
  checks: EligibilityCheckItem[];
  reasons: Array<{ code: string; message: string }>;
  limits?: {
    minAccountAgeDays: number;
    maxOwnedCommunitiesPerUser: number;
    currentOwnedCount: number;
    minCreationLevel: number;
  };
}

export class TrustEligibilityService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly config: ServerConfig,
    private readonly enforcementService: AccountEnforcementService,
    private readonly ledgerService: ProgressionLedgerService,
  ) {}

  async evaluateFeature(
    userId: string,
    unlockKey: string,
    now: Date = new Date(),
  ): Promise<FeatureEligibilityEvaluation> {
    await this.ledgerService.ensureSeeded();

    const [[rule], [u], [ageRow], [progRow], [severeFraud], [commCfg]] = await Promise.all([
      this.dbHandle.db
        .select()
        .from(featureUnlockRules)
        .where(eq(featureUnlockRules.unlockKey, unlockKey))
        .limit(1),
      this.dbHandle.db
        .select({
          accountStatus: users.accountStatus,
          emailVerifiedAt: users.emailVerifiedAt,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1),
      this.dbHandle.db.select().from(userAgeState).where(eq(userAgeState.userId, userId)).limit(1),
      this.dbHandle.db
        .select()
        .from(userProgressionState)
        .where(eq(userProgressionState.userId, userId))
        .limit(1),
      this.dbHandle.db
        .select({ id: progressionFraudSignals.id })
        .from(progressionFraudSignals)
        .where(
          and(
            eq(progressionFraudSignals.userId, userId),
            eq(progressionFraudSignals.status, "open"),
            inArray(progressionFraudSignals.severity, ["high", "critical"]),
          ),
        )
        .limit(1),
      this.dbHandle.db
        .select()
        .from(communityConfig)
        .where(eq(communityConfig.isActive, true))
        .orderBy(desc(communityConfig.version))
        .limit(1),
    ]);

    const currentLevel = progRow?.currentLevel ?? 1;
    const accountAgeDays = u
      ? Math.max(0, Math.floor((now.getTime() - u.createdAt.getTime()) / 86_400_000))
      : 0;

    const isCommunityCreate = unlockKey === "community.create";
    const requiredLevel = isCommunityCreate
      ? Math.max(rule?.minLevel ?? 5, commCfg?.minCreationLevel ?? 5)
      : (rule?.minLevel ?? 1);
    const requiredAgeDays = isCommunityCreate
      ? Math.max(rule?.minAccountAgeDays ?? 14, commCfg?.minAccountAgeDays ?? 0)
      : (rule?.minAccountAgeDays ?? 0);

    const checks: EligibilityCheckItem[] = [];
    const reasons: Array<{ code: string; message: string }> = [];

    const addCheck = (code: string, label: string, passed: boolean, message: string) => {
      checks.push({ code, label, passed, message });
      if (!passed) {
        reasons.push({ code, message });
      }
    };

    const ruleEnabled = Boolean(rule && rule.isEnabled);
    if (!ruleEnabled) {
      addCheck(
        "FEATURE_UNLOCK_RULE_DISABLED",
        "Feature rule enabled",
        false,
        "This trust-gated feature is currently disabled by site configuration.",
      );
    }

    const appEnv = this.config.public.appEnv;
    const isProdOrStaging = appEnv === "production" || appEnv === "staging";
    const approvedForProduction = isCommunityCreate
      ? Boolean(rule?.approvedForProduction && commCfg?.progressionApprovedForProduction)
      : Boolean(rule?.approvedForProduction);

    if (isProdOrStaging && !approvedForProduction) {
      addCheck(
        "PROGRESSION_CONFIG_UNAPPROVED",
        "Production launch approval",
        false,
        "Progression thresholds for this feature have not yet been approved for production launch.",
      );
    }

    const accountActive = Boolean(u && u.accountStatus === "active");
    addCheck(
      "ACCOUNT_NOT_ACTIVE",
      "Account in good standing",
      accountActive,
      accountActive
        ? "Account is active and in good standing."
        : "Your account must be active and in good standing.",
    );

    if (!rule || rule.requireEmailVerified) {
      const verified = Boolean(u?.emailVerifiedAt);
      addCheck(
        "EMAIL_VERIFICATION_REQUIRED",
        "Verified email address",
        verified,
        verified
          ? "Email address is verified."
          : "Verify your email address before unlocking this feature.",
      );
    }

    if (requiredAgeDays > 0) {
      const ageOk = accountAgeDays >= requiredAgeDays;
      addCheck(
        "ACCOUNT_AGE_TOO_NEW",
        `Account age (${requiredAgeDays}+ days)`,
        ageOk,
        ageOk
          ? `Account age is ${accountAgeDays} days.`
          : `Account must be at least ${requiredAgeDays} days old (currently ${accountAgeDays} days).`,
      );
    }

    let ageAllowed = false;
    if (ageRow) {
      const evaluated = computeEffectiveAgePermissions(
        {
          dateOfBirth: ageRow.dateOfBirth,
          ageEligibility: ageRow.ageEligibility as AgeEligibility,
          ageBand: ageRow.ageBand as AgeBand,
          ageAssuranceStatus: ageRow.ageAssuranceStatus as AgeAssuranceStatus,
          ageAssuranceConfidence:
            ageRow.ageAssuranceConfidence === null ? null : Number(ageRow.ageAssuranceConfidence),
          verifiedAssuranceRecordId: ageRow.verifiedAssuranceRecordId,
          manualAgeLock: ageRow.manualAgeLock,
          ageRestrictions: ageRow.ageRestrictions,
        },
        now,
      );
      if (rule?.requireAdultEligibility) {
        ageAllowed =
          evaluated.evaluated.ageEligibility === "eligible_16_plus" &&
          evaluated.evaluated.ageBand === "adult" &&
          evaluated.evaluated.ageAssuranceStatus === "verified" &&
          evaluated.effective.allowAdultCapabilities === true;
      } else {
        ageAllowed = evaluated.evaluated.ageEligibility === "eligible_16_plus";
      }
    }
    addCheck(
      "AGE_ELIGIBILITY_REQUIRED",
      rule?.requireAdultEligibility ? "Adult age eligibility" : "Age eligibility (16+)",
      ageAllowed,
      ageAllowed
        ? "Age eligibility requirements met."
        : "Age eligibility is required to use this feature.",
    );

    if (isCommunityCreate) {
      let capabilityAllowed = true;
      try {
        await this.enforcementService.assertCapabilityAllowed(userId, "groups", now);
      } catch {
        capabilityAllowed = false;
      }
      addCheck(
        "GROUPS_CAPABILITY_RESTRICTED",
        "No active community restrictions",
        capabilityAllowed,
        capabilityAllowed
          ? "No active enforcement restrictions."
          : "Your account is currently restricted from creating or managing communities.",
      );
    }

    const fraudActive = Boolean(
      (progRow?.fraudRestrictedUntil && progRow.fraudRestrictedUntil > now) || severeFraud,
    );
    addCheck(
      "PROGRESSION_FRAUD_HOLD",
      "No progression hold or open severe fraud flag",
      !fraudActive,
      !fraudActive
        ? "Progression standing is clear."
        : "Account progression is currently under review or hold.",
    );

    const levelMet = currentLevel >= requiredLevel;
    addCheck(
      "PROGRESSION_LEVEL_TOO_LOW",
      `Community Level ${requiredLevel}+`,
      levelMet,
      levelMet
        ? `Level ${currentLevel} meets Level ${requiredLevel} requirement.`
        : `Reach Level ${requiredLevel} through genuine community participation (currently Level ${currentLevel}).`,
    );

    let limits: FeatureEligibilityEvaluation["limits"];
    if (isCommunityCreate) {
      const maxOwned = commCfg?.maxOwnedCommunitiesPerUser ?? 3;
      const [ownedRow] = await this.dbHandle.db
        .select({ count: sql<number>`count(*)::int` })
        .from(communityMembers)
        .innerJoin(communities, eq(communities.id, communityMembers.communityId))
        .where(
          and(
            eq(communityMembers.userId, userId),
            eq(communityMembers.role, "owner"),
            eq(communityMembers.status, "active"),
            ne(communities.status, "removed"),
          ),
        );
      const currentOwnedCount = ownedRow?.count ?? 0;
      const capOk = currentOwnedCount < maxOwned;
      addCheck(
        "OWNED_COMMUNITIES_LIMIT_REACHED",
        `Owned communities limit (${currentOwnedCount}/${maxOwned})`,
        capOk,
        capOk
          ? `You own ${currentOwnedCount} of ${maxOwned} allowed communities.`
          : `You have reached the maximum of ${maxOwned} owned communities.`,
      );

      limits = {
        minAccountAgeDays: requiredAgeDays,
        maxOwnedCommunitiesPerUser: maxOwned,
        currentOwnedCount,
        minCreationLevel: requiredLevel,
      };
    }

    return {
      unlockKey,
      name: rule?.name ?? unlockKey,
      description: rule?.description ?? "",
      eligible: reasons.length === 0,
      approvedForProduction,
      currentLevel,
      requiredLevel,
      accountAgeDays,
      requiredAccountAgeDays: requiredAgeDays,
      checks,
      reasons,
      ...(limits ? { limits } : {}),
    };
  }

  async evaluateAllFeaturesForUser(
    userId: string,
    now: Date = new Date(),
  ): Promise<FeatureEligibilityEvaluation[]> {
    await this.ledgerService.ensureSeeded();
    const rules = await this.dbHandle.db
      .select({ unlockKey: featureUnlockRules.unlockKey })
      .from(featureUnlockRules)
      .orderBy(asc(featureUnlockRules.minLevel));

    const results: FeatureEligibilityEvaluation[] = [];
    for (const r of rules) {
      results.push(await this.evaluateFeature(userId, r.unlockKey, now));
    }
    return results;
  }
}
