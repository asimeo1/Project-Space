import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema/index.js";
import { buildPostgresPoolConfig, type PostgresTlsOptions } from "./tls.js";

const { Pool } = pg;

export type DbSchema = typeof schema;
export type Database = NodePgDatabase<DbSchema>;

export type CreateDbOptions = {
  connectionString: string;
  /** Defaults to 10. */
  max?: number;
  idleTimeoutMillis?: number;
  connectionTimeoutMillis?: number;
  applicationName?: string;
  /** Optional verified TLS configuration (e.g. custom Root CA PEM for hosted Supabase). */
  tls?: PostgresTlsOptions;
};

export type DbHandle = {
  db: Database;
  pool: pg.Pool;
  /** End pool; safe to call multiple times. */
  close: () => Promise<void>;
};

/**
 * Create a pooled Drizzle client. Import from `@retro-social/db/client` ONLY in
 * server processes (`apps/api`, `apps/worker`, CLI scripts, server integration tests) —
 * never from `apps/web`, `apps/sandbox-renderer`, or browser-shared packages.
 */
export function createDb(options: CreateDbOptions): DbHandle {
  const poolConfig = buildPostgresPoolConfig(options.connectionString, {
    max: options.max ?? 10,
    idleTimeoutMillis: options.idleTimeoutMillis ?? 30_000,
    connectionTimeoutMillis: options.connectionTimeoutMillis ?? 10_000,
    applicationName: options.applicationName ?? "retro-social",
    options: "-c search_path=app,pg_catalog",
    tls: options.tls,
  });
  const pool = new Pool(poolConfig);

  const db = drizzle(pool, { schema });

  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    await pool.end();
  };

  return { db, pool, close };
}

export { checkDatabaseHealth } from "./health.js";
export { withTransaction, type Tx } from "./tx.js";
export {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";
export {
  consumeAccountToken,
  type AccountTokenPurpose,
  type ConsumedAccountToken,
  type ConsumeAccountTokenOptions,
} from "./tokens.js";
export { recordAuditLog, recordSecurityEvent, enqueueOutboxEvent } from "./events.js";
export {
  buildAppealDecisionEmailContent,
  buildEmailChangeConfirmContent,
  buildEnforcementNoticeEmailContent,
  buildPasswordRecoveryEmailContent,
  buildSecurityNoticeEmailContent,
  buildVerificationEmailContent,
  maskEmailAddress,
  sealAuthOutboxEmailPayload,
  unsealAuthOutboxEmailPayload,
  type AuthOutboxEmailContent,
  type AuthOutboxEmailEventType,
  type AuthOutboxEmailTemplate,
  type OutboxKeyRingConfig,
  type SealedOutboxEmailPayload,
} from "./outbox-email.js";
export {
  isStaffRoleKey,
  PERMISSION_DEFINITIONS,
  PERMISSION_MAP,
  ROLE_DEFINITIONS,
  ROLE_HIERARCHY_RANK,
  ROLE_KEYS,
  seedRbacCatalogue,
  STAFF_ROLE_KEYS,
  STAFF_ROLE_KEY_SET,
  type InvestigationResourceScope,
  type PermissionDefinition,
  type PermissionKey,
  type RoleKey,
  type RoleSeedDefinition,
} from "./rbac-catalogue.js";
export {
  bootstrapInitialOwner,
  OwnerBootstrapError,
  type BootstrapInitialOwnerInput,
  type BootstrapInitialOwnerResult,
} from "./owner-bootstrap.js";
export {
  buildPostgresPoolConfig,
  resolvePostgresTlsConfig,
  type BuildPostgresPoolConfigOptions,
  type PostgresTlsOptions,
} from "./tls.js";
export {
  assertDisposableTestDatabaseUrl,
  assertSeedTargetDatabaseUrl,
  DISPOSABLE_TEST_ROLE_RE,
  verifyConnectedDatabaseIdentity,
} from "./db-guard.js";
