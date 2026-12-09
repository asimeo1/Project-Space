import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { resolvePostgresTlsConfig } from "./tls.js";

const SAMPLE_PEM = [
  "-----BEGIN CERTIFICATE-----",
  "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAtestplaceholderonly",
  "-----END CERTIFICATE-----",
].join("\n");

describe("Phase 1B-S verified node-postgres TLS configuration", () => {
  it("allows plain loopback connections when sslmode is omitted or disable", () => {
    expect(
      resolvePostgresTlsConfig(
        "postgres://retrosocial_test:pw@127.0.0.1:5433/retrosocial_test",
        undefined,
        {},
      ),
    ).toBeUndefined();

    expect(
      resolvePostgresTlsConfig(
        "postgres://retrosocial_test:pw@localhost:5433/retrosocial_test?sslmode=disable",
        undefined,
        {},
      ),
    ).toBeUndefined();
  });

  it("enforces sslmode=verify-full with rejectUnauthorized=true and servername on hosted Supabase connections", () => {
    const tls = resolvePostgresTlsConfig(
      "postgresql://retro_api_runtime.tiwkuxgetostpherkpsp:pw@aws-0-eu-central-1.pooler.supabase.com:5432/postgres?sslmode=verify-full",
      undefined,
      {},
    );

    expect(tls).toEqual({
      rejectUnauthorized: true,
      servername: "aws-0-eu-central-1.pooler.supabase.com",
    });
  });

  it("supports custom Root CA pinning via inline option, DATABASE_SSL_CA env, or DATABASE_SSL_CA_PATH file", () => {
    const hostedUrl =
      "postgresql://retro_api_runtime:pw@db.tiwkuxgetostpherkpsp.supabase.co:5432/postgres?sslmode=verify-full";

    const fromOption = resolvePostgresTlsConfig(hostedUrl, { ca: SAMPLE_PEM }, {});
    expect(fromOption?.rejectUnauthorized).toBe(true);
    expect(fromOption?.ca).toBe(SAMPLE_PEM);

    const fromEnv = resolvePostgresTlsConfig(hostedUrl, undefined, {
      DATABASE_SSL_CA: SAMPLE_PEM,
    });
    expect(fromEnv?.rejectUnauthorized).toBe(true);
    expect(fromEnv?.ca).toBe(SAMPLE_PEM);

    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "retro-tls-ca-"));
    try {
      const caFile = path.join(tmpDir, "supabase-ca.crt");
      writeFileSync(caFile, SAMPLE_PEM, "utf8");
      const fromPath = resolvePostgresTlsConfig(hostedUrl, undefined, {
        DATABASE_SSL_CA_PATH: caFile,
      });
      expect(fromPath?.rejectUnauthorized).toBe(true);
      expect(fromPath?.ca).toBe(SAMPLE_PEM);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("rejects insecure sslmode values, omitted sslmode, and rejectUnauthorized=false on hosted targets", () => {
    const base =
      "postgresql://retro_api_runtime.tiwkuxgetostpherkpsp:pw@aws-0-eu-central-1.pooler.supabase.com:5432/postgres";

    const insecureUrls = [
      base,
      `${base}?sslmode=disable`,
      `${base}?sslmode=allow`,
      `${base}?sslmode=prefer`,
      `${base}?sslmode=require`,
      `${base}?sslmode=verify-ca`,
    ];

    for (const url of insecureUrls) {
      expect(() => resolvePostgresTlsConfig(url, undefined, {}), `Should reject ${url}`).toThrow(
        /verify-full/i,
      );
    }

    expect(() =>
      resolvePostgresTlsConfig(`${base}?sslmode=verify-full`, { rejectUnauthorized: false }, {}),
    ).toThrow(/rejectUnauthorized=false/i);

    expect(() =>
      resolvePostgresTlsConfig(
        "postgres://retrosocial_test:pw@127.0.0.1:5433/retrosocial_test",
        { rejectUnauthorized: false },
        {},
      ),
    ).toThrow(/rejectUnauthorized=false/i);
  });

  it("rejects malformed non-PEM CA certificates", () => {
    const hostedUrl =
      "postgresql://retro_api_runtime:pw@db.tiwkuxgetostpherkpsp.supabase.co:5432/postgres?sslmode=verify-full";

    expect(() => resolvePostgresTlsConfig(hostedUrl, { ca: "not-a-pem-cert" }, {})).toThrow(
      /PEM-encoded/i,
    );
  });
});
