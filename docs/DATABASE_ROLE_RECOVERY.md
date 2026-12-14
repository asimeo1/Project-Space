# Database Role Recovery (logical backup companion)

**Status:** Procedure for local restore / disaster recovery rehearsal. **Does not** authorize hosted changes.  
**Roles:** `retro_migrator`, `retro_api_runtime`, `retro_worker_runtime`, `retro_ops_readonly`  
**Never** commit or paste role passwords into chat, tickets, or git.

## 1. What the logical dump covers

A `pg_dump -Fc` of schemas `app` + `drizzle` (as used in Stage B rehearsal) includes:

- Table/sequence/function definitions in those schemas
- Data
- Ownership names and GRANT/REVOKE ACLs on dumped objects (when dumped **with** owner/privileges)

It does **not** reliably recreate:

- Login roles / passwords (`CREATE ROLE` / `ALTER ROLE … PASSWORD`)
- Role-level GUCs (`search_path`, `default_transaction_read_only`, `statement_timeout`)
- Database-level CONNECT grants
- Supabase platform roles (`anon`, `authenticated`, `service_role`, …)

Optional: `pg_dumpall --roles-only` as the database owner captures role DDL (still **without** password hashes on many managed providers). Treat passwords as secret-store material.

## 2. Minimum recovery sequence (disposable / new instance)

1. Provision PostgreSQL **17.x** matching the dump major version.
2. Create the four application login roles (passwords from the secret store — never from git):

```sql
-- Run as a privileged bootstrap role on the *recovery* instance only.
CREATE ROLE retro_migrator LOGIN
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS
  PASSWORD /* from secret store */;
CREATE ROLE retro_api_runtime LOGIN
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS
  PASSWORD /* from secret store */;
CREATE ROLE retro_worker_runtime LOGIN
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS
  PASSWORD /* from secret store */;
CREATE ROLE retro_ops_readonly LOGIN
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS
  PASSWORD /* from secret store */;

ALTER ROLE retro_migrator SET search_path = app, pg_catalog;
ALTER ROLE retro_api_runtime SET search_path = app, pg_catalog;
ALTER ROLE retro_worker_runtime SET search_path = app, pg_catalog;
ALTER ROLE retro_ops_readonly SET search_path = app, pg_catalog;
ALTER ROLE retro_ops_readonly SET default_transaction_read_only = on;
ALTER ROLE retro_ops_readonly SET statement_timeout = '10s';

GRANT CONNECT ON DATABASE postgres TO retro_migrator, retro_api_runtime, retro_worker_runtime, retro_ops_readonly;
```

3. `pg_restore` the `app`+`drizzle` dump into the target database (roles must exist first if restoring ACLs).
4. Confirm schemas `app` / `drizzle` are owned by `retro_migrator`.
5. Re-apply least-privilege grants with the repository provisioner on **local/test only**:

```bash
APP_ENV=test DATABASE_URL='postgres://…disposable…' pnpm --filter @retro-social/db db:provision:roles
```

Hosted grant re-application is **owner-executed** SQL / release job only (same grant matrix as `packages/db/src/roles.ts`); do not point `db:provision:roles` at hosted.

6. Apply any missing forward migrations as `retro_migrator` (`pnpm db:migrate`) if the dump predates the desired tip.
7. Verify: table counts, journal hashes, four-role negative probes, and that runtime roles can perform their **allowed** DML (see Stage B RLS note / migration `0030`).

## 3. Sufficiency statement

**Logical dump of `app`+`drizzle` + secret-store passwords + role DDL/GUCs + grant matrix** is sufficient to recover the application schema and data onto a new Postgres 17 instance for Project Space.

It is **not** sufficient alone for:

- PITR / point-in-time undo
- Object storage / Redis / KMS material
- Supabase dashboard settings (Data API off, Auth off, network)
- Proving RPO/RTO against production SLAs

## 4. Backup limitations (honest)

| Limitation | Impact |
|---|---|
| No roles-only dump if DB owner password unavailable | Must recreate roles from docs + secret store |
| Dump passwords never included | Password rotation / secret store is mandatory |
| RLS state is dumped | Foundation tables historically had RLS-on/zero-policy on hosted; tip includes `0030_disable_foundation_rls` |
| `--no-owner --no-privileges` drills | Do **not** prove ACL reconstruction (use with-owner dumps + role prep) |
| Physical daily backups (provider) | Separate from logical dump; restore path is provider-specific |
