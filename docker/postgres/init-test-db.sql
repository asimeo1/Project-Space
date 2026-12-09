-- Local development initialization ONLY: create dedicated disposable test role & database
-- completely separate from `retrosocial_dev` (P1B-01, P1B-07).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'retrosocial_test') THEN
    CREATE ROLE retrosocial_test
      LOGIN
      CREATEROLE
      NOSUPERUSER
      NOCREATEDB
      PASSWORD 'local_test_only_change_me';
  END IF;
END $$;

SELECT 'CREATE DATABASE retrosocial_test OWNER retrosocial_test'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'retrosocial_test')\gexec
