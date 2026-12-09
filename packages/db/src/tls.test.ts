import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildPostgresPoolConfig, resolvePostgresTlsConfig } from "./tls.js";

const SAMPLE_PEM = [
  "-----BEGIN CERTIFICATE-----",
  "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAtestplaceholderonly",
  "-----END CERTIFICATE-----",
].join("\n");

interface EphemeralPki {
  dir: string;
  trustedCaPem: string;
  untrustedCaPem: string;
  validCertPem: string;
  validKeyPem: string;
  wrongHostCertPem: string;
  wrongHostKeyPem: string;
}

function generateEphemeralPki(): EphemeralPki {
  const dir = mkdtempSync(path.join(os.tmpdir(), "retro-pg-tls-pki-"));
  const run = (args: string[]) => execFileSync("openssl", args, { cwd: dir, stdio: "pipe" });

  // 1. Trusted CA
  run([
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    "ca.key",
    "-out",
    "ca.crt",
    "-days",
    "2",
    "-subj",
    "/CN=RetroSocialTestTrustedCA",
  ]);

  // 2. Untrusted CA
  run([
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    "other-ca.key",
    "-out",
    "other-ca.crt",
    "-days",
    "2",
    "-subj",
    "/CN=RetroSocialTestUntrustedCA",
  ]);

  // 3. Leaf cert valid for localhost + 127.0.0.1 signed by Trusted CA
  writeFileSync(
    path.join(dir, "valid-ext.cnf"),
    "subjectAltName=DNS:localhost,IP:127.0.0.1\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n",
  );
  run([
    "req",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    "valid.key",
    "-out",
    "valid.csr",
    "-subj",
    "/CN=localhost",
  ]);
  run([
    "x509",
    "-req",
    "-in",
    "valid.csr",
    "-CA",
    "ca.crt",
    "-CAkey",
    "ca.key",
    "-CAcreateserial",
    "-out",
    "valid.crt",
    "-days",
    "2",
    "-extfile",
    "valid-ext.cnf",
  ]);

  // 4. Leaf cert for wrong.example.invalid signed by Trusted CA (hostname mismatch)
  writeFileSync(
    path.join(dir, "wrong-ext.cnf"),
    "subjectAltName=DNS:wrong.example.invalid\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n",
  );
  run([
    "req",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    "wrong.key",
    "-out",
    "wrong.csr",
    "-subj",
    "/CN=wrong.example.invalid",
  ]);
  run([
    "x509",
    "-req",
    "-in",
    "wrong.csr",
    "-CA",
    "ca.crt",
    "-CAkey",
    "ca.key",
    "-CAcreateserial",
    "-out",
    "wrong.crt",
    "-days",
    "2",
    "-extfile",
    "wrong-ext.cnf",
  ]);

  return {
    dir,
    trustedCaPem: readFileSync(path.join(dir, "ca.crt"), "utf8"),
    untrustedCaPem: readFileSync(path.join(dir, "other-ca.crt"), "utf8"),
    validCertPem: readFileSync(path.join(dir, "valid.crt"), "utf8"),
    validKeyPem: readFileSync(path.join(dir, "valid.key"), "utf8"),
    wrongHostCertPem: readFileSync(path.join(dir, "wrong.crt"), "utf8"),
    wrongHostKeyPem: readFileSync(path.join(dir, "wrong.key"), "utf8"),
  };
}

function buildPgErrorResponse(code: string, message: string): Buffer {
  const fields = Buffer.concat([
    Buffer.from("SFATAL\0", "utf8"),
    Buffer.from(`C${code}\0`, "utf8"),
    Buffer.from(`M${message}\0`, "utf8"),
    Buffer.from("\0", "utf8"),
  ]);
  const header = Buffer.alloc(5);
  header.write("E", 0, 1, "utf8");
  header.writeInt32BE(4 + fields.length, 1);
  return Buffer.concat([header, fields]);
}

async function startMockPgTlsServer(
  cert: string,
  key: string,
): Promise<{ port: number; close: () => Promise<void> }> {
  const server = net.createServer((rawSocket) => {
    rawSocket.once("data", (chunk) => {
      // PostgreSQL SSLRequest magic: length 8 + code 80877103 (0x04d2162f)
      if (chunk.length >= 8 && chunk.readInt32BE(4) === 80877103) {
        rawSocket.write("S");
        const tlsSocket = new tls.TLSSocket(rawSocket, {
          isServer: true,
          cert,
          key,
        });
        tlsSocket.on("error", () => {
          tlsSocket.destroy();
        });
        tlsSocket.once("secure", () => {
          // Wait for client's PostgreSQL StartupMessage, then reply with a deterministic PG error
          // proving TLS handshake succeeded and PostgreSQL wire protocol was reached.
          tlsSocket.once("data", () => {
            tlsSocket.write(buildPgErrorResponse("28P01", "TLS_HANDSHAKE_VERIFIED_OK"));
            tlsSocket.end();
          });
        });
      } else {
        rawSocket.destroy();
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Failed to bind mock PostgreSQL TLS server");
  }

  return {
    port: address.port,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe("Phase 1B-S verified node-postgres TLS configuration & real handshakes", () => {
  let pki: EphemeralPki;

  beforeAll(() => {
    pki = generateEphemeralPki();
  });

  afterAll(() => {
    rmSync(pki.dir, { recursive: true, force: true });
  });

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

  it("preserves pinned CA, rejectUnauthorized=true, and servername inside actual node-postgres Client connectionParameters without pg-connection-string override", () => {
    const hostedUrl =
      "postgresql://retro_api_runtime.tiwkuxgetostpherkpsp:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=verify-full";

    const poolConfig = buildPostgresPoolConfig(
      hostedUrl,
      {
        applicationName: "retro-social-api",
        tls: { ca: SAMPLE_PEM },
      },
      {},
    );

    // Must NOT pass connectionString to pg (which would trigger pg-connection-string ssl overwrite)
    expect(poolConfig.connectionString).toBeUndefined();
    expect(poolConfig.host).toBe("aws-0-eu-west-1.pooler.supabase.com");
    expect(poolConfig.port).toBe(5432);
    expect(poolConfig.user).toBe("retro_api_runtime.tiwkuxgetostpherkpsp");
    expect(poolConfig.database).toBe("postgres");

    // Inspect actual instantiated pg.Client connectionParameters!
    const client = new pg.Client(poolConfig);
    const actualSsl = (
      client as unknown as {
        connectionParameters: {
          ssl?: { rejectUnauthorized?: boolean; servername?: string; ca?: string };
        };
      }
    ).connectionParameters.ssl;

    expect(actualSsl).toBeDefined();
    expect(actualSsl?.rejectUnauthorized).toBe(true);
    expect(actualSsl?.servername).toBe("aws-0-eu-west-1.pooler.supabase.com");
    expect(actualSsl?.ca).toBe(SAMPLE_PEM);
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

    const caFile = path.join(pki.dir, "supabase-ca.crt");
    writeFileSync(caFile, SAMPLE_PEM, "utf8");
    const fromPath = resolvePostgresTlsConfig(hostedUrl, undefined, {
      DATABASE_SSL_CA_PATH: caFile,
    });
    expect(fromPath?.rejectUnauthorized).toBe(true);
    expect(fromPath?.ca).toBe(SAMPLE_PEM);
  });

  it("rejects insecure sslmode values, conflicting/duplicate parameters, libpq overrides, and rejectUnauthorized=false", () => {
    const base =
      "postgresql://retro_api_runtime.tiwkuxgetostpherkpsp:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres";

    const insecureOrConflictingUrls = [
      base,
      `${base}?sslmode=disable`,
      `${base}?sslmode=allow`,
      `${base}?sslmode=prefer`,
      `${base}?sslmode=require`,
      `${base}?sslmode=verify-ca`,
      `${base}?sslmode=verify-full&sslmode=disable`,
      `${base}?ssl=no-verify`,
      `${base}?ssl=false`,
      `${base}?sslmode=verify-full&uselibpqcompat=true`,
      `${base}?sslmode=verify-full&sslrootcert=/tmp/ca.pem`,
      `${base}?sslmode=verify-full&sslnegotiation=direct`,
    ];

    for (const url of insecureOrConflictingUrls) {
      expect(() => buildPostgresPoolConfig(url, {}, {}), `Should reject ${url}`).toThrow();
    }

    expect(() =>
      buildPostgresPoolConfig(
        `${base}?sslmode=verify-full`,
        { tls: { rejectUnauthorized: false } },
        {},
      ),
    ).toThrow(/rejectUnauthorized=false/i);

    expect(() =>
      buildPostgresPoolConfig(
        "postgres://retrosocial_test:pw@127.0.0.1:5433/retrosocial_test",
        { tls: { rejectUnauthorized: false } },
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

  it("completes a REAL node-postgres TLS handshake with a trusted pinned CA and matching hostname", async () => {
    const mockServer = await startMockPgTlsServer(pki.validCertPem, pki.validKeyPem);
    try {
      const cfg = buildPostgresPoolConfig(
        `postgresql://retro_api_runtime:pw@localhost:${mockServer.port}/postgres?sslmode=verify-full`,
        { tls: { ca: pki.trustedCaPem }, connectionTimeoutMillis: 5_000 },
        {},
      );
      const client = new pg.Client(cfg);
      try {
        await client.connect();
        expect.unreachable("Mock server returns PG 28P01 after verified TLS handshake");
      } catch (err) {
        const pgErr = err as { code?: string; message?: string };
        // Reaching PG wire error 28P01 proves the real TLS handshake & cert/SAN verification succeeded!
        expect(pgErr.code).toBe("28P01");
        expect(pgErr.message).toContain("TLS_HANDSHAKE_VERIFIED_OK");
      } finally {
        await client.end().catch(() => {});
      }
    } finally {
      await mockServer.close();
    }
  });

  it("REJECTS a REAL node-postgres TLS handshake when presented certificate is signed by an untrusted CA", async () => {
    const mockServer = await startMockPgTlsServer(pki.validCertPem, pki.validKeyPem);
    try {
      const cfg = buildPostgresPoolConfig(
        `postgresql://retro_api_runtime:pw@localhost:${mockServer.port}/postgres?sslmode=verify-full`,
        { tls: { ca: pki.untrustedCaPem }, connectionTimeoutMillis: 5_000 },
        {},
      );
      const client = new pg.Client(cfg);
      try {
        await client.connect();
        expect.unreachable("Untrusted CA must fail TLS handshake");
      } catch (err) {
        const tlsErr = err as { code?: string; message?: string };
        expect(tlsErr.code).not.toBe("28P01");
        expect(String(tlsErr.code ?? tlsErr.message)).toMatch(
          /UNABLE_TO_VERIFY_LEAF_SIGNATURE|SELF_SIGNED_CERT_IN_CHAIN|CERT_UNTRUSTED|unable to verify/i,
        );
      } finally {
        await client.end().catch(() => {});
      }
    } finally {
      await mockServer.close();
    }
  });

  it("REJECTS a REAL node-postgres TLS handshake on hostname / SAN mismatch even with a trusted CA", async () => {
    const mockServer = await startMockPgTlsServer(pki.wrongHostCertPem, pki.wrongHostKeyPem);
    try {
      const cfg = buildPostgresPoolConfig(
        `postgresql://retro_api_runtime:pw@localhost:${mockServer.port}/postgres?sslmode=verify-full`,
        { tls: { ca: pki.trustedCaPem }, connectionTimeoutMillis: 5_000 },
        {},
      );
      const client = new pg.Client(cfg);
      try {
        await client.connect();
        expect.unreachable("Hostname mismatch must fail RFC 2818 verification");
      } catch (err) {
        const tlsErr = err as { code?: string; message?: string };
        expect(tlsErr.code).not.toBe("28P01");
        expect(String(tlsErr.code ?? tlsErr.message)).toMatch(
          /ERR_TLS_CERT_ALTNAME_INVALID|Hostname\/IP does not match/i,
        );
      } finally {
        await client.end().catch(() => {});
      }
    } finally {
      await mockServer.close();
    }
  });
});
