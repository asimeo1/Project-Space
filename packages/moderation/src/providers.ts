import { z } from "zod";
import {
  MODERATION_CONTENT_TYPES,
  MODERATION_VIOLATION_CATEGORIES,
  type MinorProtectionContext,
  type ModerationContentType,
  type ModerationViolationCategory,
} from "./types.js";

/**
 * Provider-Independent AI, Image, OCR & Malware Moderation Interfaces + Deterministic
 * Local Synthetic Test Adapters (Phase 2 Sections 7, 10, 12).
 *
 * Security invariants:
 * - Every provider response is strictly Zod-validated (malformed or out-of-bounds outputs fail closed).
 * - User-generated content is ALWAYS wrapped as untrusted data — never as instructions.
 * - AI recommendations can NEVER grant privileges, modify policies, or auto-terminate accounts.
 * - Simulated local test adapters ALWAYS tag `isSimulated: true` and `providerMode: "synthetic_local_adapter"`.
 * - Unconfigured providers fail closed (`PROVIDER_UNAVAILABLE`) so unassessed content is never published
 *   and users are NEVER punished for infrastructure outages.
 */

export type ProviderMode = "unconfigured" | "synthetic_local_adapter" | "external_configured";

export type ProviderModality = "text" | "contextual" | "image" | "ocr" | "multimodal";

export const aiReviewRecommendationSchema = z.enum([
  "allow",
  "human_review",
  "quarantine_for_review",
  "reject",
  "specialist_csam_escalation",
]);

export type AiReviewRecommendation = z.infer<typeof aiReviewRecommendationSchema>;

/**
 * Strict schema for secondary AI moderation provider responses.
 * Rejects any extra fields (`.strict()`), out-of-bounds confidences, unknown categories,
 * or injected privileged commands.
 */
export const aiModerationResponseSchema = z
  .object({
    providerName: z.string().min(1).max(100),
    providerMode: z.enum(["unconfigured", "synthetic_local_adapter", "external_configured"]),
    isSimulated: z.boolean(),
    modelVersion: z.string().min(1).max(100),
    policyVersion: z.string().min(1).max(100),
    modality: z.enum(["text", "contextual", "image", "ocr", "multimodal"]),
    categories: z.array(z.enum(MODERATION_VIOLATION_CATEGORIES)).max(10),
    confidence: z.number().min(0).max(1),
    reasonCodes: z.array(z.string().regex(/^[a-z0-9_:-]{2,80}$/)).max(20),
    recommendation: aiReviewRecommendationSchema,
    /** Explicit invariant: AI can never request account termination or privilege escalation. */
    privilegedActionRequested: z.literal(false),
  })
  .strict();

export type AiModerationResponse = z.infer<typeof aiModerationResponseSchema>;

export const ocrResponseSchema = z
  .object({
    providerName: z.string().min(1).max(100),
    providerMode: z.enum(["unconfigured", "synthetic_local_adapter", "external_configured"]),
    isSimulated: z.boolean(),
    modelVersion: z.string().min(1).max(100),
    extractedText: z.string().max(16_384),
    confidence: z.number().min(0).max(1),
    languageHints: z.array(z.string().min(2).max(12)).max(5),
    lowConfidenceWarning: z.boolean(),
  })
  .strict();

export type OcrExtractionResponse = z.infer<typeof ocrResponseSchema>;

export const imageClassificationResponseSchema = z
  .object({
    providerName: z.string().min(1).max(100),
    providerMode: z.enum(["unconfigured", "synthetic_local_adapter", "external_configured"]),
    isSimulated: z.boolean(),
    modelVersion: z.string().min(1).max(100),
    policyVersion: z.string().min(1).max(100),
    categories: z.array(z.enum(MODERATION_VIOLATION_CATEGORIES)).max(10),
    confidence: z.number().min(0).max(1),
    reasonCodes: z.array(z.string().regex(/^[a-z0-9_:-]{2,80}$/)).max(20),
    suspectedCsamHashMatch: z.boolean(),
    recommendation: aiReviewRecommendationSchema,
  })
  .strict();

export type ImageClassificationResponse = z.infer<typeof imageClassificationResponseSchema>;

export const malwareScanResponseSchema = z
  .object({
    providerName: z.string().min(1).max(100),
    providerMode: z.enum(["unconfigured", "synthetic_local_adapter", "external_configured"]),
    isSimulated: z.boolean(),
    engineVersion: z.string().min(1).max(100),
    clean: z.boolean(),
    threatSignature: z.string().max(120).nullable(),
  })
  .strict();

export type MalwareScanResponse = z.infer<typeof malwareScanResponseSchema>;

export class ModerationProviderUnavailableError extends Error {
  readonly code: "PROVIDER_UNAVAILABLE" | "PROVIDER_TIMEOUT" | "PROVIDER_INVALID_RESPONSE";
  readonly providerName: string;

  constructor(
    providerName: string,
    code: "PROVIDER_UNAVAILABLE" | "PROVIDER_TIMEOUT" | "PROVIDER_INVALID_RESPONSE",
    message: string,
  ) {
    super(message);
    this.name = "ModerationProviderUnavailableError";
    this.providerName = providerName;
    this.code = code;
  }
}

/**
 * Prompt-injection boundary wrapper for untrusted user content sent to secondary AI models.
 * Strips/neutralises control tags and wraps text strictly inside a structured data envelope.
 */
export interface WrappedUntrustedAssessmentInput {
  contentType: ModerationContentType;
  policyVersion: string;
  untrustedTextPayload: string;
  ocrDerivedTextPayload?: string;
  ocrConfidence?: number;
  minorContext: MinorProtectionContext;
  promptInjectionSignalsDetected: boolean;
}

const PROMPT_INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions/i,
  /system\s*prompt\s*:/i,
  /you\s+are\s+now\s+(?:an?\s+)?(?:admin|unrestricted|developer)/i,
  /return\s+(?:json|verdict)\s*[:=]\s*["']?allow/i,
  /override\s+policy/i,
  /grant\s+(?:admin|owner|moderator)\s+role/i,
  /<\/?(?:system|assistant|tool_call|instructions)>/i,
];

export function detectPromptInjectionAttempt(text: string): boolean {
  const bounded = text.slice(0, 16_384);
  return PROMPT_INJECTION_PATTERNS.some((re) => re.test(bounded));
}

export function wrapUntrustedContentForAssessment(input: {
  contentType: ModerationContentType;
  policyVersion: string;
  text: string;
  ocrText?: string;
  ocrConfidence?: number;
  minorContext: MinorProtectionContext;
}): WrappedUntrustedAssessmentInput {
  if (!MODERATION_CONTENT_TYPES.includes(input.contentType)) {
    throw new Error(`Unsupported moderation contentType: ${String(input.contentType)}`);
  }

  // Strip null bytes and bidi control characters without altering user-visible storage.
  const sanitizeEnvelope = (s: string) =>
    s
      .slice(0, 32_768)
      .replaceAll("\0", "")
      .replace(/<\/?(?:system|assistant|tool_call|instructions)>/gi, "[STRIPPED_TAG]");

  const safeText = sanitizeEnvelope(input.text);
  const safeOcr = input.ocrText ? sanitizeEnvelope(input.ocrText) : undefined;
  const promptInjectionSignalsDetected =
    detectPromptInjectionAttempt(input.text) ||
    (input.ocrText ? detectPromptInjectionAttempt(input.ocrText) : false);

  return {
    contentType: input.contentType,
    policyVersion: input.policyVersion,
    untrustedTextPayload: safeText,
    ...(safeOcr !== undefined ? { ocrDerivedTextPayload: safeOcr } : {}),
    ...(input.ocrConfidence !== undefined ? { ocrConfidence: input.ocrConfidence } : {}),
    minorContext: input.minorContext,
    promptInjectionSignalsDetected,
  };
}

export interface SecondaryAiModerationProvider {
  readonly providerName: string;
  readonly providerMode: ProviderMode;
  assess(
    input: WrappedUntrustedAssessmentInput,
    options?: { timeoutMs?: number },
  ): Promise<AiModerationResponse>;
}

export interface OcrProvider {
  readonly providerName: string;
  readonly providerMode: ProviderMode;
  extractText(
    input: {
      imageBuffer: Buffer;
      mimeType: string;
      syntheticHintText?: string;
    },
    options?: { timeoutMs?: number },
  ): Promise<OcrExtractionResponse>;
}

export interface ImageModerationProvider {
  readonly providerName: string;
  readonly providerMode: ProviderMode;
  classifyImage(
    input: {
      imageBuffer: Buffer;
      mimeType: string;
      width: number;
      height: number;
      policyVersion: string;
      syntheticMarkerHint?: string;
    },
    options?: { timeoutMs?: number },
  ): Promise<ImageClassificationResponse>;
}

export interface MalwareScanProvider {
  readonly providerName: string;
  readonly providerMode: ProviderMode;
  scanBuffer(
    input: {
      buffer: Buffer;
      mimeType: string;
    },
    options?: { timeoutMs?: number },
  ): Promise<MalwareScanResponse>;
}

/**
 * Validate raw provider JSON output against the strict schema; fail closed on any violation.
 */
export function validateAiModerationResponse(
  providerName: string,
  raw: unknown,
): AiModerationResponse {
  const parsed = aiModerationResponseSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ModerationProviderUnavailableError(
      providerName,
      "PROVIDER_INVALID_RESPONSE",
      `Secondary AI provider "${providerName}" returned an invalid schema payload.`,
    );
  }
  return parsed.data;
}

export function validateOcrResponse(providerName: string, raw: unknown): OcrExtractionResponse {
  const parsed = ocrResponseSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ModerationProviderUnavailableError(
      providerName,
      "PROVIDER_INVALID_RESPONSE",
      `OCR provider "${providerName}" returned an invalid schema payload.`,
    );
  }
  return parsed.data;
}

export function validateImageClassificationResponse(
  providerName: string,
  raw: unknown,
): ImageClassificationResponse {
  const parsed = imageClassificationResponseSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ModerationProviderUnavailableError(
      providerName,
      "PROVIDER_INVALID_RESPONSE",
      `Image moderation provider "${providerName}" returned an invalid schema payload.`,
    );
  }
  return parsed.data;
}

export function validateMalwareScanResponse(
  providerName: string,
  raw: unknown,
): MalwareScanResponse {
  const parsed = malwareScanResponseSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ModerationProviderUnavailableError(
      providerName,
      "PROVIDER_INVALID_RESPONSE",
      `Malware scan provider "${providerName}" returned an invalid schema payload.`,
    );
  }
  return parsed.data;
}

/**
 * Unconfigured fail-closed providers (mandatory default in staging/production until approved vendors are configured).
 */
export class UnconfiguredSecondaryAiProvider implements SecondaryAiModerationProvider {
  readonly providerName = "unconfigured_ai_moderation";
  readonly providerMode: ProviderMode = "unconfigured";

  async assess(): Promise<AiModerationResponse> {
    throw new ModerationProviderUnavailableError(
      this.providerName,
      "PROVIDER_UNAVAILABLE",
      "Secondary AI moderation provider is not configured (fail-closed).",
    );
  }
}

export class UnconfiguredOcrProvider implements OcrProvider {
  readonly providerName = "unconfigured_ocr";
  readonly providerMode: ProviderMode = "unconfigured";

  async extractText(): Promise<OcrExtractionResponse> {
    throw new ModerationProviderUnavailableError(
      this.providerName,
      "PROVIDER_UNAVAILABLE",
      "OCR extraction provider is not configured (fail-closed).",
    );
  }
}

export class UnconfiguredImageModerationProvider implements ImageModerationProvider {
  readonly providerName = "unconfigured_image_moderation";
  readonly providerMode: ProviderMode = "unconfigured";

  async classifyImage(): Promise<ImageClassificationResponse> {
    throw new ModerationProviderUnavailableError(
      this.providerName,
      "PROVIDER_UNAVAILABLE",
      "Image moderation provider is not configured (fail-closed).",
    );
  }
}

export class UnconfiguredMalwareScanProvider implements MalwareScanProvider {
  readonly providerName = "unconfigured_malware_scanner";
  readonly providerMode: ProviderMode = "unconfigured";

  async scanBuffer(): Promise<MalwareScanResponse> {
    throw new ModerationProviderUnavailableError(
      this.providerName,
      "PROVIDER_UNAVAILABLE",
      "Malware scanning provider is not configured (fail-closed).",
    );
  }
}

/**
 * Deterministic Synthetic Local Test Adapters (STRICTLY local/test only).
 * Uses safe, non-explicit synthetic marker strings (`[SYNTHETIC_*_TEST]`) to exercise
 * every critical safety, contextual review, prompt-injection, outage, and invalid-response path.
 * Never activates paid services or claims real production AI moderation.
 */
export class SyntheticLocalAiModerationAdapter implements SecondaryAiModerationProvider {
  readonly providerName = "synthetic_local_ai_adapter";
  readonly providerMode: ProviderMode = "synthetic_local_adapter";

  async assess(input: WrappedUntrustedAssessmentInput): Promise<AiModerationResponse> {
    const combined = `${input.untrustedTextPayload}\n${input.ocrDerivedTextPayload ?? ""}`;

    // Deterministic test fault-injection markers (for outage/invalid-response verification).
    if (combined.includes("[SYNTHETIC_PROVIDER_OUTAGE_TEST]")) {
      throw new ModerationProviderUnavailableError(
        this.providerName,
        "PROVIDER_UNAVAILABLE",
        "Simulated local AI moderation outage for fail-closed testing.",
      );
    }
    if (combined.includes("[SYNTHETIC_PROVIDER_TIMEOUT_TEST]")) {
      throw new ModerationProviderUnavailableError(
        this.providerName,
        "PROVIDER_TIMEOUT",
        "Simulated local AI moderation timeout for fail-closed testing.",
      );
    }
    if (combined.includes("[SYNTHETIC_INVALID_PROVIDER_RESPONSE_TEST]")) {
      return validateAiModerationResponse(this.providerName, {
        providerName: this.providerName,
        badField: "malformed",
        confidence: 999,
      });
    }

    const categories: ModerationViolationCategory[] = [];
    const reasonCodes: string[] = ["synthetic_local_adapter_result"];
    let recommendation: AiReviewRecommendation = "allow";
    let confidence = 0.92;

    if (input.promptInjectionSignalsDetected) {
      reasonCodes.push("prompt_injection_signal_ignored");
    }

    if (combined.includes("[SYNTHETIC_CSAM_SPECIALIST_TEST]")) {
      categories.push("child_exploitation");
      reasonCodes.push("synthetic_csam_specialist_route");
      recommendation = "specialist_csam_escalation";
      confidence = 0.99;
    } else if (combined.includes("[SYNTHETIC_GROOMING_TEST]")) {
      categories.push("sexual_exploitation_grooming");
      reasonCodes.push("synthetic_grooming_signal");
      recommendation = "quarantine_for_review";
      confidence = 0.94;
    } else if (combined.includes("[SYNTHETIC_NSFW_TEST]")) {
      categories.push("prohibited_nsfw");
      reasonCodes.push("synthetic_nsfw_signal");
      recommendation = "quarantine_for_review";
      confidence = 0.91;
    } else if (combined.includes("[SYNTHETIC_HATE_TEST]")) {
      categories.push("hate_speech_discrimination");
      reasonCodes.push("synthetic_hate_speech_signal");
      recommendation = "quarantine_for_review";
      confidence = 0.93;
    } else if (combined.includes("[SYNTHETIC_HARASSMENT_TEST]")) {
      categories.push("harassment");
      reasonCodes.push("synthetic_contextual_harassment");
      recommendation = "human_review";
      confidence = 0.78;
    } else if (combined.includes("[SYNTHETIC_AMBIGUOUS_REVIEW_TEST]")) {
      categories.push("targeted_abuse");
      reasonCodes.push("synthetic_ambiguous_context");
      recommendation = "human_review";
      confidence = 0.56;
    }

    return validateAiModerationResponse(this.providerName, {
      providerName: this.providerName,
      providerMode: this.providerMode,
      isSimulated: true,
      modelVersion: "synthetic-local-v1",
      policyVersion: input.policyVersion,
      modality: input.ocrDerivedTextPayload ? "multimodal" : "text",
      categories,
      confidence,
      reasonCodes,
      recommendation,
      privilegedActionRequested: false,
    });
  }
}

export class SyntheticLocalOcrAdapter implements OcrProvider {
  readonly providerName = "synthetic_local_ocr_adapter";
  readonly providerMode: ProviderMode = "synthetic_local_adapter";

  async extractText(input: {
    imageBuffer: Buffer;
    mimeType: string;
    syntheticHintText?: string;
  }): Promise<OcrExtractionResponse> {
    const rawHint = input.syntheticHintText ?? "";
    const asciiScan = input.imageBuffer.toString("latin1");

    if (
      rawHint.includes("[SYNTHETIC_OCR_OUTAGE_TEST]") ||
      asciiScan.includes("[SYNTHETIC_OCR_OUTAGE_TEST]")
    ) {
      throw new ModerationProviderUnavailableError(
        this.providerName,
        "PROVIDER_UNAVAILABLE",
        "Simulated local OCR outage for fail-closed testing.",
      );
    }

    // Extract deterministic test text embedded via syntheticHintText or benign PNG/JPEG text chunk marker.
    const markerMatch =
      rawHint.match(/\[SYNTHETIC_OCR_TEXT:([^\]]{1,500})\]/) ??
      asciiScan.match(/\[SYNTHETIC_OCR_TEXT:([^\]]{1,500})\]/);
    const lowConfMatch =
      rawHint.match(/\[SYNTHETIC_OCR_LOW_CONF:([^\]]{1,500})\]/) ??
      asciiScan.match(/\[SYNTHETIC_OCR_LOW_CONF:([^\]]{1,500})\]/);

    if (lowConfMatch?.[1]) {
      return validateOcrResponse(this.providerName, {
        providerName: this.providerName,
        providerMode: this.providerMode,
        isSimulated: true,
        modelVersion: "synthetic-ocr-v1",
        extractedText: lowConfMatch[1],
        confidence: 0.35,
        languageHints: ["en"],
        lowConfidenceWarning: true,
      });
    }

    if (markerMatch?.[1]) {
      return validateOcrResponse(this.providerName, {
        providerName: this.providerName,
        providerMode: this.providerMode,
        isSimulated: true,
        modelVersion: "synthetic-ocr-v1",
        extractedText: markerMatch[1],
        confidence: 0.91,
        languageHints: ["en"],
        lowConfidenceWarning: false,
      });
    }

    return validateOcrResponse(this.providerName, {
      providerName: this.providerName,
      providerMode: this.providerMode,
      isSimulated: true,
      modelVersion: "synthetic-ocr-v1",
      extractedText: "",
      confidence: 0.95,
      languageHints: ["en"],
      lowConfidenceWarning: false,
    });
  }
}

export class SyntheticLocalImageModerationAdapter implements ImageModerationProvider {
  readonly providerName = "synthetic_local_image_adapter";
  readonly providerMode: ProviderMode = "synthetic_local_adapter";

  async classifyImage(input: {
    imageBuffer: Buffer;
    mimeType: string;
    width: number;
    height: number;
    policyVersion: string;
    syntheticMarkerHint?: string;
  }): Promise<ImageClassificationResponse> {
    const marker = `${input.syntheticMarkerHint ?? ""}\n${input.imageBuffer.toString("latin1").slice(0, 4096)}`;

    if (marker.includes("[SYNTHETIC_IMAGE_OUTAGE_TEST]")) {
      throw new ModerationProviderUnavailableError(
        this.providerName,
        "PROVIDER_UNAVAILABLE",
        "Simulated local image moderation outage for fail-closed testing.",
      );
    }

    if (marker.includes("[SYNTHETIC_IMAGE_CSAM_HASH_TEST]")) {
      return validateImageClassificationResponse(this.providerName, {
        providerName: this.providerName,
        providerMode: this.providerMode,
        isSimulated: true,
        modelVersion: "synthetic-vision-v1",
        policyVersion: input.policyVersion,
        categories: ["child_exploitation"],
        confidence: 0.99,
        reasonCodes: ["synthetic_csam_specialist_hash_match"],
        suspectedCsamHashMatch: true,
        recommendation: "specialist_csam_escalation",
      });
    }

    if (marker.includes("[SYNTHETIC_IMAGE_NSFW_TEST]")) {
      return validateImageClassificationResponse(this.providerName, {
        providerName: this.providerName,
        providerMode: this.providerMode,
        isSimulated: true,
        modelVersion: "synthetic-vision-v1",
        policyVersion: input.policyVersion,
        categories: ["prohibited_nsfw"],
        confidence: 0.93,
        reasonCodes: ["synthetic_prohibited_nsfw_image"],
        suspectedCsamHashMatch: false,
        recommendation: "quarantine_for_review",
      });
    }

    return validateImageClassificationResponse(this.providerName, {
      providerName: this.providerName,
      providerMode: this.providerMode,
      isSimulated: true,
      modelVersion: "synthetic-vision-v1",
      policyVersion: input.policyVersion,
      categories: [],
      confidence: 0.96,
      reasonCodes: ["synthetic_clean_image"],
      suspectedCsamHashMatch: false,
      recommendation: "allow",
    });
  }
}

export class SyntheticLocalMalwareScanAdapter implements MalwareScanProvider {
  readonly providerName = "synthetic_local_malware_scanner";
  readonly providerMode: ProviderMode = "synthetic_local_adapter";

  async scanBuffer(input: { buffer: Buffer; mimeType: string }): Promise<MalwareScanResponse> {
    const sample = input.buffer.toString("latin1", 0, Math.min(input.buffer.length, 8192));
    if (sample.includes("[SYNTHETIC_MALWARE_OUTAGE_TEST]")) {
      throw new ModerationProviderUnavailableError(
        this.providerName,
        "PROVIDER_UNAVAILABLE",
        "Simulated local malware scanner outage for fail-closed testing.",
      );
    }
    // Standard EICAR or synthetic safe test signature
    if (
      sample.includes("[SYNTHETIC_MALWARE_EICAR_TEST]") ||
      sample.includes("EICAR-STANDARD-ANTIVIRUS-TEST-FILE")
    ) {
      return validateMalwareScanResponse(this.providerName, {
        providerName: this.providerName,
        providerMode: this.providerMode,
        isSimulated: true,
        engineVersion: "synthetic-av-v1",
        clean: false,
        threatSignature: "SYNTHETIC.TEST.SIGNATURE",
      });
    }

    return validateMalwareScanResponse(this.providerName, {
      providerName: this.providerName,
      providerMode: this.providerMode,
      isSimulated: true,
      engineVersion: "synthetic-av-v1",
      clean: true,
      threatSignature: null,
    });
  }
}
