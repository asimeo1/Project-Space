import { Algorithm, Version, hash, verify } from "@node-rs/argon2";
import { randomBytes } from "node:crypto";
import type { AuthConfig } from "@retro-social/config";
import { ARGON2ID_PHC_RE, SYNTHETIC_DISABLED_HASH_RE } from "@retro-social/db";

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

export class PasswordHashOverloadError extends Error {
  constructor() {
    super("Password hashing concurrency limit exceeded; retry shortly");
    this.name = "PasswordHashOverloadError";
  }
}

export interface ParsedArgon2Phc {
  version: number;
  memoryKiB: number;
  timeCost: number;
  parallelism: number;
}

const PHC_PARAM_RE =
  /^\$argon2id\$v=(\d+)\$m=(\d+),t=(\d+),p=(\d+)\$[A-Za-z0-9+/=_-]+\$[A-Za-z0-9+/=_-]+$/;

/**
 * Bounded semaphore preventing unbounded concurrent Argon2id operations from exhausting
 * process memory or CPU (computational DoS mitigation).
 */
class BoundedSemaphore {
  private active = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(
    private readonly maxConcurrent: number,
    private readonly maxQueued: number,
  ) {}

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.maxConcurrent) {
      if (this.waiters.length >= this.maxQueued) {
        throw new PasswordHashOverloadError();
      }
      await new Promise<void>((resolve) => {
        this.waiters.push(resolve);
      });
    }
    this.active += 1;
    try {
      return await fn();
    } finally {
      this.active -= 1;
      const next = this.waiters.shift();
      if (next) next();
    }
  }

  getActiveCount(): number {
    return this.active;
  }

  getQueuedCount(): number {
    return this.waiters.length;
  }
}

export class PasswordService {
  private readonly semaphore: BoundedSemaphore;
  private dummyHashPromise: Promise<string> | null = null;

  constructor(
    private readonly config: AuthConfig["argon2"],
    options?: { maxQueued?: number },
  ) {
    const maxQueued = options?.maxQueued ?? Math.max(8, config.maxConcurrency * 8);
    this.semaphore = new BoundedSemaphore(config.maxConcurrency, maxQueued);
  }

  /**
   * Enforce length and UTF-8 byte limits explicitly without silent truncation.
   * No arbitrary character composition rules.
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
      const phc = await hash(password, {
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
      return phc;
    });
  }

  parsePhcParameters(storedHash: string): ParsedArgon2Phc | null {
    const match = PHC_PARAM_RE.exec(storedHash);
    if (!match) return null;
    return {
      version: Number(match[1]),
      memoryKiB: Number(match[2]),
      timeCost: Number(match[3]),
      parallelism: Number(match[4]),
    };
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
   * Constant-work verification for unknown accounts or disabled synthetic fixtures
   * to mitigate login timing side channels.
   */
  async verifyDummy(candidatePassword: string): Promise<false> {
    const dummyHash = await this.getOrCreateDummyHash();
    const bounded = candidatePassword.slice(0, this.config.maxPasswordLength);
    await this.semaphore.run(async () => {
      try {
        await verify(dummyHash, bounded);
      } catch {
        // Ignore verification errors on dummy hash
      }
    });
    return false;
  }

  /**
   * Verify a candidate password against a stored credential record.
   * - `synthetic_disabled` credentials NEVER authenticate (runs dummy work for timing balance).
   * - Oversized passwords fail safely without DoS or silent truncation.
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

    if (passwordAlgo !== "argon2id" || !ARGON2ID_PHC_RE.test(storedHash)) {
      await this.verifyDummy(candidatePassword);
      return { valid: false, needsRehash: false };
    }

    const valid = await this.semaphore.run(async () => {
      try {
        return await verify(storedHash, candidatePassword);
      } catch {
        return false;
      }
    });

    return {
      valid,
      needsRehash: valid ? this.needsRehash(storedHash) : false,
    };
  }

  getConcurrencyMetrics(): { active: number; queued: number; maxConcurrency: number } {
    return {
      active: this.semaphore.getActiveCount(),
      queued: this.semaphore.getQueuedCount(),
      maxConcurrency: this.config.maxConcurrency,
    };
  }

  private getOrCreateDummyHash(): Promise<string> {
    if (!this.dummyHashPromise) {
      this.dummyHashPromise = this.semaphore.run(async () =>
        hash(`dummy-${randomBytes(16).toString("hex")}`, {
          algorithm: Algorithm.Argon2id,
          version: Version.V0x13,
          memoryCost: this.config.memoryKiB,
          timeCost: this.config.timeCost,
          parallelism: this.config.parallelism,
          outputLen: 32,
          salt: randomBytes(16),
        }),
      );
    }
    return this.dummyHashPromise;
  }
}
