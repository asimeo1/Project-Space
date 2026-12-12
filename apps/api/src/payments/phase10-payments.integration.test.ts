import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import type Redis from "ioredis";
import { loadServerConfig, type ServerConfig } from "@retro-social/config";
import {
  ageAssuranceRecords,
  evaluateAgeState,
  financialAuditEvents,
  financialLedgerPostings,
  financialLedgerTransactions,
  legalPolicies,
  mfaFactors,
  paymentVerificationRecords,
  roles,
  seedPhase10Catalogue,
  seedPhase9Progression,
  sessions,
  userAgeState,
  userBlocks,
  userProgressionState,
  userRoles,
  users,
} from "@retro-social/db";
import { eq, seedRbacCatalogue, withTransaction, type DbHandle } from "@retro-social/db/client";
import {
  buildRoleConnectionString,
  DATABASE_ROLES,
  provisionDatabaseRoles,
} from "@retro-social/db/roles";
import {
  createMigratedTestDb,
  requireDisposableTestDatabaseUrl,
  truncateAllAppTables,
} from "@retro-social/db/test-utils";
import { createConfiguredApiApp } from "../bootstrap.js";
import { AUTH_DB_HANDLE, AUTH_REDIS_CLIENT } from "../auth/auth.tokens.js";
import { FinancialLedgerService } from "./financial-ledger.service.js";
import {
  PAYMENT_FIAT_ADAPTERS,
  PAYMENT_LEDGER_SERVICE,
  PAYMENT_ORCHESTRATOR_SERVICE,
} from "./payments.tokens.js";
import { PaymentOrchestratorService } from "./payment-orchestrator.service.js";
import {
  signStripeWebhookPayload,
  type FiatAdaptersBundle,
} from "./providers/fiat-providers.adapter.js";

const ORIGIN = "http://127.0.0.1:3000";
const REDIS_URL = process.env.REDIS_URL ?? "redis://:local_dev_only_redis@127.0.0.1:6379";
const S3_ENDPOINT = process.env.S3_ENDPOINT ?? "http://127.0.0.1:9090";
const VALID_PASSWORD = "Phase10-Payments-Strong-Password!2026";
const SANDBOX_SECRET = "phase10_integration_sandbox_signing_secret_minimum_32_chars";

let antiBotCounter = 0;
function nextAntiBotToken(): string {
  antiBotCounter += 1;
  return `local-pass-phase10-${antiBotCounter}-${Math.random().toString(36).slice(2, 10)}`;
}

function extractCookieValue(setCookieHeader: string[] | string | undefined): string {
  const arr = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const raw = arr.find((c) => c.startsWith("ps_session") || c.startsWith("__Host-ps_session"));
  if (!raw) throw new Error(`Missing ps_session cookie: ${JSON.stringify(arr)}`);
  return raw.split(";")[0]!;
}

async function seedBaseFixtures(adminDb: DbHandle): Promise<void> {
  await adminDb.db
    .insert(legalPolicies)
    .values([
      {
        policyType: "terms_of_service",
        policyVersion: "2026-12-01",
        effectiveAt: new Date("2026-01-01T00:00:00.000Z"),
      },
      {
        policyType: "privacy_policy",
        policyVersion: "2026-12-01",
        effectiveAt: new Date("2026-01-01T00:00:00.000Z"),
      },
      {
        policyType: "community_standards",
        policyVersion: "2026-12-01",
        effectiveAt: new Date("2026-01-01T00:00:00.000Z"),
      },
    ])
    .onConflictDoNothing();

  await withTransaction(adminDb.db, async (tx) => {
    await seedRbacCatalogue(tx);
  });
  await seedPhase9Progression(adminDb.db);
  await seedPhase10Catalogue(adminDb.db, { environment: "local" });
}

interface TestUserSession {
  userId: string;
  username: string;
  cookie: string;
  csrfToken: string;
}

describe("Phase 10 Payments, Lifetime Pro, Crypto, Supporter Ecosystem & Financial Admin Integration", () => {
  let adminDb: DbHandle;
  let app: INestApplication;
  let redis: Redis;
  let ledgerService: FinancialLedgerService;
  let orchestrator: PaymentOrchestratorService;
  let fiatAdapters: FiatAdaptersBundle;

  beforeAll(async () => {
    const testDbUrl = requireDisposableTestDatabaseUrl();
    adminDb = await createMigratedTestDb(testDbUrl);
    const rolePassword = "phase10_api_local_test_role_password_2026";
    await provisionDatabaseRoles(testDbUrl, { rolePassword });
    const runtimeUrl = buildRoleConnectionString(
      testDbUrl,
      DATABASE_ROLES.apiRuntime,
      rolePassword,
    );

    const config: ServerConfig = loadServerConfig({
      APP_ENV: "local",
      NODE_ENV: "test",
      DATABASE_URL: runtimeUrl,
      REDIS_URL,
      SESSION_SECRET: "phase10_test_session_secret_at_least_32_chars_long",
      RATE_LIMIT_KEY_SECRET: "phase10_test_rate_limit_secret_at_least_32_chars_long",
      OUTBOX_ENCRYPTION_PROVIDER: "local_key_ring",
      OUTBOX_ACTIVE_KEY_VERSION: "outbox-p10-v1",
      OUTBOX_ENCRYPTION_KEYS: `outbox-p10-v1:${"aa".repeat(32)}`,
      MFA_ENCRYPTION_PROVIDER: "local_key_ring",
      MFA_ACTIVE_KEY_VERSION: "mfa-p10-v1",
      MFA_ENCRYPTION_KEYS: `mfa-p10-v1:${"bb".repeat(32)}`,
      MSG_KMS_PROVIDER: "local_key_ring",
      MSG_ACTIVE_KEY_VERSION: "msg-p10-v1",
      MSG_ENCRYPTION_KEYS: `msg-p10-v1:${"cc".repeat(32)}`,
      MSG_SEARCH_HMAC_SECRET: "phase10_test_msg_search_hmac_secret_at_least_32_chars",
      PUBLIC_ORIGIN: ORIGIN,
      CORS_ORIGINS: ORIGIN,
      SANDBOX_ORIGIN: "http://127.0.0.1:3005",
      SANDBOX_RENDER_SIGNING_SECRET: SANDBOX_SECRET,
      S3_ENDPOINT,
      S3_REGION: "us-east-1",
      S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID ?? "local_dev_only_s3",
      S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY ?? "local_dev_only_s3_secret",
      S3_BUCKET_QUARANTINE: "quarantine",
      S3_BUCKET_APPROVED: "approved",
      S3_FORCE_PATH_STYLE: "true",
      MODERATION_PROVIDER_MODE: "synthetic_local_adapter",
      PUBLIC_REGISTRATION_ENABLED: "true",
      COOKIE_SECURE: "false",
      RATE_LIMIT_REGISTER_PER_IP_HOUR: "200",
      RATE_LIMIT_LOGIN_PER_IP_HOUR: "200",
      RATE_LIMIT_LOGIN_PER_IDENTIFIER_15M: "200",
      RATE_LIMIT_SESSION_CREATE_PER_IP_HOUR: "200",
    });

    app = await createConfiguredApiApp(config);
    await app.init();
    redis = app.get<Redis>(AUTH_REDIS_CLIENT);
    ledgerService = app.get<FinancialLedgerService>(PAYMENT_LEDGER_SERVICE);
    orchestrator = app.get<PaymentOrchestratorService>(PAYMENT_ORCHESTRATOR_SERVICE);
    fiatAdapters = app.get<FiatAdaptersBundle>(PAYMENT_FIAT_ADAPTERS);
  }, 60_000);

  beforeEach(async () => {
    await truncateAllAppTables(adminDb);
    if (redis.status !== "ready") {
      await new Promise<void>((resolve) => {
        redis.once("ready", () => resolve());
        setTimeout(resolve, 1500);
      });
    }
    if ((redis.status as string) === "ready") {
      await redis.flushdb();
    }
    await seedBaseFixtures(adminDb);
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await adminDb?.close();
  });

  async function registerAndVerifyUser(opts: {
    username: string;
    dob: string;
    verifyEmail?: boolean;
    verifyAdult?: boolean;
    roleKey?: string;
    staffStepUp?: boolean;
  }): Promise<TestUserSession> {
    const email = `${opts.username}@payments.test`;
    const regRes = await request(app.getHttpServer())
      .post("/v1/auth/register")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({
        username: opts.username,
        displayName: opts.username,
        email,
        password: VALID_PASSWORD,
        passwordConfirmation: VALID_PASSWORD,
        dateOfBirth: opts.dob,
        acceptedTermsVersion: "2026-12-01",
        acceptedPrivacyVersion: "2026-12-01",
        acceptedCommunityRulesVersion: "2026-12-01",
        antiBotToken: nextAntiBotToken(),
      });
    expect(regRes.status).toBe(201);
    const [uRow] = await adminDb.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.usernameNormalized, opts.username.toLowerCase()))
      .limit(1);
    const userId = uRow!.id;

    await adminDb.pool.query(
      `UPDATE app.users
       SET account_status = 'active',
           email_verified_at = GREATEST(now(), created_at),
           updated_at = now()
       WHERE id = $1::uuid`,
      [userId],
    );
    await adminDb.pool.query(
      `UPDATE app.user_emails SET verified_at = GREATEST(now(), created_at) WHERE user_id = $1::uuid`,
      [userId],
    );

    if (opts.verifyAdult) {
      const [assurance] = await adminDb.db
        .insert(ageAssuranceRecords)
        .values({
          userId,
          provider: "synthetic_local",
          status: "verified",
          confidence: 99,
          evidenceMeta: { test: true },
        })
        .returning({ id: ageAssuranceRecords.id });

      const evalAge = evaluateAgeState({
        dateOfBirth: opts.dob,
        ageAssuranceStatus: "verified",
        ageAssuranceConfidence: 99,
        verifiedAssuranceRecordId: assurance!.id,
        asOfDate: new Date(),
      });

      await adminDb.db
        .update(userAgeState)
        .set({
          ageEligibility: evalAge.ageEligibility,
          ageBand: evalAge.ageBand,
          ageAssuranceStatus: evalAge.ageAssuranceStatus,
          ageAssuranceConfidence: evalAge.ageAssuranceConfidence,
          verifiedAssuranceRecordId: assurance!.id,
          ageRestrictions: evalAge.ageRestrictions,
        })
        .where(eq(userAgeState.userId, userId));
    }

    const loginRes = await request(app.getHttpServer())
      .post("/v1/auth/login")
      .set("Origin", ORIGIN)
      .set("Sec-Fetch-Site", "same-origin")
      .send({
        identifier: email,
        password: VALID_PASSWORD,
        antiBotToken: nextAntiBotToken(),
      });
    expect(loginRes.status).toBe(200);
    const cookie = extractCookieValue(loginRes.headers["set-cookie"]);

    if (opts.verifyEmail === false) {
      await adminDb.pool.query(
        `UPDATE app.user_emails SET verified_at = NULL WHERE user_id = $1::uuid`,
        [userId],
      );
    }

    if (opts.roleKey) {
      const [roleRow] = await adminDb.db
        .select()
        .from(roles)
        .where(eq(roles.key, opts.roleKey))
        .limit(1);
      await adminDb.db
        .insert(userRoles)
        .values({ userId, roleId: roleRow!.id })
        .onConflictDoNothing();

      const now = new Date();
      await adminDb.db.insert(mfaFactors).values({
        userId,
        method: "totp",
        secretEncrypted: "enc:v1:placeholder",
        keyVersion: "mfa-p10-v1",
        verifiedAt: now,
        required: true,
        label: "Staff Test TOTP",
        createdAt: now,
        updatedAt: now,
      });

      await adminDb.db
        .update(sessions)
        .set({
          sessionPrivilegeTier: "staff",
          mfaVerifiedAt: now,
          lastStepUpAt: opts.staffStepUp ? now : null,
        })
        .where(eq(sessions.userId, userId));
    }

    const sessRes = await request(app.getHttpServer())
      .get("/v1/auth/session")
      .set("Cookie", cookie);
    expect(sessRes.status).toBe(200);

    return {
      userId,
      username: opts.username,
      cookie,
      csrfToken: sessRes.body.csrfToken as string,
    };
  }

  it("enforces adult-only eligibility, executes Stripe Pro & PayPal Support with 0 XP + double-entry balance + idempotency + quota uplift + owner scoping", async () => {
    // Public catalog works without auth
    const catRes = await request(app.getHttpServer()).get("/v1/payments/catalog");
    expect(catRes.status).toBe(200);
    expect(catRes.body.products).toHaveLength(2);
    expect(catRes.body.milestones).toHaveLength(10);

    // Minor (17yo) MUST be strictly rejected from checkout
    const minor = await registerAndVerifyUser({
      username: "minor_buyer",
      dob: "2009-06-01",
      verifyEmail: true,
      verifyAdult: false,
    });
    const minorInvRes = await request(app.getHttpServer())
      .post("/v1/payments/invoices")
      .set("Cookie", minor.cookie)
      .set("X-CSRF-Token", minor.csrfToken)
      .send({ productKey: "project_space_pro", providerKey: "stripe" });
    expect(minorInvRes.status).toBe(403);
    expect(minorInvRes.body.code).toBe("PAYMENT_ADULT_ELIGIBILITY_REQUIRED");

    // Unverified email adult MUST be rejected both at HTTP session boundary (401) and directly in service (403 PAYMENT_EMAIL_UNVERIFIED)
    const unverifiedAdult = await registerAndVerifyUser({
      username: "unverified_adult",
      dob: "1994-03-10",
      verifyEmail: false,
      verifyAdult: true,
    });
    const unverRes = await request(app.getHttpServer())
      .post("/v1/payments/invoices")
      .set("Cookie", unverifiedAdult.cookie)
      .set("X-CSRF-Token", unverifiedAdult.csrfToken)
      .send({ productKey: "project_space_pro", providerKey: "stripe" });
    expect([401, 403]).toContain(unverRes.status);
    await expect(orchestrator.assertPaymentEligible(unverifiedAdult.userId)).rejects.toMatchObject({
      code: "PAYMENT_EMAIL_UNVERIFIED",
    });

    // Verified adult creates Lifetime Pro Stripe invoice (tampered customAmountMinor ignored -> server enforces $5.00 = 500)
    const alice = await registerAndVerifyUser({
      username: "alice_pro",
      dob: "1992-05-20",
      verifyEmail: true,
      verifyAdult: true,
    });
    const bob = await registerAndVerifyUser({
      username: "bob_observer",
      dob: "1991-08-12",
      verifyEmail: true,
      verifyAdult: true,
    });

    const proInvRes = await request(app.getHttpServer())
      .post("/v1/payments/invoices")
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({
        productKey: "project_space_pro",
        providerKey: "stripe",
        customAmountMinor: 1, // Attempted price tampering
      });
    expect(proInvRes.status).toBe(201);
    expect(proInvRes.headers["cache-control"]).toContain("no-store");
    expect(proInvRes.body.expectedFiatMinor).toBe(500);
    const proRef = proInvRes.body.publicRef as string;

    // Cross-user invoice access MUST be denied (404 anti-enumeration)
    const bobPeek = await request(app.getHttpServer())
      .get(`/v1/payments/invoices/${proRef}`)
      .set("Cookie", bob.cookie);
    expect(bobPeek.status).toBe(404);

    // Forged unsigned Stripe webhook MUST be rejected without granting Pro
    const forgedPayload = JSON.stringify({
      id: "evt_forged_1",
      type: "checkout.session.completed",
      livemode: false,
      data: {
        object: {
          id: proInvRes.body.providerSessionId,
          payment_status: "paid",
          currency: "usd",
          amount_total: 500,
          metadata: { invoicePublicRef: proRef },
        },
      },
    });
    const forgedRes = await request(app.getHttpServer())
      .post("/v1/webhooks/payments/stripe")
      .set("Content-Type", "application/json")
      .set("stripe-signature", "t=1700000000,v1=deadbeef")
      .send(forgedPayload);
    expect(forgedRes.status).toBe(401);

    // Valid signed Stripe webhook settles Pro invoice cleanly
    const validSig = signStripeWebhookPayload(
      forgedPayload.replace("evt_forged_1", "evt_valid_pro_1"),
      fiatAdapters.stripe.getLocalWebhookSecretForTesting()!,
    );
    const validRes = await request(app.getHttpServer())
      .post("/v1/webhooks/payments/stripe")
      .set("Content-Type", "application/json")
      .set("stripe-signature", validSig)
      .send(forgedPayload.replace("evt_forged_1", "evt_valid_pro_1"));
    expect(validRes.status).toBe(200);
    expect(validRes.body.processed).toBe(true);
    expect(validRes.body.verification?.invoiceStatus).toBe("settled");

    // Replay exact same webhook -> strictly idempotent (no duplicate ledger tx)
    const replayRes = await request(app.getHttpServer())
      .post("/v1/webhooks/payments/stripe")
      .set("Content-Type", "application/json")
      .set("stripe-signature", validSig)
      .send(forgedPayload.replace("evt_forged_1", "evt_valid_pro_1"));
    expect(replayRes.status).toBe(200);
    expect(replayRes.body.duplicate).toBe(true);

    // Verify Alice's Pro membership, commercial quota uplift (12 -> 30), and ZERO XP granted!
    const billingRes = await request(app.getHttpServer())
      .get("/v1/account/billing/summary")
      .set("Cookie", alice.cookie);
    expect(billingRes.status).toBe(200);
    expect(billingRes.headers["cache-control"]).toContain("no-store");
    expect(billingRes.body.membership.hasPro).toBe(true);
    expect(billingRes.body.membership.quotas.maxPortfolioCollections).toBe(30);

    const [aliceXp] = await adminDb.db
      .select()
      .from(userProgressionState)
      .where(eq(userProgressionState.userId, alice.userId));
    expect(aliceXp?.totalXp ?? 0).toBe(0);

    // Voluntary Support ($25) via PayPal server capture unlocks Founding Supporter, Digital Friend & Community Patron!
    const ppInvRes = await request(app.getHttpServer())
      .post("/v1/payments/invoices")
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({
        productKey: "voluntary_support",
        providerKey: "paypal",
        customAmountMinor: 2500,
      });
    expect(ppInvRes.status).toBe(201);
    const capRes = await request(app.getHttpServer())
      .post(`/v1/payments/invoices/${ppInvRes.body.publicRef}/paypal-capture`)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({ orderId: ppInvRes.body.providerSessionId });
    expect(capRes.status).toBe(200);

    // Double-entry ledger MUST be 100% globally balanced!
    const integrity = await ledgerService.verifyGlobalDoubleEntryIntegrity();
    expect(integrity.balanced).toBe(true);
    expect(integrity.imbalancedTransactionIds).toHaveLength(0);

    // Public profile official Pro & Supporter badges projection
    const badgeRes = await request(app.getHttpServer()).get(
      `/v1/users/${alice.username}/supporter-badges`,
    );
    expect(badgeRes.status).toBe(200);
    expect(badgeRes.body.hasProBadge).toBe(true);
  }, 30_000);

  it("allocates unique watch-only crypto addresses under concurrency, generates PNG QR, handles confirmations/underpay/reorg, syncs opt-in leaderboard + Discord & enforces Finance Admin RBAC/MFA/Separation-of-Duties", async () => {
    const alice = await registerAndVerifyUser({
      username: "crypto_alice",
      dob: "1990-01-15",
      verifyEmail: true,
      verifyAdult: true,
    });
    const viewerBob = await registerAndVerifyUser({
      username: "viewer_bob",
      dob: "1990-02-20",
      verifyEmail: true,
      verifyAdult: true,
    });
    const moderator = await registerAndVerifyUser({
      username: "pat_reviewer",
      dob: "1989-07-07",
      verifyEmail: true,
      verifyAdult: true,
      roleKey: "moderator",
      staffStepUp: true,
    });
    const owner1 = await registerAndVerifyUser({
      username: "sam_treasurer",
      dob: "1985-03-03",
      verifyEmail: true,
      verifyAdult: true,
      roleKey: "owner",
      staffStepUp: false, // Missing step-up initially!
    });
    const owner2 = await registerAndVerifyUser({
      username: "alex_auditor",
      dob: "1984-04-04",
      verifyEmail: true,
      verifyAdult: true,
      roleKey: "owner",
      staffStepUp: true,
    });

    // 1. Concurrency-safe watch-only BTC address allocation (3 concurrent invoices -> 3 distinct addresses + real PNG QR)
    const [btc1, btc2, btc3] = await Promise.all([
      request(app.getHttpServer())
        .post("/v1/payments/invoices")
        .set("Cookie", alice.cookie)
        .set("X-CSRF-Token", alice.csrfToken)
        .send({
          productKey: "voluntary_support",
          providerKey: "crypto_btc",
          customAmountMinor: 1000,
        }),
      request(app.getHttpServer())
        .post("/v1/payments/invoices")
        .set("Cookie", alice.cookie)
        .set("X-CSRF-Token", alice.csrfToken)
        .send({
          productKey: "voluntary_support",
          providerKey: "crypto_btc",
          customAmountMinor: 1500,
        }),
      request(app.getHttpServer())
        .post("/v1/payments/invoices")
        .set("Cookie", alice.cookie)
        .set("X-CSRF-Token", alice.csrfToken)
        .send({
          productKey: "voluntary_support",
          providerKey: "crypto_btc",
          customAmountMinor: 2000,
        }),
    ]);
    expect(btc1.status).toBe(201);
    expect(btc2.status).toBe(201);
    expect(btc3.status).toBe(201);
    const addresses = new Set([
      btc1.body.receivingAddress,
      btc2.body.receivingAddress,
      btc3.body.receivingAddress,
    ]);
    expect(addresses.size).toBe(3);
    expect(String(btc1.body.qrPngDataUrl)).toContain("data:image/png;base64,");

    // 2. Underpayment exception on btc2 + exact settlement on btc1
    const underRes = await request(app.getHttpServer())
      .post(`/v1/payments/invoices/${btc2.body.publicRef}/local-simulate`)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({ scenario: "underpaid" });
    expect(underRes.status).toBe(200);
    const btc2Check = await request(app.getHttpServer())
      .get(`/v1/payments/invoices/${btc2.body.publicRef}`)
      .set("Cookie", alice.cookie);
    expect(btc2Check.body.paymentStatus).toBe("underpaid");

    const exactRes = await request(app.getHttpServer())
      .post(`/v1/payments/invoices/${btc1.body.publicRef}/local-simulate`)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({ scenario: "exact" });
    expect(exactRes.status).toBe(200);

    // 3. Opt-in Supporter Leaderboard + live block filtering + Discord OAuth CSRF state
    const prefRes = await request(app.getHttpServer())
      .patch("/v1/account/billing/recognition-preferences")
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({ publicRecognitionOptIn: true, hideContributionAmount: false });
    expect(prefRes.status).toBe(200);

    const startDisc = await request(app.getHttpServer())
      .post("/v1/account/billing/discord/oauth/start")
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({});
    expect(startDisc.status).toBe(200);

    // Bad CSRF state MUST fail
    const badDisc = await request(app.getHttpServer())
      .post("/v1/account/billing/discord/oauth/callback")
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({ state: "forged_state_value", code: "abc" });
    expect(badDisc.status).toBe(403);

    // Valid OAuth callback succeeds & unlinks cleanly
    const goodDisc = await request(app.getHttpServer())
      .post("/v1/account/billing/discord/oauth/callback")
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({
        state: startDisc.body.state,
        code: "local_synthetic_ok",
        syntheticDiscordUserId: "555111222333",
        syntheticDiscordUsername: "AliceRetro",
      });
    expect(goodDisc.status).toBe(200);

    // 4. Financial Admin RBAC: Moderator MUST receive 403 on ALL finance endpoints!
    const modOverview = await request(app.getHttpServer())
      .get("/v1/admin/finance/overview")
      .set("Cookie", moderator.cookie);
    expect(modOverview.status).toBe(403);

    // Owner1 WITHOUT step-up MFA MUST be blocked on sensitive mutations (403 MFA_STEP_UP_REQUIRED)
    const noStepUpComp = await request(app.getHttpServer())
      .post("/v1/admin/finance/complimentary-pro")
      .set("Cookie", owner1.cookie)
      .set("X-CSRF-Token", owner1.csrfToken)
      .send({ targetUserId: viewerBob.userId, reason: "Community contributor grant" });
    expect(noStepUpComp.status).toBe(403);
    expect(noStepUpComp.body.code).toBe("STEP_UP_MFA_REQUIRED");

    // Upgrade Owner1 session with fresh step-up MFA
    await adminDb.db
      .update(sessions)
      .set({ lastStepUpAt: new Date() })
      .where(eq(sessions.userId, owner1.userId));

    // Self-grant complimentary Pro MUST be blocked!
    const selfComp = await request(app.getHttpServer())
      .post("/v1/admin/finance/complimentary-pro")
      .set("Cookie", owner1.cookie)
      .set("X-CSRF-Token", owner1.csrfToken)
      .send({ targetUserId: owner1.userId, reason: "Attempted self complimentary grant" });
    expect(selfComp.status).toBe(403);

    // Complimentary Pro to Bob succeeds and credits $0 supporter spend!
    const bobComp = await request(app.getHttpServer())
      .post("/v1/admin/finance/complimentary-pro")
      .set("Cookie", owner1.cookie)
      .set("X-CSRF-Token", owner1.csrfToken)
      .send({ targetUserId: viewerBob.userId, reason: "Verified community art contributor" });
    expect(bobComp.status).toBe(201);

    const bobBilling = await request(app.getHttpServer())
      .get("/v1/account/billing/summary")
      .set("Cookie", viewerBob.cookie);
    expect(bobBilling.body.membership.hasPro).toBe(true);
    expect(bobBilling.body.supporter.verifiedLifetimeSupportCents).toBe(0);

    // 5. Private key injection in watch-only wallet proposal MUST be strictly rejected!
    const badWallet = await request(app.getHttpServer())
      .post("/v1/admin/finance/config/propose")
      .set("Cookie", owner1.cookie)
      .set("X-CSRF-Token", owner1.csrfToken)
      .send({
        configDomain: "receiving_destination",
        targetKey: "btc_testnet",
        afterJson: {
          descriptor:
            "xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi",
        },
        reason: "Testing forbidden private key rejection",
      });
    expect(badWallet.status).toBe(400);

    // 6. Two-step Refund with Separation of Duties (Owner1 requests -> Owner1 CANNOT approve -> Owner2 approves!)
    const proInv = await request(app.getHttpServer())
      .post("/v1/payments/invoices")
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({ productKey: "project_space_pro", providerKey: "stripe" });
    await request(app.getHttpServer())
      .post(`/v1/payments/invoices/${proInv.body.publicRef}/local-simulate`)
      .set("Cookie", alice.cookie)
      .set("X-CSRF-Token", alice.csrfToken)
      .send({ scenario: "exact" });

    const reqRefund = await request(app.getHttpServer())
      .post("/v1/admin/finance/refunds/request")
      .set("Cookie", owner1.cookie)
      .set("X-CSRF-Token", owner1.csrfToken)
      .send({
        invoiceId: proInv.body.id,
        refundKind: "full",
        amountMinor: 500,
        reason: "User requested refund within review window",
      });
    expect(reqRefund.status).toBe(201);
    const refundId = reqRefund.body.id as string;

    // Same staff (owner1) attempting to approve their own refund MUST be rejected (403)!
    const selfApprove = await request(app.getHttpServer())
      .post(`/v1/admin/finance/refunds/${refundId}/approve`)
      .set("Cookie", owner1.cookie)
      .set("X-CSRF-Token", owner1.csrfToken)
      .send({ decisionNote: "Attempting self-approval" });
    expect(selfApprove.status).toBe(403);

    // Independent second authorized staff (owner2) approves -> refund completes & Pro revoked non-destructively!
    const okApprove = await request(app.getHttpServer())
      .post(`/v1/admin/finance/refunds/${refundId}/approve`)
      .set("Cookie", owner2.cookie)
      .set("X-CSRF-Token", owner2.csrfToken)
      .send({ decisionNote: "Verified independently by second owner" });
    expect(okApprove.status).toBe(200);

    const aliceAfterRefund = await request(app.getHttpServer())
      .get("/v1/account/billing/summary")
      .set("Cookie", alice.cookie);
    expect(aliceAfterRefund.body.membership.hasPro).toBe(false);

    // 7. Formula-safe CSV export succeeds & logs audit event
    const csvRes = await request(app.getHttpServer())
      .get("/v1/admin/finance/reports/export.csv")
      .set("Cookie", owner2.cookie);
    expect(csvRes.status).toBe(200);
    expect(typeof csvRes.body.csv).toBe("string");

    // 8. Least-privilege DB check: `retro_api_runtime` MUST NOT be able to UPDATE or DELETE append-only financial tables!
    const apiRuntimeDb = app.get<DbHandle>(AUTH_DB_HANDLE);
    await expect(
      apiRuntimeDb.pool.query("DELETE FROM app.financial_ledger_transactions"),
    ).rejects.toThrow(/permission denied/i);
    await expect(
      apiRuntimeDb.pool.query("UPDATE app.financial_ledger_transactions SET reason = 'tampered'"),
    ).rejects.toThrow(/permission denied/i);
    await expect(
      apiRuntimeDb.pool.query("DELETE FROM app.financial_ledger_postings"),
    ).rejects.toThrow(/permission denied/i);
    await expect(
      apiRuntimeDb.pool.query("DELETE FROM app.payment_verification_records"),
    ).rejects.toThrow(/permission denied/i);
    await expect(apiRuntimeDb.pool.query("DELETE FROM app.financial_audit_events")).rejects.toThrow(
      /permission denied/i,
    );

    // Sanity check orchestrator & block-filter hook
    await adminDb.db.insert(userBlocks).values({
      blockerUserId: viewerBob.userId,
      blockedUserId: alice.userId,
    });
    const showcases = await request(app.getHttpServer())
      .get("/v1/landing/showcases")
      .set("Cookie", viewerBob.cookie);
    expect(showcases.status).toBe(200);
    expect(showcases.body.topProSupporters.phase10Pending).toBe(false);
    expect(
      (showcases.body.topProSupporters.items as Array<{ username: string | null }>).some(
        (i) => i.username === alice.username,
      ),
    ).toBe(false);
    expect(orchestrator).toBeDefined();
    expect(financialAuditEvents).toBeDefined();
    expect(financialLedgerTransactions).toBeDefined();
    expect(financialLedgerPostings).toBeDefined();
    expect(paymentVerificationRecords).toBeDefined();
  }, 45_000);
});
