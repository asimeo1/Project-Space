import { describe, expect, it, vi } from "vitest";
import {
  emitWorkerHeartbeat,
  startWorkerHeartbeat,
  WORKER_HEARTBEAT_CATEGORY,
} from "./heartbeat.js";

function fakeDb(insertImpl: (values: Record<string, unknown>) => Promise<void>) {
  return {
    db: { insert: () => ({ values: insertImpl }) },
  } as never;
}

describe("worker heartbeat (unit, no database)", () => {
  it("inserts a worker.heartbeat ops event matching the infrastructure probe contract", async () => {
    const values = vi.fn().mockResolvedValue(undefined);
    const res = await emitWorkerHeartbeat(fakeDb(values), "local", {
      startedAt: new Date("2026-01-01T00:00:00Z"),
      now: new Date("2026-01-01T00:01:30Z"),
    });
    expect(res).toEqual({ ok: true });
    const row = values.mock.calls[0]![0] as Record<string, unknown>;
    expect(row).toMatchObject({
      service: "worker",
      category: WORKER_HEARTBEAT_CATEGORY,
      severity: "info",
      environment: "local",
    });
    expect(WORKER_HEARTBEAT_CATEGORY).toMatch(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/);
    expect((row.metadataJson as Record<string, unknown>).uptimeSeconds).toBe(90);
    expect(JSON.stringify(row)).not.toMatch(/secret|password|token|postgres:\/\//i);
  });

  it("never throws when the table is missing or the DB is down", async () => {
    const missing = Object.assign(
      new Error('relation "app.ops_structured_events" does not exist'),
      {
        code: "42P01",
      },
    );
    await expect(
      emitWorkerHeartbeat(
        fakeDb(() => Promise.reject(missing)),
        "production",
      ),
    ).resolves.toEqual({ ok: false, reason: "insert_failed:42P01" });
    await expect(
      emitWorkerHeartbeat(
        fakeDb(() => Promise.reject(new Error("boom"))),
        "staging",
      ),
    ).resolves.toEqual({ ok: false, reason: "insert_failed:Error" });
  });

  it("refuses unsupported environments without touching the DB", async () => {
    const values = vi.fn();
    await expect(emitWorkerHeartbeat(fakeDb(values), "qa")).resolves.toEqual({
      ok: false,
      reason: "unsupported_environment",
    });
    expect(values).not.toHaveBeenCalled();
  });

  it("emits immediately, repeats on the interval, skips when not ready, and logs failures once", async () => {
    vi.useFakeTimers();
    try {
      let ready = true;
      const emit = vi
        .fn()
        .mockResolvedValueOnce({ ok: false, reason: "insert_failed:42P01" })
        .mockResolvedValueOnce({ ok: false, reason: "insert_failed:42P01" })
        .mockResolvedValue({ ok: true });
      const logger = { info: vi.fn(), warn: vi.fn() };
      const stop = startWorkerHeartbeat({
        dbHandle: fakeDb(async () => undefined),
        appEnv: "local",
        isReady: () => ready,
        logger,
        intervalMs: 1_000,
        emit,
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(emit).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(emit).toHaveBeenCalledTimes(2);
      // Same failure reason is logged only once.
      expect(logger.warn).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(logger.info).toHaveBeenCalledWith("worker_heartbeat_recovered", {});

      ready = false;
      await vi.advanceTimersByTimeAsync(3_000);
      expect(emit).toHaveBeenCalledTimes(3);
      stop();
      ready = true;
      await vi.advanceTimersByTimeAsync(3_000);
      expect(emit).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });
});
