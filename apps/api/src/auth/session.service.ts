import { HttpStatus } from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import {
  accountEnforcements,
  mfaFactors,
  roles,
  sessions,
  userAgeState,
  userEmails,
  userRoles,
  users,
  type AgeRestrictionsRecord,
  type StoredAgeProjection,
} from "@retro-social/db";
import {
  and,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  sql,
  STAFF_ROLE_KEYS,
  withTransaction,
  type Database,
  type DbHandle,
  type Tx,
} from "@retro-social/db/client";
import type { AccountStatus, AgeEligibility } from "@retro-social/shared";
import { deriveEffectiveRestrictionsFromActiveRows } from "../safety/moderation-policy.js";
import {
  AccountEligibilityService,
  type AccountEligibilityDecision,
  type AccountEligibilitySnapshot,
} from "./account-eligibility.service.js";
import { AuthApiError } from "./auth.errors.js";
import type { ActiveSessionView } from "./contracts/auth.contracts.js";
import { summarizeUserAgent } from "./redirect.js";
import { recordAuthSecurityEvent } from "./security-events.js";
import { TokenService, type SessionScope } from "./token.service.js";

export type SessionPrivilegeTier = "user" | "staff";

export interface SessionCreationMetadata {
  userId: string;
  sessionScope?: SessionScope;
  sessionPrivilegeTier?: SessionPrivilegeTier;
  mfaVerifiedAt?: Date | null;
  lastStepUpAt?: Date | null;
  ip: string | null;
  countryApprox: string | null;
  userAgent: string | null;
  requestId: string | null;
  /** Optional raw token from an incoming session cookie to revoke atomically (session fixation prevention). */
  rotateFromRawToken?: string | null;
  now?: Date;
}

export interface CreatedSessionResult {
  sessionId: string;
  rawToken: string;
  sessionScope: SessionScope;
  sessionPrivilegeTier: SessionPrivilegeTier;
  mfaVerifiedAt: Date | null;
  lastStepUpAt: Date | null;
  createdAt: Date;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
  lastReauthenticatedAt: Date;
  rotatedFromSessionId?: string;
}

export interface ValidatedSessionContext {
  sessionId: string;
  userId: string;
  sessionScope: SessionScope;
  sessionPrivilegeTier: SessionPrivilegeTier;
  mfaVerifiedAt: Date | null;
  lastStepUpAt: Date | null;
  isStaffAccount: boolean;
  hasVerifiedMfaFactor: boolean;
  createdAt: Date;
  lastSeenAt: Date;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
  lastReauthenticatedAt: Date;
  eligibility: AccountEligibilityDecision;
}

/**
 * Loads the complete live PostgreSQL eligibility snapshot for a user.
 * Never reads from cache or trusts stale session metadata.
 */
export async function loadLiveAccountEligibilitySnapshot(
  db: Database | Tx,
  userId: string,
  now: Date = new Date(),
): Promise<AccountEligibilitySnapshot | null> {
  // Automatically reconcile any elapsed temporary account enforcements so expired
  // temporary mutes/suspensions never linger while preserving all other active punishments.
  const expiredRows = await db
    .update(accountEnforcements)
    .set({ status: "expired", expiredAt: now, updatedAt: now })
    .where(
      and(
        eq(accountEnforcements.userId, userId),
        eq(accountEnforcements.status, "active"),
        isNotNull(accountEnforcements.endsAt),
        lte(accountEnforcements.endsAt, now),
      ),
    )
    .returning({ id: accountEnforcements.id });

  const [userRow] = await db
    .select({
      id: users.id,
      publicAccountId: users.publicAccountId,
      username: users.username,
      displayName: users.displayName,
      accountStatus: users.accountStatus,
      emailVerifiedAt: users.emailVerifiedAt,
      deletedAt: users.deletedAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!userRow) return null;

  if (expiredRows.length > 0) {
    const remainingActive = await db
      .select({
        id: accountEnforcements.id,
        enforcementType: accountEnforcements.enforcementType,
        violationCategory: accountEnforcements.violationCategory,
        severityClass: accountEnforcements.severityClass,
        policyReason: accountEnforcements.policyReason,
        decisionRef: accountEnforcements.decisionRef,
        appealEligible: accountEnforcements.appealEligible,
        startsAt: accountEnforcements.startsAt,
        endsAt: accountEnforcements.endsAt,
        capabilityRestrictions: accountEnforcements.capabilityRestrictions,
      })
      .from(accountEnforcements)
      .where(and(eq(accountEnforcements.userId, userId), eq(accountEnforcements.status, "active")));

    const currentStatus = userRow.accountStatus as AccountStatus;
    const isEnforcementManagedStatus =
      currentStatus === "active" ||
      currentStatus === "restricted" ||
      currentStatus === "suspended" ||
      currentStatus === "terminated";

    if (isEnforcementManagedStatus) {
      const derived = deriveEffectiveRestrictionsFromActiveRows(
        "active",
        remainingActive.map((r) => ({
          id: r.id,
          enforcementType: r.enforcementType as
            | "warning"
            | "temporary_mute"
            | "extended_mute"
            | "emergency_restriction"
            | "temporary_suspension"
            | "indefinite_suspension"
            | "account_termination",
          violationCategory: r.violationCategory,
          severityClass: r.severityClass,
          policyReason: r.policyReason,
          decisionRef: r.decisionRef,
          appealEligible: r.appealEligible,
          startsAt: r.startsAt.toISOString(),
          endsAt: r.endsAt ? r.endsAt.toISOString() : null,
          capabilityRestrictions: (r.capabilityRestrictions ?? {}) as Record<string, boolean>,
        })),
      );

      if (derived.derivedAccountStatus !== currentStatus) {
        await db
          .update(users)
          .set({ accountStatus: derived.derivedAccountStatus, updatedAt: now })
          .where(eq(users.id, userId));
        userRow.accountStatus = derived.derivedAccountStatus;
      }
    }
  }

  // Execute sequentially so calling inside a Drizzle/pg transaction (`tx`) NEVER pipelines
  // concurrent queries onto a single `pg.Client` connection.
  const [primaryEmail] = await db
    .select({ verifiedAt: userEmails.verifiedAt })
    .from(userEmails)
    .where(and(eq(userEmails.userId, userId), eq(userEmails.isPrimary, true)))
    .limit(1);

  const [ageRow] = await db
    .select({
      dateOfBirth: userAgeState.dateOfBirth,
      ageEligibility: userAgeState.ageEligibility,
      ageBand: userAgeState.ageBand,
      ageAssuranceStatus: userAgeState.ageAssuranceStatus,
      ageAssuranceConfidence: userAgeState.ageAssuranceConfidence,
      verifiedAssuranceRecordId: userAgeState.verifiedAssuranceRecordId,
      ageRestrictions: userAgeState.ageRestrictions,
      manualAgeLock: userAgeState.manualAgeLock,
    })
    .from(userAgeState)
    .where(eq(userAgeState.userId, userId))
    .limit(1);

  const activeMfaRows = await db
    .select({ id: mfaFactors.id, verifiedAt: mfaFactors.verifiedAt, required: mfaFactors.required })
    .from(mfaFactors)
    .where(
      and(
        eq(mfaFactors.userId, userId),
        isNull(mfaFactors.revokedAt),
        or(sql`${mfaFactors.verifiedAt} is not null`, eq(mfaFactors.required, true)),
      ),
    );

  const hasVerifiedMfaFactor = activeMfaRows.some((r) => r.verifiedAt !== null);

  const activeStaffRoleRows = await db
    .select({ id: userRoles.id })
    .from(userRoles)
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .where(
      and(
        eq(userRoles.userId, userId),
        isNull(userRoles.revokedAt),
        inArray(roles.key, [...STAFF_ROLE_KEYS]),
      ),
    )
    .limit(1);

  const storedAgeState: StoredAgeProjection | null = ageRow
    ? {
        dateOfBirth: ageRow.dateOfBirth,
        ageEligibility: ageRow.ageEligibility as AgeEligibility | "unresolved",
        ageBand: ageRow.ageBand as StoredAgeProjection["ageBand"],
        ageAssuranceStatus: ageRow.ageAssuranceStatus as StoredAgeProjection["ageAssuranceStatus"],
        ageAssuranceConfidence: ageRow.ageAssuranceConfidence,
        verifiedAssuranceRecordId: ageRow.verifiedAssuranceRecordId,
        ageRestrictions: ageRow.ageRestrictions as AgeRestrictionsRecord,
        manualAgeLock: ageRow.manualAgeLock,
      }
    : null;

  return {
    userId: userRow.id,
    publicAccountId: userRow.publicAccountId,
    username: userRow.username,
    displayName: userRow.displayName,
    accountStatus: userRow.accountStatus as AccountStatus,
    emailVerifiedAt: userRow.emailVerifiedAt,
    deletedAt: userRow.deletedAt,
    primaryEmailVerifiedAt: primaryEmail?.verifiedAt ?? null,
    ageState: storedAgeState,
    hasEnrolledMfaFactor: activeMfaRows.length > 0,
    hasVerifiedMfaFactor,
    isStaffAccount: activeStaffRoleRows.length > 0,
  };
}

/**
 * Authoritative PostgreSQL-backed opaque session manager.
 *
 * Consistency & revocation invariants:
 * - Zero session caching: every validation reads authoritative PostgreSQL session + live account state.
 * - Only SHA-256 hex token digests are stored; raw 256-bit tokens are never stored or logged.
 * - Concurrent sliding activity updates execute atomically with `WHERE revoked_at IS NULL AND
 *   idle_expires_at > now AND absolute_expires_at > now` and clamp `idle_expires_at` via
 *   `LEAST(absolute_expires_at, ...)` so concurrent activity can NEVER reactivate a revoked
 *   session or extend a session past `absolute_expires_at`.
 */
export class SessionService {
  private sessionRevokedHook:
    | ((event: { userId: string; sessionId?: string; reason: string }) => Promise<void> | void)
    | null = null;

  setSessionRevokedHook(
    hook: (event: { userId: string; sessionId?: string; reason: string }) => Promise<void> | void,
  ): void {
    this.sessionRevokedHook = hook;
  }

  async isSessionActiveById(
    sessionId: string,
    userId: string,
    now: Date = new Date(),
  ): Promise<boolean> {
    const [row] = await this.dbHandle.db
      .select({ id: sessions.id })
      .from(sessions)
      .where(
        and(
          eq(sessions.id, sessionId),
          eq(sessions.userId, userId),
          isNull(sessions.revokedAt),
          gt(sessions.idleExpiresAt, now),
          gt(sessions.absoluteExpiresAt, now),
        ),
      )
      .limit(1);
    return Boolean(row);
  }
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly tokenService: TokenService,
    private readonly eligibilityService: AccountEligibilityService,
    private readonly config: ServerConfig,
  ) {}

  get cookieMaxAgeSeconds(): number {
    return this.config.auth.sessions.absoluteTtlSeconds;
  }

  getCookieMaxAgeSecondsForTier(tier: SessionPrivilegeTier): number {
    return tier === "staff"
      ? this.config.auth.sessions.staffAbsoluteTtlSeconds
      : this.config.auth.sessions.absoluteTtlSeconds;
  }

  /**
   * Creates a new opaque session inside an existing transaction (used by login, MFA verify, and session rotation).
   * If `rotateFromRawToken` is supplied, revokes the prior session atomically to prevent session fixation.
   */
  async createSessionInTx(tx: Tx, input: SessionCreationMetadata): Promise<CreatedSessionResult> {
    const now = input.now ?? new Date();
    const sessionScope: SessionScope = input.sessionScope ?? "standard";
    const sessionPrivilegeTier: SessionPrivilegeTier = input.sessionPrivilegeTier ?? "user";
    const mfaVerifiedAt = input.mfaVerifiedAt ?? null;
    const lastStepUpAt = input.lastStepUpAt ?? null;

    if (sessionPrivilegeTier === "staff" && !mfaVerifiedAt) {
      throw new Error("Cannot issue a staff-tier session without verified MFA timestamp");
    }

    const { rawToken, tokenHash } = this.tokenService.generateOpaqueToken();

    const idleSeconds =
      sessionPrivilegeTier === "staff"
        ? this.config.auth.sessions.staffIdleTtlSeconds
        : this.config.auth.sessions.idleTtlSeconds;
    const absoluteSeconds =
      sessionPrivilegeTier === "staff"
        ? this.config.auth.sessions.staffAbsoluteTtlSeconds
        : this.config.auth.sessions.absoluteTtlSeconds;

    const absoluteExpiresAt = new Date(now.getTime() + absoluteSeconds * 1000);
    const idleExpiresAt = new Date(
      Math.min(now.getTime() + idleSeconds * 1000, absoluteExpiresAt.getTime()),
    );

    let rotatedFromSessionId: string | undefined;
    if (input.rotateFromRawToken) {
      const priorHash = this.tokenService.hashToken(input.rotateFromRawToken);
      const revokedPrior = await tx
        .update(sessions)
        .set({
          revokedAt: now,
          revokedReason: "session_rotated",
        })
        .where(and(eq(sessions.tokenHash, priorHash), isNull(sessions.revokedAt)))
        .returning({ id: sessions.id, userId: sessions.userId });

      if (revokedPrior[0]) {
        rotatedFromSessionId = revokedPrior[0].id;
        await recordAuthSecurityEvent(tx, {
          category: "auth.session.revoked",
          outcome: "success",
          userId: revokedPrior[0].userId,
          sessionId: revokedPrior[0].id,
          requestId: input.requestId,
          ip: input.ip,
          countryApprox: input.countryApprox,
          meta: {
            revokedSessionId: revokedPrior[0].id,
            reason: "session_rotated",
          },
        });
      }
    }

    const deviceSummary = summarizeUserAgent(input.userAgent);
    const boundedUa = input.userAgent ? input.userAgent.slice(0, 512) : null;

    const [created] = await tx
      .insert(sessions)
      .values({
        userId: input.userId,
        tokenHash,
        createdAt: now,
        lastSeenAt: now,
        idleExpiresAt,
        absoluteExpiresAt,
        lastReauthenticatedAt: now,
        sessionScope,
        sessionPrivilegeTier,
        mfaVerifiedAt,
        lastStepUpAt,
        ip: input.ip,
        userAgent: boundedUa,
        deviceSummary,
        countryApprox: input.countryApprox,
      })
      .returning({
        id: sessions.id,
        createdAt: sessions.createdAt,
        idleExpiresAt: sessions.idleExpiresAt,
        absoluteExpiresAt: sessions.absoluteExpiresAt,
        lastReauthenticatedAt: sessions.lastReauthenticatedAt,
      });

    if (!created) {
      throw new Error("Failed to persist new session");
    }

    await recordAuthSecurityEvent(tx, {
      category: "auth.session.created",
      outcome: "success",
      userId: input.userId,
      sessionId: created.id,
      requestId: input.requestId,
      ip: input.ip,
      countryApprox: input.countryApprox,
      meta: rotatedFromSessionId ? { sessionScope, rotatedFromSessionId } : { sessionScope },
    });

    return {
      sessionId: created.id,
      rawToken,
      sessionScope,
      sessionPrivilegeTier,
      mfaVerifiedAt,
      lastStepUpAt,
      createdAt: created.createdAt,
      idleExpiresAt: created.idleExpiresAt,
      absoluteExpiresAt: created.absoluteExpiresAt,
      lastReauthenticatedAt: created.lastReauthenticatedAt ?? created.createdAt,
      rotatedFromSessionId,
    };
  }

  /**
   * Authoritatively validates a raw session cookie token against PostgreSQL + live account eligibility.
   * Performs a bounded, throttled sliding activity update that CANNOT reactivate revoked sessions
   * or extend `idle_expires_at` past `absolute_expires_at`.
   */
  async validateSession(
    rawToken: string,
    options: { now?: Date; touchActivity?: boolean } = {},
  ): Promise<ValidatedSessionContext | null> {
    const now = options.now ?? new Date();
    const touchActivity = options.touchActivity ?? true;
    const tokenHash = this.tokenService.hashToken(rawToken);

    const [sessionRow] = await this.dbHandle.db
      .select({
        id: sessions.id,
        userId: sessions.userId,
        sessionScope: sessions.sessionScope,
        sessionPrivilegeTier: sessions.sessionPrivilegeTier,
        mfaVerifiedAt: sessions.mfaVerifiedAt,
        lastStepUpAt: sessions.lastStepUpAt,
        createdAt: sessions.createdAt,
        lastSeenAt: sessions.lastSeenAt,
        idleExpiresAt: sessions.idleExpiresAt,
        absoluteExpiresAt: sessions.absoluteExpiresAt,
        lastReauthenticatedAt: sessions.lastReauthenticatedAt,
        revokedAt: sessions.revokedAt,
      })
      .from(sessions)
      .where(eq(sessions.tokenHash, tokenHash))
      .limit(1);

    if (!sessionRow) return null;
    if (sessionRow.revokedAt !== null) return null;
    if (sessionRow.idleExpiresAt.getTime() <= now.getTime()) return null;
    if (sessionRow.absoluteExpiresAt.getTime() <= now.getTime()) return null;

    const snapshot = await loadLiveAccountEligibilitySnapshot(
      this.dbHandle.db,
      sessionRow.userId,
      now,
    );
    if (!snapshot) return null;

    const sessionPrivilegeTier = sessionRow.sessionPrivilegeTier as SessionPrivilegeTier;
    const hasVerifiedMfaFactor = Boolean(snapshot.hasVerifiedMfaFactor);

    // Staff-tier sessions MUST immediately become invalid when staff role or verified MFA is revoked.
    if (
      sessionPrivilegeTier === "staff" &&
      (!snapshot.isStaffAccount || !hasVerifiedMfaFactor || !sessionRow.mfaVerifiedAt)
    ) {
      await this.dbHandle.db
        .update(sessions)
        .set({
          revokedAt: sql`GREATEST(now(), ${sessions.createdAt})`,
          revokedReason: "staff_role_revoked",
        })
        .where(and(eq(sessions.id, sessionRow.id), isNull(sessions.revokedAt)));
      return null;
    }

    // MFA is satisfied ONLY when the session itself recorded `mfaVerifiedAt` AND an active verified factor exists.
    const mfaSatisfied = Boolean(sessionRow.mfaVerifiedAt && hasVerifiedMfaFactor);

    const sessionScope = sessionRow.sessionScope as SessionScope;
    const eligibility = await this.eligibilityService.evaluate(snapshot, now, sessionScope, {
      mfaSatisfied,
    });
    if (sessionScope === "restricted_appeals") {
      // Restricted appeal sessions are strictly isolated by AuthSessionGuard to `/v1/appeals/*`
      // and remain valid for restricted/suspended/terminated non-deleted accounts.
      if (snapshot.accountStatus === "deleted" || snapshot.deletedAt !== null) {
        return null;
      }
    } else if (!eligibility.allowStandardSession) {
      return null;
    }

    let effectiveLastSeenAt = sessionRow.lastSeenAt;
    let effectiveIdleExpiresAt = sessionRow.idleExpiresAt;

    const throttleMs = this.config.auth.sessions.lastSeenUpdateThrottleSeconds * 1000;
    const shouldTouch =
      touchActivity && now.getTime() - sessionRow.lastSeenAt.getTime() >= throttleMs;

    if (shouldTouch) {
      const idleTtlSeconds =
        sessionPrivilegeTier === "staff"
          ? this.config.auth.sessions.staffIdleTtlSeconds
          : this.config.auth.sessions.idleTtlSeconds;
      const candidateIdleExpiresAt = new Date(
        Math.min(now.getTime() + idleTtlSeconds * 1000, sessionRow.absoluteExpiresAt.getTime()),
      );
      const throttleCutoff = new Date(now.getTime() - throttleMs);

      // Atomic conditional update:
      // - `revoked_at IS NULL` guarantees a revoked session can NEVER be reactivated.
      // - `idle_expires_at > now AND absolute_expires_at > now` prevents resurrecting expired rows.
      // - `LEAST(absolute_expires_at, ...)` guarantees idle expiry NEVER exceeds absolute expiry.
      // - `GREATEST(last_seen_at, now)` keeps timestamps monotonic under concurrent requests.
      const updated = await this.dbHandle.db
        .update(sessions)
        .set({
          lastSeenAt: sql`GREATEST(${sessions.lastSeenAt}, ${now.toISOString()}::timestamptz)`,
          idleExpiresAt: sql`LEAST(${sessions.absoluteExpiresAt}, GREATEST(${sessions.idleExpiresAt}, ${candidateIdleExpiresAt.toISOString()}::timestamptz))`,
        })
        .where(
          and(
            eq(sessions.id, sessionRow.id),
            isNull(sessions.revokedAt),
            gt(sessions.idleExpiresAt, now),
            gt(sessions.absoluteExpiresAt, now),
            lte(sessions.lastSeenAt, throttleCutoff),
          ),
        )
        .returning({
          lastSeenAt: sessions.lastSeenAt,
          idleExpiresAt: sessions.idleExpiresAt,
        });

      if (updated[0]) {
        effectiveLastSeenAt = updated[0].lastSeenAt;
        effectiveIdleExpiresAt = updated[0].idleExpiresAt;
      } else {
        // Re-verify the session wasn't concurrently revoked during the activity window!
        const [recheck] = await this.dbHandle.db
          .select({
            revokedAt: sessions.revokedAt,
            idleExpiresAt: sessions.idleExpiresAt,
            absoluteExpiresAt: sessions.absoluteExpiresAt,
          })
          .from(sessions)
          .where(eq(sessions.id, sessionRow.id))
          .limit(1);

        if (
          !recheck ||
          recheck.revokedAt !== null ||
          recheck.idleExpiresAt.getTime() <= now.getTime() ||
          recheck.absoluteExpiresAt.getTime() <= now.getTime()
        ) {
          return null;
        }
      }
    }

    return {
      sessionId: sessionRow.id,
      userId: sessionRow.userId,
      sessionScope,
      sessionPrivilegeTier,
      mfaVerifiedAt: sessionRow.mfaVerifiedAt,
      lastStepUpAt: sessionRow.lastStepUpAt,
      isStaffAccount: snapshot.isStaffAccount,
      hasVerifiedMfaFactor,
      createdAt: sessionRow.createdAt,
      lastSeenAt: effectiveLastSeenAt,
      idleExpiresAt: effectiveIdleExpiresAt,
      absoluteExpiresAt: sessionRow.absoluteExpiresAt,
      lastReauthenticatedAt: sessionRow.lastReauthenticatedAt ?? sessionRow.createdAt,
      eligibility,
    };
  }

  /**
   * Look up an active, unrevoked session by raw cookie token without checking account eligibility.
   * Used exclusively by `POST /v1/auth/logout` so an authenticated user can still revoke an active
   * session token cleanly (after CSRF verification) even if account state changed.
   */
  async findActiveSessionForLogout(
    rawToken: string,
    now: Date = new Date(),
  ): Promise<{ sessionId: string; userId: string } | null> {
    const tokenHash = this.tokenService.hashToken(rawToken);
    const [row] = await this.dbHandle.db
      .select({
        id: sessions.id,
        userId: sessions.userId,
        revokedAt: sessions.revokedAt,
        idleExpiresAt: sessions.idleExpiresAt,
        absoluteExpiresAt: sessions.absoluteExpiresAt,
      })
      .from(sessions)
      .where(eq(sessions.tokenHash, tokenHash))
      .limit(1);

    if (!row || row.revokedAt !== null) return null;
    if (row.idleExpiresAt.getTime() <= now.getTime()) return null;
    if (row.absoluteExpiresAt.getTime() <= now.getTime()) return null;

    return { sessionId: row.id, userId: row.userId };
  }

  /**
   * Atomically revokes a single session owned by `userId` and records `auth.session.revoked`.
   * Returns `false` if the session does not exist, is already revoked, or belongs to another user.
   */
  async revokeOwnedSession(input: {
    userId: string;
    targetSessionId: string;
    actingSessionId: string | null;
    reason: "user_logout" | "user_revoked_device";
    requestId: string | null;
    ip: string | null;
    countryApprox: string | null;
    now?: Date;
  }): Promise<boolean> {
    const now = input.now ?? new Date();

    return withTransaction(this.dbHandle.db, async (tx) => {
      const revoked = await tx
        .update(sessions)
        .set({
          revokedAt: now,
          revokedReason: input.reason,
        })
        .where(
          and(
            eq(sessions.id, input.targetSessionId),
            eq(sessions.userId, input.userId),
            isNull(sessions.revokedAt),
          ),
        )
        .returning({ id: sessions.id });

      if (revoked.length === 0) {
        return false;
      }

      await recordAuthSecurityEvent(tx, {
        category: "auth.session.revoked",
        outcome: "success",
        userId: input.userId,
        sessionId: input.actingSessionId ?? input.targetSessionId,
        requestId: input.requestId,
        ip: input.ip,
        countryApprox: input.countryApprox,
        meta: {
          revokedSessionId: input.targetSessionId,
          reason: input.reason,
        },
      });

      return true;
    }).then(async (wasRevoked) => {
      if (wasRevoked && this.sessionRevokedHook) {
        await Promise.resolve(
          this.sessionRevokedHook({
            userId: input.userId,
            sessionId: input.targetSessionId,
            reason: input.reason,
          }),
        ).catch(() => {});
      }
      return wasRevoked;
    });
  }

  /**
   * Atomically revokes ALL active sessions for `userId` and records `auth.session.revoked_all`.
   */
  async revokeAllUserSessions(input: {
    userId: string;
    actingSessionId: string | null;
    reason:
      | "logout_all"
      | "password_changed"
      | "password_reset"
      | "account_suspended"
      | "account_terminated"
      | "security_incident";
    requestId: string | null;
    ip: string | null;
    countryApprox: string | null;
    now?: Date;
  }): Promise<number> {
    const now = input.now ?? new Date();

    return withTransaction(this.dbHandle.db, async (tx) => {
      const revoked = await tx
        .update(sessions)
        .set({
          revokedAt: now,
          revokedReason: input.reason,
        })
        .where(and(eq(sessions.userId, input.userId), isNull(sessions.revokedAt)))
        .returning({ id: sessions.id });

      const revokedCount = revoked.length;

      await recordAuthSecurityEvent(tx, {
        category: "auth.session.revoked_all",
        outcome: "success",
        userId: input.userId,
        sessionId: input.actingSessionId,
        requestId: input.requestId,
        ip: input.ip,
        countryApprox: input.countryApprox,
        meta: {
          revokedCount,
          reason: input.reason,
        },
      });

      return revokedCount;
    }).then(async (revokedCount) => {
      if (revokedCount > 0 && this.sessionRevokedHook) {
        await Promise.resolve(
          this.sessionRevokedHook({
            userId: input.userId,
            reason: input.reason,
          }),
        ).catch(() => {});
      }
      return revokedCount;
    });
  }

  /**
   * Lists ONLY safe, user-facing active session metadata owned by `userId`.
   * Never exposes token hashes, raw tokens, raw IPs, raw User-Agent strings, or other users' sessions.
   */
  async listActiveSessions(
    userId: string,
    currentSessionId: string,
    now: Date = new Date(),
  ): Promise<ActiveSessionView[]> {
    const rows = await this.dbHandle.db
      .select({
        id: sessions.id,
        sessionScope: sessions.sessionScope,
        deviceSummary: sessions.deviceSummary,
        countryApprox: sessions.countryApprox,
        createdAt: sessions.createdAt,
        lastSeenAt: sessions.lastSeenAt,
        idleExpiresAt: sessions.idleExpiresAt,
      })
      .from(sessions)
      .where(
        and(
          eq(sessions.userId, userId),
          isNull(sessions.revokedAt),
          gt(sessions.idleExpiresAt, now),
          gt(sessions.absoluteExpiresAt, now),
        ),
      )
      .orderBy(desc(sessions.createdAt))
      .limit(50);

    return rows.map((row) => ({
      id: row.id,
      isCurrent: row.id === currentSessionId,
      scope: row.sessionScope as SessionScope,
      deviceSummary: row.deviceSummary ?? "Unknown browser",
      countryApprox: row.countryApprox ?? null,
      createdAt: row.createdAt.toISOString(),
      lastSeenAt: row.lastSeenAt.toISOString(),
      idleExpiresAt: row.idleExpiresAt.toISOString(),
    }));
  }

  /**
   * Enforces ownership when deleting a specific session ID (404 on missing or cross-account ID).
   */
  async revokeOwnedSessionOrThrow(input: {
    userId: string;
    targetSessionId: string;
    actingSessionId: string;
    requestId: string | null;
    ip: string | null;
    countryApprox: string | null;
  }): Promise<void> {
    const revoked = await this.revokeOwnedSession({
      ...input,
      reason: "user_revoked_device",
    });
    if (!revoked) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "SESSION_NOT_FOUND",
        message: "Active session not found.",
      });
    }
  }
}
