-- DISPOSABLE production-like REHEARSAL database bootstrap — docker-compose.production-like.yml ONLY.
-- Never run against any shared, hosted, staging, or production database.
--
-- Runs once, as the container's bootstrap superuser (`rehearsal_pg_admin`, never used by any app
-- service), on first initialisation of the rehearsal volume. Mirrors the CI bootstrap of the
-- dedicated NON-superuser test role so the standard migration guard (`db-guard.ts`,
-- APP_ENV=test) accepts the target:
--   database name must match ^retrosocial_test(_[a-z0-9_]{1,40})?$ and must NOT contain
--   prod/production/staging/live/main as a delimited token, so the "production-like" marker is
--   spelled `prodlike`.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'retrosocial_test') THEN
    CREATE ROLE retrosocial_test
      LOGIN
      CREATEROLE
      NOSUPERUSER
      NOCREATEDB
      PASSWORD 'production_like_test_db_pw_rehearsal_only_8f3a1c';
  END IF;
END $$;

SELECT 'CREATE DATABASE retrosocial_test_prodlike_rehearsal OWNER retrosocial_test'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'retrosocial_test_prodlike_rehearsal')\gexec

\connect retrosocial_test_prodlike_rehearsal
ALTER SCHEMA public OWNER TO retrosocial_test;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
