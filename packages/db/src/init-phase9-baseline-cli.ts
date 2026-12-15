/**
 * Controlled Phase 9 baseline initialization CLI.
 *
 * Requires APP_ENV local|test|staging and an explicit DATABASE_URL whose role may INSERT
 * into progression configuration catalogues (typically retro_api_runtime after Stage C.1,
 * or local retrosocial_dev / test admin for disposable DBs).
 *
 * Never run as retro_worker_runtime. Never targets production without explicit APP_ENV=production
 * plus INIT_PHASE9_BASELINE_CONFIRM=I_UNDERSTAND_PRODUCTION_BASELINE_INIT.
 */
import { createDb } from "./client.js";
import { assertSeedTargetDatabaseUrl, verifyConnectedDatabaseIdentity } from "./db-guard.js";
import { initializePhase9Baseline } from "./phase9-baseline.js";

async function main() {
  const appEnv = process.env.APP_ENV?.trim();
  if (!appEnv) {
    throw new Error("APP_ENV is required");
  }
  if (appEnv === "production") {
    if (process.env.INIT_PHASE9_BASELINE_CONFIRM !== "I_UNDERSTAND_PRODUCTION_BASELINE_INIT") {
      throw new Error(
        "Refusing production baseline init without INIT_PHASE9_BASELINE_CONFIRM=I_UNDERSTAND_PRODUCTION_BASELINE_INIT",
      );
    }
  }

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");

  // Local/test: assertSeedTarget. Staging/production: parse-only identity checks below.
  if (appEnv === "local" || appEnv === "test") {
    assertSeedTargetDatabaseUrl(url, process.env);
  }

  const handle = createDb({
    connectionString: url,
    applicationName: "phase9-baseline-init",
    max: 2,
    tls:
      process.env.DATABASE_SSL_CA || process.env.DATABASE_SSL_CA_PATH
        ? {
            ca: process.env.DATABASE_SSL_CA,
            caPath: process.env.DATABASE_SSL_CA_PATH,
          }
        : undefined,
  });

  try {
    const identity = await handle.pool.query<{
      current_user: string;
      current_database: string;
    }>(`SELECT current_user, current_database()`);
    const role = identity.rows[0]?.current_user ?? "";
    if (role === "retro_worker_runtime") {
      throw new Error("Refusing Phase 9 baseline init as retro_worker_runtime");
    }

    if (appEnv === "local" || appEnv === "test") {
      const { target } = assertSeedTargetDatabaseUrl(url, process.env);
      await verifyConnectedDatabaseIdentity(
        handle.pool,
        target.database,
        /^(?:retrosocial_dev|retrosocial_seed|retrosocial_test|retrosocial_ci|retro_test_runner|retro_migrator|retro_api_runtime)$/,
        { allowSuperuser: false },
      );
    }

    const result = await initializePhase9Baseline(handle.db, handle.pool, {
      localDevMode: appEnv === "local" || appEnv === "test",
    });

    console.log(
      JSON.stringify({
        ok: result.assessmentAfter.complete,
        status: result.status,
        missing_before: result.assessmentBefore.missing,
        missing_after: result.assessmentAfter.missing,
        counts_after: result.assessmentAfter.counts,
        approved_for_production_present: result.assessmentAfter.hasApprovedProductionRules,
        role,
        database: identity.rows[0]?.current_database,
      }),
    );

    if (!result.assessmentAfter.complete) {
      process.exitCode = 2;
    }
  } finally {
    await handle.close();
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : "unknown";
  console.error(JSON.stringify({ ok: false, error: message.slice(0, 300) }));
  process.exit(1);
});
