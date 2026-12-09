import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { outboxEvents } from "@retro-social/db";
import {
  buildVerificationEmailContent,
  createDb,
  enqueueOutboxEvent,
  eq,
  sealAuthOutboxEmailPayload,
  type DbHandle,
} from "@retro-social/db/client";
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
import {
  LocalMailpitOutboxTransport,
  OutboxEmailDispatcher,
  type OutboxEmailTransport,
} from "./outbox-dispatcher.js";

const MAILPIT_API = process.env.MAILPIT_API_URL ?? "http://127.0.0.1:8025";
const MAILPIT_SMTP_HOST = process.env.MAILPIT_SMTP_HOST ?? "127.0.0.1";
const MAILPIT_SMTP_PORT = Number(process.env.MAILPIT_SMTP_PORT ?? "1025");
const TEST_SESSION_SECRET = "worker-integration-test-session-secret-0123456789abcdef";

async function clearMailpit(): Promise<void> {
  await fetch(`${MAILPIT_API}/api/v1/messages`, { method: "DELETE" });
}

async function listMailpitMessages(): Promise<
  Array<{ ID: string; Subject: string; To: Array<{ Address: string }> }>
> {
  const res = await fetch(`${MAILPIT_API}/api/v1/messages`);
  const data = (await res.json()) as {
    messages?: Array<{ ID: string; Subject: string; To: Array<{ Address: string }> }>;
  };
  return data.messages ?? [];
}

describe("Worker OutboxEmailDispatcher integration (PostgreSQL + retro_worker_runtime + Mailpit)", () => {
  let adminHandle: DbHandle;
  let workerHandle: DbHandle;

  beforeAll(async () => {
    const testUrl = requireDisposableTestDatabaseUrl();
    adminHandle = await createMigratedTestDb(testUrl);
    await truncateAllAppTables(adminHandle);

    const rolePw = "WorkerOutboxTestRole_Pass_2026!";
    await provisionDatabaseRoles(testUrl, {
      rolePassword: rolePw,
      allowSharedTestPassword: true,
      includeTestRunner: true,
    });

    workerHandle = createDb({
      connectionString: buildRoleConnectionString(testUrl, DATABASE_ROLES.workerRuntime, rolePw),
      max: 4,
    });
  });

  afterAll(async () => {
    await workerHandle?.close();
    await adminHandle?.close();
  });

  it("delivers sealed outbox email via Mailpit strictly using least-privilege retro_worker_runtime role", async () => {
    await clearMailpit();

    const idempotencyKey = `worker-mailpit-${Date.now()}`;
    const rawToken = "WorkerMailpitToken0123456789abcdefghijklmnopqrstuvwxyz";
    const sealed = sealAuthOutboxEmailPayload({
      eventType: "auth.email.verification_requested",
      idempotencyKey,
      sessionSecret: TEST_SESSION_SECRET,
      content: buildVerificationEmailContent({
        recipientEmail: "worker-verify@example.com",
        publicOrigin: "http://app.project-space.local:3000",
        rawToken,
        expiresHours: 24,
      }),
    });

    const { id } = await enqueueOutboxEvent(adminHandle.db, {
      eventType: "auth.email.verification_requested",
      payload: sealed,
      idempotencyKey,
    });

    const transport = new LocalMailpitOutboxTransport(
      "local",
      MAILPIT_SMTP_HOST,
      MAILPIT_SMTP_PORT,
      "no-reply@project-space.local",
    );
    const dispatcher = new OutboxEmailDispatcher(
      workerHandle,
      { sessionSecret: TEST_SESSION_SECRET },
      transport,
    );

    const result = await dispatcher.processBatch();
    expect(result).toEqual({ claimed: 1, published: 1, failed: 0, deadLettered: 0 });

    const [row] = await adminHandle.db
      .select({
        status: outboxEvents.status,
        attemptCount: outboxEvents.attemptCount,
        publishedAt: outboxEvents.publishedAt,
      })
      .from(outboxEvents)
      .where(eq(outboxEvents.id, id));

    expect(row?.status).toBe("published");
    expect(row?.attemptCount).toBe(1);
    expect(row?.publishedAt).not.toBeNull();

    const messages = await listMailpitMessages();
    const matched = messages.find((m) =>
      m.To.some((r) => r.Address === "worker-verify@example.com"),
    );
    expect(matched).toBeDefined();

    // Verify full body delivered to Mailpit contains the verification URL with rawToken
    const detailRes = await fetch(`${MAILPIT_API}/api/v1/message/${matched!.ID}`);
    const detail = (await detailRes.json()) as { Text: string };
    expect(detail.Text).toContain(`/verify-email?token=${rawToken}`);

    // Idempotency: second batch claims 0 rows
    const second = await dispatcher.processBatch();
    expect(second.claimed).toBe(0);
  });

  it("retries failed deliveries with exponential backoff and dead-letters after maxAttempts", async () => {
    const idempotencyKey = `worker-retry-${Date.now()}`;
    const sealed = sealAuthOutboxEmailPayload({
      eventType: "auth.email.security_notice",
      idempotencyKey,
      sessionSecret: TEST_SESSION_SECRET,
      content: {
        template: "security_notice",
        recipientEmail: "retry-user@example.com",
        subject: "Security notice",
        textBody: "Test retry body",
      },
    });

    const { id } = await enqueueOutboxEvent(adminHandle.db, {
      eventType: "auth.email.security_notice",
      payload: sealed,
      idempotencyKey,
    });

    const failingTransport: OutboxEmailTransport = {
      providerName: "failing_stub",
      async send() {
        throw new Error("Simulated transient SMTP outage");
      },
    };

    const dispatcher = new OutboxEmailDispatcher(
      workerHandle,
      { sessionSecret: TEST_SESSION_SECRET },
      failingTransport,
      { maxAttempts: 2, baseBackoffMs: 10_000, maxBackoffMs: 60_000 },
    );

    const t0 = new Date();
    const first = await dispatcher.processBatch(t0);
    expect(first).toEqual({ claimed: 1, published: 0, failed: 1, deadLettered: 0 });

    const [afterFirst] = await adminHandle.db
      .select({
        status: outboxEvents.status,
        attemptCount: outboxEvents.attemptCount,
        nextAttemptAt: outboxEvents.nextAttemptAt,
        lastError: outboxEvents.lastError,
      })
      .from(outboxEvents)
      .where(eq(outboxEvents.id, id));

    expect(afterFirst?.status).toBe("failed");
    expect(afterFirst?.attemptCount).toBe(1);
    expect(afterFirst?.nextAttemptAt?.getTime()).toBeGreaterThan(t0.getTime());
    expect(afterFirst?.lastError).toContain("Simulated transient SMTP outage");

    // Before nextAttemptAt, row is NOT prematurely reclaimed
    const premature = await dispatcher.processBatch(new Date(t0.getTime() + 1_000));
    expect(premature.claimed).toBe(0);

    // After backoff window elapses, second failure transitions to `dead`
    const second = await dispatcher.processBatch(new Date(t0.getTime() + 15_000));
    expect(second).toEqual({ claimed: 1, published: 0, failed: 0, deadLettered: 1 });

    const [afterSecond] = await adminHandle.db
      .select({ status: outboxEvents.status, attemptCount: outboxEvents.attemptCount })
      .from(outboxEvents)
      .where(eq(outboxEvents.id, id));
    expect(afterSecond?.status).toBe("dead");
    expect(afterSecond?.attemptCount).toBe(2);
  });
});
