/** Shared domain types — expand per phase. */

export type AccountStatus =
  | "pending_verification"
  | "active"
  | "restricted"
  | "suspended"
  | "terminated"
  | "deleted";

export type AgeBand = "adult" | "minor_16_17";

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
