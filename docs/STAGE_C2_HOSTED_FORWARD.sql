-- =====================================================================
-- Stage C.2 — Hosted worker heartbeat EXECUTE grant (PROPOSED)
-- DO NOT EXECUTE without explicit owner approval.
-- Target: tiwkuxgetostpherkpsp (staging) / APP_ENV=staging
-- Prerequisite: migration 0031_worker_heartbeat_emit_fn applied
-- Executor: retro_migrator (session pooler :5432, sslmode=verify-full)
-- =====================================================================
-- IN SCOPE: GRANT EXECUTE on app.emit_worker_heartbeat to retro_worker_runtime only.
-- OUT OF SCOPE: table INSERT/SELECT/UPDATE/DELETE on ops_structured_events for worker;
--   CREATE ROLE; passwords; Railway; baseline data seed (separate API init procedure).
-- =====================================================================

BEGIN;

GRANT EXECUTE ON FUNCTION "app"."emit_worker_heartbeat"(text, text, jsonb) TO "retro_worker_runtime";

COMMIT;

-- Post-checks (read-only):
-- SELECT has_function_privilege('retro_worker_runtime', 'app.emit_worker_heartbeat(text,text,jsonb)', 'EXECUTE'); -- true
-- SELECT has_table_privilege('retro_worker_runtime', 'app.ops_structured_events', 'SELECT'); -- false
-- SELECT has_table_privilege('retro_worker_runtime', 'app.ops_structured_events', 'INSERT'); -- false
