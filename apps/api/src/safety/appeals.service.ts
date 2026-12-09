import { HttpStatus } from "@nestjs/common";
import type { ServerConfig } from "@retro-social/config";
import {
  accountAppeals,
  accountEnforcements,
  credentials,
  roles,
  userEmails,
  userRoles,
  users,
} from "@retro-social/db";
import {
  and,
  buildAppealDecisionEmailContent,
  desc,
  enqueueOutboxEvent,
  eq,
  isNull,
  recordAuditLog,
  ROLE_KEYS,
  sealAuthOutboxEmailPayload,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import { AuthApiError } from "../auth/auth.errors.js";
import { CsrfService } from "../auth/csrf.service.js";
import { classifyLoginIdentifier } from "../auth/identity-policy.js";
import { PasswordService } from "../auth/password.service.js";
import { AuthRateLimitService, type RateLimitRequestScope } from "../auth/rate-limit.service.js";
import { recordAuthSecurityEvent } from "../auth/security-events.js";
import { SessionService, type ValidatedSessionContext } from "../auth/session.service.js";
import { RbacService, type RbacRequestContext } from "../rbac/rbac.service.js";
import { AccountEnforcementService } from "./account-enforcement.service.js";

const GENERIC_APPEAL_AUTH_ERROR = () =>
  new AuthApiError({
    statusCode: HttpStatus.UNAUTHORIZED,
    code: "INVALID_CREDENTIALS",
    message: "Invalid username, email, or password.",
  });

export class AppealsService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly config: ServerConfig,
    private readonly passwordService: PasswordService,
    private readonly rateLimitService: AuthRateLimitService,
    private readonly sessionService: SessionService,
    private readonly csrfService: CsrfService,
    private readonly rbacService: RbacService,
    private readonly enforcementService: AccountEnforcementService,
  ) {}

  /**
   * Restricted appeal authentication surface.
   * Explicitly separated from ordinary `standard` authenticated sessions:
   * - Issues STRICTLY `sessionScope: "restricted_appeals"` + `sessionPrivilegeTier: "user"`.
   * - Allowed ONLY for accounts holding at least one active appeal-eligible enforcement action.
   * - NEVER grants ordinary platform access or staff privileges.
   */
  async authenticateForRestrictedAppeal(
    input: { identifier: string; password: string },
    ctx: {
      ip: string;
      countryApprox: string | null;
      userAgent: string | null;
      requestId: string;
      existingSessionRawToken?: string | null;
      requestScope: RateLimitRequestScope;
    },
    now: Date = new Date(),
  ): Promise<{
    rawSessionToken: string;
    cookieMaxAgeSeconds: number;
    response: {
      authenticated: true;
      sessionScope: "restricted_appeals";
      csrfToken: string;
      accountStatus: string;
      appealableEnforcements: Array<{
        id: string;
        enforcementType: string;
        policyReason: string;
        decisionRef: string;
        startsAt: string;
        endsAt: string | null;
      }>;
    };
  }> {
    const classified = classifyLoginIdentifier(input.identifier);
    if (!classified) {
      throw GENERIC_APPEAL_AUTH_ERROR();
    }
    const isEmail = classified.kind === "email";
    const normalizedIdentifier = classified.normalized;

    const rateDecision = await this.rateLimitService.consumeControl(
      "login",
      { ip: ctx.ip, normalizedIdentifier },
      { requestScope: ctx.requestScope },
    );
    if (!rateDecision.allowed) {
      throw new AuthApiError({
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        code: "RATE_LIMITED",
        message: "Too many login attempts. Please wait before trying again.",
        retryAfterSeconds: rateDecision.retryAfterSeconds,
      });
    }

    let userId: string | null = null;
    if (isEmail) {
      const [row] = await this.dbHandle.db
        .select({ userId: userEmails.userId })
        .from(userEmails)
        .where(
          and(eq(userEmails.emailNormalized, normalizedIdentifier), eq(userEmails.isPrimary, true)),
        )
        .limit(1);
      userId = row?.userId ?? null;
    } else {
      const [row] = await this.dbHandle.db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.usernameNormalized, normalizedIdentifier))
        .limit(1);
      userId = row?.id ?? null;
    }

    if (!userId) {
      await this.passwordService.verifyDummy(input.password);
      throw GENERIC_APPEAL_AUTH_ERROR();
    }

    const [cred] = await this.dbHandle.db
      .select({
        passwordHash: credentials.passwordHash,
        passwordAlgo: credentials.passwordAlgo,
      })
      .from(credentials)
      .where(eq(credentials.userId, userId))
      .limit(1);

    if (!cred) {
      await this.passwordService.verifyDummy(input.password);
      throw GENERIC_APPEAL_AUTH_ERROR();
    }

    const passwordAlgo = cred.passwordAlgo === "argon2id" ? "argon2id" : "synthetic_disabled";
    const verifyRes = await this.passwordService.verifyPassword(
      input.password,
      passwordAlgo,
      cred.passwordHash,
    );
    if (!verifyRes.valid) {
      throw GENERIC_APPEAL_AUTH_ERROR();
    }

    return withTransaction(this.dbHandle.db, async (tx) => {
      const reconciled = await this.enforcementService.reconcileEffectiveRestrictionsInTx(
        tx,
        userId,
        now,
      );

      if (reconciled.restrictions.derivedAccountStatus === "deleted") {
        throw GENERIC_APPEAL_AUTH_ERROR();
      }

      const appealable = reconciled.restrictions.activeEnforcements.filter((e) => e.appealEligible);
      if (appealable.length === 0) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "NO_APPEALABLE_ENFORCEMENT",
          message: "There are no active appeal-eligible enforcement actions on this account.",
        });
      }

      const createdSession = await this.sessionService.createSessionInTx(tx, {
        userId,
        sessionScope: "restricted_appeals",
        sessionPrivilegeTier: "user",
        mfaVerifiedAt: null,
        lastStepUpAt: null,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        userAgent: ctx.userAgent,
        requestId: ctx.requestId,
        rotateFromRawToken: ctx.existingSessionRawToken,
        now,
      });

      await recordAuthSecurityEvent(tx, {
        category: "auth.session.created",
        outcome: "success",
        userId,
        sessionId: createdSession.sessionId,
        requestId: ctx.requestId,
        ip: ctx.ip,
        countryApprox: ctx.countryApprox,
        meta: {
          sessionScope: "restricted_appeals",
          ...(createdSession.rotatedFromSessionId
            ? { rotatedFromSessionId: createdSession.rotatedFromSessionId }
            : {}),
        },
      });

      return {
        rawSessionToken: createdSession.rawToken,
        cookieMaxAgeSeconds: this.config.auth.sessions.restrictedAbsoluteTtlSeconds,
        response: {
          authenticated: true as const,
          sessionScope: "restricted_appeals" as const,
          csrfToken: this.csrfService.generateTokenForSession(createdSession.sessionId),
          accountStatus: reconciled.restrictions.derivedAccountStatus,
          appealableEnforcements: appealable.map((e) => ({
            id: e.id,
            enforcementType: e.enforcementType,
            policyReason: e.policyReason,
            decisionRef: e.decisionRef,
            startsAt: e.startsAt,
            endsAt: e.endsAt,
          })),
        },
      };
    });
  }

  /**
   * Submits an appeal for one specific active, appeal-eligible enforcement owned by the caller.
   * Accepts both `restricted_appeals` sessions (for suspended/terminated users) and `standard` sessions (for muted/warned users).
   */
  async submitAppeal(
    session: ValidatedSessionContext,
    input: { enforcementId: string; statement: string },
    ctx: { requestId: string },
    now: Date = new Date(),
  ) {
    const cleanStatement = input.statement.trim();
    if (cleanStatement.length < 10 || cleanStatement.length > 4000) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_APPEAL_STATEMENT",
        message: "Appeal statement must be between 10 and 4000 characters.",
      });
    }

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [enforcement] = await tx
        .select()
        .from(accountEnforcements)
        .where(
          and(
            eq(accountEnforcements.id, input.enforcementId),
            eq(accountEnforcements.userId, session.userId),
          ),
        )
        .for("update");

      if (!enforcement) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "ENFORCEMENT_NOT_FOUND",
          message: "Enforcement record not found for your account.",
        });
      }

      if (enforcement.status !== "active") {
        throw new AuthApiError({
          statusCode: HttpStatus.CONFLICT,
          code: "ENFORCEMENT_NOT_ACTIVE",
          message: "Only active enforcement actions can be appealed.",
        });
      }

      if (!enforcement.appealEligible) {
        throw new AuthApiError({
          statusCode: HttpStatus.FORBIDDEN,
          code: "APPEAL_NOT_ELIGIBLE",
          message: "This enforcement action is not eligible for appeal.",
        });
      }

      const [existingOpen] = await tx
        .select({ id: accountAppeals.id })
        .from(accountAppeals)
        .where(
          and(
            eq(accountAppeals.enforcementId, enforcement.id),
            eq(accountAppeals.userId, session.userId),
          ),
        )
        .limit(1);

      if (existingOpen) {
        // Check if it is open (`submitted` or `under_review`)
        const [stillOpen] = await tx
          .select({ id: accountAppeals.id, status: accountAppeals.status })
          .from(accountAppeals)
          .where(eq(accountAppeals.enforcementId, enforcement.id))
          .orderBy(desc(accountAppeals.createdAt))
          .limit(1);
        if (
          stillOpen &&
          (stillOpen.status === "submitted" || stillOpen.status === "under_review")
        ) {
          throw new AuthApiError({
            statusCode: HttpStatus.CONFLICT,
            code: "APPEAL_ALREADY_PENDING",
            message: "An appeal for this enforcement action is already under review.",
          });
        }
      }

      const [created] = await tx
        .insert(accountAppeals)
        .values({
          userId: session.userId,
          enforcementId: enforcement.id,
          caseId: enforcement.caseId,
          status: "submitted",
          statement: cleanStatement,
          independentReviewRequired: true,
          contentRestorationEligibility: "deferred_future_phase",
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      await recordAuditLog(tx, {
        category: "appeals.submitted",
        outcome: "success",
        actorUserId: session.userId,
        targetUserId: session.userId,
        requestId: ctx.requestId,
        sourceContext: "api:appeal-submit",
        meta: {
          appealId: created!.id,
          enforcementId: enforcement.id,
          decisionRef: enforcement.decisionRef,
        },
      });

      return {
        id: created!.id,
        enforcementId: created!.enforcementId,
        decisionRef: enforcement.decisionRef,
        status: created!.status,
        contentRestorationEligibility: created!.contentRestorationEligibility,
        createdAt: created!.createdAt.toISOString(),
      };
    });
  }

  /**
   * Privacy-filtered self view for an appealing user: NEVER exposes reporter identities,
   * internal reviewer notes, or confidential investigation evidence.
   */
  async listOwnAppeals(session: ValidatedSessionContext) {
    const activeEnforcements = await this.enforcementService.listEnforcements({
      userId: session.userId,
      limit: 50,
      offset: 0,
    });

    const appeals = await this.dbHandle.db
      .select()
      .from(accountAppeals)
      .where(eq(accountAppeals.userId, session.userId))
      .orderBy(desc(accountAppeals.createdAt));

    return {
      sessionScope: session.sessionScope,
      enforcements: activeEnforcements.map((e) => ({
        id: e.id,
        enforcementType: e.enforcementType,
        status: e.status,
        policyReason: e.policyReason,
        safeEvidenceSummary: e.safeEvidenceSummary,
        decisionRef: e.decisionRef,
        appealEligible: e.appealEligible,
        startsAt: e.startsAt,
        endsAt: e.endsAt,
      })),
      appeals: appeals.map((a) => ({
        id: a.id,
        enforcementId: a.enforcementId,
        status: a.status,
        statement: a.statement,
        decisionReason: a.decisionReason,
        decidedAt: a.decidedAt?.toISOString() ?? null,
        contentRestorationEligibility: a.contentRestorationEligibility,
        createdAt: a.createdAt.toISOString(),
      })),
    };
  }

  async listAppealsForAdmin(
    actorSession: ValidatedSessionContext,
    filters: { status?: string; limit: number; offset: number },
    ctx: RbacRequestContext,
  ) {
    await this.rbacService.assertAuthorized(actorSession, { permission: "reports.queue" }, ctx);

    const rows = await this.dbHandle.db
      .select({
        appeal: accountAppeals,
        enforcementType: accountEnforcements.enforcementType,
        decisionRef: accountEnforcements.decisionRef,
        issuedByUserId: accountEnforcements.issuedByUserId,
        enforcementStatus: accountEnforcements.status,
        username: users.username,
      })
      .from(accountAppeals)
      .innerJoin(accountEnforcements, eq(accountAppeals.enforcementId, accountEnforcements.id))
      .innerJoin(users, eq(accountAppeals.userId, users.id))
      .where(filters.status ? eq(accountAppeals.status, filters.status) : undefined)
      .orderBy(desc(accountAppeals.createdAt))
      .limit(Math.min(100, Math.max(1, filters.limit)))
      .offset(Math.max(0, filters.offset));

    return rows.map((r) => ({
      id: r.appeal.id,
      userId: r.appeal.userId,
      username: r.username,
      enforcementId: r.appeal.enforcementId,
      enforcementType: r.enforcementType,
      enforcementStatus: r.enforcementStatus,
      decisionRef: r.decisionRef,
      issuedByUserId: r.issuedByUserId,
      status: r.appeal.status,
      statement: r.appeal.statement,
      assignedReviewerId: r.appeal.assignedReviewerId,
      decidedByUserId: r.appeal.decidedByUserId,
      decisionReason: r.appeal.decisionReason,
      decidedAt: r.appeal.decidedAt?.toISOString() ?? null,
      independentReviewRequired: r.appeal.independentReviewRequired,
      contentRestorationEligibility: r.appeal.contentRestorationEligibility,
      createdAt: r.appeal.createdAt.toISOString(),
    }));
  }

  async assignAppeal(
    actorSession: ValidatedSessionContext,
    input: { appealId: string; reviewerUserId: string },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actorSession,
      { permission: "reports.queue" },
      ctx,
      now,
    );

    return withTransaction(this.dbHandle.db, async (tx) => {
      const reviewerSnap = await this.rbacService.getLiveAuthorizationSnapshot(
        tx,
        input.reviewerUserId,
      );
      if (!reviewerSnap.isStaff) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "INVALID_REVIEWER",
          message: "Assigned appeal reviewer must be an active staff account.",
        });
      }

      const [updated] = await tx
        .update(accountAppeals)
        .set({
          assignedReviewerId: input.reviewerUserId,
          status: "under_review",
          updatedAt: now,
        })
        .where(eq(accountAppeals.id, input.appealId))
        .returning();

      if (!updated) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "APPEAL_NOT_FOUND",
          message: "Appeal not found.",
        });
      }

      return {
        id: updated.id,
        status: updated.status,
        assignedReviewerId: updated.assignedReviewerId,
      };
    });
  }

  /**
   * Decides an open appeal (`accepted` or `rejected`).
   * - Requires `punishments.reverse` (or `punishments.restore_account` for terminations) + recent MFA step-up.
   * - Enforces independent review (`decider !== enforcement.issuedByUserId`) unless solo-owner fallback is audited.
   * - Accepting reverses ONLY the appealed enforcement record and preserves all other active punishments!
   */
  async decideAppeal(
    actorSession: ValidatedSessionContext,
    input: {
      appealId: string;
      decision: "accepted" | "rejected";
      decisionReason: string;
    },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    const cleanReason = input.decisionReason.trim();
    if (cleanReason.length < 5 || cleanReason.length > 1000) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_DECISION_REASON",
        message: "A documented decision reason (5-1000 characters) is required.",
      });
    }

    const [precheck] = await this.dbHandle.db
      .select({
        appealId: accountAppeals.id,
        userId: accountAppeals.userId,
        enforcementType: accountEnforcements.enforcementType,
      })
      .from(accountAppeals)
      .innerJoin(accountEnforcements, eq(accountAppeals.enforcementId, accountEnforcements.id))
      .where(eq(accountAppeals.id, input.appealId))
      .limit(1);

    if (!precheck) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "APPEAL_NOT_FOUND",
        message: "Appeal not found.",
      });
    }

    if (precheck.userId === actorSession.userId) {
      throw new AuthApiError({
        statusCode: HttpStatus.FORBIDDEN,
        code: "SELF_APPEAL_DECISION_FORBIDDEN",
        message: "Staff members cannot decide appeals for their own account.",
      });
    }

    const requiredPermission =
      precheck.enforcementType === "account_termination" && input.decision === "accepted"
        ? "punishments.restore_account"
        : "punishments.reverse";

    const actorAuth = await this.rbacService.assertAuthorized(
      actorSession,
      { permission: requiredPermission, requireStepUp: true },
      ctx,
      now,
    );

    return withTransaction(this.dbHandle.db, async (tx) => {
      const [appeal] = await tx
        .select()
        .from(accountAppeals)
        .where(eq(accountAppeals.id, input.appealId))
        .for("update");

      if (!appeal) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "APPEAL_NOT_FOUND",
          message: "Appeal not found.",
        });
      }

      if (appeal.status !== "submitted" && appeal.status !== "under_review") {
        throw new AuthApiError({
          statusCode: HttpStatus.CONFLICT,
          code: "APPEAL_ALREADY_DECIDED",
          message: `Appeal has already been ${appeal.status}.`,
        });
      }

      const [enforcement] = await tx
        .select()
        .from(accountEnforcements)
        .where(eq(accountEnforcements.id, appeal.enforcementId))
        .for("update");

      if (!enforcement) {
        throw new AuthApiError({
          statusCode: HttpStatus.NOT_FOUND,
          code: "ENFORCEMENT_NOT_FOUND",
          message: "Associated enforcement not found.",
        });
      }

      // Independent review check: issuing staff member cannot decide their own enforcement appeal
      // unless they are the sole active Owner AND no other active reviewer with reversal rights exists.
      let soleOwnerFallbackUsed = false;
      if (appeal.independentReviewRequired && enforcement.issuedByUserId === actorSession.userId) {
        const actorIsOwner = actorAuth.roleKeys.includes(ROLE_KEYS.owner);
        const otherActiveOwners = await tx
          .select({ userId: userRoles.userId })
          .from(userRoles)
          .innerJoin(roles, eq(userRoles.roleId, roles.id))
          .where(and(eq(roles.key, ROLE_KEYS.owner), isNull(userRoles.revokedAt)));
        const activeStaffCountRows = await tx
          .select({ userId: userRoles.userId })
          .from(userRoles)
          .innerJoin(roles, eq(userRoles.roleId, roles.id))
          .where(isNull(userRoles.revokedAt));
        const distinctOtherStaff = new Set(
          activeStaffCountRows
            .map((r) => r.userId)
            .filter((uid) => uid !== actorSession.userId && uid !== appeal.userId),
        );

        if (actorIsOwner && otherActiveOwners.length === 1 && distinctOtherStaff.size === 0) {
          soleOwnerFallbackUsed = true;
        } else {
          throw new AuthApiError({
            statusCode: HttpStatus.FORBIDDEN,
            code: "INDEPENDENT_REVIEWER_REQUIRED",
            message:
              "An independent staff reviewer who did not issue the original enforcement must decide this appeal.",
          });
        }
      }

      let remainingActiveRestrictions = 0;
      let derivedAccountStatus: string | undefined;

      if (input.decision === "accepted") {
        const reversed = await this.enforcementService.reverseEnforcementInTx(tx, {
          enforcementId: enforcement.id,
          actorUserId: actorSession.userId,
          reversalReason: `Appeal accepted: ${cleanReason}`,
          requestId: ctx.requestId,
          sourceContext: "api:appeal-accept",
          skipEmailNotice: true,
          now,
        });
        remainingActiveRestrictions = reversed.effectiveRestrictions.activeEnforcements.length;
        derivedAccountStatus = reversed.effectiveRestrictions.derivedAccountStatus;
      } else {
        const reconciled = await this.enforcementService.reconcileEffectiveRestrictionsInTx(
          tx,
          appeal.userId,
          now,
        );
        remainingActiveRestrictions = reconciled.restrictions.activeEnforcements.length;
        derivedAccountStatus = reconciled.restrictions.derivedAccountStatus;
      }

      const [updatedAppeal] = await tx
        .update(accountAppeals)
        .set({
          status: input.decision,
          decidedByUserId: actorSession.userId,
          decisionReason: cleanReason,
          decidedAt: now,
          contentRestorationEligibility:
            input.decision === "accepted" ? "deferred_future_phase" : "not_applicable",
          updatedAt: now,
        })
        .where(eq(accountAppeals.id, appeal.id))
        .returning();

      // Queue safe encrypted appeal decision email (no internal notes, no reporter identities).
      const [primaryEmail] = await tx
        .select({ email: userEmails.email })
        .from(userEmails)
        .where(and(eq(userEmails.userId, appeal.userId), eq(userEmails.isPrimary, true)))
        .limit(1);

      if (primaryEmail) {
        const idempotencyKey = `appeal-decision:${appeal.id}`;
        await enqueueOutboxEvent(tx, {
          eventType: "auth.email.appeal_decision",
          idempotencyKey,
          payload: sealAuthOutboxEmailPayload({
            eventType: "auth.email.appeal_decision",
            idempotencyKey,
            sessionSecret: this.config.sessionSecret,
            outboxKeyRing: this.config.auth.outboxEncryption,
            content: buildAppealDecisionEmailContent({
              recipientEmail: primaryEmail.email,
              outcome: input.decision,
              decisionRef: enforcement.decisionRef,
              enforcementType: enforcement.enforcementType,
              decisionReason: cleanReason,
              remainingActiveRestrictions,
            }),
          }),
        });
      }

      await recordAuditLog(tx, {
        category: `appeals.${input.decision}`,
        outcome: "success",
        actorUserId: actorSession.userId,
        targetUserId: appeal.userId,
        requestId: ctx.requestId,
        sourceContext: "api:appeal-decide",
        meta: {
          appealId: appeal.id,
          enforcementId: enforcement.id,
          decisionRef: enforcement.decisionRef,
          remainingActiveRestrictions,
          derivedAccountStatus,
          soleOwnerFallbackUsed,
        },
      });

      return {
        id: updatedAppeal!.id,
        status: updatedAppeal!.status,
        enforcementId: enforcement.id,
        decisionRef: enforcement.decisionRef,
        remainingActiveRestrictions,
        derivedAccountStatus,
        contentRestorationEligibility: updatedAppeal!.contentRestorationEligibility,
        decidedAt: updatedAppeal!.decidedAt!.toISOString(),
      };
    });
  }
}
