import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ageAssuranceRecords,
  auditLogs,
  evaluateAgeState,
  mfaFactors,
  outboxEvents,
  platformConfigRevisions,
  rolePermissions,
  roles,
  seoSiteSettings,
  sessions,
  staffInvites,
  userAgeState,
  userEmails,
  userRoles,
  users,
} from "@retro-social/db";
import { and, createDb, eq, seedRbacCatalogue, type DbHandle } from "@retro-social/db/client";
import { hashTokenSha256 } from "@retro-social/db";
import {
  buildRoleConnectionString,
  DATABASE_ROLES,
  provisionDatabaseRoles,
} from "@retro-social/db/roles";
import {
  createMigratedTestDb,
  requireDisposableTestDatabaseUrl,
  truncateAllAppTables,
} from "@retro-social/db/test-utils";
import type { ValidatedSessionContext } from "../../auth/session.service.js";
import { RbacService, type RbacRequestContext } from "../../rbac/rbac.service.js";
import { ANALYTICS_MIN_COHORT, AnalyticsService, buildCountMetric } from "./analytics.service.js";
import { CreatorsService } from "./creators.service.js";
import { CriticalIncidentsService } from "./critical-incidents.service.js";
import { isBlockedConfigIdentifier, PlatformConfigService } from "./platform-config.service.js";
import { SeoAdminService } from "./seo-admin.service.js";
import { StaffInvitesService } from "./staff-invites.service.js";

const TEST_DB_URL = process.env.TEST_DATABASE_URL;
const describeDb = TEST_DB_URL ? describe : describe.skip;

const CTX: RbacRequestContext = { ip: "127.0.0.1", countryApprox: null, requestId: "phase11-test" };

describeDb("Phase 11 admin expansion integration (real PostgreSQL)", () => {
  let adminHandle: DbHandle;
  let dbHandle: DbHandle;
  let rbac: RbacService;
  let incidents: CriticalIncidentsService;
  let creators: CreatorsService;
  let analytics: AnalyticsService;
  let seo: SeoAdminService;
  let invites: StaffInvitesService;
  let platformConfig: PlatformConfigService;

  let adminUserId: string;
  let secondAdminUserId: string;
  let moderatorUserId: string;
  let supportAgentUserId: string;
  let analystUserId: string;
  let contentManagerUserId: string;
  let creatorTargetUserId: string;

  async function createUser(username: string, opts: { adult?: boolean } = {}): Promise<string> {
    const id = randomUUID();
    const now = new Date();
    await adminHandle.db.insert(users).values({
      id,
      username,
      usernameNormalized: username.toLowerCase(),
      displayName: username,
      accountStatus: "active",
      emailVerifiedAt: now,
    });
    await adminHandle.db.insert(userEmails).values({
      userId: id,
      email: `${username}@example.test`,
      emailNormalized: `${username.toLowerCase()}@example.test`,
      isPrimary: true,
      createdAt: now,
      updatedAt: now,
      verifiedAt: now,
    });
    if (opts.adult) {
      const [assurance] = await adminHandle.db
        .insert(ageAssuranceRecords)
        .values({
          userId: id,
          provider: "synthetic_local",
          status: "verified",
          confidence: 99,
          evidenceMeta: { test: true },
        })
        .returning({ id: ageAssuranceRecords.id });
      const evaluated = evaluateAgeState({
        dateOfBirth: "1990-05-15",
        ageAssuranceStatus: "verified",
        ageAssuranceConfidence: 99,
        verifiedAssuranceRecordId: assurance!.id,
        asOfDate: new Date(),
      });
      await adminHandle.db.insert(userAgeState).values({
        userId: id,
        dateOfBirth: "1990-05-15",
        ageBand: evaluated.ageBand,
        ageEligibility: evaluated.ageEligibility,
        ageAssuranceStatus: evaluated.ageAssuranceStatus,
        ageAssuranceConfidence: 99,
        verifiedAssuranceRecordId: assurance!.id,
        ageRestrictions: evaluated.ageRestrictions,
      });
    }
    return id;
  }

  async function grantRole(userId: string, roleKey: string): Promise<void> {
    const [role] = await adminHandle.db.select().from(roles).where(eq(roles.key, roleKey)).limit(1);
    expect(role).toBeTruthy();
    await adminHandle.db
      .insert(userRoles)
      .values({ userId, roleId: role!.id, assignedByUserId: userId })
      .onConflictDoNothing();
  }

  /** Faked, already-validated staff session (RBAC re-checks roles/permissions live in PostgreSQL). */
  function staffSession(userId: string, opts: { stepUp?: boolean } = {}): ValidatedSessionContext {
    const now = new Date();
    return {
      sessionId: randomUUID(),
      userId,
      sessionScope: "standard",
      sessionPrivilegeTier: "staff",
      mfaVerifiedAt: now,
      lastStepUpAt: opts.stepUp === false ? null : now,
      isStaffAccount: true,
      hasVerifiedMfaFactor: true,
      createdAt: now,
      lastSeenAt: now,
      idleExpiresAt: new Date(now.getTime() + 3_600_000),
      absoluteExpiresAt: new Date(now.getTime() + 7_200_000),
      lastReauthenticatedAt: now,
    } as unknown as ValidatedSessionContext;
  }

  beforeAll(async () => {
    const adminUrl = requireDisposableTestDatabaseUrl();
    adminHandle = await createMigratedTestDb(adminUrl);
    const rolePassword = "phase11_admin_test_role_password_2026";
    await provisionDatabaseRoles(adminUrl, { rolePassword });
    await truncateAllAppTables(adminHandle);
    await seedRbacCatalogue(adminHandle.db);

    dbHandle = createDb({
      connectionString: buildRoleConnectionString(
        adminUrl,
        DATABASE_ROLES.apiRuntime,
        rolePassword,
      ),
    });

    const suffix = Date.now().toString(36);
    adminUserId = await createUser(`p11_admin_${suffix}`, { adult: true });
    secondAdminUserId = await createUser(`p11_admin2_${suffix}`, { adult: true });
    moderatorUserId = await createUser(`p11_mod_${suffix}`, { adult: true });
    supportAgentUserId = await createUser(`p11_support_${suffix}`, { adult: true });
    analystUserId = await createUser(`p11_analyst_${suffix}`, { adult: true });
    contentManagerUserId = await createUser(`p11_content_${suffix}`, { adult: true });
    creatorTargetUserId = await createUser(`p11_creator_${suffix}`, { adult: true });

    await grantRole(adminUserId, "admin");
    await grantRole(secondAdminUserId, "admin");
    await grantRole(moderatorUserId, "moderator");
    await grantRole(supportAgentUserId, "support_agent");
    await grantRole(analystUserId, "business_analyst");
    await grantRole(contentManagerUserId, "content_manager");

    rbac = new RbacService(dbHandle, {
      auth: { sessions: { staffStepUpWindowSeconds: 600 } },
    } as never);
    incidents = new CriticalIncidentsService(dbHandle, rbac);
    creators = new CreatorsService(dbHandle, rbac);
    analytics = new AnalyticsService(dbHandle, rbac);
    seo = new SeoAdminService(dbHandle, rbac);
    invites = new StaffInvitesService(dbHandle, rbac);
    platformConfig = new PlatformConfigService(dbHandle, rbac);
  }, 180_000);

  afterAll(async () => {
    await dbHandle?.close();
    await adminHandle?.close();
  });

  // ---------------------------------------------------------------------------------------------
  it("incident lifecycle: create, assign, legal status (record-only), resolve, with timeline + local alert outbox", async () => {
    const actor = staffSession(adminUserId);
    const created = await incidents.createIncident(
      actor,
      {
        severity: "high",
        classification: "platform_abuse",
        title: "Coordinated abuse pattern under review",
        summary: "Multiple accounts show a coordinated harassment pattern; triage requested.",
      },
      CTX,
    );
    expect(created.incidentRef).toMatch(/^INC-\d{4}-[A-Z0-9]{6}$/);
    expect(created.status).toBe("open");
    expect(created.legalReporting.externalSubmission).toBe("never_automated");

    const assigned = await incidents.assignIncident(
      actor,
      created.id,
      { assigneeUserId: moderatorUserId, reason: "Moderator on duty to triage this incident." },
      CTX,
    );
    expect(assigned.assignedToUserId).toBe(moderatorUserId);
    expect(assigned.status).toBe("triaging");

    const legal = await incidents.updateLegalReportingStatus(
      actor,
      created.id,
      { status: "hold_pending_legal", notes: "Awaiting counsel guidance; nothing submitted." },
      CTX,
    );
    expect(legal.legalReporting.status).toBe("hold_pending_legal");
    expect(legal.legalReporting.externalSubmission).toBe("never_automated");

    // Resolution is blocked while legal review is open.
    await expect(
      incidents.resolveIncident(
        actor,
        created.id,
        { resolutionSummary: "Resolved prematurely while legal review was open." },
        CTX,
      ),
    ).rejects.toMatchObject({ code: "INCIDENT_LEGAL_REVIEW_OPEN" });

    await incidents.updateLegalReportingStatus(
      actor,
      created.id,
      {
        status: "declined_with_rationale",
        notes: "Counsel concluded no external report required.",
      },
      CTX,
    );
    const resolved = await incidents.resolveIncident(
      actor,
      created.id,
      { resolutionSummary: "Accounts actioned through standard moderation; no further risk." },
      CTX,
    );
    expect(resolved.status).toBe("resolved");

    const detail = await incidents.getIncidentDetail(actor, created.id, CTX);
    const eventTypes = detail.timeline.map((t) => t.eventType);
    expect(eventTypes).toEqual(
      expect.arrayContaining([
        "created",
        "assigned",
        "legal_status_changed",
        "resolved",
        "staff_notified",
      ]),
    );

    const alerts = await adminHandle.db
      .select({ id: outboxEvents.id })
      .from(outboxEvents)
      .where(eq(outboxEvents.eventType, "admin.incident.alert"));
    expect(alerts.length).toBeGreaterThan(0);
  });

  it("denies incident access to staff without incidents.* permissions and to non-staff creators", async () => {
    // Support agents are staff but hold no incident permissions.
    await expect(
      incidents.listIncidents(staffSession(supportAgentUserId), {}, CTX),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_PERMISSIONS" });
    // Moderators may read but not create.
    await expect(
      incidents.createIncident(
        staffSession(moderatorUserId),
        {
          severity: "low",
          classification: "other_critical",
          title: "Should not be creatable",
          summary: "Moderators lack incidents.create so this must be denied.",
        },
        CTX,
      ),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_PERMISSIONS" });
    // Moderator read works.
    await expect(
      incidents.listIncidents(staffSession(moderatorUserId), {}, CTX),
    ).resolves.toBeDefined();
  });

  // ---------------------------------------------------------------------------------------------
  it("staff invites: hashed single-use token, hierarchy enforced, accept requires verified-email session", async () => {
    const actor = staffSession(adminUserId);
    const suffix = Date.now().toString(36);
    const inviteeName = `p11_invitee_${suffix}`;
    const inviteeId = await createUser(inviteeName, { adult: true });
    const email = `${inviteeName}@example.test`;

    await expect(
      invites.createInvite(
        actor,
        { email, roleKey: "owner", reason: "Attempting to invite an owner." },
        CTX,
      ),
    ).rejects.toMatchObject({ code: "PRIVILEGE_ESCALATION_DENIED" });
    await expect(
      invites.createInvite(
        actor,
        { email, roleKey: "admin", reason: "Attempting to invite an equal role." },
        CTX,
      ),
    ).rejects.toMatchObject({ code: "PRIVILEGE_ESCALATION_DENIED" });
    // Moderators hold no staff.invite permission.
    await expect(
      invites.createInvite(
        staffSession(moderatorUserId),
        { email, roleKey: "support_agent", reason: "Moderators cannot invite staff." },
        CTX,
      ),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_PERMISSIONS" });

    const created = await invites.createInvite(
      actor,
      { email, roleKey: "moderator", reason: "Frontline moderation hire." },
      CTX,
    );
    expect(created.singleUse).toBe(true);

    const [stored] = await adminHandle.db
      .select({ tokenHash: staffInvites.tokenHash, expiresAt: staffInvites.expiresAt })
      .from(staffInvites)
      .where(eq(staffInvites.id, created.id));
    expect(stored!.tokenHash).toBe(hashTokenSha256(created.inviteToken));
    expect(stored!.tokenHash).not.toBe(created.inviteToken);
    expect(stored!.expiresAt.getTime() - Date.now()).toBeGreaterThan(71 * 3_600_000);
    expect(stored!.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(72 * 3_600_000);

    await expect(
      invites.createInvite(
        actor,
        { email, roleKey: "moderator", reason: "Duplicate pending invite attempt." },
        CTX,
      ),
    ).rejects.toMatchObject({ code: "STAFF_INVITE_ALREADY_PENDING" });

    // Anonymous accept is refused and does NOT consume the token.
    await expect(invites.acceptInvite(created.inviteToken, CTX, undefined)).rejects.toMatchObject({
      code: "AUTHENTICATION_REQUIRED",
    });

    // A different account (valid session, wrong verified email) cannot consume the token.
    await expect(
      invites.acceptInvite(created.inviteToken, CTX, staffSession(analystUserId)),
    ).rejects.toMatchObject({ code: "STAFF_INVITE_ACCOUNT_MISMATCH" });
    const [stillPending] = await adminHandle.db
      .select({ acceptedAt: staffInvites.acceptedAt })
      .from(staffInvites)
      .where(eq(staffInvites.id, created.id));
    expect(stillPending!.acceptedAt).toBeNull();

    // Live session for the invitee, to prove it is revoked on accept.
    const inviteeSessionId = randomUUID();
    await adminHandle.db.insert(sessions).values({
      id: inviteeSessionId,
      userId: inviteeId,
      tokenHash: hashTokenSha256(`sess-${inviteeSessionId}`),
      idleExpiresAt: new Date(Date.now() + 3_600_000),
      absoluteExpiresAt: new Date(Date.now() + 7_200_000),
    } as never);

    const ordinarySession = {
      ...staffSession(inviteeId),
      sessionPrivilegeTier: "user",
      mfaVerifiedAt: null,
      isStaffAccount: false,
    } as unknown as ValidatedSessionContext;
    const accepted = await invites.acceptInvite(created.inviteToken, CTX, ordinarySession);
    expect(accepted).toMatchObject({
      accepted: true,
      roleKey: "moderator",
      roleGranted: true,
      staffAccessActive: false,
      mfaEnrolmentRequired: true,
      nextStep: "mfa_enrolment_required",
      passwordSet: false,
    });

    // Role granted, MFA factor REQUIRED + UNVERIFIED (matches RbacService.assignRole gate).
    const [modRole] = await adminHandle.db
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.key, "moderator"));
    const granted = await adminHandle.db
      .select({ id: userRoles.id })
      .from(userRoles)
      .where(and(eq(userRoles.userId, inviteeId), eq(userRoles.roleId, modRole!.id)));
    expect(granted.length).toBe(1);
    const factors = await adminHandle.db
      .select({ verifiedAt: mfaFactors.verifiedAt, required: mfaFactors.required })
      .from(mfaFactors)
      .where(eq(mfaFactors.userId, inviteeId));
    expect(factors).toHaveLength(1);
    expect(factors[0]!.required).toBe(true);
    expect(factors[0]!.verifiedAt).toBeNull();

    // Pre-existing sessions are revoked.
    const [revokedSession] = await adminHandle.db
      .select({ revokedAt: sessions.revokedAt })
      .from(sessions)
      .where(eq(sessions.id, inviteeSessionId));
    expect(revokedSession!.revokedAt).not.toBeNull();

    // An ordinary (user-tier / non-MFA) session never yields staff privileges post-accept.
    await expect(incidents.listIncidents(ordinarySession, {}, CTX)).rejects.toMatchObject({
      code: "STAFF_MFA_SESSION_REQUIRED",
    });

    // Single use.
    await expect(
      invites.acceptInvite(created.inviteToken, CTX, ordinarySession),
    ).rejects.toMatchObject({ code: "INVALID_OR_EXPIRED_STAFF_INVITE" });
    await expect(
      invites.acceptInvite("not-a-real-token", CTX, ordinarySession),
    ).rejects.toMatchObject({ code: "INVALID_OR_EXPIRED_STAFF_INVITE" });
  });

  it("staff invites: expiry, revocation, unverified email, and lost inviter authority block accept", async () => {
    const actor = staffSession(adminUserId);
    const suffix = Date.now().toString(36);
    const asUser = (userId: string) =>
      ({
        ...staffSession(userId),
        sessionPrivilegeTier: "user",
        mfaVerifiedAt: null,
        isStaffAccount: false,
      }) as unknown as ValidatedSessionContext;

    // Expired.
    const expiredName = `p11_exp_${suffix}`;
    const expiredId = await createUser(expiredName, { adult: true });
    const expired = await invites.createInvite(
      actor,
      { email: `${expiredName}@example.test`, roleKey: "moderator", reason: "Expiry test invite." },
      CTX,
    );
    await expect(
      invites.acceptInvite(
        expired.inviteToken,
        CTX,
        asUser(expiredId),
        new Date(Date.now() + 73 * 3_600_000),
      ),
    ).rejects.toMatchObject({ code: "INVALID_OR_EXPIRED_STAFF_INVITE" });

    // Revoked.
    const revokedName = `p11_rev_${suffix}`;
    const revokedId = await createUser(revokedName, { adult: true });
    const revoked = await invites.createInvite(
      actor,
      { email: `${revokedName}@example.test`, roleKey: "moderator", reason: "Revocation test." },
      CTX,
    );
    await invites.revokeInvite(actor, revoked.id, { reason: "Revoked before acceptance." }, CTX);
    await expect(
      invites.acceptInvite(revoked.inviteToken, CTX, asUser(revokedId)),
    ).rejects.toMatchObject({ code: "INVALID_OR_EXPIRED_STAFF_INVITE" });

    // Unverified invited email on the account.
    const unverifiedName = `p11_unv_${suffix}`;
    const unverifiedId = await createUser(unverifiedName, { adult: true });
    await adminHandle.db
      .update(userEmails)
      .set({ verifiedAt: null })
      .where(eq(userEmails.userId, unverifiedId));
    const unverified = await invites.createInvite(
      actor,
      {
        email: `${unverifiedName}@example.test`,
        roleKey: "moderator",
        reason: "Unverified email test.",
      },
      CTX,
    );
    await expect(
      invites.acceptInvite(unverified.inviteToken, CTX, asUser(unverifiedId)),
    ).rejects.toMatchObject({ code: "STAFF_INVITE_ACCOUNT_MISMATCH" });

    // Non-adult / age-ineligible invitee cannot be onboarded.
    const minorName = `p11_noage_${suffix}`;
    const minorId = await createUser(minorName, { adult: false });
    const noAge = await invites.createInvite(
      actor,
      { email: `${minorName}@example.test`, roleKey: "moderator", reason: "Age gate test." },
      CTX,
    );
    await expect(
      invites.acceptInvite(noAge.inviteToken, CTX, asUser(minorId)),
    ).rejects.toMatchObject({ code: "AGE_ELIGIBILITY_REQUIRED" });

    // Inviter loses authority (demoted to moderator) after issuing the invite -> accept denied.
    const demotedInviter = await createUser(`p11_dinv_${suffix}`, { adult: true });
    await grantRole(demotedInviter, "admin");
    const lateName = `p11_late_${suffix}`;
    const lateId = await createUser(lateName, { adult: true });
    const late = await invites.createInvite(
      staffSession(demotedInviter),
      {
        email: `${lateName}@example.test`,
        roleKey: "moderator",
        reason: "Inviter will be demoted.",
      },
      CTX,
    );
    const [adminRole] = await adminHandle.db
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.key, "admin"));
    await adminHandle.db
      .update(userRoles)
      .set({ revokedAt: new Date() })
      .where(and(eq(userRoles.userId, demotedInviter), eq(userRoles.roleId, adminRole!.id)));
    await expect(invites.acceptInvite(late.inviteToken, CTX, asUser(lateId))).rejects.toMatchObject(
      { code: "INVITER_AUTHORITY_LOST" },
    );
    const [lateRow] = await adminHandle.db
      .select({ acceptedAt: staffInvites.acceptedAt })
      .from(staffInvites)
      .where(eq(staffInvites.id, late.id));
    expect(lateRow!.acceptedAt).toBeNull();
  });

  // ---------------------------------------------------------------------------------------------
  it("official creator designation grants no staff permissions (incidents.manage stays denied)", async () => {
    const [creatorRole] = await adminHandle.db
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.key, "official_creator"))
      .limit(1);
    const permRows = await adminHandle.db
      .select({ k: rolePermissions.permissionKey })
      .from(rolePermissions)
      .where(eq(rolePermissions.roleId, creatorRole!.id));
    expect(permRows).toHaveLength(0);

    const designated = await creators.designate(
      staffSession(contentManagerUserId),
      {
        targetUserId: creatorTargetUserId,
        promotionalNotes: "Launch partner",
        reason: "Approved promotional creator partnership.",
      },
      CTX,
    );
    expect(designated.grantsStaffPermissions).toBe(false);

    const snapshot = await rbac.getLiveAuthorizationSnapshot(dbHandle.db, creatorTargetUserId);
    expect(snapshot.isStaff).toBe(false);
    expect(snapshot.permissions.has("incidents.manage")).toBe(false);
    expect(snapshot.permissions.size).toBe(0);

    // Even with a (faked) staff-tier session, the creator is denied.
    await expect(
      incidents.listIncidents(staffSession(creatorTargetUserId), {}, CTX),
    ).rejects.toMatchObject({ code: "STAFF_ACCESS_REQUIRED" });
  });

  // ---------------------------------------------------------------------------------------------
  it("analytics: unauthorized staff denied; authorized analyst gets honest, UTC, non-fabricated metrics", async () => {
    await expect(
      analytics.getAggregatedMetrics(
        staffSession(supportAgentUserId),
        { from: "2026-01-01", to: "2026-12-31" },
        CTX,
      ),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_PERMISSIONS" });

    // An explicit date range is mandatory.
    await expect(
      analytics.getAggregatedMetrics(staffSession(analystUserId), {}, CTX),
    ).rejects.toMatchObject({ code: "ANALYTICS_RANGE_REQUIRED" });

    const result = await analytics.getAggregatedMetrics(
      staffSession(analystUserId),
      { from: "2020-01-01", to: "2020-12-31" },
      CTX,
    );
    await expect(
      analytics.getAggregatedMetrics(
        staffSession(analystUserId),
        { from: "2018-01-01", to: "2020-12-31" },
        CTX,
      ),
    ).rejects.toMatchObject({ code: "ANALYTICS_RANGE_TOO_LARGE" });

    // Live SQL aggregate of the accounts seeded by this suite (UTC day), at/above the cohort floor.
    const today = new Date().toISOString().slice(0, 10);
    const current = await analytics.getAggregatedMetrics(
      staffSession(analystUserId),
      { from: today, to: today },
      CTX,
    );
    expect(current.metrics["registrations.new_accounts"].status).toBe("ok");
    expect(current.metrics["registrations.new_accounts"].value).toBeGreaterThanOrEqual(
      ANALYTICS_MIN_COHORT,
    );

    expect(result.timezone).toBe("UTC");
    // Nothing was created in 2020-2021, so the honest answer is a real zero (not fabricated data).
    expect(result.metrics["registrations.new_accounts"]).toMatchObject({
      status: "zero",
      value: 0,
    });
    // Private messaging activity is never computed.
    expect(result.metrics["messaging.private_activity"]).toMatchObject({
      status: "unavailable",
      value: null,
    });
    for (const metric of Object.values(result.metrics)) {
      expect(typeof metric.definition).toBe("string");
      expect([
        "ok",
        "zero",
        "unavailable",
        "unauthorized",
        "insufficient_data",
        "suppressed_small_cohort",
      ]).toContain(metric.status);
    }
  });

  // ---------------------------------------------------------------------------------------------
  it("SEO settings: draft then step-up activation; privacy enforcement flags cannot be disabled", async () => {
    const actor = staffSession(contentManagerUserId);

    await expect(
      seo.createDraft(
        actor,
        {
          versionTag: "bad-privacy",
          defaultTitleTemplate: "%s | Project Space",
          defaultDescription: "Attempt to disable minor protection.",
          forceNoindexMinors: false,
        },
        CTX,
      ),
    ).rejects.toMatchObject({ code: "SEO_PRIVACY_ENFORCEMENT_LOCKED" });

    const draft = await seo.createDraft(
      actor,
      {
        versionTag: `p11-seo-${Date.now()}`,
        defaultTitleTemplate: "%s | Project Space",
        defaultDescription: "Early-2000s inspired social platform for self-expression.",
      },
      CTX,
    );
    expect(draft.status).toBe("draft");

    // Activation requires a fresh MFA step-up.
    await expect(
      seo.activateSettings(
        staffSession(contentManagerUserId, { stepUp: false }),
        draft.id,
        { reason: "Publishing reviewed SEO defaults." },
        CTX,
      ),
    ).rejects.toMatchObject({ code: "STEP_UP_MFA_REQUIRED" });

    const active = await seo.activateSettings(
      actor,
      draft.id,
      { reason: "Publishing reviewed SEO defaults." },
      CTX,
    );
    expect(active.activated.status).toBe("active");

    const [row] = await adminHandle.db
      .select()
      .from(seoSiteSettings)
      .where(eq(seoSiteSettings.id, draft.id));
    expect(row!.status).toBe("active");
    expect(row!.forceNoindexMinors).toBe(true);
    expect(row!.forceNoindexPrivate).toBe(true);
  });

  // ---------------------------------------------------------------------------------------------
  it("platform config: proposer cannot approve own revision; dual control activation works", async () => {
    const proposer = staffSession(adminUserId);
    const proposed = await platformConfig.proposeRevision(
      proposer,
      {
        configKey: "ui.homepage.banner",
        payload: { bannerText: "Welcome to the guestbook" },
        changeSummary: "Update the homepage banner copy for the autumn refresh.",
      },
      CTX,
    );
    expect(proposed.status).toBe("proposed");

    await expect(
      platformConfig.approveRevision(
        proposer,
        proposed.id,
        { decisionNote: "Approving my own change." },
        CTX,
      ),
    ).rejects.toMatchObject({ code: "SELF_APPROVAL_FORBIDDEN" });

    const [stillProposed] = await adminHandle.db
      .select()
      .from(platformConfigRevisions)
      .where(eq(platformConfigRevisions.id, proposed.id));
    expect(stillProposed!.status).toBe("proposed");
    expect(stillProposed!.approvedByUserId).toBeNull();

    // A different approver (not the proposer) succeeds, then activation requires approval.
    const approver = staffSession(secondAdminUserId);
    await expect(
      platformConfig.activateRevision(approver, proposed.id, { reason: "Skip approval." }, CTX),
    ).rejects.toMatchObject({ code: "CONFIG_REVISION_NOT_APPROVED" });
    const approved = await platformConfig.approveRevision(
      approver,
      proposed.id,
      { decisionNote: "Reviewed copy; approved." },
      CTX,
    );
    expect(approved.status).toBe("approved");
    expect(approved.approvedByUserId).toBe(secondAdminUserId);

    const active = await platformConfig.activateRevision(
      approver,
      proposed.id,
      { reason: "Scheduled autumn refresh." },
      CTX,
    );
    expect(active.status).toBe("active");
  });

  it("platform config: dangerous keys (live payments, finance activation gate, public registration) are rejected", async () => {
    const actor = staffSession(adminUserId);
    const attempts: Array<{ configKey: string; payload: Record<string, unknown> }> = [
      { configKey: "payment.live_enabled", payload: { value: true } },
      { configKey: "public_registration_enabled", payload: { value: true } },
      { configKey: "finance.activation", payload: { value: true } },
      { configKey: "finance-production-activation-gate", payload: { value: "open" } },
      { configKey: "ui.feature.flags", payload: { publicRegistrationEnabled: true } },
      { configKey: "ui.feature.flags", payload: { nested: { paymentLiveEnabled: true } } },
      { configKey: "ui.feature.flags", payload: { flag: "payment.live_enabled" } },
      { configKey: "ui.feature.flags", payload: { bypass_gate: true } },
    ];
    for (const attempt of attempts) {
      await expect(
        platformConfig.proposeRevision(
          actor,
          { ...attempt, changeSummary: "Attempting a blocked configuration change." },
          CTX,
        ),
      ).rejects.toMatchObject({ code: "CONFIG_KEY_BLOCKED" });
    }

    // No revision rows were created for blocked keys, and denials were audited.
    const blocked = await adminHandle.db
      .select({ id: platformConfigRevisions.id })
      .from(platformConfigRevisions)
      .where(eq(platformConfigRevisions.configKey, "payment.live_enabled"));
    expect(blocked).toHaveLength(0);
    const denials = await adminHandle.db
      .select({ id: auditLogs.id })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.category, "admin.config.proposal_blocked"),
          eq(auditLogs.actorUserId, adminUserId),
        ),
      );
    expect(denials.length).toBeGreaterThanOrEqual(attempts.length);
  });
});

describe("Phase 11 pure safeguards (no database)", () => {
  it("suppresses small analytics cohorts and reports honest zeros", () => {
    expect(buildCountMetric(0, "d")).toMatchObject({ status: "zero", value: 0 });
    for (const n of [1, 2, 3, 4]) {
      expect(buildCountMetric(n, "d")).toMatchObject({
        status: "suppressed_small_cohort",
        value: null,
      });
    }
    expect(buildCountMetric(ANALYTICS_MIN_COHORT, "d")).toMatchObject({
      status: "ok",
      value: ANALYTICS_MIN_COHORT,
    });
  });

  it("blocks identifiers that could enable live payments, bypass the finance gate, or open registration", () => {
    for (const bad of [
      "payment.live_enabled",
      "paymentLiveEnabled",
      "public_registration_enabled",
      "PUBLIC-REGISTRATION",
      "finance.activation",
      "finance-production-activation-gate",
      "security.bypass.mfa",
    ]) {
      expect(isBlockedConfigIdentifier(bad), bad).toBe(true);
    }
    for (const ok of ["ui.homepage.banner", "analytics.live_dashboard", "forums.pin_limit"]) {
      expect(isBlockedConfigIdentifier(ok), ok).toBe(false);
    }
  });
});
