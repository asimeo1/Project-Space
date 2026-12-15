import { describe, expect, it, vi } from "vitest";
import {
  emitWorkerHeartbeat,
  startWorkerHeartbeat,
  WORKER_HEARTBEAT_CATEGORY,
} from "./heartbeat.js";

function fakePool(queryImpl: (...args: unknown[]) => Promise<unknown>) {
  return {
    pool: { query: queryImpl },
  } as never;
}

describe("worker heartbeat (unit, no database)", () => {
  it("calls emit_worker_heartbeat with fixed service/category contract via SQL function", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const res = await emitWorkerHeartbeat(fakePool(query), "local", {
      startedAt: new Date("2026-01-01T00:00:00Z"),
      now: new Date("2026-01-01T00:01:30Z"),
    });
    expect(res).toEqual({ ok: true });
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0]!;
    expect(String(sql)).toContain("app.emit_worker_heartbeat");
    expect(params[0]).toBe("local");
    expect(params[1]).toBe("Worker heartbeat.");
    const meta = JSON.parse(String(params[2])) as Record<string, unknown>;
    expect(meta.uptimeSeconds).toBe(90);
    expect(WORKER_HEARTBEAT_CATEGORY).toMatch(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/);
    expect(JSON.stringify(params)).not.toMatch(/secret|password|token|postgres:\/\//i);
  });

  it("never throws when the function is missing or the DB is down", async () => {
    const missing = Object.assign(new Error("function app.emit_worker_heartbeat does not exist"), {
      code: "42883",
    });
    await expect(
      emitWorkerHeartbeat(
        fakePool(() => Promise.reject(missing)),
        "production",
      ),
    ).resolves.toEqual({
      ok: false,
      reason: "emit_failed:42883",
      sqlstate: "42883",
    });
    await expect(
      emitWorkerHeartbeat(
        fakePool(() => Promise.reject(new Error("boom"))),
        "staging",
      ),
    ).resolves.toMatchObject({ ok: false, reason: "emit_failed:Error" });
  });

  it("refuses unsupported environments without touching the DB", async () => {
    const query = vi.fn();
    await expect(emitWorkerHeartbeat(fakePool(query), "qa")).resolves.toEqual({
      ok: false,
      reason: "unsupported_environment",
    });
    expect(query).not.toHaveBeenCalled();
  });

  it("emits immediately, repeats on the interval, skips when not ready, and logs failures once", async () => {
    vi.useFakeTimers();
    try {
      let ready = true;
      const emit = vi
        .fn()
        .mockResolvedValueOnce({ ok: false, reason: "emit_failed:42883", sqlstate: "42883" })
        .mockResolvedValueOnce({ ok: false, reason: "emit_failed:42883", sqlstate: "42883" })
        .mockResolvedValue({ ok: true });
      const logger = { info: vi.fn(), warn: vi.fn() };
      const onStatus = vi.fn();
      const stop = startWorkerHeartbeat({
        dbHandle: fakePool(async () => undefined),
        appEnv: "local",
        isReady: () => ready,
        logger,
        intervalMs: 1_000,
        emit,
        onStatus,
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(emit).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(emit).toHaveBeenCalledTimes(2);
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(logger.warn).toHaveBeenCalledWith("worker_heartbeat_unavailable", {
        reason: "emit_failed:42883",
        sqlstate: "42883",
      });
      await vi.advanceTimersByTimeAsync(1_000);
      expect(logger.info).toHaveBeenCalledWith("worker_heartbeat_recovered", {});

      ready = false;
      await vi.advanceTimersByTimeAsync(3_000);
      expect(emit).toHaveBeenCalledTimes(3);
      stop();
      ready = true;
      await vi.advanceTimersByTimeAsync(3_000);
      expect(emit).toHaveBeenCalledTimes(3);
      expect(onStatus).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
