import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Inject,
  Param,
  Post,
  Query,
  Req,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { z } from "zod";
import type { ServerConfig } from "@retro-social/config";
import { AuthHttpExceptionFilter, AuthSessionGuard } from "../../auth/auth.http.js";
import { RbacPermissionGuard, RequirePermission, type RbacRequest } from "../../rbac/rbac.guard.js";
import { APP_CONFIG } from "../../tokens.js";
import {
  CriticalIncidentsService,
  INCIDENT_CLASSIFICATIONS,
  INCIDENT_DETECTION_SOURCES,
  INCIDENT_LEGAL_STATUSES,
  INCIDENT_LINK_TYPES,
  INCIDENT_SEVERITIES,
  INCIDENT_STATUSES,
} from "./critical-incidents.service.js";
import {
  AdminMutation,
  AdminNoStoreInterceptor,
  buildPhase11Ctx,
  parseBody,
  parseOptionalInt,
  parseUuidParam,
} from "./phase11-common.js";
import { CRITICAL_INCIDENTS_SERVICE } from "./phase11.tokens.js";

const createIncidentSchema = z
  .object({
    severity: z.enum(INCIDENT_SEVERITIES),
    classification: z.enum(INCIDENT_CLASSIFICATIONS),
    title: z.string().trim().min(3).max(200),
    summary: z.string().trim().min(10).max(4000),
    detectionSource: z.enum(INCIDENT_DETECTION_SOURCES).optional(),
    assignedToUserId: z.string().uuid().nullable().optional(),
  })
  .strict();

const assignSchema = z
  .object({
    assigneeUserId: z.string().uuid(),
    reason: z.string().trim().min(3).max(1000),
  })
  .strict();

const escalateSchema = z
  .object({
    reason: z.string().trim().min(5).max(2000),
    newSeverity: z.enum(INCIDENT_SEVERITIES).optional(),
  })
  .strict();

const noteSchema = z.object({ body: z.string().trim().min(1).max(4000) }).strict();

const linkSchema = z
  .object({
    linkType: z.enum(INCIDENT_LINK_TYPES),
    targetRef: z.string().trim().min(1).max(128),
    targetUserId: z.string().uuid().nullable().optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

const resolveSchema = z.object({ resolutionSummary: z.string().trim().min(10).max(4000) }).strict();

const reopenSchema = z.object({ reason: z.string().trim().min(5).max(2000) }).strict();

const legalStatusSchema = z
  .object({
    status: z.enum(INCIDENT_LEGAL_STATUSES),
    notes: z.string().trim().min(10).max(4000),
  })
  .strict();

const listQuerySchema = z.object({
  status: z.enum(INCIDENT_STATUSES).optional(),
  severity: z.enum(INCIDENT_SEVERITIES).optional(),
  classification: z.enum(INCIDENT_CLASSIFICATIONS).optional(),
  assignedToUserId: z.string().uuid().optional(),
  unassigned: z.enum(["true", "false"]).optional(),
  q: z.string().trim().max(64).optional(),
});

/**
 * Phase 11 critical safety incidents (`/v1/admin/incidents/*`).
 * Legal/external reporting status is recorded only — nothing is ever submitted automatically.
 */
@Controller("admin/incidents")
@UseFilters(AuthHttpExceptionFilter)
@UseInterceptors(AdminNoStoreInterceptor)
@UseGuards(AuthSessionGuard, RbacPermissionGuard)
export class CriticalIncidentsController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: ServerConfig,
    @Inject(CRITICAL_INCIDENTS_SERVICE) private readonly service: CriticalIncidentsService,
  ) {}

  @Get()
  @RequirePermission("incidents.read")
  async list(
    @Req() req: RbacRequest,
    @Query() query: Record<string, string | undefined>,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    const q = parseBody(listQuerySchema, {
      status: query.status,
      severity: query.severity,
      classification: query.classification,
      assignedToUserId: query.assignedToUserId,
      unassigned: query.unassigned,
      q: query.q,
    });
    return this.service.listIncidents(
      req.authSession!,
      {
        status: q.status,
        severity: q.severity,
        classification: q.classification,
        assignedToUserId: q.assignedToUserId,
        unassigned: q.unassigned === "true",
        q: q.q,
        limit: parseOptionalInt(limit),
        offset: parseOptionalInt(offset),
      },
      buildPhase11Ctx(req, this.config),
    );
  }

  @Get(":incidentId")
  @RequirePermission("incidents.read")
  async detail(@Req() req: RbacRequest, @Param("incidentId") incidentId: string) {
    return this.service.getIncidentDetail(
      req.authSession!,
      parseUuidParam(incidentId, "INVALID_INCIDENT_ID"),
      buildPhase11Ctx(req, this.config),
    );
  }

  @Post()
  @AdminMutation(HttpStatus.CREATED)
  @RequirePermission("incidents.create")
  async create(@Req() req: RbacRequest, @Body() body: unknown) {
    return this.service.createIncident(
      req.authSession!,
      parseBody(createIncidentSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }

  @Post(":incidentId/assign")
  @AdminMutation()
  @RequirePermission("incidents.assign")
  async assign(
    @Req() req: RbacRequest,
    @Param("incidentId") incidentId: string,
    @Body() body: unknown,
  ) {
    return this.service.assignIncident(
      req.authSession!,
      parseUuidParam(incidentId, "INVALID_INCIDENT_ID"),
      parseBody(assignSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }

  @Post(":incidentId/escalate")
  @AdminMutation()
  @RequirePermission("incidents.escalate")
  async escalate(
    @Req() req: RbacRequest,
    @Param("incidentId") incidentId: string,
    @Body() body: unknown,
  ) {
    return this.service.escalateIncident(
      req.authSession!,
      parseUuidParam(incidentId, "INVALID_INCIDENT_ID"),
      parseBody(escalateSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }

  @Post(":incidentId/notes")
  @AdminMutation(HttpStatus.CREATED)
  @RequirePermission("incidents.create")
  async addNote(
    @Req() req: RbacRequest,
    @Param("incidentId") incidentId: string,
    @Body() body: unknown,
  ) {
    return this.service.addNote(
      req.authSession!,
      parseUuidParam(incidentId, "INVALID_INCIDENT_ID"),
      parseBody(noteSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }

  @Post(":incidentId/links")
  @AdminMutation(HttpStatus.CREATED)
  @RequirePermission("incidents.create")
  async addLink(
    @Req() req: RbacRequest,
    @Param("incidentId") incidentId: string,
    @Body() body: unknown,
  ) {
    return this.service.addLink(
      req.authSession!,
      parseUuidParam(incidentId, "INVALID_INCIDENT_ID"),
      parseBody(linkSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }

  @Post(":incidentId/resolve")
  @AdminMutation()
  @RequirePermission("incidents.resolve")
  async resolve(
    @Req() req: RbacRequest,
    @Param("incidentId") incidentId: string,
    @Body() body: unknown,
  ) {
    return this.service.resolveIncident(
      req.authSession!,
      parseUuidParam(incidentId, "INVALID_INCIDENT_ID"),
      parseBody(resolveSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }

  @Post(":incidentId/reopen")
  @AdminMutation()
  @RequirePermission("incidents.resolve")
  async reopen(
    @Req() req: RbacRequest,
    @Param("incidentId") incidentId: string,
    @Body() body: unknown,
  ) {
    return this.service.reopenIncident(
      req.authSession!,
      parseUuidParam(incidentId, "INVALID_INCIDENT_ID"),
      parseBody(reopenSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }

  @Post(":incidentId/legal-status")
  @AdminMutation()
  @RequirePermission("incidents.legal_status", { requireStepUp: true })
  async updateLegalStatus(
    @Req() req: RbacRequest,
    @Param("incidentId") incidentId: string,
    @Body() body: unknown,
  ) {
    return this.service.updateLegalReportingStatus(
      req.authSession!,
      parseUuidParam(incidentId, "INVALID_INCIDENT_ID"),
      parseBody(legalStatusSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }
}
