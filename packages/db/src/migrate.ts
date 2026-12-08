import { migrate } from "drizzle-orm/node-postgres/migrator";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createDb } from "./client.js";

const here = path.dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_FOLDER = path.resolve(here, "../migrations");

/**
 * Apply committed migrations. Intended for CLI / CI — not automatic app startup in production.
 */
export async function applyMigrations(connectionString: string): Promise<void> {
  const { db, close } = createDb({
    connectionString,
    applicationName: "retro-social-migrate",
    max: 1,
  });
  try {
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  } finally {
    await close();
  }
}
