import {
  DynamicModule,
  Inject,
  Module,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import { createDb, type DbHandle } from "@retro-social/db/client";
import { HealthController } from "./health.controller.js";
import { APP_CONFIG, APP_DB_HANDLE } from "./tokens.js";
import { AuthModule } from "./auth/auth.module.js";

const EXPECTED_NON_LOCAL_API_ROLE_RE = /^retro_api_runtime(?:\.[a-z0-9_-]+)?$/;

/**
 * Verifies the live connected PostgreSQL role for non-local API execution:
 * - Must match the least-privilege `retro_api_runtime` role (or Supabase pooler tenant form).
 * - Must NOT be a superuser, `CREATEROLE`, `CREATEDB`, `BYPASSRLS`, or migrator/admin role.
 */
export async function verifyApiRuntimeDatabaseIdentity(
  dbHandle: DbHandle,
  appEnv: ServerConfig["public"]["appEnv"],
): Promise<void> {
  if (appEnv === "local") return;

  const res = await dbHandle.pool.query<{
    role_name: string;
    rolsuper: boolean;
    rolcreaterole: boolean;
    rolcreatedb: boolean;
    rolbypassrls: boolean;
  }>(
    `SELECT current_user AS role_name, r.rolsuper, r.rolcreaterole, r.rolcreatedb, r.rolbypassrls
     FROM pg_roles r
     WHERE r.rolname = current_user`,
  );

  const row = res.rows[0];
  if (!row) {
    throw new Error("Unable to verify live API PostgreSQL runtime identity");
  }
  if (!EXPECTED_NON_LOCAL_API_ROLE_RE.test(row.role_name)) {
    throw new Error(
      `API non-local runtime connected as unexpected PostgreSQL role "${row.role_name}" (expected retro_api_runtime)`,
    );
  }
  if (row.rolsuper || row.rolcreaterole || row.rolcreatedb || row.rolbypassrls) {
    throw new Error(
      `API non-local runtime role "${row.role_name}" possesses disallowed elevated PostgreSQL attributes`,
    );
  }
}

/**
 * Root API module. Owns the single shared PostgreSQL pool (`APP_DB_HANDLE`) created via
 * `@retro-social/db/client` (`buildPostgresPoolConfig` -> verified TLS, dedicated `app`
 * schema search_path, bounded pool size, clean shutdown) so feature modules never create
 * duplicate API database pools.
 */
@Module({})
export class AppModule implements OnModuleInit, OnModuleDestroy {
  constructor(
    @Optional() @Inject(APP_CONFIG) private readonly config?: ServerConfig,
    @Optional() @Inject(APP_DB_HANDLE) private readonly dbHandle?: DbHandle,
  ) {}

  async onModuleInit(): Promise<void> {
    if (this.config && this.dbHandle && this.config.public.appEnv !== "local") {
      await verifyApiRuntimeDatabaseIdentity(this.dbHandle, this.config.public.appEnv);
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.dbHandle) {
      await this.dbHandle.close().catch(() => {});
    }
  }

  static forRoot(config: ServerConfig): DynamicModule {
    const dbHandle = createDb({
      connectionString: config.databaseUrl,
      max: 8,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      applicationName: "project-space-api",
      tls:
        config.databaseSslCa || config.databaseSslCaPath
          ? { ca: config.databaseSslCa, caPath: config.databaseSslCaPath }
          : undefined,
    });

    return {
      module: AppModule,
      imports: [AuthModule.forRoot(config, dbHandle)],
      controllers: [HealthController],
      providers: [
        { provide: APP_CONFIG, useFactory: () => config },
        { provide: APP_DB_HANDLE, useFactory: () => dbHandle },
      ],
      exports: [APP_CONFIG, APP_DB_HANDLE, AuthModule],
    };
  }
}
