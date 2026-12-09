/**
 * Deterministic age-eligibility, assurance, reconciliation, and effective-permission evaluation
 * (P1B-04, REV1-01).
 *
 * Principles:
 * - Age calculation ALWAYS takes an explicit evaluation date (`asOfDate`); never rely on
 *   a stale cached `age_band` or stored restriction flags as authoritative truth.
 * - Fail-closed defaults: missing, unresolved, failed, pending, manual-review, manual-locked,
 *   or unverified adult claims NEVER grant adult capabilities.
 * - Unsolicited adult messaging (`allowUnsolicitedAdultMessages`) is NEVER enabled by default
 *   prior to owner policy approval in `docs/DECISION_REGISTER.md`.
 * - Missing confidence values (`null`) are handled explicitly without inventing vendor scores.
 * - Leap-year birthdays (Feb 29): in non-leap years, the legal age increment occurs on Mar 1
 *   (conservative child-safety anniversary — a Feb 29 user is NOT treated as 16 or 18 on Feb 28).
 * - Does not select an age-assurance vendor, collect identity documents, or implement RBAC
 *   authorization (DOB input validation is strictly separated from Phase 1C/1D actor authorization).
 */
import { DEFAULT_FAIL_CLOSED_AGE_RESTRICTIONS, type AgeRestrictionsRecord } from "./schema/age.js";

export type AgeEligibility = "eligible_16_plus" | "rejected_underage" | "unresolved";
export type AgeBand = "underage" | "minor_16_17" | "adult" | "unknown";
export type AgeAssuranceStatus =
  "self_declared" | "pending_vendor" | "verified" | "failed" | "manual_review";
export type ConfidenceStatus = "missing" | "below_threshold" | "meets_threshold";

export const AGE_RESTRICTION_KEYS = [
  "allowPublicShowcase",
  "allowSearchIndexing",
  "allowUnsolicitedAdultMessages",
  "allowPublicSocialHandles",
  "allowAdultCapabilities",
] as const;

export type AgeRestrictionKey = (typeof AGE_RESTRICTION_KEYS)[number];

export interface CalendarDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
}

export interface EvaluatedAgeState {
  dateOfBirth: string;
  ageYears: number;
  ageEligibility: AgeEligibility;
  ageBand: AgeBand;
  ageAssuranceStatus: AgeAssuranceStatus;
  ageAssuranceConfidence: number | null;
  confidenceStatus: ConfidenceStatus;
  verifiedAssuranceRecordId: string | null;
  ageRestrictions: AgeRestrictionsRecord;
  manualAgeLock: boolean;
}

export interface StoredAgeProjection {
  dateOfBirth: string;
  ageEligibility: AgeEligibility;
  ageBand: AgeBand;
  ageAssuranceStatus: AgeAssuranceStatus;
  ageAssuranceConfidence: number | null;
  verifiedAssuranceRecordId?: string | null;
  ageRestrictions?: unknown;
  manualAgeLock: boolean;
  reconciledAt?: Date | string | null;
}

/**
 * Explicit authorization proof produced by a future Phase 1C/1D RBAC authorizer.
 * `packages/db` validates the shape of this decision object; it does NOT authenticate
 * or authorize staff actors itself.
 */
export interface DobCorrectionAuthorizationProof {
  authorized: true;
  actorUserId: string;
  permission: "age.dob.correct";
  authorizerSource: string;
}

export interface DobCorrectionInput {
  actorUserId: string;
  reason: string;
  newDateOfBirth: string;
  asOfDate: string | Date;
  verifiedByAssurance?: boolean;
  verifiedAssuranceRecordId?: string | null;
  assuranceConfidence?: number | null;
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MIN_SUPPORTED_DOB_YEAR = 1900;
export const MAX_PLAUSIBLE_AGE_YEARS = 130;
export const MIN_VERIFIED_ASSURANCE_CONFIDENCE = 80;

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

/**
 * Strictly parse a YYYY-MM-DD calendar date (rejects non-existent dates like 2025-02-29).
 */
export function parseIsoCalendarDate(isoDate: string): CalendarDateParts {
  const match = ISO_DATE_RE.exec(isoDate.trim());
  if (!match) {
    throw new Error(`Invalid ISO calendar date "${isoDate}"; expected YYYY-MM-DD`);
  }
  const year = Number.parseInt(match[1]!, 10);
  const month = Number.parseInt(match[2]!, 10);
  const day = Number.parseInt(match[3]!, 10);

  if (month < 1 || month > 12) {
    throw new Error(`Invalid calendar month in "${isoDate}"`);
  }
  const maxDay = daysInMonth(year, month);
  if (day < 1 || day > maxDay) {
    throw new Error(`Impossible calendar date "${isoDate}"`);
  }
  return { year, month, day };
}

export function toCalendarDateParts(input: string | Date): CalendarDateParts {
  if (typeof input === "string") {
    return parseIsoCalendarDate(input);
  }
  if (Number.isNaN(input.getTime())) {
    throw new Error("Invalid evaluation Date object");
  }
  return {
    year: input.getUTCFullYear(),
    month: input.getUTCMonth() + 1,
    day: input.getUTCDate(),
  };
}

function compareCalendarDates(a: CalendarDateParts, b: CalendarDateParts): number {
  if (a.year !== b.year) return a.year - b.year;
  if (a.month !== b.month) return a.month - b.month;
  return a.day - b.day;
}

/**
 * Strictly validate that an unknown value is a complete, boolean-only `AgeRestrictionsRecord`
 * with exact allowed keys and zero non-boolean values.
 */
export function isValidAgeRestrictionsRecord(value: unknown): value is AgeRestrictionsRecord {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const rec = value as Record<string, unknown>;
  const keys = Object.keys(rec);
  if (keys.length !== AGE_RESTRICTION_KEYS.length) {
    return false;
  }
  for (const key of AGE_RESTRICTION_KEYS) {
    if (typeof rec[key] !== "boolean") {
      return false;
    }
  }
  return true;
}

/**
 * Extract boolean flags from stored restrictions with strict fail-closed coercion:
 * any missing key, malformed container, or non-boolean value yields `false`.
 */
export function extractFailClosedStoredRestrictions(value: unknown): AgeRestrictionsRecord {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return { ...DEFAULT_FAIL_CLOSED_AGE_RESTRICTIONS };
  }
  const rec = value as Record<string, unknown>;
  return {
    allowPublicShowcase: rec.allowPublicShowcase === true,
    allowSearchIndexing: rec.allowSearchIndexing === true,
    allowUnsolicitedAdultMessages: rec.allowUnsolicitedAdultMessages === true,
    allowPublicSocialHandles: rec.allowPublicSocialHandles === true,
    allowAdultCapabilities: rec.allowAdultCapabilities === true,
  };
}

/**
 * Compute exact completed years of age on an explicit UTC evaluation date.
 * Rejects future DOBs and impossible pre-1900 / >130-year DOBs.
 */
export function calculateAgeYears(dateOfBirthIso: string, asOfDate: string | Date): number {
  const dob = parseIsoCalendarDate(dateOfBirthIso);
  const ref = toCalendarDateParts(asOfDate);

  if (dob.year < MIN_SUPPORTED_DOB_YEAR) {
    throw new Error(
      `Date of birth "${dateOfBirthIso}" precedes minimum supported year ${MIN_SUPPORTED_DOB_YEAR}`,
    );
  }
  if (compareCalendarDates(dob, ref) > 0) {
    throw new Error(
      `Date of birth "${dateOfBirthIso}" cannot be in the future relative to evaluation date`,
    );
  }

  let age = ref.year - dob.year;

  // Conservative leap-year birthday handling:
  // If born Feb 29 and evaluation year is NOT a leap year, anniversary occurs on Mar 1.
  const anniversaryMonth =
    dob.month === 2 && dob.day === 29 && !isLeapYear(ref.year) ? 3 : dob.month;
  const anniversaryDay = dob.month === 2 && dob.day === 29 && !isLeapYear(ref.year) ? 1 : dob.day;

  if (
    ref.month < anniversaryMonth ||
    (ref.month === anniversaryMonth && ref.day < anniversaryDay)
  ) {
    age -= 1;
  }

  if (age > MAX_PLAUSIBLE_AGE_YEARS) {
    throw new Error(
      `Date of birth "${dateOfBirthIso}" exceeds maximum plausible age (${MAX_PLAUSIBLE_AGE_YEARS})`,
    );
  }

  return age;
}

/**
 * Validate assurance confidence score (null or integer 0..100). Never invents a default score.
 */
export function assertValidAssuranceConfidence(
  confidence: number | null | undefined,
): number | null {
  if (confidence === undefined || confidence === null) {
    return null;
  }
  if (!Number.isInteger(confidence) || confidence < 0 || confidence > 100) {
    throw new Error(
      `Invalid age assurance confidence "${confidence}"; expected integer 0..100 or null`,
    );
  }
  return confidence;
}

/**
 * Explicitly classify assurance confidence without fabricating missing vendor scores.
 */
export function classifyAssuranceConfidence(confidence: number | null): ConfidenceStatus {
  if (confidence === null) {
    return "missing";
  }
  return confidence >= MIN_VERIFIED_ASSURANCE_CONFIDENCE ? "meets_threshold" : "below_threshold";
}

function assertValidUuidOrNull(value: string | null | undefined, label: string): string | null {
  if (value === undefined || value === null || value === "") {
    return null;
  }
  const trimmed = value.trim();
  if (!UUID_RE.test(trimmed)) {
    throw new Error(`Invalid ${label} "${value}": expected UUID`);
  }
  return trimmed;
}

/**
 * Compute fail-closed protective restrictions from age band, assurance status, supporting
 * verified assurance record, confidence status, and manual lock.
 *
 * - Empty or malformed JSON objects are NEVER treated as unrestricted.
 * - Unverified self-declared adult claims, missing supporting record IDs, or missing/low
 *   confidence keep `allowAdultCapabilities: false`.
 * - `allowUnsolicitedAdultMessages` remains `false` by default even for verified adults;
 *   adult/minor interaction policies are gated in `docs/DECISION_REGISTER.md`.
 * - Minors (16-17), underage, unresolved, failed, pending, manual_review, or manualAgeLock
 *   always receive strict protective defaults (all flags `false`).
 */
export function computeProtectiveAgeRestrictions(params: {
  ageEligibility: AgeEligibility;
  ageBand: AgeBand;
  ageAssuranceStatus: AgeAssuranceStatus;
  verifiedAssuranceRecordId: string | null;
  confidenceStatus: ConfidenceStatus;
  manualAgeLock: boolean;
}): AgeRestrictionsRecord {
  if (
    params.manualAgeLock ||
    params.ageEligibility !== "eligible_16_plus" ||
    params.ageBand !== "adult" ||
    params.ageAssuranceStatus !== "verified" ||
    !params.verifiedAssuranceRecordId ||
    params.confidenceStatus !== "meets_threshold"
  ) {
    return { ...DEFAULT_FAIL_CLOSED_AGE_RESTRICTIONS };
  }

  // Verified adult with supporting record, meeting confidence threshold, and no manual lock:
  // enable baseline adult capabilities ONLY; keep unsolicited adult messaging and all
  // opt-in public discovery flags disabled by default until approved policy & explicit opt-in.
  return {
    allowPublicShowcase: false,
    allowSearchIndexing: false,
    allowUnsolicitedAdultMessages: false,
    allowPublicSocialHandles: false,
    allowAdultCapabilities: true,
  };
}

/**
 * Deterministically evaluate effective age eligibility, age band, confidence state,
 * and protective restrictions from authoritative DOB + explicit evaluation date.
 */
export function evaluateAgeState(input: {
  dateOfBirth: string;
  asOfDate: string | Date;
  ageAssuranceStatus?: AgeAssuranceStatus | null;
  ageAssuranceConfidence?: number | null;
  verifiedAssuranceRecordId?: string | null;
  manualAgeLock?: boolean;
}): EvaluatedAgeState {
  const normalizedDob = input.dateOfBirth.trim();
  const ageYears = calculateAgeYears(normalizedDob, input.asOfDate);
  const manualAgeLock = Boolean(input.manualAgeLock);
  const confidence = assertValidAssuranceConfidence(input.ageAssuranceConfidence);
  const confidenceStatus = classifyAssuranceConfidence(confidence);
  const assuranceStatus: AgeAssuranceStatus = input.ageAssuranceStatus ?? "self_declared";
  const verifiedRecordId = assertValidUuidOrNull(
    input.verifiedAssuranceRecordId,
    "verifiedAssuranceRecordId",
  );

  if (assuranceStatus === "verified" && !verifiedRecordId) {
    throw new Error(
      "Verified age assurance requires a supporting verifiedAssuranceRecordId referencing age_assurance_records",
    );
  }
  if (assuranceStatus !== "verified" && verifiedRecordId !== null) {
    throw new Error(
      `verifiedAssuranceRecordId must be null when ageAssuranceStatus is "${assuranceStatus}"`,
    );
  }
  if (assuranceStatus === "verified" && confidenceStatus === "below_threshold") {
    throw new Error(
      `Verified age assurance cannot carry low confidence (${confidence}); transition to manual_review or failed`,
    );
  }

  let ageEligibility: AgeEligibility;
  let ageBand: AgeBand;

  if (ageYears < 16) {
    // Under-16 is ALWAYS rejected_underage / underage regardless of assurance state.
    ageEligibility = "rejected_underage";
    ageBand = "underage";
  } else if (assuranceStatus === "failed" || assuranceStatus === "manual_review") {
    // Failed or under-review assurance cannot assert eligible_16_plus — fail closed to unresolved/unknown.
    ageEligibility = "unresolved";
    ageBand = "unknown";
  } else if (ageYears < 18) {
    ageEligibility = "eligible_16_plus";
    ageBand = "minor_16_17";
  } else {
    ageEligibility = "eligible_16_plus";
    ageBand = "adult";
  }

  const ageRestrictions = computeProtectiveAgeRestrictions({
    ageEligibility,
    ageBand,
    ageAssuranceStatus: assuranceStatus,
    verifiedAssuranceRecordId: verifiedRecordId,
    confidenceStatus,
    manualAgeLock,
  });

  return {
    dateOfBirth: normalizedDob,
    ageYears,
    ageEligibility,
    ageBand,
    ageAssuranceStatus: assuranceStatus,
    ageAssuranceConfidence: confidence,
    confidenceStatus,
    verifiedAssuranceRecordId: verifiedRecordId,
    ageRestrictions,
    manualAgeLock,
  };
}

/**
 * Compute authoritative effective permissions without blindly trusting stored restriction flags
 * or cached `age_band`/`age_eligibility`.
 *
 * - Re-evaluates DOB against `asOfDate`, assurance status, supporting record ID, confidence
 *   threshold, and `manualAgeLock`.
 * - Intersects policy-permitted flags with stored boolean flags so stored state can ONLY
 *   narrow/restrict privileges, NEVER escalate them (and malformed stored flags fail closed).
 */
export function computeEffectiveAgePermissions(
  stored: StoredAgeProjection,
  asOfDate: string | Date,
): {
  evaluated: EvaluatedAgeState;
  effective: AgeRestrictionsRecord;
  storedFlagsWereValid: boolean;
} {
  let evaluated: EvaluatedAgeState;
  try {
    evaluated = evaluateAgeState({
      dateOfBirth: stored.dateOfBirth,
      asOfDate,
      ageAssuranceStatus: stored.ageAssuranceStatus,
      ageAssuranceConfidence: stored.ageAssuranceConfidence,
      verifiedAssuranceRecordId: stored.verifiedAssuranceRecordId ?? null,
      manualAgeLock: stored.manualAgeLock,
    });
  } catch {
    // Fail closed if persisted assurance state is inconsistent (e.g. verified without record ID or low confidence).
    const ageYears = calculateAgeYears(stored.dateOfBirth, asOfDate);
    const isUnderage = ageYears < 16;
    evaluated = {
      dateOfBirth: stored.dateOfBirth.trim(),
      ageYears,
      ageEligibility: isUnderage ? "rejected_underage" : "unresolved",
      ageBand: isUnderage ? "underage" : "unknown",
      ageAssuranceStatus: "manual_review",
      ageAssuranceConfidence: null,
      confidenceStatus: "missing",
      verifiedAssuranceRecordId: null,
      ageRestrictions: { ...DEFAULT_FAIL_CLOSED_AGE_RESTRICTIONS },
      manualAgeLock: true,
    };
  }

  const storedFlagsWereValid =
    stored.ageRestrictions === undefined
      ? true
      : isValidAgeRestrictionsRecord(stored.ageRestrictions);
  const storedSafe =
    stored.ageRestrictions === undefined
      ? evaluated.ageRestrictions
      : extractFailClosedStoredRestrictions(stored.ageRestrictions);

  // Stored flags can ONLY further restrict — never widen beyond policy-evaluated bounds.
  // For baseline `allowAdultCapabilities`, verified adults who satisfy policy AND whose
  // stored flag is true retain capability; any other flag requires BOTH policy AND explicit opt-in.
  const effective: AgeRestrictionsRecord = {
    allowPublicShowcase:
      evaluated.ageRestrictions.allowPublicShowcase && storedSafe.allowPublicShowcase,
    allowSearchIndexing:
      evaluated.ageRestrictions.allowSearchIndexing && storedSafe.allowSearchIndexing,
    allowUnsolicitedAdultMessages:
      evaluated.ageRestrictions.allowUnsolicitedAdultMessages &&
      storedSafe.allowUnsolicitedAdultMessages,
    allowPublicSocialHandles:
      evaluated.ageRestrictions.allowPublicSocialHandles && storedSafe.allowPublicSocialHandles,
    allowAdultCapabilities:
      evaluated.ageRestrictions.allowAdultCapabilities && storedSafe.allowAdultCapabilities,
  };

  return { evaluated, effective, storedFlagsWereValid };
}

/**
 * Reconcile a persisted `user_age_state` projection against an explicit evaluation date,
 * detecting stale cached age bands, eligibility drift, inconsistent/unbacked assurance state,
 * invalid or policy-violating stored restriction flags, and stale `reconciledAt` timestamps.
 */
export function reconcileAgeState(
  stored: StoredAgeProjection,
  asOfDate: string | Date,
): { changed: boolean; reasons: string[]; next: EvaluatedAgeState } {
  const reasons: string[] = [];
  const { evaluated: next, storedFlagsWereValid } = computeEffectiveAgePermissions(
    stored,
    asOfDate,
  );

  if (next.ageEligibility !== stored.ageEligibility) {
    reasons.push(`ageEligibility:${stored.ageEligibility}->${next.ageEligibility}`);
  }
  if (next.ageBand !== stored.ageBand) {
    reasons.push(`ageBand:${stored.ageBand}->${next.ageBand}`);
  }
  if (next.ageAssuranceStatus !== stored.ageAssuranceStatus) {
    reasons.push(`ageAssuranceStatus:${stored.ageAssuranceStatus}->${next.ageAssuranceStatus}`);
  }
  if (next.verifiedAssuranceRecordId !== (stored.verifiedAssuranceRecordId ?? null)) {
    reasons.push("verifiedAssuranceRecordId:mismatch");
  }
  if (next.manualAgeLock !== stored.manualAgeLock) {
    reasons.push(`manualAgeLock:${String(stored.manualAgeLock)}->${String(next.manualAgeLock)}`);
  }

  if (stored.ageRestrictions !== undefined) {
    if (!storedFlagsWereValid) {
      reasons.push("ageRestrictions:invalid_shape_or_types");
    } else {
      const current = stored.ageRestrictions as AgeRestrictionsRecord;
      for (const key of AGE_RESTRICTION_KEYS) {
        // Flag any stored flag that exceeds policy bounds (escalated) or differs when fail-closed.
        if (current[key] && !next.ageRestrictions[key]) {
          reasons.push(`ageRestrictions.${key}:exceeds_policy`);
        } else if (!current[key] && next.ageRestrictions[key]) {
          reasons.push(`ageRestrictions.${key}:differs_from_reconciled`);
        }
      }
    }
  }

  const refParts = toCalendarDateParts(asOfDate);
  if (stored.reconciledAt === null || stored.reconciledAt === undefined) {
    reasons.push("reconciledAt:missing");
  } else {
    const recParts =
      stored.reconciledAt instanceof Date
        ? toCalendarDateParts(stored.reconciledAt)
        : toCalendarDateParts(new Date(stored.reconciledAt));
    if (compareCalendarDates(recParts, refParts) < 0) {
      reasons.push("reconciledAt:stale");
    }
  }

  return { changed: reasons.length > 0, reasons, next };
}

/**
 * Pure input validation for DOB correction requests.
 *
 * IMPORTANT: This function validates INPUT SHAPE ONLY — it does NOT authenticate or authorize
 * the actor. Callers MUST obtain a verified `DobCorrectionAuthorizationProof` from the
 * Phase 1C/1D authentication + RBAC authorization layer before invoking `prepareControlledDobCorrection`.
 */
export function validateDobCorrectionInput(input: DobCorrectionInput): {
  actorUserId: string;
  reason: string;
  normalizedDateOfBirth: string;
  verifiedByAssurance: boolean;
  verifiedAssuranceRecordId: string | null;
  assuranceConfidence: number | null;
} {
  const actorUserId = input.actorUserId.trim();
  if (!actorUserId) {
    throw new Error("DOB correction input requires a non-empty actorUserId");
  }
  const reason = input.reason.trim();
  if (reason.length < 8) {
    throw new Error(
      "DOB correction input requires an explicit audit reason (at least 8 characters)",
    );
  }

  const normalizedDateOfBirth = input.newDateOfBirth.trim();
  // Validate DOB calendar syntax and bounds immediately against asOfDate.
  calculateAgeYears(normalizedDateOfBirth, input.asOfDate);

  const verifiedByAssurance = Boolean(input.verifiedByAssurance);
  const verifiedAssuranceRecordId = assertValidUuidOrNull(
    input.verifiedAssuranceRecordId,
    "verifiedAssuranceRecordId",
  );
  // Never invent/default a vendor confidence score — preserve explicit null when absent.
  const assuranceConfidence = assertValidAssuranceConfidence(input.assuranceConfidence);

  if (verifiedByAssurance && !verifiedAssuranceRecordId) {
    throw new Error(
      "Verified DOB correction requires a supporting verifiedAssuranceRecordId referencing age_assurance_records",
    );
  }
  if (!verifiedByAssurance && verifiedAssuranceRecordId !== null) {
    throw new Error("Unverified DOB correction must not attach a verifiedAssuranceRecordId");
  }

  return {
    actorUserId,
    reason,
    normalizedDateOfBirth,
    verifiedByAssurance,
    verifiedAssuranceRecordId,
    assuranceConfidence,
  };
}

/**
 * Prepare a controlled DOB correction state transition AFTER an external Phase 1C/1D RBAC
 * authorizer has verified actor permissions and issued a `DobCorrectionAuthorizationProof`.
 *
 * - Never fabricates missing assurance confidence scores (preserves `null` if not provided).
 * - Unverified corrections transition to `manual_review` + `manualAgeLock: true` (fail closed).
 */
export function prepareControlledDobCorrection(
  input: DobCorrectionInput,
  authorization: DobCorrectionAuthorizationProof,
): {
  nextState: EvaluatedAgeState;
  auditMeta: {
    reason: string;
    verifiedByAssurance: boolean;
    authorizerSource: string;
    confidenceStatus: ConfidenceStatus;
  };
} {
  const validated = validateDobCorrectionInput(input);

  if (
    !authorization ||
    authorization.authorized !== true ||
    authorization.permission !== "age.dob.correct" ||
    !authorization.authorizerSource.trim() ||
    authorization.actorUserId.trim() !== validated.actorUserId
  ) {
    throw new Error(
      "DOB correction requires a valid RBAC DobCorrectionAuthorizationProof matching actorUserId with permission 'age.dob.correct'",
    );
  }

  const nextState = evaluateAgeState({
    dateOfBirth: validated.normalizedDateOfBirth,
    asOfDate: input.asOfDate,
    ageAssuranceStatus: validated.verifiedByAssurance ? "verified" : "manual_review",
    ageAssuranceConfidence: validated.verifiedByAssurance ? validated.assuranceConfidence : null,
    verifiedAssuranceRecordId: validated.verifiedByAssurance
      ? validated.verifiedAssuranceRecordId
      : null,
    manualAgeLock: !validated.verifiedByAssurance,
  });

  return {
    nextState,
    auditMeta: {
      reason: validated.reason,
      verifiedByAssurance: validated.verifiedByAssurance,
      authorizerSource: authorization.authorizerSource.trim(),
      confidenceStatus: nextState.confidenceStatus,
    },
  };
}
