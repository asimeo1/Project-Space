import pg from "pg";
import {
  assertDisposableTestDatabaseUrl,
  assertSeedTargetDatabaseUrl,
  parsePostgresUrl,
} from "./db-guard.js";

const { Pool } = pg;

export const DATABASE_ROLES = {
  migrator: "retro_migrator",
  apiRuntime: "retro_api_runtime",
  workerRuntime: "retro_worker_runtime",
  opsReadonly: "retro_ops_readonly",
  testRunner: "retro_test_runner",
} as const;

export type DatabaseRoleKey = keyof typeof DATABASE_ROLES;
export type DatabaseRoleName = (typeof DATABASE_ROLES)[DatabaseRoleKey];

export interface ProvisionRolesOptions {
  /** Local/test password assigned to provisioned non-superuser roles (never used in production). */
  rolePassword: string;
  /** Whether to include the disposable test runner role (true for test DBs). */
  includeTestRunner?: boolean;
}

const API_MUTABLE_TABLES = [
  "users",
  "reserved_usernames",
  "user_emails",
  "credentials",
  "sessions",
  "device_sessions",
  "account_tokens",
  "mfa_factors",
  "mfa_recovery_codes",
  "user_age_state",
  "age_assurance_records",
  "legal_policies",
  "legal_consent_records",
  "permissions",
  "roles",
  "role_permissions",
  "user_roles",
  "staff_invites",
  "outbox_events",
  "branding_config",
  "platform_settings",
  "data_deletion_requests",
  "privacy_settings",
] as const;

/** Append-only for runtime roles: INSERT + SELECT only, no UPDATE or DELETE. */
const APPEND_ONLY_AUDIT_TABLES = [
  "audit_logs",
  "security_events",
  "role_assignment_history",
] as const;

const WORKER_SELECT_UPDATE_TABLES = ["outbox_events", "user_age_state"] as const;
const WORKER_INSERT_ONLY_TABLES = ["security_events"] as const;
const WORKER_SELECT_ONLY_TABLES = ["users", "sessions", "data_deletion_requests"] as const;

/** Non-secret operational/audit tables readable by `retro_ops_readonly`. */
const OPS_READONLY_TABLES = [
  "audit_logs",
  "security_events",
  "outbox_events",
  "platform_settings",
  "branding_config",
  "legal_policies",
  "roles",
  "permissions",
  "role_permissions",
  "role_assignment_history",
  "users",
  "data_deletion_requests",
] as const;

function quoteIdent(name: string): string {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) {
    throw new Error(`Invalid SQL identifier: "${name}"`);
  }
  return `"${name}"`;
}

function quoteLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function tableList(names: readonly string[]): string {
  return names.map((t) => `"public".${quoteIdent(t)}`).join(", ");
}

/**
 * Construct a PostgreSQL connection URL for a specific provisioned role against the same target DB.
 */
export function buildRoleConnectionString(
  baseConnectionString: string,
  roleName: DatabaseRoleName,
  rolePassword: string,
): string {
  const parsed = new URL(baseConnectionString);
  parsed.username = roleName;
  parsed.password = rolePassword;
  return parsed.toString();
}

/**
 * Provision least-privilege PostgreSQL roles and explicit grants on a local/test database (P1B-07).
 *
 * - Strictly refuses execution outside verified local development or disposable test targets.
 * - All runtime roles are NOSUPERUSER, NOCREATEDB, NOCREATEROLE, NOREPLICATION.
 * - Revokes broad grants from PUBLIC.
 * - Distinguishes PostgreSQL privilege separation from application-level RBAC.
 */
export async function provisionDatabaseRoles(
  adminConnectionString: string | undefined,
  options: ProvisionRolesOptions,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  if (!options.rolePassword || options.rolePassword.length < 12) {
    throw new Error("rolePassword must be at least 12 characters for local/test role provisioning");
  }

  const appEnv = env.APP_ENV?.trim();
  const target =
    appEnv === "test"
      ? assertDisposableTestDatabaseUrl(adminConnectionString, env)
      : assertSeedTargetDatabaseUrl(adminConnectionString, env).target;

  const dbIdent = quoteIdent(target.database);
  const pwLit = quoteLiteral(options.rolePassword);

  const rolesToCreate: DatabaseRoleName[] = [
    DATABASE_ROLES.migrator,
    DATABASE_ROLES.apiRuntime,
    DATABASE_ROLES.workerRuntime,
    DATABASE_ROLES.opsReadonly,
  ];
  if (options.includeTestRunner ?? appEnv === "test") {
    rolesToCreate.push(DATABASE_ROLES.testRunner);
  }

  const pool = new Pool({
    connectionString: adminConnectionString!,
    max: 1,
    application_name: "retro-social-provision-roles",
    connectionTimeoutMillis: 10_000,
  });

  const client = await pool.connect();
  try {
    // 1. Create or update non-superuser login roles idempotently.
    for (const roleName of rolesToCreate) {
      const roleIdent = quoteIdent(roleName);
      await client.query(`
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ${quoteLiteral(roleName)}) THEN
            CREATE ROLE ${roleIdent}
              LOGIN
              NOINHERIT
              PASSWORD ${pwLit};
          ELSE
            ALTER ROLE ${roleIdent}
              LOGIN
              NOINHERIT
              PASSWORD ${pwLit};
          END IF;
        END $$;
      `);
    }

    // 2. Revoke all broad PUBLIC privileges on database, schema, tables, and sequences.
    await client.query(`REVOKE ALL ON DATABASE ${dbIdent} FROM PUBLIC`);
    await client.query(`REVOKE ALL ON SCHEMA public FROM PUBLIC`);
    await client.query(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC`);
    await client.query(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC`);
    await client.query(
      `ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC`,
    );
    await client.query(
      `ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC`,
    );

    // 3. Reset existing grants on our managed roles for clean idempotency.
    for (const roleName of rolesToCreate) {
      const roleIdent = quoteIdent(roleName);
      await client.query(`REVOKE ALL ON SCHEMA public FROM ${roleIdent}`);
      await client.query(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${roleIdent}`);
      await client.query(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${roleIdent}`);
      await client.query(`GRANT CONNECT ON DATABASE ${dbIdent} TO ${roleIdent}`);
    }

    // 4. Migrator role — permitted schema/DDL operations on public & drizzle schemas.
    await client.query(
      `GRANT USAGE, CREATE ON SCHEMA public TO ${quoteIdent(DATABASE_ROLES.migrator)}`,
    );
    await client.query(
      `GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO ${quoteIdent(DATABASE_ROLES.migrator)}`,
    );
    await client.query(
      `GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO ${quoteIdent(DATABASE_ROLES.migrator)}`,
    );
    await client.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'drizzle') THEN
          EXECUTE 'GRANT USAGE, CREATE ON SCHEMA drizzle TO ${DATABASE_ROLES.migrator}';
          EXECUTE 'GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA drizzle TO ${DATABASE_ROLES.migrator}';
          EXECUTE 'GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA drizzle TO ${DATABASE_ROLES.migrator}';
        END IF;
      END $$;
    `);

    // 5. API runtime role — USAGE only (NO CREATE/DDL), explicit DML, append-only audit/security logs.
    const apiIdent = quoteIdent(DATABASE_ROLES.apiRuntime);
    await client.query(`GRANT USAGE ON SCHEMA public TO ${apiIdent}`);
    await client.query(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON ${tableList(API_MUTABLE_TABLES)} TO ${apiIdent}`,
    );
    await client.query(
      `GRANT SELECT, INSERT ON ${tableList(APPEND_ONLY_AUDIT_TABLES)} TO ${apiIdent}`,
    );
    await client.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${apiIdent}`);

    // 6. Worker runtime role — minimal privileges ONLY (zero access to credentials, MFA, tokens, audit_logs).
    const workerIdent = quoteIdent(DATABASE_ROLES.workerRuntime);
    await client.query(`GRANT USAGE ON SCHEMA public TO ${workerIdent}`);
    await client.query(
      `GRANT SELECT, UPDATE ON ${tableList(WORKER_SELECT_UPDATE_TABLES)} TO ${workerIdent}`,
    );
    await client.query(`GRANT INSERT ON ${tableList(WORKER_INSERT_ONLY_TABLES)} TO ${workerIdent}`);
    await client.query(`GRANT SELECT ON ${tableList(WORKER_SELECT_ONLY_TABLES)} TO ${workerIdent}`);

    // 7. Restricted operational read-only role — non-secret metadata/audit SELECT only, zero writes.
    const opsIdent = quoteIdent(DATABASE_ROLES.opsReadonly);
    await client.query(`GRANT USAGE ON SCHEMA public TO ${opsIdent}`);
    await client.query(`GRANT SELECT ON ${tableList(OPS_READONLY_TABLES)} TO ${opsIdent}`);

    // 8. Disposable test runner role (test DB only).
    if (rolesToCreate.includes(DATABASE_ROLES.testRunner)) {
      const testIdent = quoteIdent(DATABASE_ROLES.testRunner);
      await client.query(`GRANT USAGE, CREATE ON SCHEMA public TO ${testIdent}`);
      await client.query(`GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO ${testIdent}`);
      await client.query(`GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO ${testIdent}`);
    }
  } finally {
    client.release();
    await pool.end();
  }
}

/**
 * Inspect `pg_roles` to confirm none of the runtime roles possess superuser or DDL-admin attributes.
 */
export async function inspectRoleAttributes(connectionString: string): Promise<
  Array<{
    rolname: string;
    rolsuper: boolean;
    rolcreatedb: boolean;
    rolcreaterole: boolean;
    rolbypassrls: boolean;
  }>
> {
  const target = parsePostgresUrl(connectionString);
  void target;
  const pool = new Pool({
    connectionString,
    max: 1,
    application_name: "retro-social-inspect-roles",
  });
  try {
    const res = await pool.query<{
      rolname: string;
      rolsuper: boolean;
      rolcreatedb: boolean;
      rolcreaterole: boolean;
      rolbypassrls: boolean;
    }>(
      `SELECT rolname, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls
       FROM pg_roles
       WHERE rolname = ANY($1::text[])
       ORDER BY rolname ASC`,
      [Object.values(DATABASE_ROLES)],
    );
    return res.rows;
  } finally {
    await pool.end();
  }
}
