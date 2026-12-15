-- Stage C.2 / worker staging remediation:
-- Narrow SECURITY DEFINER interface for worker heartbeat publication.
-- Hard-codes service='worker' and category='worker.heartbeat'.
-- Does NOT grant table INSERT/SELECT/UPDATE/DELETE on ops_structured_events to runtime worker.
-- EXECUTE grant is applied via packages/db/src/roles.ts (canonical matrix) and hosted
-- docs/STAGE_C2_HOSTED_FORWARD.sql — not this migration.
-- Hosted apply requires separate owner approval (migration + grant reconciliation).
--
-- Security properties:
-- - SECURITY DEFINER with pinned search_path (pg_catalog first, then app)
-- - Schema-qualified INSERT only; no dynamic SQL
-- - Caller cannot spoof service, category, or severity
-- - PUBLIC EXECUTE revoked; platform/runtime roles other than worker are revoked when present
-- - Function ownership remains the applying migrator role (CREATE OR REPLACE does not reassign)

CREATE OR REPLACE FUNCTION "app"."emit_worker_heartbeat"(
  "p_environment" text,
  "p_message" text DEFAULT 'Worker heartbeat.',
  "p_metadata" jsonb DEFAULT '{}'::jsonb
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, app
AS $$
BEGIN
  IF "p_environment" IS NULL
     OR "p_environment" NOT IN ('local', 'test', 'staging', 'production') THEN
    RAISE EXCEPTION 'invalid_environment' USING ERRCODE = '22023';
  END IF;
  IF "p_message" IS NULL
     OR length(btrim("p_message")) < 1
     OR length("p_message") > 2000 THEN
    RAISE EXCEPTION 'invalid_message' USING ERRCODE = '22023';
  END IF;
  IF "p_metadata" IS NULL OR jsonb_typeof("p_metadata") <> 'object' THEN
    RAISE EXCEPTION 'invalid_metadata' USING ERRCODE = '22023';
  END IF;
  IF octet_length("p_metadata"::text) > 16384 THEN
    RAISE EXCEPTION 'invalid_metadata_size' USING ERRCODE = '22023';
  END IF;

  INSERT INTO "app"."ops_structured_events" (
    "severity",
    "service",
    "category",
    "message",
    "metadata_json",
    "environment"
  ) VALUES (
    'info',
    'worker',
    'worker.heartbeat',
    "p_message",
    COALESCE("p_metadata", '{}'::jsonb),
    "p_environment"
  );
END;
$$;--> statement-breakpoint

REVOKE ALL ON FUNCTION "app"."emit_worker_heartbeat"(text, text, jsonb) FROM PUBLIC;--> statement-breakpoint

-- Deny EXECUTE for common Supabase platform roles and non-worker app roles when present.
-- Worker EXECUTE is granted only by the canonical role matrix / Stage C.2 forward SQL.
DO $revoke$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY[
    'anon',
    'authenticated',
    'service_role',
    'authenticator',
    'supabase_auth_admin',
    'supabase_storage_admin',
    'dashboard_user',
    'retro_api_runtime',
    'retro_ops_readonly',
    'retro_test_runner'
  ]
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format(
        'REVOKE ALL ON FUNCTION app.emit_worker_heartbeat(text, text, jsonb) FROM %I',
        r
      );
    END IF;
  END LOOP;
END
$revoke$;--> statement-breakpoint
