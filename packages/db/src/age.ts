/**
 * Deterministic age-eligibility & assurance state evaluation (P1B-04).
 *
 * Principles:
 * - Age calculation ALWAYS takes an explicit evaluation date (`asOfDate`); never rely on
 *   a stale cached `age_band` or time-dependent SQL CHECK constraints as authoritative truth.
 * - Fail-closed defaults: missing, unresolved, failed, pending, manual-review, or
 *   unverified adult claims NEVER grant unrestricted adult capabilities.
 * - Leap-year birthdays (Feb 29): in non-leap years, the legal age increment occurs on Mar 1
 *   (conservative child-safety anniversary — a Feb 29 user is NOT treated as 16 or 18 on Feb 28).
 * - Does not select an age-assurance vendor, collect identity documents, or finalize
 *   adult-minor social policies (those remain gated in DECISION_REGISTER).
 */
import { DEFAULT_FAIL_CLOSED_AGE_RESTRICTIONS, type AgeRestrictionsRecord } from "./schema/age.js";

export type AgeEligibility = "eligible_16_plus" | "rejected_underage" | "unresolved";
export type AgeBand = "underage" | "minor_16_17" | "adult" | "unknown";
export type AgeAssuranceStatus =
  "self_declared" | "pending_vendor" | "verified" | "failed" | "manual_review";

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
  ageRestrictions: AgeRestrictionsRecord;
  manualAgeLock: boolean;
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
export const MIN_SUPPORTED_DOB_YEAR = 1900;
export const MAX_PLAUSIBLE_AGE_YEARS = 130;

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
 * Validate assurance confidence score (null or integer 0..100).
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
 * Compute fail-closed protective restrictions from age band, assurance status, and manual lock.
 *
 * - Empty JSON objects are NEVER treated as unrestricted.
 * - Unverified self-declared adult claims keep `allowAdultCapabilities: false` until verified
 *   (adult interaction policies remain subject to owner approval in DECISION_REGISTER).
 * - Minors (16-17), underage, unresolved, failed, pending, manual_review, or manualAgeLock
 *   always receive strict protective defaults.
 */
export function computeProtectiveAgeRestrictions(params: {
  ageEligibility: AgeEligibility;
  ageBand: AgeBand;
  ageAssuranceStatus: AgeAssuranceStatus;
  manualAgeLock: boolean;
}): AgeRestrictionsRecord {
  if (
    params.manualAgeLock ||
    params.ageEligibility !== "eligible_16_plus" ||
    params.ageBand !== "adult" ||
    params.ageAssuranceStatus !== "verified"
  ) {
    return { ...DEFAULT_FAIL_CLOSED_AGE_RESTRICTIONS };
  }

  // Verified adult without manual lock: baseline non-minor capability flags enabled,
  // while keeping opt-in privacy defaults (search indexing / showcase / social handles) conservative.
  return {
    allowPublicShowcase: false,
    allowSearchIndexing: false,
    allowUnsolicitedAdultMessages: true,
    allowPublicSocialHandles: false,
    allowAdultCapabilities: true,
  };
}

/**
 * Deterministically evaluate effective age eligibility, age band, and protective restrictions.
 */
export function evaluateAgeState(input: {
  dateOfBirth: string;
  asOfDate: string | Date;
  ageAssuranceStatus?: AgeAssuranceStatus | null;
  ageAssuranceConfidence?: number | null;
  manualAgeLock?: boolean;
}): EvaluatedAgeState {
  const normalizedDob = input.dateOfBirth.trim();
  const ageYears = calculateAgeYears(normalizedDob, input.asOfDate);
  const manualAgeLock = Boolean(input.manualAgeLock);
  const confidence = assertValidAssuranceConfidence(input.ageAssuranceConfidence);
  const assuranceStatus: AgeAssuranceStatus = input.ageAssuranceStatus ?? "self_declared";

  if (assuranceStatus === "verified" && confidence !== null && confidence < 80) {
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
    // Failed or under-review assurance cannot assert adult/eligible band — fail closed to unresolved/unknown.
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
    manualAgeLock,
  });

  return {
    dateOfBirth: normalizedDob,
    ageYears,
    ageEligibility,
    ageBand,
    ageAssuranceStatus: assuranceStatus,
    ageAssuranceConfidence: confidence,
    ageRestrictions,
    manualAgeLock,
  };
}

/**
 * Reconcile a persisted `user_age_state` projection against an explicit evaluation date,
 * detecting stale cached age bands (e.g. a user turning 18) while keeping unverified adult
 * capabilities fail-closed.
 */
export function reconcileAgeState(
  stored: {
    dateOfBirth: string;
    ageEligibility: AgeEligibility;
    ageBand: AgeBand;
    ageAssuranceStatus: AgeAssuranceStatus;
    ageAssuranceConfidence: number | null;
    manualAgeLock: boolean;
  },
  asOfDate: string | Date,
): { changed: boolean; next: EvaluatedAgeState } {
  const next = evaluateAgeState({
    dateOfBirth: stored.dateOfBirth,
    asOfDate,
    ageAssuranceStatus: stored.ageAssuranceStatus,
    ageAssuranceConfidence: stored.ageAssuranceConfidence,
    manualAgeLock: stored.manualAgeLock,
  });

  const changed = next.ageEligibility !== stored.ageEligibility || next.ageBand !== stored.ageBand;

  return { changed, next };
}

/**
 * Controlled DOB correction input validation.
 * DOB changes require an authorized actor, non-empty audit reason, valid date,
 * and reset assurance to `manual_review` unless accompanied by a verified assurance override.
 */
export function prepareControlledDobCorrection(input: {
  actorUserId: string;
  reason: string;
  newDateOfBirth: string;
  asOfDate: string | Date;
  verifiedByAssurance?: boolean;
  assuranceConfidence?: number | null;
}): {
  nextState: EvaluatedAgeState;
  auditMeta: { reason: string; verifiedByAssurance: boolean };
} {
  if (!input.actorUserId.trim()) {
    throw new Error("DOB correction requires an authorized actorUserId");
  }
  const reason = input.reason.trim();
  if (reason.length < 8) {
    throw new Error("DOB correction requires an explicit audit reason (at least 8 characters)");
  }

  const verified = Boolean(input.verifiedByAssurance);
  const nextState = evaluateAgeState({
    dateOfBirth: input.newDateOfBirth,
    asOfDate: input.asOfDate,
    ageAssuranceStatus: verified ? "verified" : "manual_review",
    ageAssuranceConfidence: verified ? (input.assuranceConfidence ?? 100) : null,
    manualAgeLock: !verified,
  });

  return {
    nextState,
    auditMeta: {
      reason,
      verifiedByAssurance: verified,
    },
  };
}
