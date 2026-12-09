-- Phase 1B-S Stage A: Forward Migration to Dedicated PostgreSQL `app` Schema (Option A)
-- Preserves committed migrations 0000, 0001, and 0002 untouched.
--
-- Moves all 26 Project Space application tables atomically from `public` to `app`.
-- PostgreSQL `ALTER TABLE ... SET SCHEMA` atomically preserves all primary keys,
-- foreign keys (including composite FKs), unique constraints, indexes, CHECK constraints,
-- and owned sequences without recreating tables or losing data.
--
-- Hosted initialization note (Stage B):
-- Before running migrations 0000 -> 0003 on a fresh hosted Supabase database,
-- `REVOKE ALL ON SCHEMA public FROM PUBLIC` (and revoking/disabling PostgREST Data API
-- exposure for `anon`/`authenticated`) MUST be applied first so that no tables created
-- transiently during 0000 -> 0002 are ever exposed via `public`.

CREATE SCHEMA IF NOT EXISTS "app";
--> statement-breakpoint
REVOKE ALL ON SCHEMA "app" FROM PUBLIC;
--> statement-breakpoint
ALTER TABLE "public"."users" SET SCHEMA "app";
--> statement-breakpoint
ALTER TABLE "public"."reserved_usernames" SET SCHEMA "app";
--> statement-breakpoint
ALTER TABLE "public"."user_emails" SET SCHEMA "app";
--> statement-breakpoint
ALTER TABLE "public"."credentials" SET SCHEMA "app";
--> statement-breakpoint
ALTER TABLE "public"."sessions" SET SCHEMA "app";
--> statement-breakpoint
ALTER TABLE "public"."device_sessions" SET SCHEMA "app";
--> statement-breakpoint
ALTER TABLE "public"."account_tokens" SET SCHEMA "app";
--> statement-breakpoint
ALTER TABLE "public"."mfa_factors" SET SCHEMA "app";
--> statement-breakpoint
ALTER TABLE "public"."mfa_recovery_codes" SET SCHEMA "app";
--> statement-breakpoint
ALTER TABLE "public"."age_assurance_records" SET SCHEMA "app";
--> statement-breakpoint
ALTER TABLE "public"."user_age_state" SET SCHEMA "app";
--> statement-breakpoint
ALTER TABLE "public"."legal_policies" SET SCHEMA "app";
--> statement-breakpoint
ALTER TABLE "public"."legal_consent_records" SET SCHEMA "app";
--> statement-breakpoint
ALTER TABLE "public"."permissions" SET SCHEMA "app";
--> statement-breakpoint
ALTER TABLE "public"."roles" SET SCHEMA "app";
--> statement-breakpoint
ALTER TABLE "public"."role_permissions" SET SCHEMA "app";
--> statement-breakpoint
ALTER TABLE "public"."user_roles" SET SCHEMA "app";
--> statement-breakpoint
ALTER TABLE "public"."role_assignment_history" SET SCHEMA "app";
--> statement-breakpoint
ALTER TABLE "public"."staff_invites" SET SCHEMA "app";
--> statement-breakpoint
ALTER TABLE "public"."security_events" SET SCHEMA "app";
--> statement-breakpoint
ALTER TABLE "public"."audit_logs" SET SCHEMA "app";
--> statement-breakpoint
ALTER TABLE "public"."outbox_events" SET SCHEMA "app";
--> statement-breakpoint
ALTER TABLE "public"."branding_config" SET SCHEMA "app";
--> statement-breakpoint
ALTER TABLE "public"."platform_settings" SET SCHEMA "app";
--> statement-breakpoint
ALTER TABLE "public"."data_deletion_requests" SET SCHEMA "app";
--> statement-breakpoint
ALTER TABLE "public"."privacy_settings" SET SCHEMA "app";
