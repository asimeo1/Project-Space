import { HttpStatus } from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import { credentials, userEmails, users } from "@retro-social/db";
import { and, eq, withTransaction, type DbHandle } from "@retro-social/db/client";
import { AccountEligibilityService } from "./account-eligibility.service.js";
import { AuthApiError } from "./auth.errors.js";
import type { AuthSessionResponse, LoginRequest } from "./contracts/auth.contracts.js";
import { CsrfService } from "./csrf.service.js";
import { classifyLoginIdentifier } from "./identity-policy.js";
import type { IssuedMfaChallengeResult, MfaService } from "./mfa.service.js";
import { PasswordService } from "./password.service.js";
import type { AntiBotProvider } from "./providers/antibot.provider.js";
import { AuthRateLimitService, type RateLimitRequestScope } from "./rate-limit.service.js";
import { sanitizeSafeRedirectPath } from "./redirect.js";
import { recordAuthSecurityEvent } from "./security-events.js";
import { loadLiveAccountEligibilitySnapshot, SessionService } from "./session.service.js";

export interface LoginRequestContext {
  ip: string;
  countryApprox: string | null;
  userAgent: string | null;
  hostname: string;
  requestId: string;
  existingSessionRawToken: string | null;
  requestScope: RateLimitRequestScope;
}

export type LoginResult =
  | {
      kind: "session";
      response: AuthSessionResponse & { redirectTo: string };
      rawSessionToken: string;
      cookieMaxAgeSeconds: number;
    }
  | {
      kind: "mfa_challenge";
      response: {
        authenticated: false;
        mfaRequired: true;
        mfaState: IssuedMfaChallengeResult["mfaState"];
        challengeToken: string;
        expiresAt: string;
        methods: IssuedMfaChallengeResult["methods"];
        redirectTo: string;
      };
    };

const GENERIC_INVALID_CREDENTIALS_ERROR = () =>
  new AuthApiError({
    statusCode: HttpStatus.UNAUTHORIZED,
    code: "INVALID_CREDENTIALS",
    message: "Invalid username, email, or password.",
  });

export class LoginService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly config: ServerConfig,
    private readonly passwordService: PasswordService,
    private readonly rateLimitService: AuthRateLimitService,
    private readonly antiBotProvider: AntiBotProvider,
    private readonly eligibilityService: AccountEligibilityService,
    private readonly sessionService: SessionService,
    private readonly csrfService: CsrfService,
    private readonly mfaService?: MfaService,
  ) {}

  /**
   * Hardened login pipeline:
   * - Enforces identifier rate limits AND previously accumulated `failed_password` limits
   *   so repeated invalid passwords actively throttle subsequent attempts without permanent lockout.
   * - Performs dummy Argon2id verification on unknown accounts and `synthetic_disabled` credentials.
   * - Verifies passwords outside DB transactions under bounded Argon2id concurrency control.
   * - Safely rehashes legacy-parameter Argon2id hashes via compare-and-swap (`password_hash` +
   *   `password_changed_at` predicate) so concurrent password changes are never overwritten.
   * - Locks `users` row (`SELECT ... FOR UPDATE`) inside the session-creation transaction and
   *   re-verifies live credentials + account eligibility + MFA boundary to eliminate concurrent
   *   suspension / termination / credential-replacement / session-creation races.
   * - Rotates any pre-existing session cookie (session fixation prevention).
   */
  async login(
    body: LoginRequest,
    ctx: LoginRequestContext,
    now: Date = new Date(),
  ): Promise<LoginResult> {
    const classified = classifyLoginIdentifier(body.identifier);

    // Invalid identifier format -> constant-time dummy verification + generic 401
    if (!classified) {
      await this.passwordService.verifyDummy(body.password);
      await this.recordLoginFailed(ctx, null, "invalid", "invalid_credentials");
      throw GENERIC_INVALID_CREDENTIALS_ERROR();
    }

    // 1. Per-identifier login attempt rate limit (global_auth + IP already checked before body handling)
    const idLimit = await this.rateLimitService.consumeControl(
      "login",
      { normalizedIdentifier: classified.normalized },
      { requestScope: ctx.requestScope },
    );
    if (!idLimit.allowed) {
      await this.recordRateLimited(
        ctx,
        idLimit.control,
        idLimit.dimension,
        idLimit.retryAfterSeconds,
      );
      throw new AuthApiError({
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        code: "RATE_LIMITED",
        message: "Too many sign-in attempts. Please try again later.",
        retryAfterSeconds: idLimit.retryAfterSeconds,
      });
    }

    // 2. Enforce accumulated `failed_password` sliding-window limit BEFORE authenticating
    //    (prevents credential stuffing without imposing permanent account lockouts).
    const priorFailedIdCheck = await this.rateLimitService.peekFailedPassword({
      identifier: classified.normalized,
    });
    if (!priorFailedIdCheck.allowed) {
      await this.recordRateLimited(
        ctx,
        priorFailedIdCheck.control,
        priorFailedIdCheck.dimension,
        priorFailedIdCheck.retryAfterSeconds,
      );
      throw new AuthApiError({
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        code: "RATE_LIMITED",
        message: "Too many failed sign-in attempts. Please wait before trying again.",
        retryAfterSeconds: priorFailedIdCheck.retryAfterSeconds,
      });
    }

    // 3. Optional anti-bot challenge verification when supplied
    if (body.antiBotToken !== undefined) {
      const antiBotResult = await this.antiBotProvider.verifyChallenge({
        token: body.antiBotToken,
        remoteIp: ctx.ip,
        expectedAction: "login",
        expectedHostname: ctx.hostname,
      });
      if (!antiBotResult.ok) {
        await Promise.allSettled([
          recordAuthSecurityEvent(this.dbHandle.db, {
            category: "auth.antibot.rejected",
            outcome: "denied",
            requestId: ctx.requestId,
            ip: ctx.ip,
            countryApprox: ctx.countryApprox,
            meta: {
              provider: this.antiBotProvider.providerName,
              action: "login",
              reason: antiBotResult.reason ?? "invalid_token",
            },
          }),
          this.recordLoginFailed(ctx, null, classified.kind, "antibot_failed"),
        ]);
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "ANTIBOT_FAILED",
          message: "Anti-bot verification failed.",
        });
      }
    }

    // 4. Safe account + credential lookup by canonical username or email
    const candidate = await this.lookupAccountForLogin(classified.kind, classified.normalized);

    if (!candidate) {
      await this.passwordService.verifyDummy(body.password);
      await this.consumeFailedPassword(ctx, classified.normalized, undefined);
      await this.recordLoginFailed(ctx, null, classified.kind, "invalid_credentials");
      throw GENERIC_INVALID_CREDENTIALS_ERROR();
    }

    // 5. Enforce accumulated `failed_password` limit at the resolved account level too
    //    (prevents bypassing identifier throttling by alternating username and email for the same user).
    const priorFailedAccountCheck = await this.rateLimitService.peekFailedPassword({
      accountId: candidate.userId,
    });
    if (!priorFailedAccountCheck.allowed) {
      await this.recordRateLimited(
        ctx,
        priorFailedAccountCheck.control,
        priorFailedAccountCheck.dimension,
        priorFailedAccountCheck.retryAfterSeconds,
        candidate.userId,
      );
      throw new AuthApiError({
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        code: "RATE_LIMITED",
        message: "Too many failed sign-in attempts. Please wait before trying again.",
        retryAfterSeconds: priorFailedAccountCheck.retryAfterSeconds,
      });
    }

    // 6. Bounded Argon2id password verification (runs outside DB transaction)
    const passwordAlgo = candidate.passwordAlgo === "argon2id" ? "argon2id" : "synthetic_disabled";
    const verifyResult = await this.passwordService.verifyPassword(
      body.password,
      passwordAlgo,
      candidate.passwordHash,
    );

    if (!verifyResult.valid) {
      await this.consumeFailedPassword(ctx, classified.normalized, candidate.userId);
      const failureReason =
        candidate.passwordAlgo === "synthetic_disabled"
          ? "synthetic_disabled"
          : "invalid_credentials";
      await this.recordLoginFailed(ctx, candidate.userId, classified.kind, failureReason);
      throw GENERIC_INVALID_CREDENTIALS_ERROR();
    }

    // 7. Compute upgraded Argon2id hash outside DB transaction if stored params lag current policy
    let upgradedPasswordHash: string | null = null;
    if (verifyResult.needsRehash && candidate.passwordAlgo === "argon2id") {
      try {
        upgradedPasswordHash = await this.passwordService.hashPassword(body.password);
      } catch {
        // Non-fatal: do not fail a valid sign-in if the rehash semaphore is transiently saturated.
        upgradedPasswordHash = null;
      }
    }

    // 7b. Session creation rate limit OUTSIDE DB transaction so Redis I/O never holds PG row locks
    //     (reuses requestScope -> global_auth charged at most once).
    const sessionCreateLimit = await this.rateLimitService.consumeControl(
      "session_create",
      { ip: ctx.ip },
      { requestScope: ctx.requestScope },
    );
    if (!sessionCreateLimit.allowed) {
      await this.recordRateLimited(
        ctx,
        sessionCreateLimit.control,
        sessionCreateLimit.dimension,
        sessionCreateLimit.retryAfterSeconds,
        candidate.userId,
      );
      throw new AuthApiError({
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        code: "RATE_LIMITED",
        message: "Too many active session creations. Please try again shortly.",
        retryAfterSeconds: sessionCreateLimit.retryAfterSeconds,
      });
    }

    // 8. Transactional eligibility re-check + race protection + CAS rehash + session creation
    //    Acquires row-level FOR UPDATE lock on `app.users` so concurrent account suspension,
    //    termination, deletion, or credential changes cannot race session issuance.
    const txOutcome = await withTransaction(this.dbHandle.db, async (tx) => {
      // Lock the user row first for strict serialization against concurrent status/credential updates.
      const lockedUsers = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, candidate.userId))
        .for("update");

      if (lockedUsers.length === 0) {
        return {
          ok: false as const,
          error: GENERIC_INVALID_CREDENTIALS_ERROR(),
          eventReason: "invalid_credentials" as const,
        };
      }

      // Re-read credentials under the lock to detect concurrent password changes / disabling.
      const [freshCred] = await tx
        .select({
          passwordAlgo: credentials.passwordAlgo,
          passwordHash: credentials.passwordHash,
          passwordChangedAt: credentials.passwordChangedAt,
        })
        .from(credentials)
        .where(eq(credentials.userId, candidate.userId))
        .for("update");

      if (
        !freshCred ||
        freshCred.passwordAlgo !== "argon2id" ||
        freshCred.passwordHash !== candidate.passwordHash ||
        freshCred.passwordChangedAt.getTime() !== candidate.passwordChangedAt.getTime()
      ) {
        await recordAuthSecurityEvent(tx, {
          category: "auth.login.failed",
          outcome: "denied",
          userId: candidate.userId,
          requestId: ctx.requestId,
          ip: ctx.ip,
          countryApprox: ctx.countryApprox,
          meta: {
            identifierKind: classified.kind,
            reason: "invalid_credentials",
          },
        });
        return {
          ok: false as const,
          error: GENERIC_INVALID_CREDENTIALS_ERROR(),
          eventReason: "invalid_credentials" as const,
        };
      }

      // Evaluate LIVE account eligibility (status, email verification, age, roles/staff, MFA)
      const liveSnapshot = await loadLiveAccountEligibilitySnapshot(tx, candidate.userId);
      if (!liveSnapshot) {
        return {
          ok: false as const,
          error: GENERIC_INVALID_CREDENTIALS_ERROR(),
          eventReason: "invalid_credentials" as const,
        };
      }

      const eligibility = await this.eligibilityService.evaluate(liveSnapshot, now, "standard");
      if (!eligibility.allowStandardSession) {
        // Phase 1D: Replace fail-closed MFA placeholder with purpose-bound MFA challenge issuance
        // ONLY after confirming all non-MFA eligibility gates (email verified, age, not suspended/terminated).
        if (eligibility.state === "mfa_required" && this.mfaService) {
          const nonMfaEligibility = await this.eligibilityService.evaluate(
            liveSnapshot,
            now,
            "standard",
            { mfaSatisfied: true },
          );
          if (!nonMfaEligibility.allowStandardSession) {
            const nonMfaReason =
              nonMfaEligibility.denial?.loginFailureEventReason ?? "invalid_credentials";
            await recordAuthSecurityEvent(tx, {
              category: "auth.login.failed",
              outcome: "denied",
              userId: candidate.userId,
              requestId: ctx.requestId,
              ip: ctx.ip,
              countryApprox: ctx.countryApprox,
              meta: {
                identifierKind: classified.kind,
                reason: nonMfaReason,
              },
            });
            return {
              ok: false as const,
              error: this.eligibilityService.toDenialError(nonMfaEligibility),
              eventReason: nonMfaReason,
            };
          }

          const hasVerifiedFactor = Boolean(liveSnapshot.hasVerifiedMfaFactor);
          const challenge = await this.mfaService.issueChallengeInTx(tx, {
            userId: candidate.userId,
            purpose: hasVerifiedFactor ? "mfa_login_verify" : "mfa_enrollment_required",
            isStaff: liveSnapshot.isStaffAccount,
            redirectTo: sanitizeSafeRedirectPath(body.redirectTo, "/account/security"),
            ip: ctx.ip,
            countryApprox: ctx.countryApprox,
            userAgent: ctx.userAgent,
            requestId: ctx.requestId,
            now,
          });

          return {
            ok: true as const,
            kind: "mfa_challenge" as const,
            challenge,
          };
        }

        const failureReason = eligibility.denial?.loginFailureEventReason ?? "invalid_credentials";
        await recordAuthSecurityEvent(tx, {
          category: "auth.login.failed",
          outcome: "denied",
          userId: candidate.userId,
          requestId: ctx.requestId,
          ip: ctx.ip,
          countryApprox: ctx.countryApprox,
          meta: {
            identifierKind: classified.kind,
            reason: failureReason,
          },
        });
        return {
          ok: false as const,
          error: this.eligibilityService.toDenialError(eligibility),
          eventReason: failureReason,
        };
      }

      // Safe compare-and-swap password rehash (never overwrites a concurrently changed password)
      let credentialRehashed = false;
      if (upgradedPasswordHash) {
        const rehashRows = await tx
          .update(credentials)
          .set({
            passwordHash: upgradedPasswordHash,
            updatedAt: now,
          })
          .where(
            and(
              eq(credentials.userId, candidate.userId),
              eq(credentials.passwordAlgo, "argon2id"),
              eq(credentials.passwordHash, candidate.passwordHash),
              eq(credentials.passwordChangedAt, candidate.passwordChangedAt),
            ),
          )
          .returning({ userId: credentials.userId });
        credentialRehashed = rehashRows.length === 1;
      }

      // Create new opaque session (and atomically revoke any incoming session cookie for fixation defense)
      const createdSession = await this.sessionService.createSessionInTx(tx, {
        userId: candidate.userId,
        sessionScope: "standard",
        sessionPrivilegeTier: "user",
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        userAgent: ctx.userAgent,
        requestId: ctx.requestId,
        rotateFromRawToken: ctx.existingSessionRawToken,
        now,
      });

      await recordAuthSecurityEvent(tx, {
        category: "auth.login.succeeded",
        outcome: "success",
        userId: candidate.userId,
        sessionId: createdSession.sessionId,
        requestId: ctx.requestId,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        meta: {
          identifierKind: classified.kind,
          sessionScope: createdSession.sessionScope,
          credentialRehashed,
        },
      });

      return {
        ok: true as const,
        kind: "session" as const,
        createdSession,
        accountSummary: eligibility.accountSummary,
      };
    });

    if (!txOutcome.ok) {
      throw txOutcome.error;
    }

    if (txOutcome.kind === "mfa_challenge") {
      return {
        kind: "mfa_challenge",
        response: {
          authenticated: false,
          mfaRequired: true,
          mfaState: txOutcome.challenge.mfaState,
          challengeToken: txOutcome.challenge.challengeToken,
          expiresAt: txOutcome.challenge.expiresAt,
          methods: txOutcome.challenge.methods,
          redirectTo: txOutcome.challenge.redirectTo,
        },
      };
    }

    const csrfToken = this.csrfService.generateTokenForSession(txOutcome.createdSession.sessionId);
    const redirectTo = sanitizeSafeRedirectPath(body.redirectTo);

    return {
      kind: "session",
      rawSessionToken: txOutcome.createdSession.rawToken,
      cookieMaxAgeSeconds: this.sessionService.cookieMaxAgeSeconds,
      response: {
        authenticated: true,
        publicRegistrationEnabled:
          this.config.publicRegistrationEnabled && this.config.public.appEnv === "local",
        inviteOnlyRegistrationEnabled: this.config.inviteOnlyRegistrationEnabled,
        csrfToken,
        sessionScope: txOutcome.createdSession.sessionScope,
        account: txOutcome.accountSummary,
        redirectTo,
      },
    };
  }

  private async lookupAccountForLogin(
    kind: "username" | "email",
    normalized: string,
  ): Promise<{
    userId: string;
    passwordAlgo: string;
    passwordHash: string;
    passwordChangedAt: Date;
  } | null> {
    if (kind === "username") {
      const [row] = await this.dbHandle.db
        .select({
          userId: users.id,
          passwordAlgo: credentials.passwordAlgo,
          passwordHash: credentials.passwordHash,
          passwordChangedAt: credentials.passwordChangedAt,
        })
        .from(users)
        .innerJoin(credentials, eq(credentials.userId, users.id))
        .where(eq(users.usernameNormalized, normalized))
        .limit(1);
      return row ?? null;
    }

    const [row] = await this.dbHandle.db
      .select({
        userId: users.id,
        passwordAlgo: credentials.passwordAlgo,
        passwordHash: credentials.passwordHash,
        passwordChangedAt: credentials.passwordChangedAt,
      })
      .from(userEmails)
      .innerJoin(users, eq(users.id, userEmails.userId))
      .innerJoin(credentials, eq(credentials.userId, users.id))
      .where(and(eq(userEmails.emailNormalized, normalized), eq(userEmails.isPrimary, true)))
      .limit(1);
    return row ?? null;
  }

  private async consumeFailedPassword(
    ctx: LoginRequestContext,
    normalizedIdentifier: string,
    accountId: string | undefined,
  ): Promise<void> {
    const decision = await this.rateLimitService.consumeControl(
      "failed_password",
      { normalizedIdentifier, accountId },
      { requestScope: ctx.requestScope },
    );
    if (!decision.allowed) {
      await recordAuthSecurityEvent(this.dbHandle.db, {
        category: "auth.activity.suspicious",
        outcome: "denied",
        userId: accountId ?? null,
        requestId: ctx.requestId,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        meta: {
          signal: "excessive_failed_logins",
          severity: "medium",
        },
      }).catch(() => {});
    }
  }

  private async recordLoginFailed(
    ctx: LoginRequestContext,
    userId: string | null,
    identifierKind: "username" | "email" | "invalid",
    reason:
      | "invalid_credentials"
      | "email_unverified"
      | "account_suspended"
      | "account_terminated"
      | "account_deleted"
      | "age_ineligible"
      | "synthetic_disabled"
      | "rate_limited"
      | "antibot_required"
      | "antibot_failed"
      | "mfa_required",
  ): Promise<void> {
    await recordAuthSecurityEvent(this.dbHandle.db, {
      category: "auth.login.failed",
      outcome: "denied",
      userId,
      requestId: ctx.requestId,
      ip: ctx.ip,
      countryApprox: ctx.countryApprox,
      meta: {
        identifierKind,
        reason,
      },
    }).catch(() => {});
  }

  private async recordRateLimited(
    ctx: LoginRequestContext,
    control: string,
    dimension: "ip" | "identifier" | "account" | "session" | "global",
    retryAfterSeconds: number,
    userId: string | null = null,
  ): Promise<void> {
    await recordAuthSecurityEvent(this.dbHandle.db, {
      category: "auth.rate_limit.triggered",
      outcome: "denied",
      userId,
      requestId: ctx.requestId,
      ip: ctx.ip,
      countryApprox: ctx.countryApprox,
      meta: {
        control,
        dimension,
        retryAfterSeconds,
      },
    }).catch(() => {});
  }
}
