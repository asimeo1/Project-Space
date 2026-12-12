import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  Put,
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
import { NOTIFICATION_CHANNELS, NotificationsAdminService } from "./notifications-admin.service.js";
import {
  AdminMutation,
  AdminNoStoreInterceptor,
  buildPhase11Ctx,
  parseBody,
  parseOptionalInt,
  parseUuidParam,
} from "./phase11-common.js";
import { NOTIFICATIONS_ADMIN_SERVICE } from "./phase11.tokens.js";

const channelSchema = z.enum(NOTIFICATION_CHANNELS);

const createTemplateSchema = z
  .object({
    templateKey: z
      .string()
      .trim()
      .regex(/^[a-z0-9._-]{3,64}$/),
    channel: channelSchema,
    locale: z
      .string()
      .trim()
      .regex(/^[a-z]{2}(-[A-Z]{2})?$/)
      .optional(),
    subjectTemplate: z.string().min(1).max(200),
    bodyTemplate: z.string().min(1).max(8000),
  })
  .strict();

const updateTemplateSchema = z
  .object({
    subjectTemplate: z.string().min(1).max(200).optional(),
    bodyTemplate: z.string().min(1).max(8000).optional(),
  })
  .strict();

const previewSchema = z
  .object({
    templateId: z.string().uuid().optional(),
    subjectTemplate: z.string().min(1).max(200).optional(),
    bodyTemplate: z.string().min(1).max(8000).optional(),
    sampleVariables: z.record(z.string(), z.string().max(200)).optional(),
  })
  .strict();

const channelUpdateSchema = z
  .object({
    enabled: z.boolean().optional(),
    config: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

const testSendSchema = z.object({ templateId: z.string().uuid() }).strict();

@Controller("admin/notifications")
@UseFilters(AuthHttpExceptionFilter)
@UseInterceptors(AdminNoStoreInterceptor)
@UseGuards(AuthSessionGuard, RbacPermissionGuard)
export class NotificationsAdminController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: ServerConfig,
    @Inject(NOTIFICATIONS_ADMIN_SERVICE) private readonly service: NotificationsAdminService,
  ) {}

  @Get("templates")
  @RequirePermission("notifications.templates.manage")
  async listTemplates(
    @Req() req: RbacRequest,
    @Query("templateKey") templateKey?: string,
    @Query("channel") channel?: string,
    @Query("status") status?: string,
    @Query("limit") limit?: string,
  ) {
    const parsedChannel = channel ? channelSchema.safeParse(channel) : undefined;
    return this.service.listTemplates(
      req.authSession!,
      {
        templateKey,
        channel: parsedChannel?.success ? parsedChannel.data : undefined,
        status,
        limit: parseOptionalInt(limit),
      },
      buildPhase11Ctx(req, this.config),
    );
  }

  @Post("templates")
  @AdminMutation(HttpStatus.CREATED)
  @RequirePermission("notifications.templates.manage")
  async createTemplate(@Req() req: RbacRequest, @Body() body: unknown) {
    return this.service.createTemplate(
      req.authSession!,
      parseBody(createTemplateSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }

  @Patch("templates/:templateId")
  @AdminMutation()
  @RequirePermission("notifications.templates.manage")
  async updateTemplate(
    @Req() req: RbacRequest,
    @Param("templateId") templateId: string,
    @Body() body: unknown,
  ) {
    return this.service.updateTemplate(
      req.authSession!,
      parseUuidParam(templateId, "INVALID_TEMPLATE_ID"),
      parseBody(updateTemplateSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }

  @Post("templates/:templateId/activate")
  @AdminMutation()
  @RequirePermission("notifications.templates.manage", { requireStepUp: true })
  async activateTemplate(@Req() req: RbacRequest, @Param("templateId") templateId: string) {
    return this.service.activateTemplate(
      req.authSession!,
      parseUuidParam(templateId, "INVALID_TEMPLATE_ID"),
      buildPhase11Ctx(req, this.config),
    );
  }

  @Post("templates/preview")
  @AdminMutation()
  @RequirePermission("notifications.templates.manage")
  async preview(@Req() req: RbacRequest, @Body() body: unknown) {
    return this.service.previewTemplate(
      req.authSession!,
      parseBody(previewSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }

  @Post("templates/test-send")
  @AdminMutation()
  @RequirePermission("notifications.templates.manage", { requireStepUp: true })
  async testSend(@Req() req: RbacRequest, @Body() body: unknown) {
    return this.service.sendLocalTest(
      req.authSession!,
      parseBody(testSendSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }

  @Get("channels")
  @RequirePermission("notifications.channels.read")
  async listChannels(@Req() req: RbacRequest) {
    return this.service.listChannelConfigs(req.authSession!, buildPhase11Ctx(req, this.config));
  }

  @Put("channels/:channel")
  @AdminMutation()
  @RequirePermission("notifications.templates.manage", { requireStepUp: true })
  async updateChannel(
    @Req() req: RbacRequest,
    @Param("channel") channel: string,
    @Body() body: unknown,
  ) {
    return this.service.updateChannelConfig(
      req.authSession!,
      parseBody(channelSchema, channel),
      parseBody(channelUpdateSchema, body),
      buildPhase11Ctx(req, this.config),
    );
  }

  @Get("diagnostics")
  @RequirePermission("notifications.channels.read")
  async diagnostics(@Req() req: RbacRequest) {
    return this.service.getDeliveryDiagnostics(req.authSession!, buildPhase11Ctx(req, this.config));
  }
}
