-- Corrective forward migration: disable accidental RLS on foundation baseline tables.
--
-- Hosted `v0.1.0-foundation` dump restores 26 `app` tables with ROW LEVEL SECURITY enabled
-- and ZERO policies. Project Space does not use Postgres RLS for authorization (opaque
-- server-managed sessions + least-privilege GRANTs). With RLS on and no policies:
--   - SELECT for non-owners silently returns zero rows (data invisible to runtime roles)
--   - INSERT/UPDATE fail with "new row violates row-level security policy"
-- Tables created by later migrations (0004+) do not enable RLS. This migration makes the
-- foundation tables match that contract. Idempotent: DISABLE is a no-op when already off.
-- Does NOT change table counts, grants, or ownership.

ALTER TABLE "app"."account_tokens" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."age_assurance_records" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."audit_logs" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."branding_config" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."credentials" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."data_deletion_requests" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."device_sessions" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."legal_consent_records" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."legal_policies" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."mfa_factors" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."mfa_recovery_codes" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."outbox_events" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."permissions" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."platform_settings" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."privacy_settings" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."reserved_usernames" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."role_assignment_history" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."role_permissions" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."roles" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."security_events" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."sessions" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."staff_invites" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."user_age_state" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."user_emails" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."user_roles" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."users" DISABLE ROW LEVEL SECURITY;