/** Shared domain types — expand per phase. */

export type AccountStatus =
  "pending_verification" | "active" | "restricted" | "suspended" | "terminated" | "deleted";

export type AgeBand = "adult" | "minor_16_17";

export type AgeEligibility = "eligible_16_plus" | "rejected_underage";

export type AgeAssuranceStatus =
  "self_declared" | "pending_vendor" | "verified" | "failed" | "manual_review";

export type ContentState =
  | "draft"
  | "pending"
  | "approved"
  | "published"
  | "quarantined"
  | "rejected"
  | "removed"
  | "restored";

export type PunishmentType =
  | "warning"
  | "temporary_mute"
  | "extended_mute"
  | "emergency_restriction"
  | "temporary_suspension"
  | "permanent_termination";

export type AccountTokenPurpose = "email_verification" | "password_recovery" | "account_recovery";

export type MfaMethod = "totp" | "webauthn";

export type OutboxStatus = "pending" | "processing" | "published" | "failed" | "dead";

export type RoleAssignmentAction = "grant" | "revoke";

export type LegalPolicyType = "terms_of_service" | "privacy_policy" | "community_standards";

export * from "./studio.js";
export * from "./profile-modules.js";
export * from "./forums.js";
export * from "./realtime.js";
export * from "./progression.js";
export * from "./payments.js";
