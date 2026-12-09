import { HttpStatus } from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import {
  accountTokens,
  credentials,
  mfaChallenges,
  sessions,
  userEmails,
  users,
} from "@retro-social/db";
import {
  and,
  buildPasswordRecoveryEmailContent,
  buildSecurityNoticeEmailContent,
  consumeAccountToken,
  enqueueOutboxEvent,
  eq,
  isNull,
  ne,
  sealAuthOutboxEmailPayload,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import { AuthApiError } from "./auth.errors.js";
import type {
  GenericAcceptedResponse,
  PasswordForgotRequest,
  PasswordResetRequest,
} from "./contracts/auth.contracts.js";
import { validateAndNormalizeEmail } from "./identity-policy.js";
import { PasswordPolicyError, PasswordService } from "./password.service.js";
import type { AntiBotProvider } from "./providers/antibot.provider.js";
import type { BreachedPasswordChecker } from "./providers/security-boundaries.js";
import { AuthRateLimitService, type RateLimitRequestScope } from "./rate-limit.service.js";
import { recordAuthSecurityEvent } from "./security-events.js";
import { TokenService } from "./token.service.js";

export interface PasswordForgotRequestContext {
  ip: string;
  countryApprox: string | null;
  hostname: string;
  requestId: string;
  requestScope: RateLimitRequestScope;
}

export interface PasswordResetRequestContext {
  ip: string;
  countryApprox: string | null;
  requestId: string;
}

export interface PasswordResetResponse {
  passwordReset: true;
  requiresLogin: true;
}

const INVALID_OR_EXPIRED_RESET_ERROR = () =>
  new AuthApiError({
    statusCode: HttpStatus.BAD_REQUEST,
    code: "INVALID_OR_EXPIRED_TOKEN",
    message: "This password recovery link is invalid, expired, or has already been used.",
  });

export class PasswordRecoveryService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly config: ServerConfig,
    private readonly passwordService: PasswordService,
    private readonly tokenService: TokenService,
    private readonly rateLimitService: AuthRateLimitService,
    private readonly antiBotProvider: AntiBotProvider,
    private readonly breachedPasswordChecker: BreachedPasswordChecker,
  ) {}

  /**
   * Initiates password recovery with strict non-enumeration guarantees:
   * - Always returns identical `202 GenericAcceptedResponse` whether or not the account exists.
   * - Never issues recovery tokens for `deleted`, `terminated`, unverified, or `synthetic_disabled` accounts.
   * - Atomically revokes prior unused recovery tokens and enqueues sealed outbox email.
   */
  async requestPasswordRecovery(
    body: PasswordForgotRequest,
    ctx: PasswordForgotRequestContext,
    now: Date = new Date(),
  ): Promise<GenericAcceptedResponse> {
    const genericResponse: GenericAcceptedResponse = {
      accepted: true,
      message:
        "If an eligible account matches that email address, password recovery instructions have been queued.",
    };

    const emailCheck = validateAndNormalizeEmail(body.email);
    if (!emailCheck.ok) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_EMAIL",
        message: emailCheck.message,
        details: { email: emailCheck.message },
      });
    }

    // Per-identifier rate limit (global_auth + IP already enforced by AuthRateLimitGuard)
    const idLimit = await this.rateLimitService.consumeControl(
      "password_recovery_request",
      { normalizedIdentifier: emailCheck.emailNormalized },
      { requestScope: ctx.requestScope },
    );
    if (!idLimit.allowed) {
      await recordAuthSecurityEvent(this.dbHandle.db, {
        category: "auth.rate_limit.triggered",
        outcome: "denied",
        requestId: ctx.requestId,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        meta: {
          control: idLimit.control,
          dimension: idLimit.dimension,
          retryAfterSeconds: idLimit.retryAfterSeconds,
        },
      }).catch(() => {});

      throw new AuthApiError({
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        code: "RATE_LIMITED",
        message: "Too many password recovery requests. Please wait before trying again.",
        retryAfterSeconds: idLimit.retryAfterSeconds,
      });
    }

    const antiBotResult = await this.antiBotProvider.verifyChallenge({
      token: body.antiBotToken,
      remoteIp: ctx.ip,
      expectedAction: "password_forgot",
      expectedHostname: ctx.hostname,
    });
    if (!antiBotResult.ok) {
      await recordAuthSecurityEvent(this.dbHandle.db, {
        category: "auth.antibot.rejected",
        outcome: "denied",
        requestId: ctx.requestId,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        meta: {
          provider: this.antiBotProvider.providerName,
          action: "password_forgot",
          reason: antiBotResult.reason ?? "invalid_token",
        },
      }).catch(() => {});

      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "ANTIBOT_FAILED",
        message: "Anti-bot verification failed. Please try again.",
      });
    }

    await withTransaction(this.dbHandle.db, async (tx) => {
      const [match] = await tx
        .select({
          userId: users.id,
          accountStatus: users.accountStatus,
          deletedAt: users.deletedAt,
          email: userEmails.email,
          verifiedAt: userEmails.verifiedAt,
          passwordAlgo: credentials.passwordAlgo,
        })
        .from(userEmails)
        .innerJoin(users, eq(users.id, userEmails.userId))
        .innerJoin(credentials, eq(credentials.userId, users.id))
        .where(
          and(
            eq(userEmails.emailNormalized, emailCheck.emailNormalized),
            eq(userEmails.isPrimary, true),
          ),
        )
        .limit(1);

      const eligible =
        match &&
        match.deletedAt === null &&
        match.verifiedAt !== null &&
        match.accountStatus !== "deleted" &&
        match.accountStatus !== "terminated" &&
        match.accountStatus !== "pending_verification" &&
        match.passwordAlgo === "argon2id";

      if (!eligible) {
        await recordAuthSecurityEvent(tx, {
          category: "auth.password_recovery.requested",
          outcome: "success",
          userId: match?.userId ?? null,
          requestId: ctx.requestId,
          ip: ctx.ip,
          countryApprox: ctx.countryApprox,
          meta: {
            accountMatched: Boolean(match),
            outboxQueued: false,
          },
        });
        return;
      }

      // Revoke prior active recovery tokens before issuing a replacement.
      await tx
        .update(accountTokens)
        .set({ revokedAt: now })
        .where(
          and(
            eq(accountTokens.userId, match.userId),
            eq(accountTokens.purpose, "password_recovery"),
            isNull(accountTokens.consumedAt),
            isNull(accountTokens.revokedAt),
          ),
        );

      const { rawToken, tokenHash } = this.tokenService.generateOpaqueToken();
      const ttlSeconds = this.config.auth.tokens.passwordResetTtlSeconds;
      const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);

      const [insertedToken] = await tx
        .insert(accountTokens)
        .values({
          userId: match.userId,
          purpose: "password_recovery",
          tokenHash,
          createdAt: now,
          expiresAt,
        })
        .returning({ id: accountTokens.id });

      const idempotencyKey = `pw-reset:${insertedToken!.id}`;
      const sealedPayload = sealAuthOutboxEmailPayload({
        eventType: "auth.email.password_recovery_requested",
        idempotencyKey,
        sessionSecret: this.config.sessionSecret,
        outboxKeyRing: this.config.auth.outboxEncryption,
        content: buildPasswordRecoveryEmailContent({
          recipientEmail: match.email,
          publicOrigin: this.config.public.publicOrigin,
          rawToken,
          expiresMinutes: Math.max(1, Math.round(ttlSeconds / 60)),
        }),
      });

      await enqueueOutboxEvent(tx, {
        eventType: "auth.email.password_recovery_requested",
        payload: sealedPayload,
        idempotencyKey,
      });

      await recordAuthSecurityEvent(tx, {
        category: "auth.password_recovery.requested",
        outcome: "success",
        userId: match.userId,
        requestId: ctx.requestId,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        meta: {
          accountMatched: true,
          outboxQueued: true,
        },
      });
    });

    return genericResponse;
  }

  /**
   * Completes password reset via POST-only single-use `password_recovery` token:
   * - Enforces 15..128 codepoint password policy & breached-password screening.
   * - Hashes new password outside DB transaction.
   * - Atomically consumes token, locks user + credential (`FOR UPDATE`), updates password,
   *   revokes ALL active sessions, enqueues security notice email, and NEVER auto-logs in.
   */
  async resetPassword(
    body: PasswordResetRequest,
    ctx: PasswordResetRequestContext,
    now: Date = new Date(),
  ): Promise<PasswordResetResponse> {
    try {
      this.passwordService.validatePasswordPolicy(body.newPassword);
    } catch (err) {
      const msg =
        err instanceof PasswordPolicyError
          ? err.message
          : "Password does not meet security requirements.";
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_PASSWORD",
        message: msg,
        details: { newPassword: msg },
      });
    }

    const breachResult = await this.breachedPasswordChecker.checkPassword(body.newPassword);
    if (breachResult.breached) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "PASSWORD_BREACHED",
        message:
          "This password appears in known data breaches. Please choose a different password.",
        details: { newPassword: "Choose a password that has not appeared in a known breach" },
      });
    }

    const tokenHash = this.tokenService.hashToken(body.token);

    // Pre-validate token digest before allocating Argon2id CPU to prevent unauthenticated CPU DoS.
    const [precheck] = await this.dbHandle.db
      .select({
        id: accountTokens.id,
        userId: accountTokens.userId,
        purpose: accountTokens.purpose,
        expiresAt: accountTokens.expiresAt,
        consumedAt: accountTokens.consumedAt,
        revokedAt: accountTokens.revokedAt,
      })
      .from(accountTokens)
      .where(eq(accountTokens.tokenHash, tokenHash))
      .limit(1);

    if (!precheck) {
      throw INVALID_OR_EXPIRED_RESET_ERROR();
    }

    if (precheck.purpose !== "password_recovery") {
      await recordAuthSecurityEvent(this.dbHandle.db, {
        category: "auth.activity.suspicious",
        outcome: "denied",
        userId: precheck.userId,
        requestId: ctx.requestId,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        meta: {
          signal: "token_purpose_mismatch",
          severity: "medium",
        },
      }).catch(() => {});
      throw INVALID_OR_EXPIRED_RESET_ERROR();
    }

    if (
      precheck.consumedAt !== null ||
      precheck.revokedAt !== null ||
      precheck.expiresAt.getTime() <= now.getTime()
    ) {
      throw INVALID_OR_EXPIRED_RESET_ERROR();
    }

    // Compute new Argon2id hash OUTSIDE DB transaction so pool connections are never held during CPU work.
    const newPasswordHash = await this.passwordService.hashPassword(body.newPassword);

    const outcome = await withTransaction(this.dbHandle.db, async (tx) => {
      // Atomic single-use consumption — only one concurrent reset caller can win.
      const consumed = await consumeAccountToken(tx, tokenHash, "password_recovery", { now });
      if (!consumed) {
        return { ok: false as const, error: INVALID_OR_EXPIRED_RESET_ERROR() };
      }

      const [userRow] = await tx
        .select({
          id: users.id,
          accountStatus: users.accountStatus,
          deletedAt: users.deletedAt,
        })
        .from(users)
        .where(eq(users.id, consumed.userId))
        .for("update");

      if (
        !userRow ||
        userRow.deletedAt !== null ||
        userRow.accountStatus === "deleted" ||
        userRow.accountStatus === "terminated"
      ) {
        return { ok: false as const, error: INVALID_OR_EXPIRED_RESET_ERROR() };
      }

      const [credRow] = await tx
        .select({
          userId: credentials.userId,
          passwordAlgo: credentials.passwordAlgo,
        })
        .from(credentials)
        .where(eq(credentials.userId, userRow.id))
        .for("update");

      if (!credRow || credRow.passwordAlgo !== "argon2id") {
        return { ok: false as const, error: INVALID_OR_EXPIRED_RESET_ERROR() };
      }

      await tx
        .update(credentials)
        .set({
          passwordHash: newPasswordHash,
          passwordChangedAt: now,
          failedLoginCount: 0,
          updatedAt: now,
        })
        .where(eq(credentials.userId, userRow.id));

      // Revoke any sibling unconsumed password_recovery tokens.
      await tx
        .update(accountTokens)
        .set({ revokedAt: now })
        .where(
          and(
            eq(accountTokens.userId, userRow.id),
            eq(accountTokens.purpose, "password_recovery"),
            ne(accountTokens.id, consumed.id),
            isNull(accountTokens.consumedAt),
            isNull(accountTokens.revokedAt),
          ),
        );

      // Revoke ALL active sessions and any open MFA challenges for this user immediately inside the same transaction.
      const revokedSessions = await tx
        .update(sessions)
        .set({
          revokedAt: now,
          revokedReason: "password_reset",
        })
        .where(and(eq(sessions.userId, userRow.id), isNull(sessions.revokedAt)))
        .returning({ id: sessions.id });

      await tx
        .update(mfaChallenges)
        .set({ revokedAt: now })
        .where(
          and(
            eq(mfaChallenges.userId, userRow.id),
            isNull(mfaChallenges.consumedAt),
            isNull(mfaChallenges.revokedAt),
          ),
        );

      const sessionsRevoked = revokedSessions.length;

      await recordAuthSecurityEvent(tx, {
        category: "auth.session.revoked_all",
        outcome: "success",
        userId: userRow.id,
        requestId: ctx.requestId,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        meta: {
          revokedCount: sessionsRevoked,
          reason: "password_reset",
        },
      });

      const [primaryEmail] = await tx
        .select({ email: userEmails.email })
        .from(userEmails)
        .where(and(eq(userEmails.userId, userRow.id), eq(userEmails.isPrimary, true)))
        .limit(1);

      let notificationQueued = false;
      if (primaryEmail) {
        const idempotencyKey = `pw-reset-notice:${consumed.id}`;
        const sealedPayload = sealAuthOutboxEmailPayload({
          eventType: "auth.email.security_notice",
          idempotencyKey,
          sessionSecret: this.config.sessionSecret,
          outboxKeyRing: this.config.auth.outboxEncryption,
          content: buildSecurityNoticeEmailContent({
            recipientEmail: primaryEmail.email,
            eventTitle: "Your password was reset",
            summary:
              "Your account password was reset via a recovery link and all active sessions have been signed out.",
          }),
        });

        await enqueueOutboxEvent(tx, {
          eventType: "auth.email.security_notice",
          payload: sealedPayload,
          idempotencyKey,
        });
        notificationQueued = true;
      }

      await recordAuthSecurityEvent(tx, {
        category: "auth.password_reset.completed",
        outcome: "success",
        userId: userRow.id,
        requestId: ctx.requestId,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        meta: {
          sessionsRevoked,
          notificationQueued,
        },
      });

      return { ok: true as const };
    });

    if (!outcome.ok) {
      throw outcome.error;
    }

    return {
      passwordReset: true,
      requiresLogin: true,
    };
  }
}
