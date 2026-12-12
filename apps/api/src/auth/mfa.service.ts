import { createHmac, randomBytes } from "node:crypto";
import { HttpStatus } from "@nestjs/common";
import * as OTPAuth from "otpauth";
import QRCode from "qrcode";
import type { ServerConfig } from "@retro-social/config";
import {
  mfaChallenges,
  mfaFactors,
  mfaRecoveryCodes,
  sessions,
  userEmails,
  users,
} from "@retro-social/db";
import {
  and,
  buildSecurityNoticeEmailContent,
  enqueueOutboxEvent,
  eq,
  isNull,
  ne,
  recordAuditLog,
  sealAuthOutboxEmailPayload,
  sql,
  withTransaction,
  type DbHandle,
  type Tx,
} from "@retro-social/db/client";
import { AccountEligibilityService } from "./account-eligibility.service.js";
import { AuthApiError } from "./auth.errors.js";
import type { AuthSessionResponse } from "./contracts/auth.contracts.js";
import { CsrfService } from "./csrf.service.js";
import { MfaEncryptionError, type MfaEncryptionKeyProvider } from "./mfa-key-provider.js";
import { PasswordService } from "./password.service.js";
import { AuthRateLimitService, type RateLimitRequestScope } from "./rate-limit.service.js";
import { sanitizeSafeRedirectPath } from "./redirect.js";
import { recordAuthSecurityEvent } from "./security-events.js";
import {
  loadLiveAccountEligibilitySnapshot,
  SessionService,
  type SessionPrivilegeTier,
  type ValidatedSessionContext,
} from "./session.service.js";
import { TokenService } from "./token.service.js";

export type MfaChallengePurpose = "mfa_login_verify" | "mfa_enrollment_required";

export interface MfaRequestContext {
  ip: string;
  countryApprox: string | null;
  userAgent: string | null;
  requestId: string;
  existingSessionRawToken?: string | null;
  requestScope: RateLimitRequestScope;
}

export interface IssuedMfaChallengeResult {
  challengeToken: string;
  purpose: MfaChallengePurpose;
  mfaState: "challenge_required" | "enrollment_required";
  expiresAt: string;
  methods: Array<"totp" | "recovery_code">;
  redirectTo: string;
}

export interface MfaEnrollmentStartResponse {
  factorId: string;
  issuer: string;
  accountLabel: string;
  manualEntryKey: string;
  otpauthUri: string;
  qrCodeDataUrl: string;
  keyVersion: string;
}

export interface MfaEnrollmentConfirmResult {
  enrolled: true;
  factorId: string;
  recoveryCodes: string[];
  sessionIssued?: {
    rawSessionToken: string;
    cookieMaxAgeSeconds: number;
    response: AuthSessionResponse & {
      sessionPrivilegeTier: SessionPrivilegeTier;
      redirectTo: string;
    };
  };
}

export interface MfaChallengeVerifyResult {
  rawSessionToken: string;
  cookieMaxAgeSeconds: number;
  response: AuthSessionResponse & {
    sessionPrivilegeTier: SessionPrivilegeTier;
    redirectTo: string;
    remainingRecoveryCodes?: number;
  };
}

export interface MfaStatusResponse {
  enrolled: boolean;
  required: boolean;
  isStaffAccount: boolean;
  sessionPrivilegeTier: SessionPrivilegeTier;
  mfaVerifiedAt: string | null;
  lastStepUpAt: string | null;
  activeFactor: {
    id: string;
    method: string;
    label: string | null;
    keyVersion: string | null;
    verifiedAt: string;
  } | null;
  remainingRecoveryCodes: number;
}

const RECOVERY_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function normalizeTotpCode(raw: string): string {
  return raw.replaceAll(/[\s-]+/g, "");
}

function normalizeRecoveryCode(raw: string): string {
  return raw.replaceAll(/[\s-]+/g, "").toUpperCase();
}

function generateRecoveryCode(): string {
  const bytes = randomBytes(12);
  let out = "";
  for (let i = 0; i < 12; i += 1) {
    out += RECOVERY_CODE_ALPHABET[bytes[i]! % RECOVERY_CODE_ALPHABET.length]!;
  }
  return `${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8, 12)}`;
}

const INVALID_MFA_CHALLENGE_ERROR = () =>
  new AuthApiError({
    statusCode: HttpStatus.UNAUTHORIZED,
    code: "INVALID_OR_EXPIRED_MFA_CHALLENGE",
    message: "Your MFA verification session is invalid or has expired. Please sign in again.",
  });

const INVALID_MFA_CODE_ERROR = () =>
  new AuthApiError({
    statusCode: HttpStatus.UNAUTHORIZED,
    code: "INVALID_MFA_CODE",
    message: "The verification code is invalid, expired, or has already been used.",
  });

export class MfaService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly config: ServerConfig,
    private readonly tokenService: TokenService,
    private readonly keyProvider: MfaEncryptionKeyProvider,
    private readonly passwordService: PasswordService,
    private readonly rateLimitService: AuthRateLimitService,
    private readonly eligibilityService: AccountEligibilityService,
    private readonly sessionService: SessionService,
    private readonly csrfService: CsrfService,
  ) {}

  hashRecoveryCode(userId: string, rawCode: string): string {
    const normalized = normalizeRecoveryCode(rawCode);
    // Domain-separated HMAC-SHA256 produces canonical 64-char lowercase hex matching DB CHECK constraint.
    return createHmac("sha256", this.config.rateLimitKeySecret)
      .update(`ps-mfa-recovery-v1:${userId}:${normalized}`, "utf8")
      .digest("hex");
  }

  /**
   * Issues a short-lived, purpose-bound, single-use MFA challenge inside the login transaction.
   * Revokes any prior open challenges for the same user so only the latest challenge is valid.
   */
  async issueChallengeInTx(
    tx: Tx,
    input: {
      userId: string;
      purpose: MfaChallengePurpose;
      isStaff: boolean;
      redirectTo: string;
      ip: string;
      countryApprox: string | null;
      userAgent: string | null;
      requestId: string;
      now: Date;
    },
  ): Promise<IssuedMfaChallengeResult> {
    // Revoke prior unconsumed challenges for this user
    await tx
      .update(mfaChallenges)
      .set({ revokedAt: input.now })
      .where(
        and(
          eq(mfaChallenges.userId, input.userId),
          isNull(mfaChallenges.consumedAt),
          isNull(mfaChallenges.revokedAt),
        ),
      );

    const { rawToken, tokenHash } = this.tokenService.generateOpaqueToken();
    const ttlSeconds = this.config.auth.mfa.challengeTtlSeconds;
    const expiresAt = new Date(input.now.getTime() + ttlSeconds * 1000);
    const maxAttempts = this.config.auth.mfa.challengeMaxAttempts;
    const safeRedirect = sanitizeSafeRedirectPath(input.redirectTo, "/account/security");

    await tx.insert(mfaChallenges).values({
      userId: input.userId,
      purpose: input.purpose,
      tokenHash,
      attemptCount: 0,
      maxAttempts,
      passwordVerifiedAt: input.now,
      redirectTo: safeRedirect,
      ip: input.ip,
      countryApprox: input.countryApprox,
      userAgent: input.userAgent ? input.userAgent.slice(0, 512) : null,
      createdAt: input.now,
      expiresAt,
    });

    await recordAuthSecurityEvent(tx, {
      category: "auth.mfa.challenge_created",
      outcome: "success",
      userId: input.userId,
      requestId: input.requestId,
      ip: input.ip,
      countryApprox: input.countryApprox,
      meta: {
        purpose: input.purpose,
        isStaff: input.isStaff,
      },
    });

    return {
      challengeToken: rawToken,
      purpose: input.purpose,
      mfaState:
        input.purpose === "mfa_enrollment_required" ? "enrollment_required" : "challenge_required",
      expiresAt: expiresAt.toISOString(),
      methods: input.purpose === "mfa_login_verify" ? ["totp", "recovery_code"] : ["totp"],
      redirectTo: safeRedirect,
    };
  }

  /**
   * Resolves a verified caller identity for MFA enrolment from EITHER:
   * - an authenticated session (for voluntary enrolment / authenticator replacement), OR
   * - a purpose-bound `mfa_enrollment_required` challenge token (for newly bootstrapped/assigned staff).
   */
  private async resolveEnrollmentActor(input: {
    session?: ValidatedSessionContext | null;
    challengeToken?: string;
    now: Date;
  }): Promise<{
    userId: string;
    username: string;
    isStaffAccount: boolean;
    challengeId: string | null;
    redirectTo: string;
  }> {
    if (input.challengeToken) {
      const tokenHash = this.tokenService.hashToken(input.challengeToken);
      const [challenge] = await this.dbHandle.db
        .select({
          id: mfaChallenges.id,
          userId: mfaChallenges.userId,
          purpose: mfaChallenges.purpose,
          expiresAt: mfaChallenges.expiresAt,
          consumedAt: mfaChallenges.consumedAt,
          revokedAt: mfaChallenges.revokedAt,
          attemptCount: mfaChallenges.attemptCount,
          maxAttempts: mfaChallenges.maxAttempts,
          redirectTo: mfaChallenges.redirectTo,
        })
        .from(mfaChallenges)
        .where(eq(mfaChallenges.tokenHash, tokenHash))
        .limit(1);

      if (
        !challenge ||
        challenge.purpose !== "mfa_enrollment_required" ||
        challenge.consumedAt !== null ||
        challenge.revokedAt !== null ||
        challenge.expiresAt.getTime() <= input.now.getTime() ||
        challenge.attemptCount >= challenge.maxAttempts
      ) {
        throw INVALID_MFA_CHALLENGE_ERROR();
      }

      const snapshot = await loadLiveAccountEligibilitySnapshot(this.dbHandle.db, challenge.userId);
      if (!snapshot) throw INVALID_MFA_CHALLENGE_ERROR();

      // Re-verify non-MFA eligibility so a suspended/terminated user cannot enrol via stale challenge.
      const baseEligibility = await this.eligibilityService.evaluate(
        snapshot,
        input.now,
        "standard",
        {
          mfaSatisfied: true,
        },
      );
      if (!baseEligibility.allowStandardSession) {
        throw this.eligibilityService.toDenialError(baseEligibility);
      }

      return {
        userId: snapshot.userId,
        username: snapshot.username,
        isStaffAccount: snapshot.isStaffAccount,
        challengeId: challenge.id,
        redirectTo: sanitizeSafeRedirectPath(challenge.redirectTo, "/account/security"),
      };
    }

    if (input.session) {
      return {
        userId: input.session.userId,
        username: input.session.eligibility.accountSummary.username,
        isStaffAccount: input.session.isStaffAccount,
        challengeId: null,
        redirectTo: "/account/security",
      };
    }

    throw new AuthApiError({
      statusCode: HttpStatus.UNAUTHORIZED,
      code: "UNAUTHENTICATED",
      message: "Authentication or an active MFA enrolment challenge is required.",
    });
  }

  /**
   * Step 1 of TOTP enrolment: generates a fresh 160-bit CSPRNG secret, encrypts it with the active
   * versioned key provider, stores an UNVERIFIED factor (`verified_at = NULL`), and returns QR + manual key.
   */
  async startTotpEnrollment(
    input: {
      session?: ValidatedSessionContext | null;
      challengeToken?: string;
      label?: string;
    },
    ctx: MfaRequestContext,
    now: Date = new Date(),
  ): Promise<MfaEnrollmentStartResponse> {
    const actor = await this.resolveEnrollmentActor({
      session: input.session,
      challengeToken: input.challengeToken,
      now,
    });

    const issuer = this.config.public.brandDisplayName.trim() || "Project Space";
    const secret = new OTPAuth.Secret({ size: 20 });
    const totp = new OTPAuth.TOTP({
      issuer,
      label: actor.username,
      algorithm: "SHA1",
      digits: 6,
      period: 30,
      secret,
    });
    const otpauthUri = totp.toString();
    const qrCodeDataUrl = await QRCode.toDataURL(otpauthUri, {
      errorCorrectionLevel: "M",
      margin: 2,
      width: 220,
    });

    const cleanLabel = input.label?.trim().slice(0, 64) || "Authenticator App";

    const created = await withTransaction(this.dbHandle.db, async (tx) => {
      // Lock user to serialize concurrent enrolments.
      await tx.select({ id: users.id }).from(users).where(eq(users.id, actor.userId)).for("update");

      // Revoke prior abandoned unverified enrolment factors that already have a secret.
      await tx
        .update(mfaFactors)
        .set({ revokedAt: sql`GREATEST(now(), ${mfaFactors.createdAt})`, updatedAt: now })
        .where(
          and(
            eq(mfaFactors.userId, actor.userId),
            eq(mfaFactors.method, "totp"),
            isNull(mfaFactors.verifiedAt),
            isNull(mfaFactors.revokedAt),
            sql`${mfaFactors.secretEncrypted} is not null`,
          ),
        );

      // Insert row first to obtain immutable factorId for AAD binding.
      const [inserted] = await tx
        .insert(mfaFactors)
        .values({
          userId: actor.userId,
          method: "totp",
          secretEncrypted: null,
          keyVersion: null,
          verifiedAt: null,
          required: actor.isStaffAccount,
          label: cleanLabel,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: mfaFactors.id });

      const factorId = inserted!.id;
      let sealed: { secretEncrypted: string; keyVersion: string };
      try {
        sealed = this.keyProvider.encryptSecret(secret.base32, {
          userId: actor.userId,
          factorId,
        });
      } catch (err) {
        await recordAuthSecurityEvent(tx, {
          category: "auth.mfa.failed",
          outcome: "error",
          userId: actor.userId,
          requestId: ctx.requestId,
          ip: ctx.ip,
          countryApprox: ctx.countryApprox,
          meta: { method: "totp", reason: "crypto_error" },
        }).catch(() => {});
        throw new AuthApiError({
          statusCode: HttpStatus.SERVICE_UNAVAILABLE,
          code: "MFA_ENCRYPTION_UNAVAILABLE",
          message:
            err instanceof MfaEncryptionError
              ? "MFA encryption service is unavailable."
              : "Unable to initialize MFA enrolment.",
        });
      }

      await tx
        .update(mfaFactors)
        .set({
          secretEncrypted: sealed.secretEncrypted,
          keyVersion: sealed.keyVersion,
          updatedAt: now,
        })
        .where(eq(mfaFactors.id, factorId));

      return { factorId, keyVersion: sealed.keyVersion };
    });

    return {
      factorId: created.factorId,
      issuer,
      accountLabel: actor.username,
      manualEntryKey: secret.base32,
      otpauthUri,
      qrCodeDataUrl,
      keyVersion: created.keyVersion,
    };
  }

  /**
   * Step 2 of TOTP enrolment: validates a live 6-digit TOTP code against the pending unverified factor,
   * activates it, revokes prior factors, generates single-use hashed recovery codes, revokes other sessions,
   * and (if enrolled via `mfa_enrollment_required` challenge) consumes the challenge and issues a fresh
   * MFA-verified session!
   */
  async confirmTotpEnrollment(
    input: {
      factorId: string;
      code: string;
      session?: ValidatedSessionContext | null;
      challengeToken?: string;
    },
    ctx: MfaRequestContext,
    now: Date = new Date(),
  ): Promise<MfaEnrollmentConfirmResult> {
    const actor = await this.resolveEnrollmentActor({
      session: input.session,
      challengeToken: input.challengeToken,
      now,
    });

    const rateDecision = await this.rateLimitService.consumeControl(
      "mfa_verify",
      { ip: ctx.ip, accountId: actor.userId },
      { requestScope: ctx.requestScope },
    );
    if (!rateDecision.allowed) {
      throw new AuthApiError({
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        code: "RATE_LIMITED",
        message: "Too many MFA verification attempts. Please wait and try again.",
        retryAfterSeconds: rateDecision.retryAfterSeconds,
      });
    }

    const cleanCode = normalizeTotpCode(input.code);
    if (!/^\d{6}$/.test(cleanCode)) {
      throw INVALID_MFA_CODE_ERROR();
    }

    const recoveryCount = this.config.auth.mfa.recoveryCodeCount;
    const rawRecoveryCodes = Array.from({ length: recoveryCount }, () => generateRecoveryCode());

    const txResult = await withTransaction(this.dbHandle.db, async (tx) => {
      await tx.select({ id: users.id }).from(users).where(eq(users.id, actor.userId)).for("update");

      const [factor] = await tx
        .select({
          id: mfaFactors.id,
          userId: mfaFactors.userId,
          secretEncrypted: mfaFactors.secretEncrypted,
          keyVersion: mfaFactors.keyVersion,
          verifiedAt: mfaFactors.verifiedAt,
          revokedAt: mfaFactors.revokedAt,
        })
        .from(mfaFactors)
        .where(
          and(
            eq(mfaFactors.id, input.factorId),
            eq(mfaFactors.userId, actor.userId),
            eq(mfaFactors.method, "totp"),
          ),
        )
        .for("update");

      if (
        !factor ||
        factor.revokedAt !== null ||
        factor.verifiedAt !== null ||
        !factor.secretEncrypted ||
        !factor.keyVersion
      ) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "INVALID_MFA_FACTOR",
          message: "Pending MFA enrolment factor is invalid or already confirmed.",
        });
      }

      const matchedStep = this.verifyTotpCodeAgainstEncryptedSecret({
        userId: actor.userId,
        factorId: factor.id,
        secretEncrypted: factor.secretEncrypted,
        keyVersion: factor.keyVersion,
        code: cleanCode,
        now,
      });

      if (matchedStep === null) {
        // Increment attempt count if using an enrolment challenge.
        if (actor.challengeId) {
          await this.recordFailedChallengeAttemptInTx(tx, actor.challengeId, now);
        }
        await recordAuthSecurityEvent(tx, {
          category: "auth.mfa.failed",
          outcome: "denied",
          userId: actor.userId,
          requestId: ctx.requestId,
          ip: ctx.ip,
          countryApprox: ctx.countryApprox,
          meta: { method: "totp", reason: "invalid_code" },
        });
        return { ok: false as const };
      }

      // Activate factor & record initial TOTP step so this exact code cannot be immediately replayed!
      await tx
        .update(mfaFactors)
        .set({
          verifiedAt: sql`GREATEST(now(), ${mfaFactors.createdAt})`,
          lastUsedTotpStep: matchedStep,
          required: actor.isStaffAccount,
          updatedAt: now,
        })
        .where(eq(mfaFactors.id, factor.id));

      // Revoke all other factors for this user (including bootstrap placeholder factors).
      await tx
        .update(mfaFactors)
        .set({
          revokedAt: sql`GREATEST(now(), ${mfaFactors.createdAt})`,
          updatedAt: now,
        })
        .where(
          and(
            eq(mfaFactors.userId, actor.userId),
            ne(mfaFactors.id, factor.id),
            isNull(mfaFactors.revokedAt),
          ),
        );

      // Replace all existing recovery codes with fresh hashed single-use codes.
      await tx.delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, actor.userId));
      await tx.insert(mfaRecoveryCodes).values(
        rawRecoveryCodes.map((raw) => ({
          userId: actor.userId,
          codeHash: this.hashRecoveryCode(actor.userId, raw),
          createdAt: now,
        })),
      );

      let issuedSession:
        | {
            rawSessionToken: string;
            cookieMaxAgeSeconds: number;
            sessionId: string;
            sessionPrivilegeTier: SessionPrivilegeTier;
            accountSummary: AuthSessionResponse["account"];
          }
        | undefined;

      if (actor.challengeId) {
        // Atomically consume the enrolment challenge.
        const consumed = await tx
          .update(mfaChallenges)
          .set({ consumedAt: sql`GREATEST(now(), ${mfaChallenges.createdAt})` })
          .where(
            and(
              eq(mfaChallenges.id, actor.challengeId),
              isNull(mfaChallenges.consumedAt),
              isNull(mfaChallenges.revokedAt),
            ),
          )
          .returning({ id: mfaChallenges.id });

        if (consumed.length !== 1) {
          throw INVALID_MFA_CHALLENGE_ERROR();
        }

        // Revoke all pre-existing sessions (no stale pre-MFA session survives).
        await tx
          .update(sessions)
          .set({
            revokedAt: sql`GREATEST(now(), ${sessions.createdAt})`,
            revokedReason: "mfa_changed",
          })
          .where(and(eq(sessions.userId, actor.userId), isNull(sessions.revokedAt)));

        const liveSnap = await loadLiveAccountEligibilitySnapshot(tx, actor.userId);
        if (!liveSnap) throw INVALID_MFA_CHALLENGE_ERROR();
        const eligibility = await this.eligibilityService.evaluate(liveSnap, now, "standard", {
          mfaSatisfied: true,
        });
        if (!eligibility.allowStandardSession) {
          throw this.eligibilityService.toDenialError(eligibility);
        }

        const tier: SessionPrivilegeTier = liveSnap.isStaffAccount ? "staff" : "user";
        const newSession = await this.sessionService.createSessionInTx(tx, {
          userId: actor.userId,
          sessionScope: "standard",
          sessionPrivilegeTier: tier,
          mfaVerifiedAt: now,
          lastStepUpAt: now,
          ip: ctx.ip,
          countryApprox: ctx.countryApprox,
          userAgent: ctx.userAgent,
          requestId: ctx.requestId,
          rotateFromRawToken: ctx.existingSessionRawToken,
          now,
        });

        issuedSession = {
          rawSessionToken: newSession.rawToken,
          cookieMaxAgeSeconds: this.sessionService.getCookieMaxAgeSecondsForTier(tier),
          sessionId: newSession.sessionId,
          sessionPrivilegeTier: tier,
          accountSummary: eligibility.accountSummary,
        };
      } else if (input.session) {
        // Revoke all OTHER sessions and rotate current session with `mfaVerifiedAt = now`.
        await tx
          .update(sessions)
          .set({
            revokedAt: sql`GREATEST(now(), ${sessions.createdAt})`,
            revokedReason: "mfa_changed",
          })
          .where(
            and(
              eq(sessions.userId, actor.userId),
              ne(sessions.id, input.session.sessionId),
              isNull(sessions.revokedAt),
            ),
          );

        // Preserve existing session privilege tier: a pre-existing 'user' session NEVER silently upgrades to 'staff'
        // without a fresh login + MFA challenge!
        const tier: SessionPrivilegeTier = input.session.sessionPrivilegeTier;
        const rotated = await this.sessionService.createSessionInTx(tx, {
          userId: actor.userId,
          sessionScope: input.session.sessionScope,
          sessionPrivilegeTier: tier,
          mfaVerifiedAt: now,
          lastStepUpAt: now,
          ip: ctx.ip,
          countryApprox: ctx.countryApprox,
          userAgent: ctx.userAgent,
          requestId: ctx.requestId,
          rotateFromRawToken: ctx.existingSessionRawToken,
          now,
        });
        issuedSession = {
          rawSessionToken: rotated.rawToken,
          cookieMaxAgeSeconds: this.sessionService.getCookieMaxAgeSecondsForTier(tier),
          sessionId: rotated.sessionId,
          sessionPrivilegeTier: tier,
          accountSummary: input.session.eligibility.accountSummary,
        };
      }

      // Queue security notification email via sealed outbox.
      await this.enqueueMfaSecurityNoticeInTx(tx, {
        userId: actor.userId,
        idempotencyKey: `mfa-enrolled:${factor.id}`,
        eventTitle: "Multi-factor authentication enabled",
        summary:
          "A TOTP authenticator app and single-use recovery codes were enabled on your account.",
      });

      await recordAuthSecurityEvent(tx, {
        category: "auth.mfa.enrolled",
        outcome: "success",
        userId: actor.userId,
        sessionId: issuedSession?.sessionId ?? null,
        requestId: ctx.requestId,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        meta: {
          method: "totp",
          keyVersion: factor.keyVersion,
          codesIssuedCount: rawRecoveryCodes.length,
        },
      });

      await recordAuditLog(tx, {
        category: "mfa.enrolled",
        outcome: "success",
        actorUserId: actor.userId,
        targetUserId: actor.userId,
        requestId: ctx.requestId,
        sourceContext: "api:mfa-enroll-confirm",
        meta: {
          factorId: factor.id,
          keyVersion: factor.keyVersion,
          codesIssuedCount: rawRecoveryCodes.length,
        },
      });

      return { ok: true as const, factorId: factor.id, issuedSession };
    });

    if (!txResult.ok) {
      throw INVALID_MFA_CODE_ERROR();
    }

    return {
      enrolled: true,
      factorId: txResult.factorId,
      recoveryCodes: rawRecoveryCodes,
      sessionIssued: txResult.issuedSession
        ? {
            rawSessionToken: txResult.issuedSession.rawSessionToken,
            cookieMaxAgeSeconds: txResult.issuedSession.cookieMaxAgeSeconds,
            response: {
              authenticated: true,
              publicRegistrationEnabled:
                this.config.publicRegistrationEnabled && this.config.public.appEnv === "local",
              inviteOnlyRegistrationEnabled: this.config.inviteOnlyRegistrationEnabled,
              csrfToken: this.csrfService.generateTokenForSession(txResult.issuedSession.sessionId),
              sessionScope: "standard",
              sessionPrivilegeTier: txResult.issuedSession.sessionPrivilegeTier,
              account: txResult.issuedSession.accountSummary,
              redirectTo: actor.redirectTo,
            },
          }
        : undefined,
    };
  }

  /**
   * Verifies a short-lived `mfa_login_verify` challenge via either TOTP (with monotonic replay protection)
   * or single-use recovery code (with atomic `WHERE used_at IS NULL` consumption), re-verifies live
   * account eligibility & staff roles inside the transaction, consumes the challenge atomically, and
   * issues a fresh MFA-verified session.
   */
  async verifyLoginChallenge(
    input: {
      challengeToken: string;
      method: "totp" | "recovery_code";
      code: string;
    },
    ctx: MfaRequestContext,
    now: Date = new Date(),
  ): Promise<MfaChallengeVerifyResult> {
    const tokenHash = this.tokenService.hashToken(input.challengeToken);

    const [precheck] = await this.dbHandle.db
      .select({
        id: mfaChallenges.id,
        userId: mfaChallenges.userId,
        purpose: mfaChallenges.purpose,
        consumedAt: mfaChallenges.consumedAt,
        revokedAt: mfaChallenges.revokedAt,
        expiresAt: mfaChallenges.expiresAt,
      })
      .from(mfaChallenges)
      .where(eq(mfaChallenges.tokenHash, tokenHash))
      .limit(1);

    if (!precheck) {
      throw INVALID_MFA_CHALLENGE_ERROR();
    }

    const rateDecision = await this.rateLimitService.consumeControl(
      "mfa_verify",
      { ip: ctx.ip, accountId: precheck.userId },
      { requestScope: ctx.requestScope },
    );
    if (!rateDecision.allowed) {
      throw new AuthApiError({
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        code: "RATE_LIMITED",
        message: "Too many MFA verification attempts. Please wait and try again.",
        retryAfterSeconds: rateDecision.retryAfterSeconds,
      });
    }

    const outcome = await withTransaction(this.dbHandle.db, async (tx) => {
      // Lock the challenge row FIRST to prevent concurrent replay & attempt-limit races!
      const [challenge] = await tx
        .select({
          id: mfaChallenges.id,
          userId: mfaChallenges.userId,
          purpose: mfaChallenges.purpose,
          attemptCount: mfaChallenges.attemptCount,
          maxAttempts: mfaChallenges.maxAttempts,
          redirectTo: mfaChallenges.redirectTo,
          expiresAt: mfaChallenges.expiresAt,
          consumedAt: mfaChallenges.consumedAt,
          revokedAt: mfaChallenges.revokedAt,
        })
        .from(mfaChallenges)
        .where(eq(mfaChallenges.tokenHash, tokenHash))
        .for("update");

      if (!challenge || challenge.purpose !== "mfa_login_verify") {
        return { ok: false as const, error: INVALID_MFA_CHALLENGE_ERROR() };
      }

      if (challenge.consumedAt !== null) {
        await recordAuthSecurityEvent(tx, {
          category: "auth.activity.suspicious",
          outcome: "denied",
          userId: challenge.userId,
          requestId: ctx.requestId,
          ip: ctx.ip,
          countryApprox: ctx.countryApprox,
          meta: { signal: "mfa_challenge_replay", severity: "high" },
        });
        return { ok: false as const, error: INVALID_MFA_CHALLENGE_ERROR() };
      }

      if (challenge.revokedAt !== null || challenge.expiresAt.getTime() <= now.getTime()) {
        await recordAuthSecurityEvent(tx, {
          category: "auth.mfa.failed",
          outcome: "denied",
          userId: challenge.userId,
          requestId: ctx.requestId,
          ip: ctx.ip,
          countryApprox: ctx.countryApprox,
          meta: { method: input.method, reason: "challenge_expired" },
        });
        return { ok: false as const, error: INVALID_MFA_CHALLENGE_ERROR() };
      }

      if (challenge.attemptCount >= challenge.maxAttempts) {
        return {
          ok: false as const,
          error: new AuthApiError({
            statusCode: HttpStatus.UNAUTHORIZED,
            code: "MFA_CHALLENGE_EXHAUSTED",
            message: "Maximum MFA attempts exceeded. Please sign in again.",
          }),
        };
      }

      // Lock user row and re-evaluate live eligibility + staff roles (catches mid-login suspension or role changes).
      await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, challenge.userId))
        .for("update");

      const liveSnap = await loadLiveAccountEligibilitySnapshot(tx, challenge.userId);
      if (!liveSnap) {
        return { ok: false as const, error: INVALID_MFA_CHALLENGE_ERROR() };
      }

      const eligibility = await this.eligibilityService.evaluate(liveSnap, now, "standard", {
        mfaSatisfied: true,
      });
      if (!eligibility.allowStandardSession) {
        return { ok: false as const, error: this.eligibilityService.toDenialError(eligibility) };
      }

      let remainingRecoveryCodes: number | undefined;

      if (input.method === "totp") {
        const cleanCode = normalizeTotpCode(input.code);
        if (!/^\d{6}$/.test(cleanCode)) {
          await this.recordFailedChallengeAttemptInTx(tx, challenge.id, now);
          await recordAuthSecurityEvent(tx, {
            category: "auth.mfa.failed",
            outcome: "denied",
            userId: challenge.userId,
            requestId: ctx.requestId,
            ip: ctx.ip,
            countryApprox: ctx.countryApprox,
            meta: { method: "totp", reason: "invalid_code" },
          });
          return { ok: false as const, error: INVALID_MFA_CODE_ERROR() };
        }

        const totpResult = await this.verifyAndConsumeTotpStepInTx(tx, {
          userId: challenge.userId,
          code: cleanCode,
          requestId: ctx.requestId,
          ip: ctx.ip,
          countryApprox: ctx.countryApprox,
          now,
        });
        if (!totpResult.ok) {
          await this.recordFailedChallengeAttemptInTx(tx, challenge.id, now);
          return { ok: false as const, error: totpResult.error };
        }
      } else {
        const codeHash = this.hashRecoveryCode(challenge.userId, input.code);
        // Atomic single-use recovery code consumption — strictly at most ONE caller can succeed.
        const consumedCode = await tx
          .update(mfaRecoveryCodes)
          .set({ usedAt: sql`GREATEST(now(), ${mfaRecoveryCodes.createdAt})` })
          .where(
            and(
              eq(mfaRecoveryCodes.userId, challenge.userId),
              eq(mfaRecoveryCodes.codeHash, codeHash),
              isNull(mfaRecoveryCodes.usedAt),
            ),
          )
          .returning({ id: mfaRecoveryCodes.id });

        if (consumedCode.length !== 1) {
          await this.recordFailedChallengeAttemptInTx(tx, challenge.id, now);
          await recordAuthSecurityEvent(tx, {
            category: "auth.mfa.failed",
            outcome: "denied",
            userId: challenge.userId,
            requestId: ctx.requestId,
            ip: ctx.ip,
            countryApprox: ctx.countryApprox,
            meta: { method: "recovery_code", reason: "invalid_code" },
          });
          return { ok: false as const, error: INVALID_MFA_CODE_ERROR() };
        }

        const remaining = await tx
          .select({ id: mfaRecoveryCodes.id })
          .from(mfaRecoveryCodes)
          .where(
            and(eq(mfaRecoveryCodes.userId, challenge.userId), isNull(mfaRecoveryCodes.usedAt)),
          );
        remainingRecoveryCodes = remaining.length;

        await this.enqueueMfaSecurityNoticeInTx(tx, {
          userId: challenge.userId,
          idempotencyKey: `mfa-recovery-used:${consumedCode[0]!.id}`,
          eventTitle: "MFA recovery code used",
          summary: `A single-use MFA recovery code was used to sign in to your account (${remainingRecoveryCodes} remaining).`,
        });
      }

      // Atomically consume the challenge so it can never be replayed.
      const consumedChallenge = await tx
        .update(mfaChallenges)
        .set({ consumedAt: sql`GREATEST(now(), ${mfaChallenges.createdAt})` })
        .where(
          and(
            eq(mfaChallenges.id, challenge.id),
            isNull(mfaChallenges.consumedAt),
            isNull(mfaChallenges.revokedAt),
          ),
        )
        .returning({ id: mfaChallenges.id });

      if (consumedChallenge.length !== 1) {
        return { ok: false as const, error: INVALID_MFA_CHALLENGE_ERROR() };
      }

      const tier: SessionPrivilegeTier = liveSnap.isStaffAccount ? "staff" : "user";
      // Security invariant: an MFA recovery code establishes an authenticated session,
      // but MUST NOT satisfy sensitive-action step-up MFA requirements (`lastStepUpAt: null`).
      const createdSession = await this.sessionService.createSessionInTx(tx, {
        userId: challenge.userId,
        sessionScope: "standard",
        sessionPrivilegeTier: tier,
        mfaVerifiedAt: now,
        lastStepUpAt: input.method === "totp" ? now : null,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        userAgent: ctx.userAgent,
        requestId: ctx.requestId,
        rotateFromRawToken: ctx.existingSessionRawToken,
        now,
      });

      await recordAuthSecurityEvent(tx, {
        category: "auth.mfa.verified",
        outcome: "success",
        userId: challenge.userId,
        sessionId: createdSession.sessionId,
        requestId: ctx.requestId,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        meta: {
          method: input.method,
          context: "login_challenge",
          sessionPrivilegeTier: tier,
        },
      });

      return {
        ok: true as const,
        createdSession,
        tier,
        accountSummary: eligibility.accountSummary,
        redirectTo: sanitizeSafeRedirectPath(challenge.redirectTo, "/account/security"),
        remainingRecoveryCodes,
      };
    });

    if (!outcome.ok) {
      throw outcome.error;
    }

    const csrfToken = this.csrfService.generateTokenForSession(outcome.createdSession.sessionId);

    return {
      rawSessionToken: outcome.createdSession.rawToken,
      cookieMaxAgeSeconds: this.sessionService.getCookieMaxAgeSecondsForTier(outcome.tier),
      response: {
        authenticated: true,
        publicRegistrationEnabled:
          this.config.publicRegistrationEnabled && this.config.public.appEnv === "local",
        inviteOnlyRegistrationEnabled: this.config.inviteOnlyRegistrationEnabled,
        csrfToken,
        sessionScope: outcome.createdSession.sessionScope,
        sessionPrivilegeTier: outcome.tier,
        account: outcome.accountSummary,
        redirectTo: outcome.redirectTo,
        ...(outcome.remainingRecoveryCodes !== undefined
          ? { remainingRecoveryCodes: outcome.remainingRecoveryCodes }
          : {}),
      },
    };
  }

  /**
   * Fresh TOTP step-up verification for sensitive staff / account security operations.
   */
  async verifyStepUp(
    session: ValidatedSessionContext,
    code: string,
    ctx: MfaRequestContext,
    now: Date = new Date(),
  ): Promise<{ steppedUp: true; lastStepUpAt: string }> {
    const rateDecision = await this.rateLimitService.consumeControl(
      "mfa_verify",
      { ip: ctx.ip, accountId: session.userId },
      { requestScope: ctx.requestScope },
    );
    if (!rateDecision.allowed) {
      throw new AuthApiError({
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        code: "RATE_LIMITED",
        message: "Too many MFA verification attempts. Please wait and try again.",
        retryAfterSeconds: rateDecision.retryAfterSeconds,
      });
    }

    const cleanCode = normalizeTotpCode(code);
    if (!/^\d{6}$/.test(cleanCode)) {
      throw INVALID_MFA_CODE_ERROR();
    }

    const result = await withTransaction(this.dbHandle.db, async (tx) => {
      const verified = await this.verifyAndConsumeTotpStepInTx(tx, {
        userId: session.userId,
        code: cleanCode,
        requestId: ctx.requestId,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        now,
      });
      if (!verified.ok) return verified;

      await tx
        .update(sessions)
        .set({
          lastStepUpAt: now,
          lastReauthenticatedAt: now,
        })
        .where(and(eq(sessions.id, session.sessionId), isNull(sessions.revokedAt)));

      await recordAuthSecurityEvent(tx, {
        category: "auth.mfa.verified",
        outcome: "success",
        userId: session.userId,
        sessionId: session.sessionId,
        requestId: ctx.requestId,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        meta: {
          method: "totp",
          context: "step_up",
          sessionPrivilegeTier: session.sessionPrivilegeTier,
        },
      });

      return { ok: true as const };
    });

    if (!result.ok) {
      throw result.error;
    }

    return { steppedUp: true, lastStepUpAt: now.toISOString() };
  }

  /**
   * Regenerates single-use recovery codes after verifying current password AND a fresh TOTP code.
   * Atomically replaces all previous recovery codes, revokes all OTHER sessions, rotates the current
   * session, and sends a security notice email.
   */
  async regenerateRecoveryCodes(
    session: ValidatedSessionContext,
    input: { currentPassword: string; totpCode: string },
    ctx: MfaRequestContext & { rawSessionToken: string },
    now: Date = new Date(),
  ): Promise<{
    rawSessionToken: string;
    cookieMaxAgeSeconds: number;
    response: {
      recoveryCodes: string[];
      otherSessionsRevoked: number;
      csrfToken: string;
    };
  }> {
    const rateDecision = await this.rateLimitService.consumeControl(
      "sensitive_account_change",
      { ip: ctx.ip, accountId: session.userId, sessionId: session.sessionId },
      { requestScope: ctx.requestScope },
    );
    if (!rateDecision.allowed) {
      throw new AuthApiError({
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        code: "RATE_LIMITED",
        message: "Too many sensitive security requests. Please wait before trying again.",
        retryAfterSeconds: rateDecision.retryAfterSeconds,
      });
    }

    // Verify current password OUTSIDE DB transaction.
    const { credentials } = await import("@retro-social/db");
    const [credRow] = await this.dbHandle.db
      .select({ passwordHash: credentials.passwordHash, passwordAlgo: credentials.passwordAlgo })
      .from(credentials)
      .where(eq(credentials.userId, session.userId))
      .limit(1);

    if (!credRow || credRow.passwordAlgo !== "argon2id") {
      throw new AuthApiError({
        statusCode: HttpStatus.UNAUTHORIZED,
        code: "INVALID_CURRENT_PASSWORD",
        message: "Current password is incorrect.",
      });
    }

    const pwCheck = await this.passwordService.verifyPassword(
      input.currentPassword,
      credRow.passwordAlgo,
      credRow.passwordHash,
    );
    if (!pwCheck.valid) {
      throw new AuthApiError({
        statusCode: HttpStatus.UNAUTHORIZED,
        code: "INVALID_CURRENT_PASSWORD",
        message: "Current password is incorrect.",
      });
    }

    const cleanCode = normalizeTotpCode(input.totpCode);
    if (!/^\d{6}$/.test(cleanCode)) {
      throw INVALID_MFA_CODE_ERROR();
    }

    const rawCodes = Array.from({ length: this.config.auth.mfa.recoveryCodeCount }, () =>
      generateRecoveryCode(),
    );

    const txOutcome = await withTransaction(this.dbHandle.db, async (tx) => {
      await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, session.userId))
        .for("update");

      const totpCheck = await this.verifyAndConsumeTotpStepInTx(tx, {
        userId: session.userId,
        code: cleanCode,
        requestId: ctx.requestId,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        now,
      });
      if (!totpCheck.ok) return totpCheck;

      await tx.delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, session.userId));
      await tx.insert(mfaRecoveryCodes).values(
        rawCodes.map((raw) => ({
          userId: session.userId,
          codeHash: this.hashRecoveryCode(session.userId, raw),
          createdAt: now,
        })),
      );

      // Revoke all other sessions on sensitive MFA change.
      const revokedOthers = await tx
        .update(sessions)
        .set({
          revokedAt: sql`GREATEST(now(), ${sessions.createdAt})`,
          revokedReason: "mfa_changed",
        })
        .where(
          and(
            eq(sessions.userId, session.userId),
            ne(sessions.id, session.sessionId),
            isNull(sessions.revokedAt),
          ),
        )
        .returning({ id: sessions.id });

      const rotated = await this.sessionService.createSessionInTx(tx, {
        userId: session.userId,
        sessionScope: session.sessionScope,
        sessionPrivilegeTier: session.sessionPrivilegeTier,
        mfaVerifiedAt: session.mfaVerifiedAt ?? now,
        lastStepUpAt: now,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        userAgent: ctx.userAgent,
        requestId: ctx.requestId,
        rotateFromRawToken: ctx.rawSessionToken,
        now,
      });

      await this.enqueueMfaSecurityNoticeInTx(tx, {
        userId: session.userId,
        idempotencyKey: `mfa-recovery-regen:${rotated.sessionId}`,
        eventTitle: "MFA recovery codes regenerated",
        summary:
          "Your MFA recovery codes were regenerated and all other active sessions were signed out.",
      });

      await recordAuthSecurityEvent(tx, {
        category: "auth.mfa.recovery_codes_regenerated",
        outcome: "success",
        userId: session.userId,
        sessionId: rotated.sessionId,
        requestId: ctx.requestId,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        meta: {
          codesIssued: rawCodes.length,
          otherSessionsRevoked: revokedOthers.length,
        },
      });

      await recordAuditLog(tx, {
        category: "mfa.recovery_codes.regenerated",
        outcome: "success",
        actorUserId: session.userId,
        targetUserId: session.userId,
        requestId: ctx.requestId,
        sourceContext: "api:mfa-recovery-regen",
        meta: {
          codesIssued: rawCodes.length,
          otherSessionsRevoked: revokedOthers.length,
        },
      });

      return {
        ok: true as const,
        rotated,
        otherSessionsRevoked: revokedOthers.length,
      };
    });

    if (!txOutcome.ok) {
      throw txOutcome.error;
    }

    return {
      rawSessionToken: txOutcome.rotated.rawToken,
      cookieMaxAgeSeconds: this.sessionService.getCookieMaxAgeSecondsForTier(
        txOutcome.rotated.sessionPrivilegeTier,
      ),
      response: {
        recoveryCodes: rawCodes,
        otherSessionsRevoked: txOutcome.otherSessionsRevoked,
        csrfToken: this.csrfService.generateTokenForSession(txOutcome.rotated.sessionId),
      },
    };
  }

  async getMfaStatus(session: ValidatedSessionContext): Promise<MfaStatusResponse> {
    const [activeFactor] = await this.dbHandle.db
      .select({
        id: mfaFactors.id,
        method: mfaFactors.method,
        label: mfaFactors.label,
        keyVersion: mfaFactors.keyVersion,
        verifiedAt: mfaFactors.verifiedAt,
        required: mfaFactors.required,
      })
      .from(mfaFactors)
      .where(
        and(
          eq(mfaFactors.userId, session.userId),
          isNull(mfaFactors.revokedAt),
          sql`${mfaFactors.verifiedAt} is not null`,
        ),
      )
      .limit(1);

    const unusedCodes = await this.dbHandle.db
      .select({ id: mfaRecoveryCodes.id })
      .from(mfaRecoveryCodes)
      .where(and(eq(mfaRecoveryCodes.userId, session.userId), isNull(mfaRecoveryCodes.usedAt)));

    return {
      enrolled: Boolean(activeFactor),
      required: session.isStaffAccount || Boolean(activeFactor?.required),
      isStaffAccount: session.isStaffAccount,
      sessionPrivilegeTier: session.sessionPrivilegeTier,
      mfaVerifiedAt: session.mfaVerifiedAt ? session.mfaVerifiedAt.toISOString() : null,
      lastStepUpAt: session.lastStepUpAt ? session.lastStepUpAt.toISOString() : null,
      activeFactor: activeFactor?.verifiedAt
        ? {
            id: activeFactor.id,
            method: activeFactor.method,
            label: activeFactor.label,
            keyVersion: activeFactor.keyVersion,
            verifiedAt: activeFactor.verifiedAt.toISOString(),
          }
        : null,
      remainingRecoveryCodes: unusedCodes.length,
    };
  }

  private verifyTotpCodeAgainstEncryptedSecret(input: {
    userId: string;
    factorId: string;
    secretEncrypted: string;
    keyVersion: string;
    code: string;
    now: Date;
  }): number | null {
    const base32Secret = this.keyProvider.decryptSecret(input.secretEncrypted, input.keyVersion, {
      userId: input.userId,
      factorId: input.factorId,
    });

    const totp = new OTPAuth.TOTP({
      algorithm: "SHA1",
      digits: 6,
      period: 30,
      secret: OTPAuth.Secret.fromBase32(base32Secret),
    });

    const delta = totp.validate({
      token: input.code,
      window: this.config.auth.mfa.totpWindowSteps,
      timestamp: input.now.getTime(),
    });
    if (delta === null) {
      return null;
    }

    const currentStep = Math.floor(input.now.getTime() / 30_000);
    return currentStep + delta;
  }

  private async verifyAndConsumeTotpStepInTx(
    tx: Tx,
    input: {
      userId: string;
      code: string;
      requestId: string;
      ip: string;
      countryApprox: string | null;
      now: Date;
    },
  ): Promise<{ ok: true } | { ok: false; error: AuthApiError }> {
    const [factor] = await tx
      .select({
        id: mfaFactors.id,
        secretEncrypted: mfaFactors.secretEncrypted,
        keyVersion: mfaFactors.keyVersion,
        lastUsedTotpStep: mfaFactors.lastUsedTotpStep,
      })
      .from(mfaFactors)
      .where(
        and(
          eq(mfaFactors.userId, input.userId),
          eq(mfaFactors.method, "totp"),
          isNull(mfaFactors.revokedAt),
          sql`${mfaFactors.verifiedAt} is not null`,
        ),
      )
      .for("update");

    if (!factor || !factor.secretEncrypted || !factor.keyVersion) {
      return { ok: false, error: INVALID_MFA_CODE_ERROR() };
    }

    let matchedStep: number | null;
    try {
      matchedStep = this.verifyTotpCodeAgainstEncryptedSecret({
        userId: input.userId,
        factorId: factor.id,
        secretEncrypted: factor.secretEncrypted,
        keyVersion: factor.keyVersion,
        code: input.code,
        now: input.now,
      });
    } catch {
      await recordAuthSecurityEvent(tx, {
        category: "auth.mfa.failed",
        outcome: "error",
        userId: input.userId,
        requestId: input.requestId,
        ip: input.ip,
        countryApprox: input.countryApprox,
        meta: { method: "totp", reason: "crypto_error" },
      });
      return {
        ok: false,
        error: new AuthApiError({
          statusCode: HttpStatus.SERVICE_UNAVAILABLE,
          code: "MFA_ENCRYPTION_UNAVAILABLE",
          message: "Unable to verify MFA factor due to an encryption key error.",
        }),
      };
    }

    if (matchedStep === null) {
      await recordAuthSecurityEvent(tx, {
        category: "auth.mfa.failed",
        outcome: "denied",
        userId: input.userId,
        requestId: input.requestId,
        ip: input.ip,
        countryApprox: input.countryApprox,
        meta: { method: "totp", reason: "invalid_code" },
      });
      return { ok: false, error: INVALID_MFA_CODE_ERROR() };
    }

    // Strict monotonic replay prevention: reject any TOTP step <= last_used_totp_step!
    if (factor.lastUsedTotpStep !== null && matchedStep <= factor.lastUsedTotpStep) {
      await recordAuthSecurityEvent(tx, {
        category: "auth.mfa.failed",
        outcome: "denied",
        userId: input.userId,
        requestId: input.requestId,
        ip: input.ip,
        countryApprox: input.countryApprox,
        meta: { method: "totp", reason: "totp_replay" },
      });
      await recordAuthSecurityEvent(tx, {
        category: "auth.activity.suspicious",
        outcome: "denied",
        userId: input.userId,
        requestId: input.requestId,
        ip: input.ip,
        countryApprox: input.countryApprox,
        meta: { signal: "totp_replay_detected", severity: "high" },
      });
      return { ok: false, error: INVALID_MFA_CODE_ERROR() };
    }

    const updated = await tx
      .update(mfaFactors)
      .set({
        lastUsedTotpStep: matchedStep,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(mfaFactors.id, factor.id),
          sql`(${mfaFactors.lastUsedTotpStep} is null or ${mfaFactors.lastUsedTotpStep} < ${matchedStep})`,
        ),
      )
      .returning({ id: mfaFactors.id });

    if (updated.length !== 1) {
      return { ok: false, error: INVALID_MFA_CODE_ERROR() };
    }

    return { ok: true };
  }

  private async recordFailedChallengeAttemptInTx(
    tx: Tx,
    challengeId: string,
    now: Date,
  ): Promise<void> {
    await tx
      .update(mfaChallenges)
      .set({
        attemptCount: sql`${mfaChallenges.attemptCount} + 1`,
        revokedAt: sql`CASE WHEN ${mfaChallenges.attemptCount} + 1 >= ${mfaChallenges.maxAttempts} THEN GREATEST(${now.toISOString()}::timestamptz, ${mfaChallenges.createdAt}) ELSE ${mfaChallenges.revokedAt} END`,
      })
      .where(and(eq(mfaChallenges.id, challengeId), isNull(mfaChallenges.consumedAt)));
  }

  private async enqueueMfaSecurityNoticeInTx(
    tx: Tx,
    input: { userId: string; idempotencyKey: string; eventTitle: string; summary: string },
  ): Promise<void> {
    const [primaryEmail] = await tx
      .select({ email: userEmails.email })
      .from(userEmails)
      .where(and(eq(userEmails.userId, input.userId), eq(userEmails.isPrimary, true)))
      .limit(1);

    if (!primaryEmail) return;

    await enqueueOutboxEvent(tx, {
      eventType: "auth.email.security_notice",
      idempotencyKey: input.idempotencyKey,
      payload: sealAuthOutboxEmailPayload({
        eventType: "auth.email.security_notice",
        idempotencyKey: input.idempotencyKey,
        sessionSecret: this.config.sessionSecret,
        outboxKeyRing: this.config.auth.outboxEncryption,
        content: buildSecurityNoticeEmailContent({
          recipientEmail: primaryEmail.email,
          eventTitle: input.eventTitle,
          summary: input.summary,
        }),
      }),
    });
  }
}
