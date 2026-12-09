import { ZodError } from "zod";
import { HttpStatus } from "@nestjs/common";
import type { AuthErrorResponse } from "./contracts/auth.contracts.js";

export interface AuthApiErrorOptions {
  statusCode: number;
  code: string;
  message: string;
  retryAfterSeconds?: number;
  details?: Record<string, string>;
}

/**
 * Controlled, client-safe authentication API error.
 * Never carries stack traces, SQL errors, credential hashes, or raw tokens.
 */
export class AuthApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly retryAfterSeconds?: number;
  readonly details?: Record<string, string>;

  constructor(options: AuthApiErrorOptions) {
    super(options.message);
    this.name = "AuthApiError";
    this.statusCode = options.statusCode;
    this.code = options.code;
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.details = options.details;
  }

  toResponse(requestId: string): AuthErrorResponse {
    const body: AuthErrorResponse = {
      code: this.code,
      message: this.message,
      requestId,
    };
    if (this.retryAfterSeconds !== undefined) {
      body.retryAfterSeconds = this.retryAfterSeconds;
    }
    if (this.details && Object.keys(this.details).length > 0) {
      body.details = this.details;
    }
    return body;
  }
}

export function mapZodErrorToAuthApiError(err: ZodError): AuthApiError {
  const details: Record<string, string> = {};
  for (const issue of err.issues.slice(0, 12)) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "body";
    if (!details[key]) {
      details[key] = issue.message.slice(0, 160);
    }
  }
  return new AuthApiError({
    statusCode: HttpStatus.BAD_REQUEST,
    code: "VALIDATION_ERROR",
    message: "Request validation failed.",
    details,
  });
}

/**
 * Extracts PostgreSQL error metadata (SQLSTATE code + constraint name) safely across wrapped errors.
 */
export function extractPgErrorCodeAndConstraint(err: unknown): {
  code?: string;
  constraint?: string;
} {
  let cur: unknown = err;
  for (let depth = 0; depth < 6 && cur && typeof cur === "object"; depth += 1) {
    const rec = cur as { code?: unknown; constraint?: unknown; cause?: unknown };
    if (typeof rec.code === "string") {
      return {
        code: rec.code,
        constraint: typeof rec.constraint === "string" ? rec.constraint : undefined,
      };
    }
    cur = rec.cause;
  }
  return {};
}
