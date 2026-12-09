import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveMigrationExecutionPolicy } from "./db-guard.js";
import { applyMigrations } from "./migrate.js";

/**
 * Execute database migrations via CLI with mandatory fail-closed target, TLS, and
 * live connected PostgreSQL identity/privilege verification (P1BS-R1-02).
 */
export async function runMigrateCli(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const url = env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is required");
  }

  const policy = resolveMigrationExecutionPolicy(url, env);
  await applyMigrations(url, {
    verifyIdentity: policy.verifyIdentity,
    env,
  });
}

const isDirectEntry =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectEntry) {
  runMigrateCli()
    .then(() => {
      console.log("Migrations applied successfully");
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
