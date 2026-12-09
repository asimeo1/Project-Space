import { HttpStatus } from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import {
  accountTokens,
  credentials,
  mfaFactors,
  sessions,
  userEmails,
  users,
} from "@retro-social/db";
import {
  and,
  buildEmailChangeConfirmContent,
  buildSecurityNoticeEmailContent,
  consumeAccountToken,
  enqueueOutboxEvent,
  eq,
  gt,
  isNull,
  maskEmailAddress,
  ne,
  sealAuthOutboxEmailPayload,
  sql,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import { AuthApiError, extractPgErrorCodeAndConstraint } from "./auth.errors.js";
import type {
  AccountSecurityOverviewResponse,
  EmailChangeConfirmRequest,
  EmailChangeRequest,
  PasswordChangeRequest,
} from "./contracts/auth.contracts.js";
import { CsrfService } from "./csrf.service.js";
import { validateAndNormalizeEmail } from "./identity-policy.js";
import { PasswordPolicyError, PasswordService } from "./password.service.js";
import type { BreachedPasswordChecker } from "./providers/security-boundaries.js";
import { AuthRateLimitService, type RateLimitRequestScope } from "./rate-limit.service.js";
import { recordAuthSecurityEvent } from "./security-events.js";
import { SessionService, type ValidatedSessionContext } from "./session.service.js";
import { TokenService } from "./token.service.js";

export interface AuthenticatedSecurityContext {
  ip: string;
  countryApprox: string | null;
  userAgent: string | null;
  requestId: string;
  rawSessionToken: string;
  requestScope: RateLimitRequestScope;
}

export interface EmailChangeConfirmContext {
  ip: string;
  countryApprox: string | null;
  requestId: string;
}

export interface PasswordChangeResult {
  rawSessionToken: string;
  cookieMaxAgeSeconds: number;
  response: {
    passwordChanged: true;
    otherSessionsRevoked: number;
    csrfToken: string;
  };
}

export interface EmailChangeRequestResponse {
  pendingEmailMasked: string;
  confirmationEmailQueued: true;
  currentEmailNotified: true;
}

export interface EmailChangeConfirmResponse {
  emailChanged: true;
  primaryEmailMasked: string;
}

const INVALID_EMAIL_CHANGE_TOKEN_ERROR = () =>
  new AuthApiError({
    statusCode: HttpStatus.BAD_REQUEST,
    code: "INVALID_OR_EXPIRED_TOKEN",
    message: "This email change confirmation link is invalid, expired, or has already been used.",
  });

export class AccountSecurityService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly config: ServerConfig,
    private readonly passwordService: PasswordService,
    private readonly tokenService: TokenService,
    private readonly sessionService: SessionService,
    private readonly csrfService: CsrfService,
    private readonly rateLimitService: AuthRateLimitService,
    private readonly breachedPasswordChecker: BreachedPasswordChecker,
  ) {}

  async getSecurityOverview(
    userId: string,
    now: Date = new Date(),
  ): Promise<AccountSecurityOverviewResponse> {
    const [primaryEmail] = await this.dbHandle.db
      .select({
        email: userEmails.email,
        verifiedAt: userEmails.verifiedAt,
      })
      .from(userEmails)
      .where(and(eq(userEmails.userId, userId), eq(userEmails.isPrimary, true)))
      .limit(1);

    const [pendingEmail] = await this.dbHandle.db
      .select({ email: userEmails.email })
      .from(userEmails)
      .where(
        and(
          eq(userEmails.userId, userId),
          eq(userEmails.isPrimary, false),
          isNull(userEmails.verifiedAt),
        ),
      )
      .limit(1);

    const [cred] = await this.dbHandle.db
      .select({ passwordChangedAt: credentials.passwordChangedAt })
      .from(credentials)
      .where(eq(credentials.userId, userId))
      .limit(1);

    const activeSessions = await this.dbHandle.db
      .select({ id: sessions.id })
      .from(sessions)
      .where(
        and(
          eq(sessions.userId, userId),
          isNull(sessions.revokedAt),
          gt(sessions.idleExpiresAt, now),
          gt(sessions.absoluteExpiresAt, now),
        ),
      );

    const mfaRows = await this.dbHandle.db
      .select({ id: mfaFactors.id })
      .from(mfaFactors)
      .where(
        and(
          eq(mfaFactors.userId, userId),
          isNull(mfaFactors.revokedAt),
          sql`${mfaFactors.verifiedAt} is not null`,
        ),
      )
      .limit(1);

    return {
      primaryEmailMasked: primaryEmail ? maskEmailAddress(primaryEmail.email) : "***",
      emailVerified: Boolean(primaryEmail?.verifiedAt),
      pendingEmailMasked: pendingEmail ? maskEmailAddress(pendingEmail.email) : null,
      passwordChangedAt: (cred?.passwordChangedAt ?? now).toISOString(),
      activeSessionCount: activeSessions.length,
      mfaEnabled: mfaRows.length > 0,
    };
  }

  /**
   * Authenticated password change with step-up current-password verification:
   * - Verifies currentPassword via bounded Argon2id outside TX.
   * - Validates newPassword policy & breached-password check, hashes outside TX.
   * - Inside TX: locks user + credential (`FOR UPDATE`), confirms credential unchanged since pre-check,
   *   updates password hash, revokes ALL OTHER active sessions, rotates the current session (new cookie
   *   + new CSRF token + fresh `last_reauthenticated_at`), and queues a security alert email.
   */
  async changePassword(
    body: PasswordChangeRequest,
    session: ValidatedSessionContext,
    ctx: AuthenticatedSecurityContext,
    now: Date = new Date(),
  ): Promise<PasswordChangeResult> {
    if (body.currentPassword === body.newPassword) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "PASSWORD_UNCHANGED",
        message: "New password must be different from your current password.",
        details: { newPassword: "Choose a different password than your current one" },
      });
    }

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

    const [credSnapshot] = await this.dbHandle.db
      .select({
        passwordAlgo: credentials.passwordAlgo,
        passwordHash: credentials.passwordHash,
        passwordChangedAt: credentials.passwordChangedAt,
      })
      .from(credentials)
      .where(eq(credentials.userId, session.userId))
      .limit(1);

    if (!credSnapshot || credSnapshot.passwordAlgo !== "argon2id") {
      throw new AuthApiError({
        statusCode: HttpStatus.UNAUTHORIZED,
        code: "INVALID_CURRENT_PASSWORD",
        message: "Current password is incorrect.",
      });
    }

    const verifyResult = await this.passwordService.verifyPassword(
      body.currentPassword,
      "argon2id",
      credSnapshot.passwordHash,
    );
    if (!verifyResult.valid) {
      await this.rateLimitService.consumeControl(
        "failed_password",
        { accountId: session.userId },
        { requestScope: ctx.requestScope },
      );
      throw new AuthApiError({
        statusCode: HttpStatus.UNAUTHORIZED,
        code: "INVALID_CURRENT_PASSWORD",
        message: "Current password is incorrect.",
      });
    }

    const newPasswordHash = await this.passwordService.hashPassword(body.newPassword);

    const txOutcome = await withTransaction(this.dbHandle.db, async (tx) => {
      const [userRow] = await tx
        .select({ id: users.id, accountStatus: users.accountStatus, deletedAt: users.deletedAt })
        .from(users)
        .where(eq(users.id, session.userId))
        .for("update");

      if (!userRow || userRow.deletedAt !== null || userRow.accountStatus === "deleted") {
        throw new AuthApiError({
          statusCode: HttpStatus.UNAUTHORIZED,
          code: "AUTHENTICATION_REQUIRED",
          message: "Valid authentication session is required.",
        });
      }

      const [freshCred] = await tx
        .select({
          passwordAlgo: credentials.passwordAlgo,
          passwordHash: credentials.passwordHash,
          passwordChangedAt: credentials.passwordChangedAt,
        })
        .from(credentials)
        .where(eq(credentials.userId, session.userId))
        .for("update");

      if (
        !freshCred ||
        freshCred.passwordAlgo !== "argon2id" ||
        freshCred.passwordHash !== credSnapshot.passwordHash ||
        freshCred.passwordChangedAt.getTime() !== credSnapshot.passwordChangedAt.getTime()
      ) {
        throw new AuthApiError({
          statusCode: HttpStatus.CONFLICT,
          code: "CREDENTIAL_CHANGED_CONCURRENTLY",
          message:
            "Account credentials changed concurrently. Please re-authenticate and try again.",
        });
      }

      await tx
        .update(credentials)
        .set({
          passwordHash: newPasswordHash,
          passwordChangedAt: now,
          failedLoginCount: 0,
          updatedAt: now,
        })
        .where(eq(credentials.userId, session.userId));

      // Revoke ALL other active sessions for this user.
      const revokedOthers = await tx
        .update(sessions)
        .set({
          revokedAt: now,
          revokedReason: "password_changed",
        })
        .where(
          and(
            eq(sessions.userId, session.userId),
            ne(sessions.id, session.sessionId),
            isNull(sessions.revokedAt),
          ),
        )
        .returning({ id: sessions.id });

      const otherSessionsRevoked = revokedOthers.length;

      // Rotate the current session atomically (preserving MFA tier/timestamps if already verified).
      const rotatedSession = await this.sessionService.createSessionInTx(tx, {
        userId: session.userId,
        sessionScope: session.sessionScope,
        sessionPrivilegeTier: session.sessionPrivilegeTier,
        mfaVerifiedAt: session.mfaVerifiedAt,
        lastStepUpAt: session.lastStepUpAt,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        userAgent: ctx.userAgent,
        requestId: ctx.requestId,
        rotateFromRawToken: ctx.rawSessionToken,
        now,
      });

      if (otherSessionsRevoked > 0) {
        await recordAuthSecurityEvent(tx, {
          category: "auth.session.revoked_all",
          outcome: "success",
          userId: session.userId,
          sessionId: rotatedSession.sessionId,
          requestId: ctx.requestId,
          ip: ctx.ip,
          countryApprox: ctx.countryApprox,
          meta: {
            revokedCount: otherSessionsRevoked,
            reason: "password_changed",
          },
        });
      }

      const [primaryEmail] = await tx
        .select({ email: userEmails.email })
        .from(userEmails)
        .where(and(eq(userEmails.userId, session.userId), eq(userEmails.isPrimary, true)))
        .limit(1);

      let notificationQueued = false;
      if (primaryEmail) {
        const idempotencyKey = `pw-change-notice:${rotatedSession.sessionId}`;
        const sealedPayload = sealAuthOutboxEmailPayload({
          eventType: "auth.email.security_notice",
          idempotencyKey,
          sessionSecret: this.config.sessionSecret,
          outboxKeyRing: this.config.auth.outboxEncryption,
          content: buildSecurityNoticeEmailContent({
            recipientEmail: primaryEmail.email,
            eventTitle: "Your password was changed",
            summary:
              "Your account password was changed from Account Security. All other active sessions have been signed out.",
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
        category: "auth.password.changed",
        outcome: "success",
        userId: session.userId,
        sessionId: rotatedSession.sessionId,
        requestId: ctx.requestId,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        meta: {
          otherSessionsRevoked,
          currentSessionRotated: true,
          notificationQueued,
        },
      });

      return { rotatedSession, otherSessionsRevoked };
    });

    const csrfToken = this.csrfService.generateTokenForSession(txOutcome.rotatedSession.sessionId);

    return {
      rawSessionToken: txOutcome.rotatedSession.rawToken,
      cookieMaxAgeSeconds: this.sessionService.cookieMaxAgeSeconds,
      response: {
        passwordChanged: true,
        otherSessionsRevoked: txOutcome.otherSessionsRevoked,
        csrfToken,
      },
    };
  }

  /**
   * Step 1 of two-step verified email change:
   * - Requires currentPassword verification.
   * - Creates a pending unverified `user_emails` row (`is_primary = false, verified_at = null`).
   * - Issues an `email_change_verification` token immutably bound to `(pendingEmail.id, newEmailNormalized)`.
   * - Enqueues confirmation email to NEW address AND security alert to CURRENT primary email atomically.
   */
  async requestEmailChange(
    body: EmailChangeRequest,
    session: ValidatedSessionContext,
    ctx: AuthenticatedSecurityContext,
    now: Date = new Date(),
  ): Promise<EmailChangeRequestResponse> {
    const emailCheck = validateAndNormalizeEmail(body.newEmail);
    if (!emailCheck.ok) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_EMAIL",
        message: emailCheck.message,
        details: { newEmail: emailCheck.message },
      });
    }

    const [credSnapshot] = await this.dbHandle.db
      .select({
        passwordAlgo: credentials.passwordAlgo,
        passwordHash: credentials.passwordHash,
        passwordChangedAt: credentials.passwordChangedAt,
      })
      .from(credentials)
      .where(eq(credentials.userId, session.userId))
      .limit(1);

    if (!credSnapshot || credSnapshot.passwordAlgo !== "argon2id") {
      throw new AuthApiError({
        statusCode: HttpStatus.UNAUTHORIZED,
        code: "INVALID_CURRENT_PASSWORD",
        message: "Current password is incorrect.",
      });
    }

    const verifyResult = await this.passwordService.verifyPassword(
      body.currentPassword,
      "argon2id",
      credSnapshot.passwordHash,
    );
    if (!verifyResult.valid) {
      await this.rateLimitService.consumeControl(
        "failed_password",
        { accountId: session.userId },
        { requestScope: ctx.requestScope },
      );
      throw new AuthApiError({
        statusCode: HttpStatus.UNAUTHORIZED,
        code: "INVALID_CURRENT_PASSWORD",
        message: "Current password is incorrect.",
      });
    }

    try {
      await withTransaction(this.dbHandle.db, async (tx) => {
        // Lock user + credential to serialize concurrent email/credential changes.
        await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.id, session.userId))
          .for("update");

        const [freshCred] = await tx
          .select({
            passwordHash: credentials.passwordHash,
            passwordChangedAt: credentials.passwordChangedAt,
          })
          .from(credentials)
          .where(eq(credentials.userId, session.userId))
          .for("update");

        if (
          !freshCred ||
          freshCred.passwordHash !== credSnapshot.passwordHash ||
          freshCred.passwordChangedAt.getTime() !== credSnapshot.passwordChangedAt.getTime()
        ) {
          throw new AuthApiError({
            statusCode: HttpStatus.CONFLICT,
            code: "CREDENTIAL_CHANGED_CONCURRENTLY",
            message: "Account credentials changed concurrently. Please re-authenticate.",
          });
        }

        // Refresh recent step-up timestamp on current session.
        await tx
          .update(sessions)
          .set({ lastReauthenticatedAt: now })
          .where(eq(sessions.id, session.sessionId));

        const [currentPrimary] = await tx
          .select({
            id: userEmails.id,
            email: userEmails.email,
            emailNormalized: userEmails.emailNormalized,
          })
          .from(userEmails)
          .where(and(eq(userEmails.userId, session.userId), eq(userEmails.isPrimary, true)))
          .for("update");

        if (!currentPrimary) {
          throw new AuthApiError({
            statusCode: HttpStatus.BAD_REQUEST,
            code: "PRIMARY_EMAIL_MISSING",
            message: "Account primary email could not be resolved.",
          });
        }

        if (currentPrimary.emailNormalized === emailCheck.emailNormalized) {
          throw new AuthApiError({
            statusCode: HttpStatus.BAD_REQUEST,
            code: "EMAIL_UNCHANGED",
            message: "The new email address must differ from your current primary email.",
            details: { newEmail: "Enter a different email address" },
          });
        }

        // Revoke any prior pending email_change_verification tokens for this user.
        await tx
          .update(accountTokens)
          .set({ revokedAt: now })
          .where(
            and(
              eq(accountTokens.userId, session.userId),
              eq(accountTokens.purpose, "email_change_verification"),
              isNull(accountTokens.consumedAt),
              isNull(accountTokens.revokedAt),
            ),
          );

        // Reuse an existing non-primary row for this SAME user + email if one already exists,
        // otherwise insert a new pending unverified row (unique constraint enforces global uniqueness).
        const [existingSameUser] = await tx
          .select({ id: userEmails.id })
          .from(userEmails)
          .where(
            and(
              eq(userEmails.userId, session.userId),
              eq(userEmails.emailNormalized, emailCheck.emailNormalized),
            ),
          )
          .limit(1);

        let pendingEmailId: string;
        if (existingSameUser) {
          pendingEmailId = existingSameUser.id;
          await tx
            .update(userEmails)
            .set({
              email: emailCheck.email,
              isPrimary: false,
              verifiedAt: null,
              updatedAt: now,
            })
            .where(eq(userEmails.id, pendingEmailId));
        } else {
          const [insertedEmail] = await tx
            .insert(userEmails)
            .values({
              userId: session.userId,
              email: emailCheck.email,
              emailNormalized: emailCheck.emailNormalized,
              isPrimary: false,
              verifiedAt: null,
              createdAt: now,
              updatedAt: now,
            })
            .returning({ id: userEmails.id });
          pendingEmailId = insertedEmail!.id;
        }

        const { rawToken, tokenHash } = this.tokenService.generateOpaqueToken();
        const ttlSeconds = this.config.auth.tokens.emailChangeTtlSeconds;
        const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);

        const [insertedToken] = await tx
          .insert(accountTokens)
          .values({
            userId: session.userId,
            purpose: "email_change_verification",
            tokenHash,
            targetEmailId: pendingEmailId,
            targetEmailNormalized: emailCheck.emailNormalized,
            createdAt: now,
            expiresAt,
          })
          .returning({ id: accountTokens.id });

        // 1. Outbox confirmation email to NEW address
        const confirmIdempotencyKey = `email-change-confirm:${insertedToken!.id}`;
        await enqueueOutboxEvent(tx, {
          eventType: "auth.email.email_change_requested",
          idempotencyKey: confirmIdempotencyKey,
          payload: sealAuthOutboxEmailPayload({
            eventType: "auth.email.email_change_requested",
            idempotencyKey: confirmIdempotencyKey,
            sessionSecret: this.config.sessionSecret,
            outboxKeyRing: this.config.auth.outboxEncryption,
            content: buildEmailChangeConfirmContent({
              recipientEmail: emailCheck.email,
              publicOrigin: this.config.public.publicOrigin,
              rawToken,
              expiresHours: Math.max(1, Math.round(ttlSeconds / 3600)),
            }),
          }),
        });

        // 2. Outbox security alert to CURRENT primary address
        const alertIdempotencyKey = `email-change-alert:${insertedToken!.id}`;
        await enqueueOutboxEvent(tx, {
          eventType: "auth.email.security_notice",
          idempotencyKey: alertIdempotencyKey,
          payload: sealAuthOutboxEmailPayload({
            eventType: "auth.email.security_notice",
            idempotencyKey: alertIdempotencyKey,
            sessionSecret: this.config.sessionSecret,
            outboxKeyRing: this.config.auth.outboxEncryption,
            content: buildSecurityNoticeEmailContent({
              recipientEmail: currentPrimary.email,
              eventTitle: "Email address change requested",
              summary: `A request was submitted to change your primary account email address to ${maskEmailAddress(emailCheck.email)}. Your current email remains active until the new address is confirmed.`,
            }),
          }),
        });

        await recordAuthSecurityEvent(tx, {
          category: "auth.email_change.requested",
          outcome: "success",
          userId: session.userId,
          sessionId: session.sessionId,
          requestId: ctx.requestId,
          ip: ctx.ip,
          countryApprox: ctx.countryApprox,
          meta: {
            pendingEmailId,
            oldEmailNotified: true,
          },
        });
      });
    } catch (err) {
      if (err instanceof AuthApiError) throw err;
      const pgErr = extractPgErrorCodeAndConstraint(err);
      if (pgErr.code === "23505" && pgErr.constraint === "user_emails_email_normalized_uidx") {
        throw new AuthApiError({
          statusCode: HttpStatus.CONFLICT,
          code: "EMAIL_CHANGE_CONFLICT",
          message: "Unable to use that email address for this account.",
        });
      }
      throw err;
    }

    return {
      pendingEmailMasked: maskEmailAddress(emailCheck.email),
      confirmationEmailQueued: true,
      currentEmailNotified: true,
    };
  }

  /**
   * Step 2 of two-step verified email change (`POST /v1/auth/email/change/confirm`):
   * - Single-use `email_change_verification` token with immutable target email binding.
   * - Atomically demotes prior primary row (`is_primary = false`, preserving FK audit integrity)
   *   and promotes the verified pending email row (`is_primary = true, verified_at = now`).
   * - Queues security notices to both old and new primary addresses.
   */
  async confirmEmailChange(
    body: EmailChangeConfirmRequest,
    ctx: EmailChangeConfirmContext,
    now: Date = new Date(),
  ): Promise<EmailChangeConfirmResponse> {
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
        return { ok: false as const, error: INVALID_EMAIL_CHANGE_TOKEN_ERROR() };
      }

      if (tokenRow.purpose !== "email_change_verification") {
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
        return { ok: false as const, error: INVALID_EMAIL_CHANGE_TOKEN_ERROR() };
      }

      if (
        tokenRow.consumedAt !== null ||
        tokenRow.revokedAt !== null ||
        tokenRow.expiresAt.getTime() <= now.getTime() ||
        !tokenRow.targetEmailId ||
        !tokenRow.targetEmailNormalized
      ) {
        return { ok: false as const, error: INVALID_EMAIL_CHANGE_TOKEN_ERROR() };
      }

      // Lock user and all user_emails rows for this user to serialize primary swap.
      const [userRow] = await tx
        .select({
          id: users.id,
          accountStatus: users.accountStatus,
          deletedAt: users.deletedAt,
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
        return { ok: false as const, error: INVALID_EMAIL_CHANGE_TOKEN_ERROR() };
      }

      const emailRows = await tx
        .select({
          id: userEmails.id,
          email: userEmails.email,
          emailNormalized: userEmails.emailNormalized,
          isPrimary: userEmails.isPrimary,
          verifiedAt: userEmails.verifiedAt,
        })
        .from(userEmails)
        .where(eq(userEmails.userId, userRow.id))
        .for("update");

      const targetRow = emailRows.find((r) => r.id === tokenRow.targetEmailId);
      const oldPrimary = emailRows.find((r) => r.isPrimary);

      if (
        !targetRow ||
        targetRow.isPrimary ||
        targetRow.emailNormalized !== tokenRow.targetEmailNormalized
      ) {
        return { ok: false as const, error: INVALID_EMAIL_CHANGE_TOKEN_ERROR() };
      }

      const consumed = await consumeAccountToken(tx, tokenHash, "email_change_verification", {
        expectedTargetEmailNormalized: targetRow.emailNormalized,
        now,
      });
      if (!consumed) {
        return { ok: false as const, error: INVALID_EMAIL_CHANGE_TOKEN_ERROR() };
      }

      // Demote old primary first so partial unique index `user_emails_one_primary_per_user_uidx` stays valid.
      if (oldPrimary) {
        await tx
          .update(userEmails)
          .set({ isPrimary: false, updatedAt: now })
          .where(eq(userEmails.id, oldPrimary.id));
      }

      await tx
        .update(userEmails)
        .set({
          isPrimary: true,
          verifiedAt: sql`GREATEST(now(), ${userEmails.createdAt})`,
          updatedAt: sql`GREATEST(now(), ${userEmails.createdAt})`,
        })
        .where(eq(userEmails.id, targetRow.id));

      await tx
        .update(users)
        .set({
          emailVerifiedAt: now,
          updatedAt: now,
        })
        .where(eq(users.id, userRow.id));

      const revokedSiblings = await tx
        .update(accountTokens)
        .set({ revokedAt: now })
        .where(
          and(
            eq(accountTokens.userId, userRow.id),
            eq(accountTokens.purpose, "email_change_verification"),
            ne(accountTokens.id, consumed.id),
            isNull(accountTokens.consumedAt),
            isNull(accountTokens.revokedAt),
          ),
        )
        .returning({ id: accountTokens.id });

      if (oldPrimary) {
        const oldNoticeKey = `email-changed-old:${consumed.id}`;
        await enqueueOutboxEvent(tx, {
          eventType: "auth.email.security_notice",
          idempotencyKey: oldNoticeKey,
          payload: sealAuthOutboxEmailPayload({
            eventType: "auth.email.security_notice",
            idempotencyKey: oldNoticeKey,
            sessionSecret: this.config.sessionSecret,
            outboxKeyRing: this.config.auth.outboxEncryption,
            content: buildSecurityNoticeEmailContent({
              recipientEmail: oldPrimary.email,
              eventTitle: "Your primary email address was changed",
              summary: `Your account primary email address has been updated to ${maskEmailAddress(targetRow.email)}.`,
            }),
          }),
        });
      }

      const newNoticeKey = `email-changed-new:${consumed.id}`;
      await enqueueOutboxEvent(tx, {
        eventType: "auth.email.security_notice",
        idempotencyKey: newNoticeKey,
        payload: sealAuthOutboxEmailPayload({
          eventType: "auth.email.security_notice",
          idempotencyKey: newNoticeKey,
          sessionSecret: this.config.sessionSecret,
          outboxKeyRing: this.config.auth.outboxEncryption,
          content: buildSecurityNoticeEmailContent({
            recipientEmail: targetRow.email,
            eventTitle: "New primary email confirmed",
            summary: "This address is now confirmed as your primary account email address.",
          }),
        }),
      });

      await recordAuthSecurityEvent(tx, {
        category: "auth.email_change.completed",
        outcome: "success",
        userId: userRow.id,
        requestId: ctx.requestId,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        meta: {
          newPrimaryEmailId: targetRow.id,
          revokedPendingTokens: revokedSiblings.length,
        },
      });

      return {
        ok: true as const,
        primaryEmailMasked: maskEmailAddress(targetRow.email),
      };
    });

    if (!outcome.ok) {
      throw outcome.error;
    }

    return {
      emailChanged: true,
      primaryEmailMasked: outcome.primaryEmailMasked,
    };
  }
}
