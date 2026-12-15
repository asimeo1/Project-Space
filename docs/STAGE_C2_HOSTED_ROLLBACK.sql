-- =====================================================================
-- Stage C.2 ROLLBACK — revoke worker heartbeat EXECUTE only
-- Exact inverse of STAGE_C2_HOSTED_FORWARD.sql (not blanket REVOKE ALL).
-- Does NOT drop function app.emit_worker_heartbeat (owned by migrator).
-- Does NOT modify Phase 9 baseline data.
-- Executor: retro_migrator (session pooler :5432, sslmode=verify-full)
-- =====================================================================

BEGIN;

REVOKE EXECUTE ON FUNCTION "app"."emit_worker_heartbeat"(text, text, jsonb) FROM "retro_worker_runtime";

COMMIT;

-- Post-checks:
-- SELECT has_function_privilege('retro_worker_runtime', 'app.emit_worker_heartbeat(text,text,jsonb)', 'EXECUTE'); -- false
