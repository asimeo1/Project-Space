import { describe, expect, it } from "vitest";
import {
  assertDisposableTestDatabaseUrl,
  assertSeedTargetDatabaseUrl,
  DISPOSABLE_TEST_ROLE_RE,
  HOSTED_MIGRATOR_ROLE_RE,
  parsePostgresUrl,
  redactPostgresUrl,
  resolveMigrationExecutionPolicy,
  verifyConnectedDatabaseIdentity,
} from "./db-guard.js";
import { applyMigrations } from "./migrate.js";

describe("P1B-01 & P1B-05 disposable database and seed target guards", () => {
  const TEST_ENV: NodeJS.ProcessEnv = { APP_ENV: "test", NODE_ENV: "test" };
  const LOCAL_ENV: NodeJS.ProcessEnv = { APP_ENV: "local", NODE_ENV: "development" };

  it("accepts a properly scoped disposable test database URL", () => {
    const parsed = assertDisposableTestDatabaseUrl(
      "postgres://retrosocial_test:supersecret@127.0.0.1:5433/retrosocial_test",
      TEST_ENV,
    );
    expect(parsed.database).toBe("retrosocial_test");
    expect(parsed.host).toBe("127.0.0.1");
    expect(parsed.username).toBe("retrosocial_test");
    expect(parsed.redacted).not.toContain("supersecret");
  });

  it("rejects misleading URLs containing _test in username, password, hostname, or query params", () => {
    const misleadingUrls = [
      "postgres://user_test:pass@127.0.0.1:5433/retrosocial",
      "postgres://retrosocial_test:pass_test@127.0.0.1:5433/retrosocial_prod",
      "postgres://retrosocial_test:pass@db-retrosocial_test.internal:5432/retrosocial",
      "postgres://retrosocial_test:pass@127.0.0.1:5433/retrosocial?application_name=retrosocial_test",
      "postgres://retrosocial_test:pass@127.0.0.1:5433/retrosocial_dev",
      "postgres://retrosocial_test:pass@127.0.0.1:5433/postgres",
    ];

    for (const url of misleadingUrls) {
      expect(
        () => assertDisposableTestDatabaseUrl(url, TEST_ENV),
        `Should reject ${url}`,
      ).toThrow();
    }
  });

  it("never exposes passwords or credentials in error messages", () => {
    const secretPw = "UltraSecretProdPassword999!";
    const badUrl = `postgres://retrosocial_test:${secretPw}@prod.example.com:5432/retrosocial_prod`;

    expect(redactPostgresUrl(badUrl)).not.toContain(secretPw);
    try {
      assertDisposableTestDatabaseUrl(badUrl, TEST_ENV);
      expect.unreachable("Expected guard to throw");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      expect(msg).not.toContain(secretPw);
    }
  });

  it("rejects missing URL, missing APP_ENV, production/local APP_ENV, and ignores ALLOW_DESTRUCTIVE_DB_RESET bypass", () => {
    const validTestUrl = "postgres://retrosocial_test:pw@127.0.0.1:5433/retrosocial_test";
    const devUrl = "postgres://retrosocial_dev:pw@127.0.0.1:5433/retrosocial_dev";

    expect(() => assertDisposableTestDatabaseUrl(undefined, TEST_ENV)).toThrow(/TEST_DATABASE_URL/);
    expect(() => assertDisposableTestDatabaseUrl(validTestUrl, {})).toThrow(/APP_ENV/);
    expect(() => assertDisposableTestDatabaseUrl(validTestUrl, { APP_ENV: "production" })).toThrow(
      /APP_ENV/,
    );
    expect(() => assertDisposableTestDatabaseUrl(validTestUrl, { APP_ENV: "local" })).toThrow(
      /APP_ENV/,
    );
    expect(() =>
      assertDisposableTestDatabaseUrl(validTestUrl, {
        APP_ENV: "test",
        NODE_ENV: "production",
      }),
    ).toThrow(/NODE_ENV=production/);

    // Attempting to bypass with legacy ALLOW_DESTRUCTIVE_DB_RESET=1 must still fail
    expect(() =>
      assertDisposableTestDatabaseUrl(devUrl, {
        APP_ENV: "test",
        ALLOW_DESTRUCTIVE_DB_RESET: "1",
      }),
    ).toThrow(/protected database/i);
  });

  it("rejects non-dedicated roles (such as postgres or retrosocial_dev) on destructive test operations", () => {
    expect(() =>
      assertDisposableTestDatabaseUrl(
        "postgres://postgres:pw@127.0.0.1:5433/retrosocial_test",
        TEST_ENV,
      ),
    ).toThrow(/dedicated test database role/i);

    expect(() =>
      assertDisposableTestDatabaseUrl(
        "postgres://retrosocial_dev:pw@127.0.0.1:5433/retrosocial_test",
        TEST_ENV,
      ),
    ).toThrow(/dedicated test database role/i);
  });

  it("validates live connected PostgreSQL database identity and rejects mismatches", async () => {
    const mismatchQueryable = {
      query: async <R extends Record<string, unknown>>() => ({
        rows: [
          {
            db_name: "retrosocial_prod",
            role_name: "retrosocial_test",
            is_superuser: "off",
          } as unknown as R,
        ],
      }),
    };

    await expect(
      verifyConnectedDatabaseIdentity(
        mismatchQueryable,
        "retrosocial_test",
        DISPOSABLE_TEST_ROLE_RE,
      ),
    ).rejects.toThrow(/identity mismatch/i);

    const badRoleQueryable = {
      query: async <R extends Record<string, unknown>>() => ({
        rows: [
          {
            db_name: "retrosocial_test",
            role_name: "postgres",
            is_superuser: "on",
          } as unknown as R,
        ],
      }),
    };

    await expect(
      verifyConnectedDatabaseIdentity(
        badRoleQueryable,
        "retrosocial_test",
        DISPOSABLE_TEST_ROLE_RE,
      ),
    ).rejects.toThrow(/not authorized/i);

    // REV1-04: Superuser connection rejected by default even when DB name and role match
    const superuserQueryable = {
      query: async <R extends Record<string, unknown>>() => ({
        rows: [
          {
            db_name: "retrosocial_test",
            role_name: "retrosocial_test",
            is_superuser: "on",
          } as unknown as R,
        ],
      }),
    };

    await expect(
      verifyConnectedDatabaseIdentity(
        superuserQueryable,
        "retrosocial_test",
        DISPOSABLE_TEST_ROLE_RE,
      ),
    ).rejects.toThrow(/superuser/i);

    await expect(
      verifyConnectedDatabaseIdentity(
        superuserQueryable,
        "retrosocial_test",
        DISPOSABLE_TEST_ROLE_RE,
        { allowSuperuser: true },
      ),
    ).resolves.toMatchObject({ database: "retrosocial_test", isSuperuser: true });
  });

  it("enforces fail-closed environment and target checks for development seed (P1B-05)", () => {
    const localDevUrl = "postgres://retrosocial_dev:pw@127.0.0.1:5433/retrosocial_dev";
    const testUrl = "postgres://retrosocial_test:pw@127.0.0.1:5433/retrosocial_test";

    expect(assertSeedTargetDatabaseUrl(localDevUrl, LOCAL_ENV).target.database).toBe(
      "retrosocial_dev",
    );
    expect(assertSeedTargetDatabaseUrl(testUrl, TEST_ENV).target.database).toBe("retrosocial_test");

    // Missing, staging, production, unknown APP_ENV all rejected
    expect(() => assertSeedTargetDatabaseUrl(localDevUrl, {})).toThrow(/APP_ENV/);
    expect(() => assertSeedTargetDatabaseUrl(localDevUrl, { APP_ENV: "production" })).toThrow(
      /APP_ENV/,
    );
    expect(() => assertSeedTargetDatabaseUrl(localDevUrl, { APP_ENV: "staging" })).toThrow(
      /APP_ENV/,
    );
    expect(() => assertSeedTargetDatabaseUrl(localDevUrl, { APP_ENV: "development" })).toThrow(
      /APP_ENV/,
    );

    // Remote host or prod DB name rejected even if APP_ENV=local
    expect(() =>
      assertSeedTargetDatabaseUrl(
        "postgres://retrosocial_dev:pw@10.0.0.5:5432/retrosocial_dev",
        LOCAL_ENV,
      ),
    ).toThrow(/loopback/i);
    expect(() =>
      assertSeedTargetDatabaseUrl(
        "postgres://retrosocial_dev:pw@127.0.0.1:5433/retrosocial_prod",
        LOCAL_ENV,
      ),
    ).toThrow(/protected database/i);
  });

  it("rejects malformed, multi-host, or parameter-overriding PostgreSQL URLs in parsePostgresUrl (REV1-04)", () => {
    expect(() => parsePostgresUrl("mysql://user:pw@127.0.0.1:3306/retrosocial_test")).toThrow(
      /protocol/i,
    );
    expect(() => parsePostgresUrl("postgres://user:pw@127.0.0.1:5433/")).toThrow(/database name/i);
    expect(() => parsePostgresUrl("not a url")).toThrow(/Invalid PostgreSQL/i);

    // Disallowed libpq / node-postgres override query parameters MUST be rejected
    const overrideUrls = [
      "postgres://retrosocial_test:pw@127.0.0.1:5433/retrosocial_test?host=prod.internal",
      "postgres://retrosocial_test:pw@127.0.0.1:5433/retrosocial_test?dbname=retrosocial_prod",
      "postgres://retrosocial_test:pw@127.0.0.1:5433/retrosocial_test?user=postgres",
      "postgres://retrosocial_test:pw@127.0.0.1:5433/retrosocial_test?options=-c%20search_path=evil",
      "postgres://retrosocial_test:pw@127.0.0.1:5433/retrosocial_test?service=prod",
      "postgres://retrosocial_test:pw@127.0.0.1,10.0.0.1:5433/retrosocial_test",
    ];
    for (const bad of overrideUrls) {
      expect(() => parsePostgresUrl(bad), `Should reject ${bad}`).toThrow();
    }

    // Safe allowlisted query parameters succeed
    expect(
      parsePostgresUrl(
        "postgres://retrosocial_test:pw@127.0.0.1:5433/retrosocial_test?sslmode=disable&connect_timeout=5&application_name=retro-test",
      ).database,
    ).toBe("retrosocial_test");
  });

  it("unconditionally blocks all Supabase direct, Supavisor pooler, domain, project-ref, IP literal, and TEST_DB_ALLOWED_HOST bypass attempts (Phase 1B-S)", () => {
    const blockedCases: Array<{ url: string; env?: NodeJS.ProcessEnv; label: string }> = [
      {
        label: "direct Supabase host",
        url: "postgres://retrosocial_test:pw@db.tiwkuxgetostpherkpsp.supabase.co:5432/retrosocial_test",
      },
      {
        label: "Supavisor session/transaction pooler host (supabase.com)",
        url: "postgres://retrosocial_test:pw@aws-0-eu-central-1.pooler.supabase.com:5432/retrosocial_test",
      },
      {
        label: "Supavisor pooler with tenant-qualified username",
        url: "postgres://retrosocial_test.tiwkuxgetostpherkpsp:pw@aws-0-eu-central-1.pooler.supabase.com:6543/retrosocial_test",
      },
      {
        label: "other Supabase domains (.net / .in)",
        url: "postgres://retrosocial_test:pw@db.region.supabase.net:5432/retrosocial_test",
      },
      {
        label: "other Supabase domain (.in)",
        url: "postgres://retrosocial_test:pw@db.region.supabase.in:5432/retrosocial_test",
      },
      {
        label: "hosted project ref in username even over loopback tunnel",
        url: "postgres://retrosocial_test.tiwkuxgetostpherkpsp:pw@127.0.0.1:5433/retrosocial_test",
      },
      {
        label: "hosted project ref in application_name query param",
        url: "postgres://retrosocial_test:pw@127.0.0.1:5433/retrosocial_test?application_name=tiwkuxgetostpherkpsp",
      },
      {
        label: "hosted project ref in database name",
        url: "postgres://retrosocial_test:pw@127.0.0.1:5433/retrosocial_test_tiwkuxgetostpherkpsp",
      },
      {
        label: "TEST_DB_ALLOWED_HOST override attempting to allow Supabase pooler",
        url: "postgres://retrosocial_test:pw@aws-0-eu-central-1.pooler.supabase.com:5432/retrosocial_test",
        env: {
          ...TEST_ENV,
          TEST_DB_ALLOWED_HOST: "aws-0-eu-central-1.pooler.supabase.com",
        },
      },
      {
        label: "TEST_DB_ALLOWED_HOST override attempting to allow custom hosted FQDN alias",
        url: "postgres://retrosocial_test:pw@db-alias.company.example.com:5432/retrosocial_test",
        env: {
          ...TEST_ENV,
          TEST_DB_ALLOWED_HOST: "db-alias.company.example.com",
        },
      },
      {
        label: "non-loopback IPv4 literal even with TEST_DB_ALLOWED_HOST",
        url: "postgres://retrosocial_test:pw@54.1.2.3:5432/retrosocial_test",
        env: { ...TEST_ENV, TEST_DB_ALLOWED_HOST: "54.1.2.3" },
      },
      {
        label: "non-loopback IPv6 literal even with TEST_DB_ALLOWED_HOST",
        url: "postgres://retrosocial_test:pw@[2600:1f18::1]:5432/retrosocial_test",
        env: { ...TEST_ENV, TEST_DB_ALLOWED_HOST: "[2600:1f18::1]" },
      },
      {
        label: "IPv4-mapped IPv6 address",
        url: "postgres://retrosocial_test:pw@[::ffff:10.0.0.5]:5432/retrosocial_test",
        env: { ...TEST_ENV, TEST_DB_ALLOWED_HOST: "[::ffff:10.0.0.5]" },
      },
    ];

    for (const c of blockedCases) {
      expect(
        () => assertDisposableTestDatabaseUrl(c.url, c.env ?? TEST_ENV),
        `Expected guard to reject: ${c.label}`,
      ).toThrow();
    }

    // Legitimate single-label disposable Docker/CI container alias is permitted when explicitly allowlisted
    expect(
      assertDisposableTestDatabaseUrl(
        "postgres://retrosocial_test:pw@postgres:5432/retrosocial_test",
        { ...TEST_ENV, TEST_DB_ALLOWED_HOST: "postgres" },
      ).host,
    ).toBe("postgres");
  });

  it("enforces fail-closed hosted migration policy and preserves local/test workflows (P1BS-R1-02)", async () => {
    const fakePem = "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----";
    const validHostedEnv: NodeJS.ProcessEnv = {
      APP_ENV: "production",
      SUPABASE_PROJECT_REF: "tiwkuxgetostpherkpsp",
      DATABASE_SSL_CA: fakePem,
    };
    const validPoolerUrl =
      "postgres://retro_migrator.tiwkuxgetostpherkpsp:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=verify-full";
    const validDirectUrl =
      "postgres://retro_migrator:pw@db.tiwkuxgetostpherkpsp.supabase.co:5432/postgres?sslmode=verify-full";

    // Approved Supavisor session-mode (port 5432) and direct Supabase targets pass with strict verification
    const poolerPolicy = resolveMigrationExecutionPolicy(validPoolerUrl, validHostedEnv);
    expect(poolerPolicy.mode).toBe("hosted");
    expect(poolerPolicy.verifyIdentity).toEqual({
      expectedDatabase: "postgres",
      allowedRolePattern: HOSTED_MIGRATOR_ROLE_RE,
      allowSuperuser: false,
      strictMigratorPrivileges: true,
    });

    const directPolicy = resolveMigrationExecutionPolicy(validDirectUrl, {
      ...validHostedEnv,
      APP_ENV: "staging",
    });
    expect(directPolicy.mode).toBe("hosted");
    expect(directPolicy.verifyIdentity.strictMigratorPrivileges).toBe(true);

    // Local development and disposable test workflows remain supported cleanly
    expect(
      resolveMigrationExecutionPolicy(
        "postgres://retrosocial_test:pw@127.0.0.1:5433/retrosocial_test",
        TEST_ENV,
      ),
    ).toMatchObject({
      mode: "test",
      verifyIdentity: {
        expectedDatabase: "retrosocial_test",
        allowSuperuser: false,
        strictMigratorPrivileges: false,
      },
    });
    expect(
      resolveMigrationExecutionPolicy(
        "postgres://retrosocial_dev:pw@127.0.0.1:5433/retrosocial_dev",
        LOCAL_ENV,
      ),
    ).toMatchObject({
      mode: "local",
      verifyIdentity: {
        expectedDatabase: "retrosocial_dev",
        allowSuperuser: false,
        strictMigratorPrivileges: false,
      },
    });

    // Reject all insecure or misconfigured hosted migration attempts
    const rejectedHostedCases: Array<{
      label: string;
      url: string;
      env: NodeJS.ProcessEnv;
      pattern: RegExp;
    }> = [
      {
        label: "Supavisor transaction-mode port 6543",
        url: "postgres://retro_migrator.tiwkuxgetostpherkpsp:pw@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=verify-full",
        env: validHostedEnv,
        pattern: /6543|session-affine/i,
      },
      {
        label: "missing APP_ENV on hosted target",
        url: validPoolerUrl,
        env: { SUPABASE_PROJECT_REF: "tiwkuxgetostpherkpsp", DATABASE_SSL_CA: fakePem },
        pattern: /APP_ENV/i,
      },
      {
        label: "APP_ENV=test targeting hosted Supabase",
        url: validPoolerUrl,
        env: {
          APP_ENV: "test",
          SUPABASE_PROJECT_REF: "tiwkuxgetostpherkpsp",
          DATABASE_SSL_CA: fakePem,
        },
        pattern: /APP_ENV/i,
      },
      {
        label: "missing sslmode=verify-full",
        url: "postgres://retro_migrator.tiwkuxgetostpherkpsp:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=require",
        env: validHostedEnv,
        pattern: /verify-full/i,
      },
      {
        label: "missing Root CA pinning",
        url: validPoolerUrl,
        env: { APP_ENV: "production", SUPABASE_PROJECT_REF: "tiwkuxgetostpherkpsp" },
        pattern: /Root CA/i,
      },
      {
        label: "mismatched SUPABASE_PROJECT_REF",
        url: validPoolerUrl,
        env: {
          APP_ENV: "production",
          SUPABASE_PROJECT_REF: "otherprojectref123",
          DATABASE_SSL_CA: fakePem,
        },
        pattern: /do not match approved/i,
      },
      {
        label: "postgres role on hosted Supabase",
        url: "postgres://postgres.tiwkuxgetostpherkpsp:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=verify-full",
        env: validHostedEnv,
        pattern: /do not match approved/i,
      },
      {
        label: "retro_api_runtime on hosted Supabase",
        url: "postgres://retro_api_runtime.tiwkuxgetostpherkpsp:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=verify-full",
        env: validHostedEnv,
        pattern: /do not match approved/i,
      },
      {
        label: "retro_worker_runtime on hosted Supabase",
        url: "postgres://retro_worker_runtime.tiwkuxgetostpherkpsp:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=verify-full",
        env: validHostedEnv,
        pattern: /do not match approved/i,
      },
      {
        label: "retro_ops_readonly on hosted Supabase",
        url: "postgres://retro_ops_readonly.tiwkuxgetostpherkpsp:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=verify-full",
        env: validHostedEnv,
        pattern: /do not match approved/i,
      },
      {
        label: "unexpected database name on hosted Supabase",
        url: "postgres://retro_migrator.tiwkuxgetostpherkpsp:pw@aws-0-eu-west-1.pooler.supabase.com:5432/other_db?sslmode=verify-full",
        env: validHostedEnv,
        pattern: /expected database/i,
      },
    ];

    for (const c of rejectedHostedCases) {
      expect(
        () => resolveMigrationExecutionPolicy(c.url, c.env),
        `Expected policy to reject: ${c.label}`,
      ).toThrow(c.pattern);
    }

    // Defense-in-depth: applyMigrations() refuses hosted URLs if verifyIdentity is omitted (before any socket connect)
    await expect(applyMigrations(validPoolerUrl, { env: validHostedEnv })).rejects.toThrow(
      /mandatory strict identity verification/i,
    );

    // Stage B defense-in-depth: applyMigrations() refuses caller-supplied overly permissive allowedRolePattern on hosted targets
    await expect(
      applyMigrations(validPoolerUrl, {
        env: validHostedEnv,
        verifyIdentity: {
          expectedDatabase: "postgres",
          allowedRolePattern: /.+/,
          allowSuperuser: false,
          strictMigratorPrivileges: true,
        },
      }),
    ).rejects.toThrow(/does not match authoritative hosted migrator pattern/i);

    // Live strictMigratorPrivileges checks reject elevated role attributes and memberships even if username matches
    const privilegedMock = {
      query: async <R extends Record<string, unknown>>(sql: string) => {
        if (sql.includes("current_database() AS db_name")) {
          return {
            rows: [
              {
                db_name: "postgres",
                role_name: "retro_migrator",
                session_role_name: "retro_migrator",
                is_superuser: "off",
              } as unknown as R,
            ],
          };
        }
        return {
          rows: [
            {
              rolsuper: false,
              rolcreatedb: false,
              rolcreaterole: true,
              rolreplication: false,
              rolbypassrls: true,
              rolinherit: false,
              has_db_create: true,
              direct_memberships: ["pg_read_all_data"],
            } as unknown as R,
          ],
        };
      },
    };

    await expect(
      verifyConnectedDatabaseIdentity(privilegedMock, "postgres", HOSTED_MIGRATOR_ROLE_RE, {
        allowSuperuser: false,
        strictMigratorPrivileges: true,
      }),
    ).rejects.toThrow(/CREATEROLE.*BYPASSRLS.*CREATE ON DATABASE.*pg_read_all_data/i);
  });
});
