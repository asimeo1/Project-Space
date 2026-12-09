import { pathToFileURL } from "node:url";
import { provisionDatabaseRoles } from "./roles.js";

async function main(): Promise<void> {
  const appEnv = process.env.APP_ENV?.trim();
  const url =
    appEnv === "test"
      ? process.env.TEST_DATABASE_URL
      : appEnv === "local"
        ? process.env.DATABASE_URL
        : undefined;
  const rolePassword = process.env.DB_ROLE_PROVISION_PASSWORD;
  if (!rolePassword) {
    throw new Error("DB_ROLE_PROVISION_PASSWORD is required (local/test only)");
  }
  await provisionDatabaseRoles(url, { rolePassword }, process.env);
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
