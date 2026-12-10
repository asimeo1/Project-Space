import { HttpStatus } from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import { accountTokens, userEmails, users } from "@retro-social/db";
import {
  and,
  buildVerificationEmailContent,
  consumeAccountToken,
  enqueueOutboxEvent,
  eq,
  isNull,
  ne,
  sealAuthOutboxEmailPayload,
  sql,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import { AuthApiError } from "./auth.errors.js";
import { enqueueProgressionEventSafe } from "../progression/progression-hooks.js";
import type {
  EmailResendRequest,
  EmailVerifyRequest,
  GenericAcceptedResponse,
} from "./contracts/auth.contracts.js";
import { validateAndNormalizeEmail } from "./identity-policy.js";
import type { AntiBotProvider } from "./providers/antibot.provider.js";
import { AuthRateLimitService, type RateLimitRequestScope } from "./rate-limit.service.js";
import { recordAuthSecurityEvent } from "./security-events.js";
import { TokenService } from "./token.service.js";

export interface EmailVerifyRequestContext {
  ip: string;
  countryApprox: string | null;
  requestId: string;
}

export interface EmailResendRequestContext {
  ip: string;
  countryApprox: string | null;
  hostname: string;
  requestId: string;
  requestScope: RateLimitRequestScope;
}

export interface EmailVerifyResponse {
  verified: true;
  accountActivated: boolean;
}

const INVALID_OR_EXPIRED_TOKEN_ERROR = () =>
  new AuthApiError({
    statusCode: HttpStatus.BAD_REQUEST,
    code: "INVALID_OR_EXPIRED_TOKEN",
    message: "This verification link is invalid, expired, or has already been used.",
  });

export class EmailVerificationService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly config: ServerConfig,
    private readonly tokenService: TokenService,
    private readonly rateLimitService: AuthRateLimitService,
    private readonly antiBotProvider: AntiBotProvider,
  ) {}

  /**
   * POST-only single-use email verification confirmation.
   * - Enforces token purpose (`email_verification`) and logs `token_purpose_mismatch` on confusion.
   * - Enforces immutable email binding (`target_email_id` + `target_email_normalized` must match
   *   the account's current primary email row).
   * - Race-safe under concurrent verification attempts via `consumeAccountToken` atomic UPDATE.
   * - Transitions `pending_verification` -> `active` ONLY (never activates suspended/terminated/deleted).
   */
  async verifyEmail(
    body: EmailVerifyRequest,
    ctx: EmailVerifyRequestContext,
    now: Date = new Date(),
  ): Promise<EmailVerifyResponse> {
    const tokenHash = this.tokenService.hashToken(body.token);

    const outcome = await withTransaction(this.dbHandle.db, async (tx) => {
      const [tokenRow] = await tx
        .select({
          id: accountTokens.id,
          userId: accountTokens.userId,
          purpose: accountTokens.purpose,
          targetEmailId: accountTokens.targetEmailId,
          targetEmailNormalized: accountTokens.targetEmailNormalized,
          expiresAt: accountTokens.expiresAt,
          consumedAt: accountTokens.consumedAt,
          revokedAt: accountTokens.revokedAt,
        })
        .from(accountTokens)
        .where(eq(accountTokens.tokenHash, tokenHash))
        .limit(1);

      if (!tokenRow) {
        return { ok: false as const, error: INVALID_OR_EXPIRED_TOKEN_ERROR() };
      }

      if (tokenRow.purpose !== "email_verification") {
        await recordAuthSecurityEvent(tx, {
          category: "auth.activity.suspicious",
          outcome: "denied",
          userId: tokenRow.userId,
          requestId: ctx.requestId,
          ip: ctx.ip,
          countryApprox: ctx.countryApprox,
          meta: {
            signal: "token_purpose_mismatch",
            severity: "medium",
          },
        });
        return { ok: false as const, error: INVALID_OR_EXPIRED_TOKEN_ERROR() };
      }

      if (
        tokenRow.consumedAt !== null ||
        tokenRow.revokedAt !== null ||
        tokenRow.expiresAt.getTime() <= now.getTime() ||
        !tokenRow.targetEmailId ||
        !tokenRow.targetEmailNormalized
      ) {
        return { ok: false as const, error: INVALID_OR_EXPIRED_TOKEN_ERROR() };
      }

      // Lock user and primary email row before consuming token to prevent concurrent email replacement races.
      const [userRow] = await tx
        .select({
          id: users.id,
          accountStatus: users.accountStatus,
          deletedAt: users.deletedAt,
          emailVerifiedAt: users.emailVerifiedAt,
        })
        .from(users)
        .where(eq(users.id, tokenRow.userId))
        .for("update");

      if (
        !userRow ||
        userRow.deletedAt !== null ||
        userRow.accountStatus === "deleted" ||
        userRow.accountStatus === "terminated" ||
        userRow.accountStatus === "suspended"
      ) {
        return { ok: false as const, error: INVALID_OR_EXPIRED_TOKEN_ERROR() };
      }

      const [primaryEmail] = await tx
        .select({
          id: userEmails.id,
          emailNormalized: userEmails.emailNormalized,
          verifiedAt: userEmails.verifiedAt,
        })
        .from(userEmails)
        .where(and(eq(userEmails.userId, userRow.id), eq(userEmails.isPrimary, true)))
        .for("update");

      // Immutable email binding check: token MUST match current primary email ID AND normalized address.
      if (
        !primaryEmail ||
        primaryEmail.id !== tokenRow.targetEmailId ||
        primaryEmail.emailNormalized !== tokenRow.targetEmailNormalized
      ) {
        return { ok: false as const, error: INVALID_OR_EXPIRED_TOKEN_ERROR() };
      }

      // Atomic single-use consumption — only one concurrent caller can win.
      const consumed = await consumeAccountToken(tx, tokenHash, "email_verification", {
        expectedTargetEmailNormalized: primaryEmail.emailNormalized,
        now,
      });
      if (!consumed) {
        return { ok: false as const, error: INVALID_OR_EXPIRED_TOKEN_ERROR() };
      }

      if (!primaryEmail.verifiedAt) {
        await tx
          .update(userEmails)
          .set({
            verifiedAt: sql`GREATEST(now(), ${userEmails.createdAt})`,
            updatedAt: sql`GREATEST(now(), ${userEmails.createdAt})`,
          })
          .where(eq(userEmails.id, primaryEmail.id));
      }

      const accountActivated = userRow.accountStatus === "pending_verification";
      await tx
        .update(users)
        .set({
          emailVerifiedAt: userRow.emailVerifiedAt ?? now,
          accountStatus: accountActivated ? "active" : userRow.accountStatus,
          updatedAt: now,
        })
        .where(eq(users.id, userRow.id));

      await enqueueProgressionEventSafe(tx, {
        userId: userRow.id,
        eventType: "email_verified",
        sourceEntityType: "user",
        sourceEntityId: userRow.id,
        idempotencyKey: `email_verified:${userRow.id}`,
        occurredAt: now,
      });

      // Revoke any sibling unconsumed email_verification tokens for this user.
      await tx
        .update(accountTokens)
        .set({ revokedAt: now })
        .where(
          and(
            eq(accountTokens.userId, userRow.id),
            eq(accountTokens.purpose, "email_verification"),
            ne(accountTokens.id, consumed.id),
            isNull(accountTokens.consumedAt),
            isNull(accountTokens.revokedAt),
          ),
        );

      await recordAuthSecurityEvent(tx, {
        category: "auth.email_verification.completed",
        outcome: "success",
        userId: userRow.id,
        requestId: ctx.requestId,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        meta: {
          targetEmailId: primaryEmail.id,
          accountActivated,
        },
      });

      return {
        ok: true as const,
        accountActivated,
      };
    });

    if (!outcome.ok) {
      throw outcome.error;
    }

    return {
      verified: true,
      accountActivated: outcome.accountActivated,
    };
  }

  /**
   * Resends an email verification link for an unverified account without enumerating email existence.
   * Always returns generic `202 GenericAcceptedResponse` on valid requests.
   */
  async resendVerification(
    body: EmailResendRequest,
    ctx: EmailResendRequestContext,
    now: Date = new Date(),
  ): Promise<GenericAcceptedResponse> {
    const genericResponse: GenericAcceptedResponse = {
      accepted: true,
      message:
        "If an unverified account matches that email address, a new verification email has been queued.",
    };

    if (!body.email) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "VALIDATION_ERROR",
        message: "Email address is required.",
        details: { email: "Enter the email address used during registration" },
      });
    }

    const emailCheck = validateAndNormalizeEmail(body.email);
    if (!emailCheck.ok) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_EMAIL",
        message: emailCheck.message,
        details: { email: emailCheck.message },
      });
    }

    // Per-identifier rate limit (global_auth + IP already checked by AuthRateLimitGuard)
    const idLimit = await this.rateLimitService.consumeControl(
      "email_verification_request",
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
        message: "Too many verification email requests. Please wait before trying again.",
        retryAfterSeconds: idLimit.retryAfterSeconds,
      });
    }

    if (!body.antiBotToken) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "ANTIBOT_FAILED",
        message: "Anti-bot verification is required.",
      });
    }

    const antiBotResult = await this.antiBotProvider.verifyChallenge({
      token: body.antiBotToken,
      remoteIp: ctx.ip,
      expectedAction: "email_resend",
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
          action: "email_resend",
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
          emailId: userEmails.id,
          email: userEmails.email,
          emailNormalized: userEmails.emailNormalized,
          verifiedAt: userEmails.verifiedAt,
        })
        .from(userEmails)
        .innerJoin(users, eq(users.id, userEmails.userId))
        .where(
          and(
            eq(userEmails.emailNormalized, emailCheck.emailNormalized),
            eq(userEmails.isPrimary, true),
          ),
        )
        .limit(1);

      if (
        !match ||
        match.deletedAt !== null ||
        match.accountStatus !== "pending_verification" ||
        match.verifiedAt !== null
      ) {
        return;
      }

      // Revoke prior outstanding verification tokens before issuing a replacement.
      await tx
        .update(accountTokens)
        .set({ revokedAt: now })
        .where(
          and(
            eq(accountTokens.userId, match.userId),
            eq(accountTokens.purpose, "email_verification"),
            isNull(accountTokens.consumedAt),
            isNull(accountTokens.revokedAt),
          ),
        );

      const { rawToken, tokenHash } = this.tokenService.generateOpaqueToken();
      const ttlSeconds = this.config.auth.tokens.emailVerifyTtlSeconds;
      const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);

      const [insertedToken] = await tx
        .insert(accountTokens)
        .values({
          userId: match.userId,
          purpose: "email_verification",
          tokenHash,
          targetEmailId: match.emailId,
          targetEmailNormalized: match.emailNormalized,
          createdAt: now,
          expiresAt,
        })
        .returning({ id: accountTokens.id });

      const idempotencyKey = `email-verify:${insertedToken!.id}`;
      const sealedPayload = sealAuthOutboxEmailPayload({
        eventType: "auth.email.verification_requested",
        idempotencyKey,
        sessionSecret: this.config.sessionSecret,
        outboxKeyRing: this.config.auth.outboxEncryption,
        content: buildVerificationEmailContent({
          recipientEmail: match.email,
          publicOrigin: this.config.public.publicOrigin,
          rawToken,
          expiresHours: Math.max(1, Math.round(ttlSeconds / 3600)),
        }),
      });

      await enqueueOutboxEvent(tx, {
        eventType: "auth.email.verification_requested",
        payload: sealedPayload,
        idempotencyKey,
      });

      await recordAuthSecurityEvent(tx, {
        category: "auth.email_verification.requested",
        outcome: "success",
        userId: match.userId,
        requestId: ctx.requestId,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        meta: {
          trigger: "resend",
          outboxQueued: true,
        },
      });
    });

    return genericResponse;
  }
}
