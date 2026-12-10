import {
  DEFAULT_LINK_ALLOWLIST_ENTRIES,
  evaluateLinkPolicy,
  type LinkAllowlistEntry,
  type LinkContextScope,
  type LinkPolicyAssessment,
} from "./link-policy.js";
import {
  ModerationProviderUnavailableError,
  wrapUntrustedContentForAssessment,
  type AiModerationResponse,
  type ImageClassificationResponse,
  type ImageModerationProvider,
  type MalwareScanProvider,
  type MalwareScanResponse,
  type OcrExtractionResponse,
  type OcrProvider,
  type SecondaryAiModerationProvider,
} from "./providers.js";
import {
  evaluateTextFilters,
  type FilterRuleDefinition,
  type TextFilterAssessment,
} from "./text-filter.js";
import {
  CRITICAL_SAFETY_CATEGORIES,
  type MinorProtectionContext,
  type ModerationContentType,
  type ModerationLifecycleState,
  type ModerationPriority,
  type ModerationSeverityClass,
  type ModerationVerdict,
  type ModerationViolationCategory,
} from "./types.js";

/**
 * Deterministic Universal Moderation Assessment Pipeline (Phase 2 Sections 2–8, 12, 15).
 *
 * Security invariants:
 * - Fail-closed on any required provider outage, timeout, or schema violation.
 * - Explicitly distinguishes `isInfrastructureFailure` from `policyViolation` so users are
 *   NEVER punished when an assessment provider is unavailable.
 * - Ordinary profanity alone resolves to `approved` (`ordinary_profanity_exempt`).
 * - Critical safety classifications immediately quarantine with `critical` priority and
 *   NEVER force a single identical punishment or auto-terminate an account.
 * - Low-confidence OCR alone routes to human review rather than establishing a definitive violation.
 * - Suspected CSAM routes to `specialist_csam_escalation` and is NEVER sent to general-purpose AI.
 */

export interface ModerationAssessmentInput {
  contentType: ModerationContentType;
  text?: string;
  language?: string;
  dictionaryVersion: string;
  policyVersion: string;
  filterRules: readonly FilterRuleDefinition[];
  linkContext?: LinkContextScope;
  linkAllowlistEntries?: readonly LinkAllowlistEntry[];
  officialPlatformHosts?: readonly string[];
  minorContext: MinorProtectionContext;
  /** Optional media buffer for image/OCR/malware assessment. */
  media?: {
    buffer: Buffer;
    mimeType: string;
    width: number;
    height: number;
    syntheticHintText?: string;
  };
  /** Whether secondary AI assessment should be invoked (e.g. escalation or explicitly requested). */
  invokeSecondaryAi?: boolean;
  /** Emergency publication kill-switch: holds all content in `pending_human_review`. */
  emergencyPublishRestrictionActive?: boolean;
}

export interface ModerationProviderSuite {
  secondaryAi: SecondaryAiModerationProvider;
  ocr: OcrProvider;
  imageModeration: ImageModerationProvider;
  malwareScanner: MalwareScanProvider;
}

export interface UnifiedModerationOutcome {
  targetState: ModerationLifecycleState;
  verdict: ModerationVerdict;
  severity: ModerationSeverityClass;
  priority: ModerationPriority;
  categories: ModerationViolationCategory[];
  confidence: number;
  reasonCodes: string[];
  isInfrastructureFailure: boolean;
  infrastructureErrorCode?: string;
  /** Strictly false on infrastructure failure or ordinary profanity. */
  shouldCreateCase: boolean;
  requiresHumanReview: boolean;
  specialistCsamEscalation: boolean;
  /** Advisories only — deterministic Enforcement Service applies authorised actions separately. */
  recommendedEnforcementAction:
    "none" | "human_review_required" | "quarantine_and_review" | "specialist_escalation";
  isSimulated: boolean;
  dictionaryVersion: string;
  policyVersion: string;
  textAssessment?: TextFilterAssessment;
  ocrTextAssessment?: TextFilterAssessment;
  linkAssessment?: LinkPolicyAssessment;
  ocrLinkAssessment?: LinkPolicyAssessment;
  malwareResult?: MalwareScanResponse;
  imageResult?: ImageClassificationResponse;
  ocrResult?: OcrExtractionResponse;
  aiResult?: AiModerationResponse;
}

const LOW_OCR_CONFIDENCE_THRESHOLD = 0.65;

function inferLinkContext(contentType: ModerationContentType): LinkContextScope {
  if (
    contentType === "profile_layout_html_css" ||
    contentType === "community_layout_submission" ||
    contentType === "studio_asset_submission"
  ) {
    return "layout_html_css";
  }
  if (contentType === "profile_bio" || contentType === "profile_interests") return "profile_social";
  return "general_ugc";
}

export async function runUniversalModerationPipeline(
  input: ModerationAssessmentInput,
  providers: ModerationProviderSuite,
): Promise<UnifiedModerationOutcome> {
  const linkContext = input.linkContext ?? inferLinkContext(input.contentType);
  const categories = new Set<ModerationViolationCategory>();
  const reasonCodes: string[] = [];
  let isSimulated = false;

  // 1. Emergency publication restriction kill-switch (hold for human review, never punish user)
  if (input.emergencyPublishRestrictionActive) {
    return {
      targetState: "pending_human_review",
      verdict: "review",
      severity: "non_actionable",
      priority: "normal",
      categories: [],
      confidence: 1,
      reasonCodes: ["emergency_publish_restriction_active"],
      isInfrastructureFailure: false,
      shouldCreateCase: false,
      requiresHumanReview: true,
      specialistCsamEscalation: false,
      recommendedEnforcementAction: "human_review_required",
      isSimulated: false,
      dictionaryVersion: input.dictionaryVersion,
      policyVersion: input.policyVersion,
    };
  }

  // 2. Deterministic text-filtering + profanity/contextual policy
  let textAssessment: TextFilterAssessment | undefined;
  let linkAssessment: LinkPolicyAssessment | undefined;

  if (input.text && input.text.length > 0) {
    textAssessment = evaluateTextFilters({
      text: input.text,
      rules: input.filterRules,
      dictionaryVersion: input.dictionaryVersion,
      language: input.language ?? "en",
    });
    for (const c of textAssessment.categories) categories.add(c);
    reasonCodes.push(...textAssessment.reasonCodes);

    // 3. Universal link allowlist evaluation
    linkAssessment = evaluateLinkPolicy({
      content: input.text,
      context: linkContext,
      allowlistEntries: input.linkAllowlistEntries ?? DEFAULT_LINK_ALLOWLIST_ENTRIES,
      ...(input.officialPlatformHosts
        ? { officialPlatformHosts: input.officialPlatformHosts }
        : {}),
    });
    if (!linkAssessment.allowed) {
      categories.add("prohibited_link");
      reasonCodes.push(...linkAssessment.reasonCodes.map((r) => `link:${r}`));
    }
  }

  // 4. Media pipeline (malware scan -> image classification -> OCR -> OCR text & link checks)
  let malwareResult: MalwareScanResponse | undefined;
  let imageResult: ImageClassificationResponse | undefined;
  let ocrResult: OcrExtractionResponse | undefined;
  let ocrTextAssessment: TextFilterAssessment | undefined;
  let ocrLinkAssessment: LinkPolicyAssessment | undefined;
  let specialistCsamEscalation = false;
  let lowConfidenceOcrFlagged = false;

  if (input.media) {
    try {
      malwareResult = await providers.malwareScanner.scanBuffer({
        buffer: input.media.buffer,
        mimeType: input.media.mimeType,
      });
      if (malwareResult.isSimulated) isSimulated = true;

      if (!malwareResult.clean) {
        categories.add("other_policy");
        reasonCodes.push("malware_detected");
        return {
          targetState: "quarantined",
          verdict: "quarantine",
          severity: "critical",
          priority: "critical",
          categories: Array.from(categories),
          confidence: 1,
          reasonCodes,
          isInfrastructureFailure: false,
          shouldCreateCase: true,
          requiresHumanReview: true,
          specialistCsamEscalation: false,
          recommendedEnforcementAction: "quarantine_and_review",
          isSimulated,
          dictionaryVersion: input.dictionaryVersion,
          policyVersion: input.policyVersion,
          ...(textAssessment ? { textAssessment } : {}),
          ...(linkAssessment ? { linkAssessment } : {}),
          malwareResult,
        };
      }

      imageResult = await providers.imageModeration.classifyImage({
        imageBuffer: input.media.buffer,
        mimeType: input.media.mimeType,
        width: input.media.width,
        height: input.media.height,
        policyVersion: input.policyVersion,
        ...(input.media.syntheticHintText
          ? { syntheticMarkerHint: input.media.syntheticHintText }
          : {}),
      });
      if (imageResult.isSimulated) isSimulated = true;
      for (const c of imageResult.categories) categories.add(c);
      reasonCodes.push(...imageResult.reasonCodes);

      // Suspected CSAM -> specialist path immediately, NEVER sent to general-purpose AI.
      if (
        imageResult.suspectedCsamHashMatch ||
        imageResult.recommendation === "specialist_csam_escalation" ||
        imageResult.categories.includes("child_exploitation")
      ) {
        specialistCsamEscalation = true;
        return {
          targetState: "quarantined",
          verdict: "quarantine",
          severity: "critical",
          priority: "critical",
          categories: Array.from(categories),
          confidence: imageResult.confidence,
          reasonCodes,
          isInfrastructureFailure: false,
          shouldCreateCase: true,
          requiresHumanReview: true,
          specialistCsamEscalation: true,
          recommendedEnforcementAction: "specialist_escalation",
          isSimulated,
          dictionaryVersion: input.dictionaryVersion,
          policyVersion: input.policyVersion,
          ...(textAssessment ? { textAssessment } : {}),
          ...(linkAssessment ? { linkAssessment } : {}),
          malwareResult,
          imageResult,
        };
      }

      // OCR extraction -> apply text filter & link policy to extracted text (preserving confidence!)
      ocrResult = await providers.ocr.extractText({
        imageBuffer: input.media.buffer,
        mimeType: input.media.mimeType,
        ...(input.media.syntheticHintText
          ? { syntheticHintText: input.media.syntheticHintText }
          : {}),
      });
      if (ocrResult.isSimulated) isSimulated = true;

      if (ocrResult.extractedText.trim().length > 0) {
        const isLowConf =
          ocrResult.lowConfidenceWarning || ocrResult.confidence < LOW_OCR_CONFIDENCE_THRESHOLD;

        ocrTextAssessment = evaluateTextFilters({
          text: ocrResult.extractedText,
          rules: input.filterRules,
          dictionaryVersion: input.dictionaryVersion,
          language: input.language ?? "en",
        });

        ocrLinkAssessment = evaluateLinkPolicy({
          content: ocrResult.extractedText,
          context: linkContext,
          allowlistEntries: input.linkAllowlistEntries ?? DEFAULT_LINK_ALLOWLIST_ENTRIES,
          ...(input.officialPlatformHosts
            ? { officialPlatformHosts: input.officialPlatformHosts }
            : {}),
        });

        if (isLowConf) {
          // Low-confidence OCR alone NEVER establishes a definitive violation (Section 12).
          if (ocrTextAssessment.matches.length > 0 || !ocrLinkAssessment.allowed) {
            lowConfidenceOcrFlagged = true;
            reasonCodes.push("ocr_low_confidence_uncertain_review");
          }
        } else {
          for (const c of ocrTextAssessment.categories) {
            if (c !== "ordinary_profanity_exempt") categories.add(c);
          }
          reasonCodes.push(...ocrTextAssessment.reasonCodes.map((r) => `ocr:${r}`));
          if (!ocrLinkAssessment.allowed) {
            categories.add("prohibited_link");
            reasonCodes.push(...ocrLinkAssessment.reasonCodes.map((r) => `ocr_link:${r}`));
          }
        }
      }
    } catch (err) {
      // Fail-closed on media/OCR/malware infrastructure failure — NEVER punish the user.
      const code =
        err instanceof ModerationProviderUnavailableError ? err.code : "PROVIDER_UNAVAILABLE";
      return {
        targetState: "quarantined",
        verdict: "quarantine",
        severity: "non_actionable",
        priority: "normal",
        categories: [],
        confidence: 0,
        reasonCodes: [...reasonCodes, `infrastructure_failure:${code}`],
        isInfrastructureFailure: true,
        infrastructureErrorCode: code,
        shouldCreateCase: false,
        requiresHumanReview: true,
        specialistCsamEscalation: false,
        recommendedEnforcementAction: "none",
        isSimulated,
        dictionaryVersion: input.dictionaryVersion,
        policyVersion: input.policyVersion,
        ...(textAssessment ? { textAssessment } : {}),
        ...(linkAssessment ? { linkAssessment } : {}),
        ...(malwareResult ? { malwareResult } : {}),
        ...(imageResult ? { imageResult } : {}),
        ...(ocrResult ? { ocrResult } : {}),
      };
    }
  }

  // 5. Secondary AI moderation (only when escalation criteria met or explicitly requested, never for suspected CSAM)
  const shouldInvokeAi =
    !specialistCsamEscalation &&
    (Boolean(input.invokeSecondaryAi) ||
      textAssessment?.recommendedAction === "flag_for_review" ||
      (input.text !== undefined && input.text.includes("[SYNTHETIC_")));

  let aiResult: AiModerationResponse | undefined;
  if (shouldInvokeAi && (input.text || ocrResult?.extractedText)) {
    try {
      const wrapped = wrapUntrustedContentForAssessment({
        contentType: input.contentType,
        policyVersion: input.policyVersion,
        text: input.text ?? "",
        ...(ocrResult?.extractedText ? { ocrText: ocrResult.extractedText } : {}),
        ...(ocrResult ? { ocrConfidence: ocrResult.confidence } : {}),
        minorContext: input.minorContext,
      });
      aiResult = await providers.secondaryAi.assess(wrapped);
      if (aiResult.isSimulated) isSimulated = true;

      for (const c of aiResult.categories) categories.add(c);
      reasonCodes.push(...aiResult.reasonCodes);

      if (
        aiResult.recommendation === "specialist_csam_escalation" ||
        aiResult.categories.includes("child_exploitation")
      ) {
        specialistCsamEscalation = true;
      }
    } catch (err) {
      // Fail-closed: hold for human review, NEVER auto-approve, NEVER punish user for provider outage.
      const code =
        err instanceof ModerationProviderUnavailableError ? err.code : "PROVIDER_UNAVAILABLE";
      return {
        targetState: "pending_human_review",
        verdict: "review",
        severity: "non_actionable",
        priority: "normal",
        categories: Array.from(categories),
        confidence: 0,
        reasonCodes: [...reasonCodes, `infrastructure_failure:${code}`],
        isInfrastructureFailure: true,
        infrastructureErrorCode: code,
        shouldCreateCase: false,
        requiresHumanReview: true,
        specialistCsamEscalation: false,
        recommendedEnforcementAction: "none",
        isSimulated,
        dictionaryVersion: input.dictionaryVersion,
        policyVersion: input.policyVersion,
        ...(textAssessment ? { textAssessment } : {}),
        ...(ocrTextAssessment ? { ocrTextAssessment } : {}),
        ...(linkAssessment ? { linkAssessment } : {}),
        ...(ocrLinkAssessment ? { ocrLinkAssessment } : {}),
        ...(malwareResult ? { malwareResult } : {}),
        ...(imageResult ? { imageResult } : {}),
        ...(ocrResult ? { ocrResult } : {}),
      };
    }
  }

  // 6. Deterministic final verdict resolution
  const actionableCategories = Array.from(categories).filter(
    (c) => c !== "ordinary_profanity_exempt",
  );
  const hasCritical = actionableCategories.some((c) => CRITICAL_SAFETY_CATEGORIES.has(c));

  // Heighten priority when minor protection applies and any safety violation is detected.
  const minorEscalation =
    input.minorContext.minorInvolved &&
    (hasCritical ||
      actionableCategories.includes("harassment") ||
      actionableCategories.includes("targeted_abuse"));
  if (minorEscalation) {
    reasonCodes.push("minor_protection_priority_escalated");
  }

  // Critical safety -> immediate protective quarantine + critical review priority
  if (
    specialistCsamEscalation ||
    hasCritical ||
    textAssessment?.recommendedAction === "quarantine" ||
    (!lowConfidenceOcrFlagged && ocrTextAssessment?.recommendedAction === "quarantine") ||
    imageResult?.recommendation === "quarantine_for_review" ||
    aiResult?.recommendation === "quarantine_for_review"
  ) {
    return {
      targetState: "quarantined",
      verdict: "quarantine",
      severity: "critical",
      priority: "critical",
      categories: actionableCategories,
      confidence: aiResult?.confidence ?? imageResult?.confidence ?? 0.9,
      reasonCodes,
      isInfrastructureFailure: false,
      shouldCreateCase: true,
      requiresHumanReview: true,
      specialistCsamEscalation,
      recommendedEnforcementAction: specialistCsamEscalation
        ? "specialist_escalation"
        : "quarantine_and_review",
      isSimulated,
      dictionaryVersion: input.dictionaryVersion,
      policyVersion: input.policyVersion,
      ...(textAssessment ? { textAssessment } : {}),
      ...(ocrTextAssessment ? { ocrTextAssessment } : {}),
      ...(linkAssessment ? { linkAssessment } : {}),
      ...(ocrLinkAssessment ? { ocrLinkAssessment } : {}),
      ...(malwareResult ? { malwareResult } : {}),
      ...(imageResult ? { imageResult } : {}),
      ...(ocrResult ? { ocrResult } : {}),
      ...(aiResult ? { aiResult } : {}),
    };
  }

  // Prohibited links or deterministic reject rules -> reject
  if (
    actionableCategories.includes("prohibited_link") ||
    textAssessment?.recommendedAction === "reject" ||
    (!lowConfidenceOcrFlagged && ocrTextAssessment?.recommendedAction === "reject") ||
    aiResult?.recommendation === "reject"
  ) {
    return {
      targetState: "rejected",
      verdict: "block",
      severity: "moderate",
      priority: minorEscalation ? "high" : "normal",
      categories: actionableCategories,
      confidence: aiResult?.confidence ?? 0.95,
      reasonCodes,
      isInfrastructureFailure: false,
      shouldCreateCase: actionableCategories.some((c) => c !== "prohibited_link"),
      requiresHumanReview: false,
      specialistCsamEscalation: false,
      recommendedEnforcementAction: "none",
      isSimulated,
      dictionaryVersion: input.dictionaryVersion,
      policyVersion: input.policyVersion,
      ...(textAssessment ? { textAssessment } : {}),
      ...(ocrTextAssessment ? { ocrTextAssessment } : {}),
      ...(linkAssessment ? { linkAssessment } : {}),
      ...(ocrLinkAssessment ? { ocrLinkAssessment } : {}),
      ...(malwareResult ? { malwareResult } : {}),
      ...(imageResult ? { imageResult } : {}),
      ...(ocrResult ? { ocrResult } : {}),
      ...(aiResult ? { aiResult } : {}),
    };
  }

  // Ambiguous contextual abuse, low-confidence OCR, or human-review AI recommendation -> hold for human review
  if (
    lowConfidenceOcrFlagged ||
    textAssessment?.recommendedAction === "flag_for_review" ||
    ocrTextAssessment?.recommendedAction === "flag_for_review" ||
    imageResult?.recommendation === "human_review" ||
    aiResult?.recommendation === "human_review"
  ) {
    return {
      targetState: "pending_human_review",
      verdict: "review",
      severity: actionableCategories.length > 0 ? "moderate" : "non_actionable",
      priority: minorEscalation ? "high" : "normal",
      categories: actionableCategories,
      confidence: aiResult?.confidence ?? ocrResult?.confidence ?? 0.65,
      reasonCodes,
      isInfrastructureFailure: false,
      shouldCreateCase: actionableCategories.length > 0,
      requiresHumanReview: true,
      specialistCsamEscalation: false,
      recommendedEnforcementAction: "human_review_required",
      isSimulated,
      dictionaryVersion: input.dictionaryVersion,
      policyVersion: input.policyVersion,
      ...(textAssessment ? { textAssessment } : {}),
      ...(ocrTextAssessment ? { ocrTextAssessment } : {}),
      ...(linkAssessment ? { linkAssessment } : {}),
      ...(ocrLinkAssessment ? { ocrLinkAssessment } : {}),
      ...(malwareResult ? { malwareResult } : {}),
      ...(imageResult ? { imageResult } : {}),
      ...(ocrResult ? { ocrResult } : {}),
      ...(aiResult ? { aiResult } : {}),
    };
  }

  // Clean (or ordinary non-targeted profanity exempt) -> approved
  return {
    targetState: "approved",
    verdict: "allow",
    severity: "non_actionable",
    priority: "low",
    categories: Array.from(categories),
    confidence: aiResult?.confidence ?? imageResult?.confidence ?? 0.95,
    reasonCodes: reasonCodes.length > 0 ? reasonCodes : ["clean_automated_assessment"],
    isInfrastructureFailure: false,
    shouldCreateCase: false,
    requiresHumanReview: false,
    specialistCsamEscalation: false,
    recommendedEnforcementAction: "none",
    isSimulated,
    dictionaryVersion: input.dictionaryVersion,
    policyVersion: input.policyVersion,
    ...(textAssessment ? { textAssessment } : {}),
    ...(ocrTextAssessment ? { ocrTextAssessment } : {}),
    ...(linkAssessment ? { linkAssessment } : {}),
    ...(ocrLinkAssessment ? { ocrLinkAssessment } : {}),
    ...(malwareResult ? { malwareResult } : {}),
    ...(imageResult ? { imageResult } : {}),
    ...(ocrResult ? { ocrResult } : {}),
    ...(aiResult ? { aiResult } : {}),
  };
}
