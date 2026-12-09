import { DynamicModule, Inject, Module, OnModuleDestroy, Optional } from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import { createDb, type DbHandle } from "@retro-social/db/client";
import { HealthController } from "./health.controller.js";
import { APP_CONFIG, APP_DB_HANDLE } from "./tokens.js";
import { AuthModule } from "./auth/auth.module.js";

/**
 * Root API module. Owns the single shared PostgreSQL pool (`APP_DB_HANDLE`) created via
 * `@retro-social/db/client` (`buildPostgresPoolConfig` -> verified TLS, dedicated `app`
 * schema search_path, bounded pool size, clean shutdown) so feature modules never create
 * duplicate API database pools.
 */
@Module({})
export class AppModule implements OnModuleDestroy {
  constructor(@Optional() @Inject(APP_DB_HANDLE) private readonly dbHandle?: DbHandle) {}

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
        { provide: APP_CONFIG, useValue: config },
        { provide: APP_DB_HANDLE, useValue: dbHandle },
      ],
      exports: [APP_CONFIG, APP_DB_HANDLE, AuthModule],
    };
  }
}
