import { randomInt, randomUUID } from "node:crypto";
import { HttpStatus } from "@nestjs/common";
import {
  criticalIncidentLinks,
  criticalIncidents,
  criticalIncidentTimelineEvents,
  users,
} from "@retro-social/db";
import {
  and,
  asc,
  count,
  desc,
  eq,
  enqueueOutboxEvent,
  ilike,
  isNull,
  or,
  recordAuditLog,
  withTransaction,
  type DbHandle,
  type Tx,
} from "@retro-social/db/client";
import { AuthApiError, extractPgErrorCodeAndConstraint } from "../../auth/auth.errors.js";
import type { ValidatedSessionContext } from "../../auth/session.service.js";
import { RbacService, type RbacRequestContext } from "../../rbac/rbac.service.js";
import {
  badRequest,
  clampLimit,
  clampOffset,
  conflict,
  escapeLikePattern,
  isoOrNull,
  notFound,
} from "./phase11-common.js";

export const INCIDENT_SEVERITIES = ["low", "medium", "high", "critical"] as const;
export const INCIDENT_CLASSIFICATIONS = [
  "child_safety",
  "imminent_harm",
  "platform_abuse",
  "security_breach",
  "legal_preservation",
  "other_critical",
] as const;
export const INCIDENT_STATUSES = [
  "open",
  "triaging",
  "investigating",
  "escalated",
  "resolved",
  "reopened",
] as const;
export const INCIDENT_DETECTION_SOURCES = [
  "staff_manual",
  "moderation_escalation",
  "automated_signal",
  "external_report",
] as const;
export const INCIDENT_LEGAL_STATUSES = [
  "not_applicable",
  "under_review",
  "hold_pending_legal",
  "reported_externally_recorded",
  "declined_with_rationale",
] as const;
export const INCIDENT_LINK_TYPES = [
  "account",
  "moderation_report",
  "moderation_case",
  "conversation",
  "enforcement",
  "evidence_item",
  "other",
] as const;

export type IncidentSeverity = (typeof INCIDENT_SEVERITIES)[number];
export type IncidentClassification = (typeof INCIDENT_CLASSIFICATIONS)[number];
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];
export type IncidentDetectionSource = (typeof INCIDENT_DETECTION_SOURCES)[number];
export type IncidentLegalStatus = (typeof INCIDENT_LEGAL_STATUSES)[number];
export type IncidentLinkType = (typeof INCIDENT_LINK_TYPES)[number];

const SEVERITY_RANK: Record<IncidentSeverity, number> = {
  low: 0,
  medium: 1,
  high: 2,
  critical: 3,
};

const REF_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MAX_ESCALATION_LEVEL = 5;
const REF_RETRY_LIMIT = 5;

/** Generates `INC-YYYY-XXXXXX` (UTC year + 6 unambiguous uppercase alphanumerics). */
export function generateIncidentRef(now: Date = new Date()): string {
  let suffix = "";
  for (let i = 0; i < 6; i += 1) {
    suffix += REF_ALPHABET[randomInt(REF_ALPHABET.length)];
  }
  return `INC-${now.getUTCFullYear()}-${suffix}`;
}

type IncidentRow = typeof criticalIncidents.$inferSelect;

function mapIncident(row: IncidentRow) {
  return {
    id: row.id,
    incidentRef: row.incidentRef,
    severity: row.severity as IncidentSeverity,
    classification: row.classification as IncidentClassification,
    status: row.status as IncidentStatus,
    title: row.title,
    summary: row.summary,
    detectionSource: row.detectionSource as IncidentDetectionSource,
    assignedToUserId: row.assignedToUserId,
    createdByUserId: row.createdByUserId,
    escalationLevel: row.escalationLevel,
    legalReporting: {
      status: row.legalReportingStatus as IncidentLegalStatus,
      notes: row.legalReportingNotes,
      externalSubmission: "never_automated" as const,
    },
    resolvedAt: isoOrNull(row.resolvedAt),
    resolvedByUserId: row.resolvedByUserId,
    reopenedAt: isoOrNull(row.reopenedAt),
    reopenedByUserId: row.reopenedByUserId,
    resolutionSummary: row.resolutionSummary,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export type CriticalIncidentDto = ReturnType<typeof mapIncident>;

/**
 * Phase 11 critical safety incident lifecycle (`/v1/admin/incidents/*`).
 *
 * Invariants:
 * - Every method re-asserts live RBAC (deny-by-default, catalogue step-up where required).
 * - The timeline is append-only (the API DB role has INSERT+SELECT only on timeline rows).
 * - Legal/external reporting is NEVER automated: staff may only RECORD a status plus rationale notes.
 * - Links are opaque references only. Linking a conversation grants NO message access — private
 *   message content still requires `investigations.conversation` plus an active case grant.
 * - Staff alerts are local outbox rows (`admin.incident.alert`); nothing is delivered externally.
 */
export class CriticalIncidentsService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly rbacService: RbacService,
  ) {}

  async createIncident(
    actor: ValidatedSessionContext,
    input: {
      severity: IncidentSeverity;
      classification: IncidentClassification;
      title: string;
      summary: string;
      detectionSource?: IncidentDetectionSource;
      assignedToUserId?: string | null;
    },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(actor, { permission: "incidents.create" }, ctx, now);

    for (let attempt = 0; attempt < REF_RETRY_LIMIT; attempt += 1) {
      const incidentRef = generateIncidentRef(now);
      try {
        return await withTransaction(this.dbHandle.db, async (tx) => {
          if (input.assignedToUserId) {
            await this.assertValidAssignee(tx, input.assignedToUserId);
          }
          const [row] = await tx
            .insert(criticalIncidents)
            .values({
              incidentRef,
              severity: input.severity,
              classification: input.classification,
              status: input.assignedToUserId ? "triaging" : "open",
              title: input.title.trim(),
              summary: input.summary.trim(),
              detectionSource: input.detectionSource ?? "staff_manual",
              assignedToUserId: input.assignedToUserId ?? null,
              createdByUserId: actor.userId,
              createdAt: now,
              updatedAt: now,
            })
            .returning();

          await this.appendTimeline(
            tx,
            row!.id,
            "created",
            actor.userId,
            "Incident created.",
            {
              severity: row!.severity,
              classification: row!.classification,
            },
            now,
          );
          if (input.assignedToUserId) {
            await this.appendTimeline(
              tx,
              row!.id,
              "assigned",
              actor.userId,
              "Incident assigned at creation.",
              { assignedToUserId: input.assignedToUserId },
              now,
            );
          }
          await this.queueStaffAlert(tx, row!, "created", actor.userId, now);

          await recordAuditLog(tx, {
            category: "admin.incident.created",
            outcome: "success",
            actorUserId: actor.userId,
            requestId: ctx.requestId,
            sourceContext: "admin.phase11.incidents",
            meta: {
              incidentRef,
              severity: row!.severity,
              classification: row!.classification,
            },
          });
          return mapIncident(row!);
        });
      } catch (err) {
        const pg = extractPgErrorCodeAndConstraint(err);
        if (pg.code === "23505" && pg.constraint === "critical_incidents_ref_uniq") continue;
        throw err;
      }
    }
    throw conflict("INCIDENT_REF_COLLISION", "Could not allocate a unique incident reference.");
  }

  async listIncidents(
    actor: ValidatedSessionContext,
    filters: {
      status?: IncidentStatus;
      severity?: IncidentSeverity;
      classification?: IncidentClassification;
      assignedToUserId?: string;
      unassigned?: boolean;
      q?: string;
      limit?: number;
      offset?: number;
    },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(actor, { permission: "incidents.read" }, ctx, now);
    const limit = clampLimit(filters.limit, 25, 100);
    const offset = clampOffset(filters.offset);
    const conditions = [];
    if (filters.status) conditions.push(eq(criticalIncidents.status, filters.status));
    if (filters.severity) conditions.push(eq(criticalIncidents.severity, filters.severity));
    if (filters.classification) {
      conditions.push(eq(criticalIncidents.classification, filters.classification));
    }
    if (filters.assignedToUserId) {
      conditions.push(eq(criticalIncidents.assignedToUserId, filters.assignedToUserId));
    }
    if (filters.unassigned) conditions.push(isNull(criticalIncidents.assignedToUserId));
    const q = filters.q?.trim();
    if (q) {
      const pattern = `%${escapeLikePattern(q.slice(0, 64))}%`;
      conditions.push(
        or(ilike(criticalIncidents.incidentRef, pattern), ilike(criticalIncidents.title, pattern)),
      );
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [totalRow] = await this.dbHandle.db
      .select({ cnt: count() })
      .from(criticalIncidents)
      .where(where);
    const rows = await this.dbHandle.db
      .select()
      .from(criticalIncidents)
      .where(where)
      .orderBy(desc(criticalIncidents.createdAt), desc(criticalIncidents.id))
      .limit(limit)
      .offset(offset);

    return {
      total: Number(totalRow?.cnt ?? 0),
      limit,
      offset,
      items: rows.map(mapIncident),
    };
  }

  async getIncidentDetail(
    actor: ValidatedSessionContext,
    incidentId: string,
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(actor, { permission: "incidents.read" }, ctx, now);
    const [row] = await this.dbHandle.db
      .select()
      .from(criticalIncidents)
      .where(eq(criticalIncidents.id, incidentId))
      .limit(1);
    if (!row) throw notFound("INCIDENT_NOT_FOUND", "Incident not found.");

    const timeline = await this.dbHandle.db
      .select()
      .from(criticalIncidentTimelineEvents)
      .where(eq(criticalIncidentTimelineEvents.incidentId, incidentId))
      .orderBy(
        asc(criticalIncidentTimelineEvents.createdAt),
        asc(criticalIncidentTimelineEvents.id),
      );
    const links = await this.dbHandle.db
      .select()
      .from(criticalIncidentLinks)
      .where(eq(criticalIncidentLinks.incidentId, incidentId))
      .orderBy(asc(criticalIncidentLinks.createdAt), asc(criticalIncidentLinks.id));

    await recordAuditLog(this.dbHandle.db, {
      category: "admin.incident.viewed",
      outcome: "success",
      actorUserId: actor.userId,
      requestId: ctx.requestId,
      sourceContext: "admin.phase11.incidents",
      meta: { incidentRef: row.incidentRef },
    });

    return {
      incident: mapIncident(row),
      timeline: timeline.map((t) => ({
        id: t.id,
        eventType: t.eventType,
        actorUserId: t.actorUserId,
        body: t.body,
        metadata: t.metadataJson,
        createdAt: t.createdAt.toISOString(),
      })),
      links: links.map((l) => ({
        id: l.id,
        linkType: l.linkType as IncidentLinkType,
        targetRef: l.targetRef,
        targetUserId: l.targetUserId,
        notes: l.notes,
        createdByUserId: l.createdByUserId,
        createdAt: l.createdAt.toISOString(),
      })),
      investigationAccessNote:
        "Links are references only. Private conversation content still requires investigations.conversation and an active, case-bound investigation grant.",
    };
  }

  /** Assign (or reassign) the incident owner. Requires `incidents.assign`. */
  async assignIncident(
    actor: ValidatedSessionContext,
    incidentId: string,
    input: { assigneeUserId: string; reason: string },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(actor, { permission: "incidents.assign" }, ctx, now);
    return withTransaction(this.dbHandle.db, async (tx) => {
      const incident = await this.lockIncident(tx, incidentId);
      if (incident.status === "resolved") {
        throw conflict("INCIDENT_RESOLVED", "Reopen the incident before reassigning it.");
      }
      await this.assertValidAssignee(tx, input.assigneeUserId);
      if (incident.assignedToUserId === input.assigneeUserId) {
        throw conflict("INCIDENT_ALREADY_ASSIGNED", "Incident is already assigned to that user.");
      }
      const isReassign = incident.assignedToUserId !== null;
      const nextStatus: IncidentStatus =
        incident.status === "open" ? "triaging" : (incident.status as IncidentStatus);

      const [updated] = await tx
        .update(criticalIncidents)
        .set({ assignedToUserId: input.assigneeUserId, status: nextStatus, updatedAt: now })
        .where(eq(criticalIncidents.id, incidentId))
        .returning();

      await this.appendTimeline(
        tx,
        incidentId,
        isReassign ? "reassigned" : "assigned",
        actor.userId,
        input.reason.trim(),
        {
          previousAssigneeUserId: incident.assignedToUserId,
          assignedToUserId: input.assigneeUserId,
        },
        now,
      );
      if (nextStatus !== incident.status) {
        await this.appendTimeline(
          tx,
          incidentId,
          "status_changed",
          actor.userId,
          `Status changed from ${incident.status} to ${nextStatus}.`,
          { from: incident.status, to: nextStatus },
          now,
        );
      }
      await this.queueStaffAlert(tx, updated!, "assigned", actor.userId, now, input.assigneeUserId);
      await this.audit(tx, actor, ctx, "admin.incident.assigned", incident.incidentRef, {
        assigneeUserId: input.assigneeUserId,
        reassigned: isReassign,
      });
      return mapIncident(updated!);
    });
  }

  /** Raises escalation level (and optionally severity). Requires `incidents.escalate`. */
  async escalateIncident(
    actor: ValidatedSessionContext,
    incidentId: string,
    input: { reason: string; newSeverity?: IncidentSeverity },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(actor, { permission: "incidents.escalate" }, ctx, now);
    return withTransaction(this.dbHandle.db, async (tx) => {
      const incident = await this.lockIncident(tx, incidentId);
      if (incident.status === "resolved") {
        throw conflict(
          "INCIDENT_RESOLVED",
          "Resolved incidents cannot be escalated; reopen first.",
        );
      }
      if (incident.escalationLevel >= MAX_ESCALATION_LEVEL) {
        throw conflict(
          "INCIDENT_MAX_ESCALATION",
          "Incident is already at the maximum escalation level.",
        );
      }
      if (
        input.newSeverity &&
        SEVERITY_RANK[input.newSeverity] <= SEVERITY_RANK[incident.severity as IncidentSeverity]
      ) {
        throw badRequest("INVALID_SEVERITY_CHANGE", "Escalation may only raise severity.");
      }
      const nextLevel = incident.escalationLevel + 1;
      const [updated] = await tx
        .update(criticalIncidents)
        .set({
          escalationLevel: nextLevel,
          status: "escalated",
          severity: input.newSeverity ?? incident.severity,
          updatedAt: now,
        })
        .where(eq(criticalIncidents.id, incidentId))
        .returning();

      await this.appendTimeline(
        tx,
        incidentId,
        "escalated",
        actor.userId,
        input.reason.trim(),
        { fromLevel: incident.escalationLevel, toLevel: nextLevel, severity: updated!.severity },
        now,
      );
      if (incident.status !== "escalated") {
        await this.appendTimeline(
          tx,
          incidentId,
          "status_changed",
          actor.userId,
          `Status changed from ${incident.status} to escalated.`,
          { from: incident.status, to: "escalated" },
          now,
        );
      }
      await this.queueStaffAlert(tx, updated!, "escalated", actor.userId, now);
      await this.audit(tx, actor, ctx, "admin.incident.escalated", incident.incidentRef, {
        toLevel: nextLevel,
        severity: updated!.severity,
      });
      return mapIncident(updated!);
    });
  }

  /** Adds a free-text note to the append-only timeline. Requires `incidents.create` (contributor). */
  async addNote(
    actor: ValidatedSessionContext,
    incidentId: string,
    input: { body: string },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(actor, { permission: "incidents.create" }, ctx, now);
    return withTransaction(this.dbHandle.db, async (tx) => {
      const incident = await this.lockIncident(tx, incidentId);
      const event = await this.appendTimeline(
        tx,
        incidentId,
        "note_added",
        actor.userId,
        input.body.trim(),
        {},
        now,
      );
      await tx
        .update(criticalIncidents)
        .set({ updatedAt: now })
        .where(eq(criticalIncidents.id, incidentId));
      await this.audit(tx, actor, ctx, "admin.incident.note_added", incident.incidentRef, {});
      return { id: event.id, eventType: "note_added" as const, createdAt: now.toISOString() };
    });
  }

  /** Links an opaque record reference (never content). Requires `incidents.create`. */
  async addLink(
    actor: ValidatedSessionContext,
    incidentId: string,
    input: {
      linkType: IncidentLinkType;
      targetRef: string;
      targetUserId?: string | null;
      notes?: string | null;
    },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(actor, { permission: "incidents.create" }, ctx, now);
    return withTransaction(this.dbHandle.db, async (tx) => {
      const incident = await this.lockIncident(tx, incidentId);
      if (input.targetUserId) {
        const [target] = await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.id, input.targetUserId))
          .limit(1);
        if (!target) throw notFound("TARGET_USER_NOT_FOUND", "Linked account does not exist.");
      }
      const targetRef = input.targetRef.trim();
      const [existing] = await tx
        .select({ id: criticalIncidentLinks.id })
        .from(criticalIncidentLinks)
        .where(
          and(
            eq(criticalIncidentLinks.incidentId, incidentId),
            eq(criticalIncidentLinks.linkType, input.linkType),
            eq(criticalIncidentLinks.targetRef, targetRef),
          ),
        )
        .limit(1);
      if (existing) throw conflict("INCIDENT_LINK_EXISTS", "That reference is already linked.");

      const [link] = await tx
        .insert(criticalIncidentLinks)
        .values({
          incidentId,
          linkType: input.linkType,
          targetRef,
          targetUserId: input.targetUserId ?? null,
          notes: input.notes?.trim() || null,
          createdByUserId: actor.userId,
          createdAt: now,
        })
        .returning();
      await this.appendTimeline(
        tx,
        incidentId,
        "link_added",
        actor.userId,
        `Linked ${input.linkType} reference.`,
        { linkType: input.linkType, targetRef },
        now,
      );
      await tx
        .update(criticalIncidents)
        .set({ updatedAt: now })
        .where(eq(criticalIncidents.id, incidentId));
      await this.audit(tx, actor, ctx, "admin.incident.link_added", incident.incidentRef, {
        linkType: input.linkType,
      });
      return {
        id: link!.id,
        linkType: link!.linkType as IncidentLinkType,
        targetRef: link!.targetRef,
        targetUserId: link!.targetUserId,
        notes: link!.notes,
        createdAt: link!.createdAt.toISOString(),
      };
    });
  }

  /** Resolves an incident. Requires `incidents.resolve`. Blocked while legal review/hold is open. */
  async resolveIncident(
    actor: ValidatedSessionContext,
    incidentId: string,
    input: { resolutionSummary: string },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(actor, { permission: "incidents.resolve" }, ctx, now);
    return withTransaction(this.dbHandle.db, async (tx) => {
      const incident = await this.lockIncident(tx, incidentId);
      if (incident.status === "resolved") {
        throw conflict("INCIDENT_ALREADY_RESOLVED", "Incident is already resolved.");
      }
      if (
        incident.legalReportingStatus === "under_review" ||
        incident.legalReportingStatus === "hold_pending_legal"
      ) {
        throw conflict(
          "INCIDENT_LEGAL_REVIEW_OPEN",
          "Close the legal reporting review (record a decision) before resolving this incident.",
        );
      }
      const [updated] = await tx
        .update(criticalIncidents)
        .set({
          status: "resolved",
          resolvedAt: now,
          resolvedByUserId: actor.userId,
          resolutionSummary: input.resolutionSummary.trim(),
          updatedAt: now,
        })
        .where(eq(criticalIncidents.id, incidentId))
        .returning();
      await this.appendTimeline(
        tx,
        incidentId,
        "resolved",
        actor.userId,
        input.resolutionSummary.trim(),
        { from: incident.status },
        now,
      );
      await this.audit(tx, actor, ctx, "admin.incident.resolved", incident.incidentRef, {
        from: incident.status,
      });
      return mapIncident(updated!);
    });
  }

  /** Reopens a resolved incident. Requires `incidents.resolve`. */
  async reopenIncident(
    actor: ValidatedSessionContext,
    incidentId: string,
    input: { reason: string },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(actor, { permission: "incidents.resolve" }, ctx, now);
    return withTransaction(this.dbHandle.db, async (tx) => {
      const incident = await this.lockIncident(tx, incidentId);
      if (incident.status !== "resolved") {
        throw conflict("INCIDENT_NOT_RESOLVED", "Only resolved incidents can be reopened.");
      }
      const [updated] = await tx
        .update(criticalIncidents)
        .set({
          status: "reopened",
          reopenedAt: now,
          reopenedByUserId: actor.userId,
          updatedAt: now,
        })
        .where(eq(criticalIncidents.id, incidentId))
        .returning();
      await this.appendTimeline(
        tx,
        incidentId,
        "reopened",
        actor.userId,
        input.reason.trim(),
        {},
        now,
      );
      await this.queueStaffAlert(tx, updated!, "reopened", actor.userId, now);
      await this.audit(tx, actor, ctx, "admin.incident.reopened", incident.incidentRef, {});
      return mapIncident(updated!);
    });
  }

  /**
   * Records legal-reporting STATUS and rationale notes (step-up enforced via catalogue).
   * The platform never submits external reports — `reported_externally_recorded` only records
   * that an authorised human already filed one out-of-band.
   */
  async updateLegalReportingStatus(
    actor: ValidatedSessionContext,
    incidentId: string,
    input: { status: IncidentLegalStatus; notes: string },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "incidents.legal_status", requireStepUp: true },
      ctx,
      now,
    );
    const notes = input.notes.trim();
    if (notes.length < 10) {
      throw badRequest(
        "LEGAL_STATUS_NOTES_REQUIRED",
        "Documented legal reporting notes (at least 10 characters) are required.",
      );
    }
    return withTransaction(this.dbHandle.db, async (tx) => {
      const incident = await this.lockIncident(tx, incidentId);
      const [updated] = await tx
        .update(criticalIncidents)
        .set({
          legalReportingStatus: input.status,
          legalReportingNotes: notes,
          updatedAt: now,
        })
        .where(eq(criticalIncidents.id, incidentId))
        .returning();
      await this.appendTimeline(
        tx,
        incidentId,
        "legal_status_changed",
        actor.userId,
        notes,
        { from: incident.legalReportingStatus, to: input.status, autoSubmitted: false },
        now,
      );
      await this.audit(
        tx,
        actor,
        ctx,
        "admin.incident.legal_status_changed",
        incident.incidentRef,
        {
          from: incident.legalReportingStatus,
          to: input.status,
          autoSubmitted: false,
        },
      );
      return mapIncident(updated!);
    });
  }

  // ---------------------------------------------------------------------------
  // internals
  // ---------------------------------------------------------------------------

  private async lockIncident(tx: Tx, incidentId: string): Promise<IncidentRow> {
    const [row] = await tx
      .select()
      .from(criticalIncidents)
      .where(eq(criticalIncidents.id, incidentId))
      .for("update");
    if (!row) throw notFound("INCIDENT_NOT_FOUND", "Incident not found.");
    return row;
  }

  private async assertValidAssignee(tx: Tx, assigneeUserId: string): Promise<void> {
    const [user] = await tx
      .select({ id: users.id, accountStatus: users.accountStatus, deletedAt: users.deletedAt })
      .from(users)
      .where(eq(users.id, assigneeUserId))
      .limit(1);
    const snapshot = user
      ? await this.rbacService.getLiveAuthorizationSnapshot(tx, assigneeUserId)
      : null;
    if (
      !user ||
      user.deletedAt !== null ||
      user.accountStatus !== "active" ||
      !snapshot ||
      !snapshot.isStaff ||
      !snapshot.permissions.has("incidents.read")
    ) {
      throw new AuthApiError({
        statusCode: HttpStatus.BAD_REQUEST,
        code: "INVALID_INCIDENT_ASSIGNEE",
        message: "Assignee must be an active staff account permitted to read incidents.",
      });
    }
  }

  private async appendTimeline(
    tx: Tx,
    incidentId: string,
    eventType: (typeof criticalIncidentTimelineEvents.$inferInsert)["eventType"],
    actorUserId: string | null,
    body: string,
    metadata: Record<string, unknown>,
    now: Date,
  ) {
    const [row] = await tx
      .insert(criticalIncidentTimelineEvents)
      .values({
        incidentId,
        eventType,
        actorUserId,
        body,
        metadataJson: metadata,
        createdAt: now,
      })
      .returning({ id: criticalIncidentTimelineEvents.id });
    return row!;
  }

  /** Queues a LOCAL staff alert via the transactional outbox (no external delivery path). */
  private async queueStaffAlert(
    tx: Tx,
    incident: IncidentRow,
    action: "created" | "assigned" | "escalated" | "reopened",
    actorUserId: string,
    now: Date,
    assigneeUserId?: string,
  ): Promise<void> {
    await enqueueOutboxEvent(tx, {
      eventType: "admin.incident.alert",
      idempotencyKey: `incident-alert:${incident.id}:${action}:${randomUUID()}`,
      payload: {
        incidentId: incident.id,
        incidentRef: incident.incidentRef,
        severity: incident.severity,
        classification: incident.classification,
        action,
        assigneeUserId: assigneeUserId ?? incident.assignedToUserId,
        deliveryScope: "local_staff_alert_only",
        externalDelivery: false,
      },
    });
    await this.appendTimeline(
      tx,
      incident.id,
      "staff_notified",
      actorUserId,
      `Local staff alert queued (${action}).`,
      { eventType: "admin.incident.alert" },
      now,
    );
  }

  private async audit(
    tx: Tx,
    actor: ValidatedSessionContext,
    ctx: RbacRequestContext,
    category: string,
    incidentRef: string,
    meta: Record<string, unknown>,
  ): Promise<void> {
    await recordAuditLog(tx, {
      category,
      outcome: "success",
      actorUserId: actor.userId,
      requestId: ctx.requestId,
      sourceContext: "admin.phase11.incidents",
      meta: { incidentRef, ...meta },
    });
  }
}
