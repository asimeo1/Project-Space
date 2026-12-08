/**
 * DESTRUCTIVE: drops and recreates the test database schema objects.
 * Requires TEST_DATABASE_URL (or DATABASE_URL ending in _test / retrosocial_test).
 */
import { createDb } from "./client.js";
import { applyMigrations } from "./migrate.js";

function assertDisposableUrl(url: string): void {
  const allowed =
    process.env.ALLOW_DESTRUCTIVE_DB_RESET === "1" ||
    /(_test|retrosocial_test)\b/i.test(url) ||
    /\/retrosocial_test(\?|$)/i.test(url);
  if (!allowed) {
    throw new Error(
      "Refusing destructive reset: set TEST_DATABASE_URL to a disposable DB or ALLOW_DESTRUCTIVE_DB_RESET=1",
    );
  }
}

async function main(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL or DATABASE_URL required");
  assertDisposableUrl(url);

  const { pool, close } = createDb({ connectionString: url, max: 1 });
  try {
    await pool.query(`
      DROP SCHEMA public CASCADE;
      CREATE SCHEMA public;
      GRANT ALL ON SCHEMA public TO public;
    `);
  } finally {
    await close();
  }

  await applyMigrations(url);
  console.log("Test database reset and migrations re-applied");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
