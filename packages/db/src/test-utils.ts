import { createDb, type DbHandle } from "./client.js";
import { applyMigrations } from "./migrate.js";

/**
 * Isolated test DB helpers. Point DATABASE_URL / TEST_DATABASE_URL at a disposable database.
 * Never run destructive tests against the ordinary development database without an explicit override.
 */
export async function createMigratedTestDb(connectionString: string): Promise<DbHandle> {
  await applyMigrations(connectionString);
  return createDb({
    connectionString,
    applicationName: "retro-social-test",
    max: 5,
  });
}

export async function truncateAllAppTables(handle: DbHandle): Promise<void> {
  await handle.pool.query(`
    DO $$ DECLARE r RECORD;
    BEGIN
      FOR r IN (
        SELECT tablename FROM pg_tables
        WHERE schemaname = 'public'
          AND tablename <> '__drizzle_migrations'
      ) LOOP
        EXECUTE 'TRUNCATE TABLE ' || quote_ident(r.tablename) || ' CASCADE';
      END LOOP;
    END $$;
  `);
}
