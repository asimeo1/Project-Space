import { createHash } from "node:crypto";
import { HttpStatus } from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import {
  accountTokens,
  credentials,
  DEFAULT_FAIL_CLOSED_AGE_RESTRICTIONS,
  evaluateAgeState,
  launchInviteRedemptions,
  launchInvites,
  legalConsentRecords,
  legalPolicies,
  privacySettings,
  reservedUsernames,
  userAgeState,
  userEmails,
  users,
} from "@retro-social/db";
import {
  and,
  buildVerificationEmailContent,
  enqueueOutboxEvent,
  eq,
  gt,
  isNull,
  lte,
  or,
  sealAuthOutboxEmailPayload,
  sql,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import type { MaintenanceGate } from "../admin/phase12/maintenance-gate.js";
import { AuthApiError, extractPgErrorCodeAndConstraint } from "./auth.errors.js";
import type { AuthenticatedAccountSummary, RegisterRequest } from "./contracts/auth.contracts.js";
import {
  validateAndNormalizeEmail,
  validateDisplayName,
  validateUsernameCandidate,
} from "./identity-policy.js";
import { PasswordPolicyError, PasswordService } from "./password.service.js";
import type { AntiBotProvider } from "./providers/antibot.provider.js";
import type {
  AgeAssuranceProvider,
  BreachedPasswordChecker,
} from "./providers/security-boundaries.js";
import { AuthRateLimitService, type RateLimitRequestScope } from "./rate-limit.service.js";
import { recordAuthSecurityEvent } from "./security-events.js";
import { TokenService } from "./token.service.js";

export interface RegisterRequestContext {
  ip: string;
  countryApprox: string | null;
  hostname: string;
  requestId: string;
  requestScope: RateLimitRequestScope;
}

export interface RegisterAccountResponse {
  registered: true;
  accountStatus: "pending_verification";
  emailVerificationRequired: true;
  /**
   * True when the transactional email-verification outbox job was atomically enqueued for worker
   * dispatch; `verificationEmailSent` remains `false` because delivery is asynchronous via outbox.
   */
  verificationEmailQueued: true;
  verificationEmailSent: false;
  message: string;
  account: AuthenticatedAccountSummary;
}

const REQUIRED_POLICY_TYPES = [
  "terms_of_service",
  "privacy_policy",
  "community_standards",
] as const;

export class RegistrationService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly config: ServerConfig,
    private readonly passwordService: PasswordService,
    private readonly tokenService: TokenService,
    private readonly rateLimitService: AuthRateLimitService,
    private readonly antiBotProvider: AntiBotProvider,
    private readonly breachedPasswordChecker: BreachedPasswordChecker,
    private readonly ageAssuranceProvider: AgeAssuranceProvider,
    /**
     * Phase 12: restrictive-only maintenance gate. It can block registration (maintenance mode,
     * read-only mode, or the registration lock) but can never enable it; the owner-gated
     * `PUBLIC_REGISTRATION_ENABLED` config switch remains authoritative.
     */
    private readonly maintenanceGate?: Pick<MaintenanceGate, "assertAllowed">,
  ) {}

  /**
   * Public registration remains disabled outside explicitly isolated local/test configuration.
   * Staging/production reject PUBLIC_REGISTRATION_ENABLED=true at config load.
   */
  isRegistrationEnabled(): boolean {
    return this.config.publicRegistrationEnabled && this.config.public.appEnv === "local";
  }

  /** Phase 13 controlled-launch path — independent of PUBLIC_REGISTRATION_ENABLED. */
  isInviteOnlyRegistrationEnabled(): boolean {
    return this.config.inviteOnlyRegistrationEnabled;
  }

  /**
   * Full registration pipeline (public local-only OR invite-only controlled launch).
   * Invite tokens never bypass age, anti-bot, email verification, or ToS gates.
   */
  async register(
    body: RegisterRequest,
    ctx: RegisterRequestContext,
    now: Date = new Date(),
  ): Promise<RegisterAccountResponse> {
    const publicOpen = this.isRegistrationEnabled();
    const inviteOnlyOpen = this.isInviteOnlyRegistrationEnabled();
    const requiresInvite = !publicOpen && inviteOnlyOpen;

    if (!publicOpen && !inviteOnlyOpen) {
      await recordAuthSecurityEvent(this.dbHandle.db, {
        category: "auth.registration.rejected",
        outcome: "denied",
        requestId: ctx.requestId,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        meta: { reason: "registration_disabled" },
      }).catch(() => {});

      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "REGISTRATION_DISABLED",
        message: "Account registration is currently disabled.",
      });
    }

    if (requiresInvite && !body.inviteToken) {
      await this.recordRejection(ctx, "invite_required");
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "INVITE_REQUIRED",
        message: "A valid launch invitation is required to register.",
      });
    }

    if (this.maintenanceGate) {
      try {
        await this.maintenanceGate.assertAllowed("registration");
      } catch (err) {
        await recordAuthSecurityEvent(this.dbHandle.db, {
          category: "auth.registration.rejected",
          outcome: "denied",
          requestId: ctx.requestId,
          ip: ctx.ip,
          countryApprox: ctx.countryApprox,
          meta: { reason: "maintenance_lock" },
        }).catch(() => {});
        throw err;
      }
    }

    // Validate username policy (ASCII 3-32 + reserved exact + impersonation segments)
    const usernameCheck = validateUsernameCandidate(body.username);
    if (!usernameCheck.ok) {
      const eventReason =
        usernameCheck.code === "USERNAME_RESERVED"
          ? "username_reserved"
          : usernameCheck.code === "USERNAME_IMPERSONATION"
            ? "username_impersonation"
            : "validation_failed";
      await this.recordRejection(ctx, eventReason);
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code:
          usernameCheck.code === "USERNAME_RESERVED" ||
          usernameCheck.code === "USERNAME_IMPERSONATION"
            ? "USERNAME_RESERVED"
            : "INVALID_USERNAME",
        message: usernameCheck.message,
        details: { username: usernameCheck.message },
      });
    }

    // Validate display name (Unicode supported, defaults to username when omitted)
    const rawDisplayName = body.displayName ?? usernameCheck.username;
    const displayCheck = validateDisplayName(rawDisplayName);
    if (!displayCheck.ok) {
      await this.recordRejection(ctx, "validation_failed");
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_DISPLAY_NAME",
        message: displayCheck.message,
        details: { displayName: displayCheck.message },
      });
    }

    // Canonicalise email
    const emailCheck = validateAndNormalizeEmail(body.email);
    if (!emailCheck.ok) {
      await this.recordRejection(ctx, "validation_failed");
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_EMAIL",
        message: emailCheck.message,
        details: { email: emailCheck.message },
      });
    }

    // Operation-specific per-identifier rate limit (global_auth already charged once by requestScope)
    const identifierLimit = await this.rateLimitService.consumeControl(
      "register",
      { normalizedIdentifier: emailCheck.emailNormalized },
      { requestScope: ctx.requestScope },
    );
    if (!identifierLimit.allowed) {
      await recordAuthSecurityEvent(this.dbHandle.db, {
        category: "auth.rate_limit.triggered",
        outcome: "denied",
        requestId: ctx.requestId,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        meta: {
          control: identifierLimit.control,
          dimension: identifierLimit.dimension,
          retryAfterSeconds: identifierLimit.retryAfterSeconds,
        },
      }).catch(() => {});

      throw new AuthApiError({
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        code: "RATE_LIMITED",
        message: "Too many registration attempts. Please try again later.",
        retryAfterSeconds: identifierLimit.retryAfterSeconds,
      });
    }

    // Anti-bot challenge verification
    const antiBotResult = await this.antiBotProvider.verifyChallenge({
      token: body.antiBotToken,
      remoteIp: ctx.ip,
      expectedAction: "register",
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
            action: "register",
            reason: antiBotResult.reason ?? "invalid_token",
          },
        }),
        this.recordRejection(ctx, "antibot_failed"),
      ]);
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "ANTIBOT_FAILED",
        message: "Anti-bot verification failed. Please complete the verification check again.",
      });
    }

    // Password policy enforcement
    try {
      this.passwordService.validatePasswordPolicy(body.password);
    } catch (err) {
      await this.recordRejection(ctx, "validation_failed");
      const msg =
        err instanceof PasswordPolicyError
          ? err.message
          : "Password does not meet security requirements.";
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_PASSWORD",
        message: msg,
        details: { password: msg },
      });
    }

    // Breached-password screening
    const breachResult = await this.breachedPasswordChecker.checkPassword(body.password);
    if (breachResult.breached) {
      await this.recordRejection(ctx, "breached_password");
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "PASSWORD_BREACHED",
        message:
          "This password appears in known data breaches. Please choose a different password.",
        details: { password: "Choose a password that has not appeared in a known breach" },
      });
    }

    // Server-side minimum age calculation (minimum age 16)
    let ageEval: ReturnType<typeof evaluateAgeState>;
    try {
      ageEval = evaluateAgeState({ dateOfBirth: body.dateOfBirth, asOfDate: now });
    } catch {
      await this.recordRejection(ctx, "invalid_dob");
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_DATE_OF_BIRTH",
        message: "Date of birth must be a valid calendar date.",
        details: { dateOfBirth: "Enter a valid date of birth (YYYY-MM-DD)" },
      });
    }

    if (ageEval.ageEligibility !== "eligible_16_plus") {
      await this.recordRejection(ctx, "underage");
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "AGE_INELIGIBLE",
        message: "You must meet the minimum age requirement to create an account.",
      });
    }

    // Initial age assurance assessment — NEVER grants verified adult capabilities from DOB alone
    const assuranceAssessment = await this.ageAssuranceProvider.assessInitialRegistration({
      dateOfBirth: body.dateOfBirth,
    });
    const initialAssuranceStatus =
      assuranceAssessment.status === "pending_vendor" ? "pending_vendor" : "self_declared";

    // Argon2id credential hashing OUTSIDE DB transaction so pool connections are never held during CPU work
    const passwordHash = await this.passwordService.hashPassword(body.password);

    const requestedVersions: Record<(typeof REQUIRED_POLICY_TYPES)[number], string> = {
      terms_of_service: body.acceptedTermsVersion,
      privacy_policy: body.acceptedPrivacyVersion,
      community_standards: body.acceptedCommunityRulesVersion,
    };

    const inviteTokenHash =
      requiresInvite && body.inviteToken
        ? createHash("sha256").update(body.inviteToken, "utf8").digest("hex")
        : null;

    try {
      const created = await withTransaction(this.dbHandle.db, async (tx) => {
        let redeemedInviteId: string | null = null;
        if (inviteTokenHash) {
          const [inviteRow] = await tx
            .select({
              id: launchInvites.id,
              emailNormalized: launchInvites.emailNormalized,
              maxUses: launchInvites.maxUses,
              useCount: launchInvites.useCount,
              expiresAt: launchInvites.expiresAt,
              revokedAt: launchInvites.revokedAt,
            })
            .from(launchInvites)
            .where(eq(launchInvites.tokenHash, inviteTokenHash))
            .limit(1)
            .for("update");

          if (
            !inviteRow ||
            inviteRow.revokedAt ||
            inviteRow.expiresAt.getTime() <= now.getTime() ||
            inviteRow.useCount >= inviteRow.maxUses
          ) {
            throw new AuthApiError({
              statusCode: HttpStatus.FORBIDDEN,
              code: "INVITE_INVALID",
              message: "This invitation is invalid, expired, or already used.",
            });
          }
          if (
            inviteRow.emailNormalized &&
            inviteRow.emailNormalized !== emailCheck.emailNormalized
          ) {
            throw new AuthApiError({
              statusCode: HttpStatus.FORBIDDEN,
              code: "INVITE_EMAIL_MISMATCH",
              message: "This invitation is bound to a different email address.",
            });
          }

          const [consumed] = await tx
            .update(launchInvites)
            .set({ useCount: sql`${launchInvites.useCount} + 1` })
            .where(
              and(
                eq(launchInvites.id, inviteRow.id),
                isNull(launchInvites.revokedAt),
                sql`${launchInvites.useCount} < ${launchInvites.maxUses}`,
                sql`${launchInvites.expiresAt} > ${now}`,
              ),
            )
            .returning({ id: launchInvites.id });

          if (!consumed) {
            throw new AuthApiError({
              statusCode: HttpStatus.FORBIDDEN,
              code: "INVITE_INVALID",
              message: "This invitation is invalid, expired, or already used.",
            });
          }
          redeemedInviteId = consumed.id;
        }

        // 1. Check DB-backed reserved usernames table
        const [reservedRow] = await tx
          .select({ usernameNormalized: reservedUsernames.usernameNormalized })
          .from(reservedUsernames)
          .where(eq(reservedUsernames.usernameNormalized, usernameCheck.usernameNormalized))
          .limit(1);

        if (reservedRow) {
          throw new AuthApiError({
            statusCode: HttpStatus.BAD_REQUEST,
            code: "USERNAME_RESERVED",
            message: "This username is reserved and cannot be registered.",
            details: { username: "Username is reserved" },
          });
        }

        // 2. Validate applicable active legal policies inside the transaction
        const matchedPolicies: Array<{ id: string; policyType: string; policyVersion: string }> =
          [];
        for (const policyType of REQUIRED_POLICY_TYPES) {
          const policyVersion = requestedVersions[policyType];
          const [policyRow] = await tx
            .select({
              id: legalPolicies.id,
              policyType: legalPolicies.policyType,
              policyVersion: legalPolicies.policyVersion,
            })
            .from(legalPolicies)
            .where(
              and(
                eq(legalPolicies.policyType, policyType),
                eq(legalPolicies.policyVersion, policyVersion),
                lte(legalPolicies.effectiveAt, now),
                or(isNull(legalPolicies.supersededAt), gt(legalPolicies.supersededAt, now)),
              ),
            )
            .limit(1);

          if (!policyRow) {
            throw new AuthApiError({
              statusCode: HttpStatus.BAD_REQUEST,
              code: "POLICY_VERSION_INVALID",
              message: `Accepted ${policyType} version is invalid or no longer active.`,
              details: { [policyType]: "Must accept the currently active policy version" },
            });
          }
          matchedPolicies.push(policyRow);
        }

        // 3. Insert user in restrictive `pending_verification` state (never active until email verified)
        const [userRow] = await tx
          .insert(users)
          .values({
            username: usernameCheck.username,
            usernameNormalized: usernameCheck.usernameNormalized,
            displayName: displayCheck.displayName,
            accountStatus: "pending_verification",
            emailVerifiedAt: null,
            createdAt: now,
            updatedAt: now,
          })
          .returning({
            id: users.id,
            publicAccountId: users.publicAccountId,
            username: users.username,
            displayName: users.displayName,
          });

        if (!userRow) {
          throw new Error("Failed to insert user row");
        }

        if (redeemedInviteId) {
          await tx.insert(launchInviteRedemptions).values({
            inviteId: redeemedInviteId,
            userId: userRow.id,
            redeemedAt: now,
            requestId: ctx.requestId,
          });
        }

        // 4. Insert primary email (unverified)
        const [emailRow] = await tx
          .insert(userEmails)
          .values({
            userId: userRow.id,
            email: emailCheck.email,
            emailNormalized: emailCheck.emailNormalized,
            isPrimary: true,
            verifiedAt: null,
            createdAt: now,
            updatedAt: now,
          })
          .returning({ id: userEmails.id });

        if (!emailRow) {
          throw new Error("Failed to insert primary user_emails row");
        }

        // 5. Insert Argon2id credential
        await tx.insert(credentials).values({
          userId: userRow.id,
          passwordHash,
          passwordAlgo: "argon2id",
          passwordChangedAt: now,
          failedLoginCount: 0,
          createdAt: now,
          updatedAt: now,
        });

        // 6. Insert fail-closed age state (NEVER grants adult capabilities from declared DOB)
        const initialAgeRestrictions = { ...DEFAULT_FAIL_CLOSED_AGE_RESTRICTIONS };
        await tx.insert(userAgeState).values({
          userId: userRow.id,
          dateOfBirth: body.dateOfBirth,
          ageEligibility: "eligible_16_plus",
          ageBand: ageEval.ageBand,
          ageAssuranceStatus: initialAssuranceStatus,
          ageAssuranceConfidence: null,
          verifiedAssuranceRecordId: null,
          ageRestrictions: initialAgeRestrictions,
          manualAgeLock: false,
          reconciledAt: now,
          createdAt: now,
          updatedAt: now,
        });

        // 7. Insert protective fail-closed privacy defaults
        await tx.insert(privacySettings).values({
          userId: userRow.id,
          searchEngineIndexingAllowed: false,
          showcaseEligible: false,
          socialHandlesPublic: false,
          allowUnsolicitedMessages: false,
          flags: {},
          createdAt: now,
          updatedAt: now,
        });

        // 8. Record applicable legal consent rows atomically
        await tx.insert(legalConsentRecords).values(
          matchedPolicies.map((p) => ({
            userId: userRow.id,
            policyId: p.id,
            policyType: p.policyType,
            policyVersion: p.policyVersion,
            acceptedAt: now,
            ip: ctx.ip,
          })),
        );

        // 9. Create single-use email_verification token (immutably bound to primary email)
        //    and enqueue sealed outbox email atomically in the SAME transaction.
        const { rawToken, tokenHash } = this.tokenService.generateOpaqueToken();
        const verifyTtlSeconds = this.config.auth.tokens.emailVerifyTtlSeconds;
        const verifyExpiresAt = new Date(now.getTime() + verifyTtlSeconds * 1000);
        const [verifyTokenRow] = await tx
          .insert(accountTokens)
          .values({
            userId: userRow.id,
            purpose: "email_verification",
            tokenHash,
            targetEmailId: emailRow.id,
            targetEmailNormalized: emailCheck.emailNormalized,
            createdAt: now,
            expiresAt: verifyExpiresAt,
          })
          .returning({ id: accountTokens.id });

        const verifyIdempotencyKey = `email-verify:${verifyTokenRow!.id}`;
        await enqueueOutboxEvent(tx, {
          eventType: "auth.email.verification_requested",
          idempotencyKey: verifyIdempotencyKey,
          payload: sealAuthOutboxEmailPayload({
            eventType: "auth.email.verification_requested",
            idempotencyKey: verifyIdempotencyKey,
            sessionSecret: this.config.sessionSecret,
            outboxKeyRing: this.config.auth.outboxEncryption,
            content: buildVerificationEmailContent({
              recipientEmail: emailCheck.email,
              publicOrigin: this.config.public.publicOrigin,
              rawToken,
              expiresHours: Math.max(1, Math.round(verifyTtlSeconds / 3600)),
            }),
          }),
        });

        // 10. Record transactional security events
        await recordAuthSecurityEvent(tx, {
          category: "auth.email_verification.requested",
          outcome: "success",
          userId: userRow.id,
          requestId: ctx.requestId,
          ip: ctx.ip,
          countryApprox: ctx.countryApprox,
          meta: {
            trigger: "registration",
            outboxQueued: true,
          },
        });

        await recordAuthSecurityEvent(tx, {
          category: "auth.registration.completed",
          outcome: "success",
          userId: userRow.id,
          requestId: ctx.requestId,
          ip: ctx.ip,
          countryApprox: ctx.countryApprox,
          meta: {
            ageBand: ageEval.ageBand as "minor_16_17" | "adult",
            ageAssuranceStatus: initialAssuranceStatus,
            verificationEmailQueued: true,
          },
        });

        return {
          publicAccountId: userRow.publicAccountId,
          username: userRow.username,
          displayName: userRow.displayName,
          effectiveAgeRestrictions: initialAgeRestrictions,
        };
      });

      return {
        registered: true,
        accountStatus: "pending_verification",
        emailVerificationRequired: true,
        verificationEmailQueued: true,
        verificationEmailSent: false,
        message:
          "Account created in pending_verification state. A verification email has been queued; verify your email address before signing in.",
        account: {
          publicAccountId: created.publicAccountId,
          username: created.username,
          displayName: created.displayName,
          accountStatus: "pending_verification",
          emailVerified: false,
          ageEligibility: "eligible_16_plus",
          ageAssuranceStatus: initialAssuranceStatus,
          effectiveAgeRestrictions: created.effectiveAgeRestrictions,
        },
      };
    } catch (err) {
      if (err instanceof AuthApiError) {
        if (err.code === "USERNAME_RESERVED") {
          await this.recordRejection(ctx, "username_reserved");
        } else if (err.code === "POLICY_VERSION_INVALID") {
          await this.recordRejection(ctx, "policy_mismatch");
        }
        throw err;
      }

      // Handle concurrent duplicate registration attempts authoritatively via PostgreSQL unique constraints
      const pgErr = extractPgErrorCodeAndConstraint(err);
      if (pgErr.code === "23505") {
        if (pgErr.constraint === "users_username_normalized_uidx") {
          await this.recordRejection(ctx, "username_taken");
          throw new AuthApiError({
            statusCode: HttpStatus.CONFLICT,
            code: "REGISTRATION_CONFLICT",
            message: "Unable to complete registration with the provided username or email.",
          });
        }
        if (pgErr.constraint === "user_emails_email_normalized_uidx") {
          await this.recordRejection(ctx, "email_taken");
          throw new AuthApiError({
            statusCode: HttpStatus.CONFLICT,
            code: "REGISTRATION_CONFLICT",
            message: "Unable to complete registration with the provided username or email.",
          });
        }
      }

      throw err;
    }
  }

  private async recordRejection(
    ctx: RegisterRequestContext,
    reason:
      | "registration_disabled"
      | "underage"
      | "invalid_dob"
      | "username_reserved"
      | "username_impersonation"
      | "username_taken"
      | "email_taken"
      | "policy_mismatch"
      | "breached_password"
      | "antibot_failed"
      | "rate_limited"
      | "validation_failed"
      | "invite_required",
  ): Promise<void> {
    await recordAuthSecurityEvent(this.dbHandle.db, {
      category: "auth.registration.rejected",
      outcome: "denied",
      requestId: ctx.requestId,
      ip: ctx.ip,
      countryApprox: ctx.countryApprox,
      meta: { reason },
    }).catch(() => {});
  }
}
