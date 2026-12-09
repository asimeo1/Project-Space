import { pathToFileURL } from "node:url";
import { provisionDatabaseRoles, type DatabaseRoleKey } from "./roles.js";

function readDistinctRolePasswords(
  env: NodeJS.ProcessEnv,
): Partial<Record<DatabaseRoleKey, string>> | undefined {
  const entries: Array<[DatabaseRoleKey, string | undefined]> = [
    ["migrator", env.DB_ROLE_MIGRATOR_PASSWORD],
    ["apiRuntime", env.DB_ROLE_API_PASSWORD],
    ["workerRuntime", env.DB_ROLE_WORKER_PASSWORD],
    ["opsReadonly", env.DB_ROLE_OPS_PASSWORD],
    ["testRunner", env.DB_ROLE_TEST_RUNNER_PASSWORD],
  ];
  const map: Partial<Record<DatabaseRoleKey, string>> = {};
  let count = 0;
  for (const [k, v] of entries) {
    if (v && v.trim()) {
      map[k] = v.trim();
      count++;
    }
  }
  return count > 0 ? map : undefined;
}

async function main(): Promise<void> {
  const appEnv = process.env.APP_ENV?.trim();
  const url =
    appEnv === "test"
      ? process.env.TEST_DATABASE_URL
      : appEnv === "local"
        ? process.env.DATABASE_URL
        : undefined;
  const rolePasswords = readDistinctRolePasswords(process.env);
  const rolePassword = process.env.DB_ROLE_PROVISION_PASSWORD;
  if (!rolePasswords && !rolePassword) {
    throw new Error(
      "Provide per-role passwords (DB_ROLE_*_PASSWORD) or DB_ROLE_PROVISION_PASSWORD for isolated local/test provisioning",
    );
  }
  await provisionDatabaseRoles(
    url,
    {
      rolePasswords,
      rolePassword,
      allowSharedTestPassword: !rolePasswords,
    },
    process.env,
  );
  console.log("Local/test PostgreSQL roles provisioned with least-privilege grants");
}

const isCliEntry =
  typeof process.argv[1] === "string" && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isCliEntry) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
