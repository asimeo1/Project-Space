import { Algorithm, Version, hash, verify } from "@node-rs/argon2";
import { randomBytes } from "node:crypto";
import type { AuthConfig } from "@retro-social/config";
import { ARGON2ID_PHC_RE, SYNTHETIC_DISABLED_HASH_RE } from "@retro-social/db";

export const ARGON2_VERIFY_BOUNDS = {
  minVersion: 19,
  maxVersion: 19,
  minMemoryKiB: 19_456,
  minTimeCost: 2,
  minParallelism: 1,
  minSaltBytes: 16,
  maxSaltBytes: 64,
  minHashBytes: 16,
  maxHashBytes: 64,
  maxPhcLength: 512,
} as const;

export class PasswordPolicyError extends Error {
  readonly code: "PASSWORD_TOO_SHORT" | "PASSWORD_TOO_LONG" | "PASSWORD_BYTES_EXCEEDED";

  constructor(
    code: "PASSWORD_TOO_SHORT" | "PASSWORD_TOO_LONG" | "PASSWORD_BYTES_EXCEEDED",
    message: string,
  ) {
    super(message);
    this.name = "PasswordPolicyError";
    this.code = code;
  }
}

export type PasswordHashOverloadReason = "queue_full" | "queue_timeout";

export class PasswordHashOverloadError extends Error {
  readonly code = "AUTH_PASSWORD_OVERLOAD";
  readonly reason: PasswordHashOverloadReason;

  constructor(reason: PasswordHashOverloadReason = "queue_full") {
    super(
      reason === "queue_timeout"
        ? "Password hashing queue wait time exceeded; retry shortly"
        : "Password hashing concurrency limit exceeded; retry shortly",
    );
    this.name = "PasswordHashOverloadError";
    this.reason = reason;
  }
}

export interface ParsedArgon2Phc {
  algorithm: "argon2id";
  version: 19;
  memoryKiB: number;
  timeCost: number;
  parallelism: number;
  saltBytes: number;
  hashBytes: number;
}

export type PhcValidationRejectReason =
  | "phc_too_long"
  | "invalid_phc_structure"
  | "unsupported_algorithm"
  | "unsupported_version"
  | "invalid_parameter_syntax"
  | "memory_cost_out_of_bounds"
  | "time_cost_out_of_bounds"
  | "parallelism_out_of_bounds"
  | "memory_below_parallelism_floor"
  | "invalid_salt_encoding"
  | "salt_length_out_of_bounds"
  | "invalid_hash_encoding"
  | "hash_length_out_of_bounds";

export type PhcValidationResult =
  | { ok: true; parsed: ParsedArgon2Phc }
  | {
      ok: false;
      reason: PhcValidationRejectReason;
      /** Safe numeric-only diagnostics (never includes hash string, salt, or digest). */
      metrics?: {
        memoryKiB?: number;
        timeCost?: number;
        parallelism?: number;
        saltBytes?: number;
        hashBytes?: number;
      };
    };

export type PasswordSecurityDiagnostic =
  | {
      kind: "stored_hash_rejected";
      reason: PhcValidationRejectReason | "unsupported_password_algo";
      metrics?: {
        memoryKiB?: number;
        timeCost?: number;
        parallelism?: number;
        saltBytes?: number;
        hashBytes?: number;
      };
    }
  | {
      kind: "dummy_hash_init_failed";
      reason: "overload" | "hash_error";
    };

export interface Argon2VerifyCostLimits {
  maxVerifyMemoryKiB: number;
  maxVerifyTimeCost: number;
  maxVerifyParallelism: number;
}

const POSITIVE_INT_RE = /^[1-9][0-9]{0,9}$/;
const UNPADDED_STANDARD_BASE64_RE = /^[A-Za-z0-9+/]+$/;

function parseStrictPositiveInt(raw: string): number | null {
  if (!POSITIVE_INT_RE.test(raw)) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || !Number.isSafeInteger(n) || n <= 0) return null;
  return n;
}

function decodeCanonicalUnpaddedBase64(raw: string): Buffer | null {
  if (!raw || !UNPADDED_STANDARD_BASE64_RE.test(raw)) return null;
  // Base64 length mod 4 === 1 is structurally impossible for valid byte sequences.
  if (raw.length % 4 === 1) return null;
  const decoded = Buffer.from(raw, "base64");
  if (decoded.length === 0) return null;
  const canonical = decoded.toString("base64").replace(/=+$/, "");
  if (canonical !== raw) return null;
  return decoded;
}

/**
 * Strictly parse and validate a stored Argon2id PHC string BEFORE passing it to native verification.
 * Prevents malformed, non-finite, or attacker/corrupted excessive cost parameters from triggering
 * uncontrolled native memory or CPU exhaustion.
 */
export function validateStoredArgon2Phc(
  storedHash: string,
  limits: Argon2VerifyCostLimits,
): PhcValidationResult {
  if (typeof storedHash !== "string" || storedHash.length === 0) {
    return { ok: false, reason: "invalid_phc_structure" };
  }
  if (storedHash.length > ARGON2_VERIFY_BOUNDS.maxPhcLength) {
    return { ok: false, reason: "phc_too_long" };
  }

  const parts = storedHash.split("$");
  // Expected: ["", "argon2id", "v=19", "m=...,t=...,p=...", "<salt>", "<hash>"]
  if (parts.length !== 6 || parts[0] !== "") {
    return { ok: false, reason: "invalid_phc_structure" };
  }

  const [, algo, versionSegment, paramsSegment, saltSegment, hashSegment] = parts;
  if (algo !== "argon2id") {
    return { ok: false, reason: "unsupported_algorithm" };
  }
  if (versionSegment !== "v=19") {
    return { ok: false, reason: "unsupported_version" };
  }

  const paramPairs = paramsSegment!.split(",");
  if (paramPairs.length !== 3) {
    return { ok: false, reason: "invalid_parameter_syntax" };
  }
  const [mPair, tPair, pPair] = paramPairs;
  if (!mPair?.startsWith("m=") || !tPair?.startsWith("t=") || !pPair?.startsWith("p=")) {
    return { ok: false, reason: "invalid_parameter_syntax" };
  }

  const memoryKiB = parseStrictPositiveInt(mPair.slice(2));
  const timeCost = parseStrictPositiveInt(tPair.slice(2));
  const parallelism = parseStrictPositiveInt(pPair.slice(2));
  if (memoryKiB === null || timeCost === null || parallelism === null) {
    return { ok: false, reason: "invalid_parameter_syntax" };
  }

  if (memoryKiB < ARGON2_VERIFY_BOUNDS.minMemoryKiB || memoryKiB > limits.maxVerifyMemoryKiB) {
    return {
      ok: false,
      reason: "memory_cost_out_of_bounds",
      metrics: { memoryKiB, timeCost, parallelism },
    };
  }
  if (timeCost < ARGON2_VERIFY_BOUNDS.minTimeCost || timeCost > limits.maxVerifyTimeCost) {
    return {
      ok: false,
      reason: "time_cost_out_of_bounds",
      metrics: { memoryKiB, timeCost, parallelism },
    };
  }
  if (
    parallelism < ARGON2_VERIFY_BOUNDS.minParallelism ||
    parallelism > limits.maxVerifyParallelism
  ) {
    return {
      ok: false,
      reason: "parallelism_out_of_bounds",
      metrics: { memoryKiB, timeCost, parallelism },
    };
  }
  if (memoryKiB < parallelism * 8) {
    return {
      ok: false,
      reason: "memory_below_parallelism_floor",
      metrics: { memoryKiB, timeCost, parallelism },
    };
  }

  const saltBuf = decodeCanonicalUnpaddedBase64(saltSegment!);
  if (!saltBuf) {
    return { ok: false, reason: "invalid_salt_encoding" };
  }
  if (
    saltBuf.length < ARGON2_VERIFY_BOUNDS.minSaltBytes ||
    saltBuf.length > ARGON2_VERIFY_BOUNDS.maxSaltBytes
  ) {
    return {
      ok: false,
      reason: "salt_length_out_of_bounds",
      metrics: { saltBytes: saltBuf.length },
    };
  }

  const hashBuf = decodeCanonicalUnpaddedBase64(hashSegment!);
  if (!hashBuf) {
    return { ok: false, reason: "invalid_hash_encoding" };
  }
  if (
    hashBuf.length < ARGON2_VERIFY_BOUNDS.minHashBytes ||
    hashBuf.length > ARGON2_VERIFY_BOUNDS.maxHashBytes
  ) {
    return {
      ok: false,
      reason: "hash_length_out_of_bounds",
      metrics: { hashBytes: hashBuf.length },
    };
  }

  return {
    ok: true,
    parsed: {
      algorithm: "argon2id",
      version: 19,
      memoryKiB,
      timeCost,
      parallelism,
      saltBytes: saltBuf.length,
      hashBytes: hashBuf.length,
    },
  };
}

interface SemaphoreWaiter {
  settled: boolean;
  resolve: () => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Hardened bounded semaphore preventing unbounded concurrent Argon2id operations from exhausting
 * process memory or CPU (computational DoS mitigation).
 *
 * Invariants:
 * - `active` NEVER exceeds `maxConcurrent`.
 * - `waiters.length` NEVER exceeds `maxQueued`.
 * - Queued waiters expire strictly after `maxQueueWaitMs` without accumulating stale promises.
 * - A timeout ONLY cancels waiting in the queue; it NEVER releases an active permit while a
 *   native hashing operation is still running.
 * - Completing tasks transfer their permit directly to the next live waiter so newcomers cannot
 *   barge ahead or violate `maxConcurrent`.
 */
export class BoundedSemaphore {
  private active = 0;
  private readonly waiters: SemaphoreWaiter[] = [];

  constructor(
    private readonly maxConcurrent: number,
    private readonly maxQueued: number,
    private readonly maxQueueWaitMs: number,
  ) {
    if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1) {
      throw new Error("BoundedSemaphore requires maxConcurrent >= 1");
    }
    if (!Number.isInteger(maxQueued) || maxQueued < 0) {
      throw new Error("BoundedSemaphore requires maxQueued >= 0");
    }
    if (!Number.isFinite(maxQueueWaitMs) || maxQueueWaitMs <= 0) {
      throw new Error("BoundedSemaphore requires maxQueueWaitMs > 0");
    }
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await fn();
    } finally {
      this.release();
    }
  }

  private acquire(): Promise<void> {
    if (this.active < this.maxConcurrent && this.waiters.length === 0) {
      this.active += 1;
      return Promise.resolve();
    }

    if (this.waiters.length >= this.maxQueued) {
      return Promise.reject(new PasswordHashOverloadError("queue_full"));
    }

    return new Promise<void>((resolve, reject) => {
      const waiter: SemaphoreWaiter = {
        settled: false,
        resolve,
        reject,
        timer: setTimeout(() => {
          if (waiter.settled) return;
          waiter.settled = true;
          const idx = this.waiters.indexOf(waiter);
          if (idx !== -1) {
            this.waiters.splice(idx, 1);
          }
          reject(new PasswordHashOverloadError("queue_timeout"));
        }, this.maxQueueWaitMs),
      };
      this.waiters.push(waiter);
    });
  }

  private release(): void {
    while (this.waiters.length > 0) {
      const next = this.waiters.shift()!;
      if (next.settled) {
        continue;
      }
      next.settled = true;
      clearTimeout(next.timer);
      // Direct permit transfer: `this.active` stays unchanged because ownership passes directly
      // from the finishing operation to the waking waiter.
      next.resolve();
      return;
    }

    this.active = Math.max(0, this.active - 1);
  }

  getActiveCount(): number {
    return this.active;
  }

  getQueuedCount(): number {
    return this.waiters.length;
  }
}

export interface PasswordServiceOptions {
  maxQueued?: number;
  maxQueueWaitMs?: number;
  onSecurityDiagnostic?: (event: PasswordSecurityDiagnostic) => void;
  /** Internal test seams for proving native verify is never called on excessive PHC hashes. */
  hashFn?: typeof hash;
  verifyFn?: typeof verify;
}

export class PasswordService {
  private readonly semaphore: BoundedSemaphore;
  private readonly maxQueued: number;
  private readonly maxQueueWaitMs: number;
  private readonly onSecurityDiagnostic?: (event: PasswordSecurityDiagnostic) => void;
  private readonly hashFn: typeof hash;
  private readonly verifyFn: typeof verify;
  private dummyHash: string | null = null;
  private dummyHashInitPromise: Promise<string> | null = null;

  constructor(
    private readonly config: AuthConfig["argon2"],
    options?: PasswordServiceOptions,
  ) {
    this.maxQueued = options?.maxQueued ?? Math.max(8, config.maxConcurrency * 8);
    this.maxQueueWaitMs = options?.maxQueueWaitMs ?? config.maxQueueWaitMs;
    this.onSecurityDiagnostic = options?.onSecurityDiagnostic;
    this.hashFn = options?.hashFn ?? hash;
    this.verifyFn = options?.verifyFn ?? verify;
    this.semaphore = new BoundedSemaphore(
      config.maxConcurrency,
      this.maxQueued,
      this.maxQueueWaitMs,
    );
  }

  /**
   * Enforce new-password length and UTF-8 byte limits explicitly without silent truncation.
   * No arbitrary character composition rules and no routine password rotation.
   */
  validatePasswordPolicy(password: string): void {
    const codePointLength = Array.from(password).length;
    if (codePointLength < this.config.minPasswordLength) {
      throw new PasswordPolicyError(
        "PASSWORD_TOO_SHORT",
        `Password must be at least ${this.config.minPasswordLength} characters`,
      );
    }
    if (codePointLength > this.config.maxPasswordLength) {
      throw new PasswordPolicyError(
        "PASSWORD_TOO_LONG",
        `Password must not exceed ${this.config.maxPasswordLength} characters`,
      );
    }
    const byteLength = Buffer.byteLength(password, "utf8");
    if (byteLength > this.config.maxPasswordBytes) {
      throw new PasswordPolicyError(
        "PASSWORD_BYTES_EXCEEDED",
        `Password exceeds maximum byte limit (${this.config.maxPasswordBytes} bytes)`,
      );
    }
  }

  async hashPassword(password: string): Promise<string> {
    this.validatePasswordPolicy(password);
    return this.semaphore.run(async () => {
      const salt = randomBytes(16);
      const phc = await this.hashFn(password, {
        algorithm: Algorithm.Argon2id,
        version: Version.V0x13,
        memoryCost: this.config.memoryKiB,
        timeCost: this.config.timeCost,
        parallelism: this.config.parallelism,
        outputLen: 32,
        salt,
      });
      if (!ARGON2ID_PHC_RE.test(phc)) {
        throw new Error("Generated password hash failed canonical Argon2id PHC format check");
      }
      const checked = this.validateStoredPhc(phc);
      if (!checked.ok) {
        throw new Error(`Generated password hash failed strict PHC validation (${checked.reason})`);
      }
      return phc;
    });
  }

  validateStoredPhc(storedHash: string): PhcValidationResult {
    return validateStoredArgon2Phc(storedHash, {
      maxVerifyMemoryKiB: this.config.maxVerifyMemoryKiB,
      maxVerifyTimeCost: this.config.maxVerifyTimeCost,
      maxVerifyParallelism: this.config.maxVerifyParallelism,
    });
  }

  parsePhcParameters(storedHash: string): ParsedArgon2Phc | null {
    const res = this.validateStoredPhc(storedHash);
    return res.ok ? res.parsed : null;
  }

  /**
   * Returns true if the stored Argon2id hash was produced with outdated parameters
   * and should be transparently rehashed after a successful verification.
   */
  needsRehash(storedHash: string): boolean {
    const parsed = this.parsePhcParameters(storedHash);
    if (!parsed) return true;
    return (
      parsed.version !== 19 ||
      parsed.memoryKiB < this.config.memoryKiB ||
      parsed.timeCost < this.config.timeCost ||
      parsed.parallelism !== this.config.parallelism
    );
  }

  /**
   * Pre-warm the dummy Argon2id hash during service startup so unknown-account requests
   * do not pay double Argon2id cost on first hit. Safe to call multiple times.
   */
  async warmUpDummyHash(): Promise<void> {
    await this.getOrCreateDummyHash();
  }

  /**
   * Constant-work verification for unknown accounts, disabled synthetic fixtures, or rejected
   * malformed stored hashes to mitigate login timing side channels.
   */
  async verifyDummy(candidatePassword: string): Promise<false> {
    const dummyHash = await this.getOrCreateDummyHash();
    const bounded = Array.from(candidatePassword).slice(0, this.config.maxPasswordLength).join("");
    await this.semaphore.run(async () => {
      try {
        await this.verifyFn(dummyHash, bounded);
      } catch {
        // Ignore verification errors on dummy hash
      }
    });
    return false;
  }

  /**
   * Verify a candidate password against a stored credential record.
   * - Distinguishes new-password policy (`minPasswordLength`) from existing-credential verification:
   *   existing legitimate credentials remain verifiable even if shorter than the current minimum.
   * - `synthetic_disabled` credentials NEVER authenticate (runs dummy work for timing balance).
   * - Strictly validates PHC parameters, encoding, lengths, and max verification resource bounds
   *   BEFORE invoking native Argon2id verification.
   * - Excessive or malformed stored hashes NEVER reach native `verify()`.
   */
  async verifyPassword(
    candidatePassword: string,
    passwordAlgo: "argon2id" | "synthetic_disabled",
    storedHash: string,
  ): Promise<{ valid: boolean; needsRehash: boolean }> {
    const byteLength = Buffer.byteLength(candidatePassword, "utf8");
    const codePointLength = Array.from(candidatePassword).length;
    if (
      codePointLength === 0 ||
      codePointLength > this.config.maxPasswordLength ||
      byteLength > this.config.maxPasswordBytes
    ) {
      await this.verifyDummy("timing-equalization-placeholder");
      return { valid: false, needsRehash: false };
    }

    if (passwordAlgo === "synthetic_disabled" || SYNTHETIC_DISABLED_HASH_RE.test(storedHash)) {
      await this.verifyDummy(candidatePassword);
      return { valid: false, needsRehash: false };
    }

    if (passwordAlgo !== "argon2id") {
      this.emitDiagnostic({
        kind: "stored_hash_rejected",
        reason: "unsupported_password_algo",
      });
      await this.verifyDummy(candidatePassword);
      return { valid: false, needsRehash: false };
    }

    const phcValidation = this.validateStoredPhc(storedHash);
    if (!phcValidation.ok) {
      this.emitDiagnostic({
        kind: "stored_hash_rejected",
        reason: phcValidation.reason,
        ...(phcValidation.metrics ? { metrics: phcValidation.metrics } : {}),
      });
      await this.verifyDummy(candidatePassword);
      return { valid: false, needsRehash: false };
    }

    const valid = await this.semaphore.run(async () => {
      try {
        return await this.verifyFn(storedHash, candidatePassword);
      } catch {
        return false;
      }
    });

    return {
      valid,
      needsRehash: valid ? this.needsRehash(storedHash) : false,
    };
  }

  getConcurrencyMetrics(): {
    active: number;
    queued: number;
    maxConcurrency: number;
    maxQueued: number;
    maxQueueWaitMs: number;
  } {
    return {
      active: this.semaphore.getActiveCount(),
      queued: this.semaphore.getQueuedCount(),
      maxConcurrency: this.config.maxConcurrency,
      maxQueued: this.maxQueued,
      maxQueueWaitMs: this.maxQueueWaitMs,
    };
  }

  private emitDiagnostic(event: PasswordSecurityDiagnostic): void {
    try {
      this.onSecurityDiagnostic?.(event);
    } catch {
      // Never allow diagnostic callbacks to disrupt auth safety flow
    }
  }

  private getOrCreateDummyHash(): Promise<string> {
    if (this.dummyHash !== null) {
      return Promise.resolve(this.dummyHash);
    }
    if (this.dummyHashInitPromise !== null) {
      return this.dummyHashInitPromise;
    }

    const initPromise = this.semaphore
      .run(async () =>
        this.hashFn(`dummy-${randomBytes(16).toString("hex")}`, {
          algorithm: Algorithm.Argon2id,
          version: Version.V0x13,
          memoryCost: this.config.memoryKiB,
          timeCost: this.config.timeCost,
          parallelism: this.config.parallelism,
          outputLen: 32,
          salt: randomBytes(16),
        }),
      )
      .then((phc) => {
        const checked = this.validateStoredPhc(phc);
        if (!checked.ok) {
          throw new Error(`Generated dummy hash failed PHC validation (${checked.reason})`);
        }
        this.dummyHash = phc;
        this.dummyHashInitPromise = null;
        return phc;
      })
      .catch((err: unknown) => {
        // Clear in-flight promise on failure so subsequent requests recover instead of staying poisoned.
        this.dummyHashInitPromise = null;
        this.emitDiagnostic({
          kind: "dummy_hash_init_failed",
          reason: err instanceof PasswordHashOverloadError ? "overload" : "hash_error",
        });
        throw err;
      });

    this.dummyHashInitPromise = initPromise;
    return initPromise;
  }
}
