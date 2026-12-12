import { outboxEvents, notificationChannelConfigs, notificationTemplates } from "@retro-social/db";
import {
  and,
  asc,
  count,
  desc,
  enqueueOutboxEvent,
  eq,
  gte,
  isNull,
  recordAuditLog,
  sql,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import { extractPgErrorCodeAndConstraint } from "../../auth/auth.errors.js";
import type { ValidatedSessionContext } from "../../auth/session.service.js";
import { RbacService, type RbacRequestContext } from "../../rbac/rbac.service.js";
import {
  badRequest,
  clampLimit,
  conflict,
  forbidden,
  isLocalOrTestEnv,
  isoOrNull,
  notFound,
} from "./phase11-common.js";

export const NOTIFICATION_CHANNELS = ["in_app", "email", "push_stub"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

/** The ONLY delivery value each channel may ever carry (production providers are refused). */
export const FIXED_CHANNEL_DELIVERY: Record<NotificationChannel, string> = {
  in_app: "local_db",
  email: "outbox_local_mailpit_only",
  push_stub: "disabled",
};

/** Allowlisted template variables with clearly synthetic sample values (never real user data). */
export const NOTIFICATION_TEMPLATE_SAMPLE_VARS: Readonly<Record<string, string>> = {
  username: "SampleUser",
  display_name: "Sample User",
  site_name: "[brand-unset]",
  action_url: "https://example.invalid/sample-action",
  incident_ref: "INC-2026-SAMPLE",
  reason: "Sample reason text",
  expires_at: "2026-01-01T00:00:00.000Z",
};

const VARIABLE_RE = /\{\{\s*([a-z][a-z0-9_]{0,31})\s*\}\}/g;
const STRAY_BRACES_RE = /\{\{|\}\}/;
const HTML_RE = /<\s*[a-zA-Z/!]/;
const PROVIDER_HINT_KEYS_RE =
  /provider|smtp|host|port|user|pass|secret|key|token|url|endpoint|api/i;

/** Validates placeholders (allowlist only) and rejects HTML. Throws AuthApiError. */
export function assertTemplateText(label: string, text: string): void {
  if (HTML_RE.test(text)) {
    throw badRequest(
      "TEMPLATE_HTML_NOT_ALLOWED",
      `${label} must be plain text; HTML markup is not allowed.`,
    );
  }
  const stripped = text.replace(VARIABLE_RE, (_m, name: string) => {
    if (!(name in NOTIFICATION_TEMPLATE_SAMPLE_VARS)) {
      throw badRequest("UNKNOWN_TEMPLATE_VARIABLE", `${label} uses unknown variable "${name}".`);
    }
    return "";
  });
  if (STRAY_BRACES_RE.test(stripped)) {
    throw badRequest(
      "MALFORMED_TEMPLATE_PLACEHOLDER",
      `${label} contains a malformed placeholder.`,
    );
  }
}

/** Renders allowlisted `{{variable}}` placeholders. Unknown variables are never substituted. */
export function renderNotificationTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(VARIABLE_RE, (match, name: string) => vars[name] ?? match);
}

function sanitizeSampleOverrides(
  overrides: Record<string, string> | undefined,
): Record<string, string> {
  const merged: Record<string, string> = { ...NOTIFICATION_TEMPLATE_SAMPLE_VARS };
  for (const [key, value] of Object.entries(overrides ?? {})) {
    if (!(key in NOTIFICATION_TEMPLATE_SAMPLE_VARS)) {
      throw badRequest("UNKNOWN_TEMPLATE_VARIABLE", `Unknown sample variable "${key}".`);
    }
    merged[key] = String(value).replace(CONTROL_CHARS_RE, " ").slice(0, 200);
  }
  return merged;
}

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/g;

type TemplateRow = typeof notificationTemplates.$inferSelect;

function mapTemplate(r: TemplateRow) {
  return {
    id: r.id,
    templateKey: r.templateKey,
    channel: r.channel as NotificationChannel,
    locale: r.locale,
    subjectTemplate: r.subjectTemplate,
    bodyTemplate: r.bodyTemplate,
    status: r.status,
    version: r.version,
    activatedAt: isoOrNull(r.activatedAt),
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

export interface NotificationTemplateInput {
  templateKey: string;
  channel: NotificationChannel;
  locale?: string;
  subjectTemplate: string;
  bodyTemplate: string;
}

/**
 * Phase 11 notification administration (`/v1/admin/notifications/*`).
 * Local-only delivery: email stays `outbox_local_mailpit_only`, production providers are refused,
 * previews never send, and test sends target ONLY the acting staff member in local/test envs.
 */
export class NotificationsAdminService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly rbacService: RbacService,
    private readonly appEnv: string,
  ) {}

  // ---- templates ----------------------------------------------------------

  async listTemplates(
    actor: ValidatedSessionContext,
    filters: {
      templateKey?: string;
      channel?: NotificationChannel;
      status?: string;
      limit?: number;
    },
    ctx: RbacRequestContext,
    now = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "notifications.templates.manage" },
      ctx,
      now,
    );
    const conditions = [];
    if (filters.templateKey)
      conditions.push(eq(notificationTemplates.templateKey, filters.templateKey));
    if (filters.channel) conditions.push(eq(notificationTemplates.channel, filters.channel));
    if (filters.status) conditions.push(eq(notificationTemplates.status, filters.status));
    const rows = await this.dbHandle.db
      .select()
      .from(notificationTemplates)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(
        asc(notificationTemplates.templateKey),
        asc(notificationTemplates.channel),
        asc(notificationTemplates.locale),
        desc(notificationTemplates.version),
      )
      .limit(clampLimit(filters.limit, 100, 200));
    return { items: rows.map(mapTemplate) };
  }

  async createTemplate(
    actor: ValidatedSessionContext,
    input: NotificationTemplateInput,
    ctx: RbacRequestContext,
    now = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "notifications.templates.manage" },
      ctx,
      now,
    );
    assertTemplateText("subjectTemplate", input.subjectTemplate);
    assertTemplateText("bodyTemplate", input.bodyTemplate);
    const locale = input.locale ?? "en";
    try {
      return await withTransaction(this.dbHandle.db, async (tx) => {
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext(${`notif-tpl:${input.templateKey}:${input.channel}:${locale}`}))`,
        );
        const [maxRow] = await tx
          .select({ v: sql<number | null>`max(${notificationTemplates.version})` })
          .from(notificationTemplates)
          .where(
            and(
              eq(notificationTemplates.templateKey, input.templateKey),
              eq(notificationTemplates.channel, input.channel),
              eq(notificationTemplates.locale, locale),
            ),
          );
        const version = (maxRow?.v ?? 0) + 1;
        const [row] = await tx
          .insert(notificationTemplates)
          .values({
            templateKey: input.templateKey,
            channel: input.channel,
            locale,
            subjectTemplate: input.subjectTemplate,
            bodyTemplate: input.bodyTemplate,
            status: "draft",
            version,
            createdByUserId: actor.userId,
            updatedByUserId: actor.userId,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        await recordAuditLog(tx, {
          category: "admin.notification_template.created",
          outcome: "success",
          actorUserId: actor.userId,
          requestId: ctx.requestId,
          sourceContext: "admin.phase11.notifications",
          meta: {
            templateId: row!.id,
            templateKey: input.templateKey,
            channel: input.channel,
            version,
          },
        });
        return mapTemplate(row!);
      });
    } catch (err) {
      if (extractPgErrorCodeAndConstraint(err).code === "23505") {
        throw conflict(
          "NOTIFICATION_TEMPLATE_CONFLICT",
          "A concurrent template version was created; retry.",
        );
      }
      throw err;
    }
  }

  async updateTemplate(
    actor: ValidatedSessionContext,
    templateId: string,
    input: { subjectTemplate?: string; bodyTemplate?: string },
    ctx: RbacRequestContext,
    now = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "notifications.templates.manage" },
      ctx,
      now,
    );
    if (input.subjectTemplate !== undefined)
      assertTemplateText("subjectTemplate", input.subjectTemplate);
    if (input.bodyTemplate !== undefined) assertTemplateText("bodyTemplate", input.bodyTemplate);
    return withTransaction(this.dbHandle.db, async (tx) => {
      const [existing] = await tx
        .select()
        .from(notificationTemplates)
        .where(eq(notificationTemplates.id, templateId))
        .for("update");
      if (!existing) throw notFound("NOTIFICATION_TEMPLATE_NOT_FOUND", "Template not found.");
      if (existing.status !== "draft") {
        throw conflict("NOTIFICATION_TEMPLATE_NOT_DRAFT", "Only draft templates can be edited.");
      }
      const [row] = await tx
        .update(notificationTemplates)
        .set({
          ...(input.subjectTemplate !== undefined
            ? { subjectTemplate: input.subjectTemplate }
            : {}),
          ...(input.bodyTemplate !== undefined ? { bodyTemplate: input.bodyTemplate } : {}),
          updatedByUserId: actor.userId,
          updatedAt: now,
        })
        .where(eq(notificationTemplates.id, templateId))
        .returning();
      await recordAuditLog(tx, {
        category: "admin.notification_template.updated",
        outcome: "success",
        actorUserId: actor.userId,
        requestId: ctx.requestId,
        sourceContext: "admin.phase11.notifications",
        meta: { templateId, templateKey: existing.templateKey, version: existing.version },
      });
      return mapTemplate(row!);
    });
  }

  async activateTemplate(
    actor: ValidatedSessionContext,
    templateId: string,
    ctx: RbacRequestContext,
    now = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "notifications.templates.manage", requireStepUp: true },
      ctx,
      now,
    );
    return withTransaction(this.dbHandle.db, async (tx) => {
      const [target] = await tx
        .select()
        .from(notificationTemplates)
        .where(eq(notificationTemplates.id, templateId))
        .for("update");
      if (!target) throw notFound("NOTIFICATION_TEMPLATE_NOT_FOUND", "Template not found.");
      if (target.status !== "draft") {
        throw conflict("NOTIFICATION_TEMPLATE_NOT_DRAFT", "Only draft templates can be activated.");
      }
      // Re-validate at activation time (defense in depth).
      assertTemplateText("subjectTemplate", target.subjectTemplate);
      assertTemplateText("bodyTemplate", target.bodyTemplate);

      const retired = await tx
        .update(notificationTemplates)
        .set({ status: "retired", updatedAt: now })
        .where(
          and(
            eq(notificationTemplates.templateKey, target.templateKey),
            eq(notificationTemplates.channel, target.channel),
            eq(notificationTemplates.locale, target.locale),
            eq(notificationTemplates.status, "active"),
          ),
        )
        .returning({ version: notificationTemplates.version });
      const [row] = await tx
        .update(notificationTemplates)
        .set({ status: "active", activatedAt: now, updatedByUserId: actor.userId, updatedAt: now })
        .where(eq(notificationTemplates.id, templateId))
        .returning();
      await recordAuditLog(tx, {
        category: "admin.notification_template.activated",
        outcome: "success",
        actorUserId: actor.userId,
        requestId: ctx.requestId,
        sourceContext: "admin.phase11.notifications",
        meta: {
          templateId,
          templateKey: target.templateKey,
          channel: target.channel,
          version: target.version,
          retiredVersion: retired[0]?.version ?? null,
        },
      });
      return mapTemplate(row!);
    });
  }

  /** Renders with synthetic sample variables. Never sends anything. */
  async previewTemplate(
    actor: ValidatedSessionContext,
    input: {
      templateId?: string;
      subjectTemplate?: string;
      bodyTemplate?: string;
      sampleVariables?: Record<string, string>;
    },
    ctx: RbacRequestContext,
    now = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "notifications.templates.manage" },
      ctx,
      now,
    );
    let subject = input.subjectTemplate;
    let body = input.bodyTemplate;
    let source: { templateId: string | null; templateKey: string | null; version: number | null } =
      {
        templateId: null,
        templateKey: null,
        version: null,
      };
    if (input.templateId) {
      const [row] = await this.dbHandle.db
        .select()
        .from(notificationTemplates)
        .where(eq(notificationTemplates.id, input.templateId))
        .limit(1);
      if (!row) throw notFound("NOTIFICATION_TEMPLATE_NOT_FOUND", "Template not found.");
      subject = row.subjectTemplate;
      body = row.bodyTemplate;
      source = { templateId: row.id, templateKey: row.templateKey, version: row.version };
    }
    if (subject === undefined || body === undefined) {
      throw badRequest(
        "TEMPLATE_PREVIEW_INPUT_REQUIRED",
        "Provide templateId or both subjectTemplate and bodyTemplate.",
      );
    }
    assertTemplateText("subjectTemplate", subject);
    assertTemplateText("bodyTemplate", body);
    const vars = sanitizeSampleOverrides(input.sampleVariables);
    return {
      source,
      rendered: {
        subject: renderNotificationTemplate(subject, vars),
        body: renderNotificationTemplate(body, vars),
      },
      sampleVariablesUsed: vars,
      sent: false as const,
    };
  }

  // ---- channels -----------------------------------------------------------

  async listChannelConfigs(
    actor: ValidatedSessionContext,
    ctx: RbacRequestContext,
    now = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "notifications.channels.read" },
      ctx,
      now,
    );
    const rows = await this.dbHandle.db
      .select()
      .from(notificationChannelConfigs)
      .orderBy(asc(notificationChannelConfigs.channel));
    return {
      items: rows.map((r) => ({
        channel: r.channel as NotificationChannel,
        enabled: r.enabled,
        config: r.configJson,
        updatedAt: r.updatedAt.toISOString(),
      })),
      productionProvidersAllowed: false as const,
    };
  }

  async updateChannelConfig(
    actor: ValidatedSessionContext,
    channel: NotificationChannel,
    input: { enabled?: boolean; config?: Record<string, unknown> },
    ctx: RbacRequestContext,
    now = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "notifications.templates.manage", requireStepUp: true },
      ctx,
      now,
    );
    if (input.config !== undefined) {
      const keys = Object.keys(input.config);
      const hasProviderHint = keys.some((k) => k !== "delivery" && PROVIDER_HINT_KEYS_RE.test(k));
      const extraKeys = keys.filter((k) => k !== "delivery");
      if (
        hasProviderHint ||
        extraKeys.length > 0 ||
        (keys.includes("delivery") && input.config.delivery !== FIXED_CHANNEL_DELIVERY[channel])
      ) {
        await recordAuditLog(this.dbHandle.db, {
          category: "admin.notification_channel.provider_refused",
          outcome: "denied",
          actorUserId: actor.userId,
          requestId: ctx.requestId,
          sourceContext: "admin.phase11.notifications",
          meta: { channel },
        }).catch(() => undefined);
        throw badRequest(
          "PRODUCTION_PROVIDER_REFUSED",
          `The ${channel} channel is fixed to "${FIXED_CHANNEL_DELIVERY[channel]}"; external or production providers are not configurable here.`,
        );
      }
    }
    if (channel === "push_stub" && input.enabled === true) {
      throw badRequest("PUSH_STUB_CANNOT_BE_ENABLED", "The push channel is a disabled stub.");
    }
    return withTransaction(this.dbHandle.db, async (tx) => {
      const [existing] = await tx
        .select()
        .from(notificationChannelConfigs)
        .where(eq(notificationChannelConfigs.channel, channel))
        .for("update");
      if (!existing) throw notFound("NOTIFICATION_CHANNEL_NOT_FOUND", "Channel config not found.");
      const [row] = await tx
        .update(notificationChannelConfigs)
        .set({
          enabled: input.enabled ?? existing.enabled,
          configJson: { delivery: FIXED_CHANNEL_DELIVERY[channel] },
          updatedByUserId: actor.userId,
          updatedAt: now,
        })
        .where(eq(notificationChannelConfigs.channel, channel))
        .returning();
      await recordAuditLog(tx, {
        category: "admin.notification_channel.updated",
        outcome: "success",
        actorUserId: actor.userId,
        requestId: ctx.requestId,
        sourceContext: "admin.phase11.notifications",
        meta: { channel, enabledFrom: existing.enabled, enabledTo: row!.enabled },
      });
      return {
        channel,
        enabled: row!.enabled,
        config: row!.configJson,
        updatedAt: row!.updatedAt.toISOString(),
      };
    });
  }

  // ---- local test send ----------------------------------------------------

  /**
   * Queues a LOCAL test message through the transactional outbox, addressed ONLY to the acting
   * staff member, rendered with synthetic sample variables. Refused outside `local`/`test`.
   */
  async sendLocalTest(
    actor: ValidatedSessionContext,
    input: { templateId: string },
    ctx: RbacRequestContext,
    now = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "notifications.templates.manage", requireStepUp: true },
      ctx,
      now,
    );
    if (!isLocalOrTestEnv(this.appEnv)) {
      throw forbidden(
        "TEST_SEND_DISABLED_IN_ENV",
        "Local test sends are only available when APP_ENV is local or test.",
      );
    }
    return withTransaction(this.dbHandle.db, async (tx) => {
      const [template] = await tx
        .select()
        .from(notificationTemplates)
        .where(eq(notificationTemplates.id, input.templateId))
        .limit(1);
      if (!template) throw notFound("NOTIFICATION_TEMPLATE_NOT_FOUND", "Template not found.");
      const channel = template.channel as NotificationChannel;
      if (channel === "push_stub") {
        throw badRequest("PUSH_STUB_CANNOT_BE_ENABLED", "The push channel is a disabled stub.");
      }
      const [channelCfg] = await tx
        .select()
        .from(notificationChannelConfigs)
        .where(eq(notificationChannelConfigs.channel, channel))
        .limit(1);
      if (!channelCfg?.enabled) {
        throw conflict("NOTIFICATION_CHANNEL_DISABLED", `The ${channel} channel is disabled.`);
      }
      assertTemplateText("subjectTemplate", template.subjectTemplate);
      assertTemplateText("bodyTemplate", template.bodyTemplate);
      const vars = sanitizeSampleOverrides(undefined);
      const queued = await enqueueOutboxEvent(tx, {
        eventType: "admin.notification.test_send",
        payload: {
          templateId: template.id,
          templateKey: template.templateKey,
          templateVersion: template.version,
          channel,
          delivery: FIXED_CHANNEL_DELIVERY[channel],
          recipientUserId: actor.userId,
          subject: renderNotificationTemplate(template.subjectTemplate, vars),
          body: renderNotificationTemplate(template.bodyTemplate, vars),
          sampleDataOnly: true,
        },
      });
      await recordAuditLog(tx, {
        category: "admin.notification_template.test_send_queued",
        outcome: "success",
        actorUserId: actor.userId,
        requestId: ctx.requestId,
        sourceContext: "admin.phase11.notifications",
        meta: { templateId: template.id, channel, outboxEventId: queued.eventId },
      });
      return {
        queued: true as const,
        outboxEventId: queued.eventId,
        delivery: FIXED_CHANNEL_DELIVERY[channel],
        recipient: "acting_staff_member_only" as const,
      };
    });
  }

  // ---- diagnostics --------------------------------------------------------

  /** Delivery diagnostics from outbox row COUNTS only (no payloads, no recipients). */
  async getDeliveryDiagnostics(
    actor: ValidatedSessionContext,
    ctx: RbacRequestContext,
    now = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "notifications.channels.read" },
      ctx,
      now,
    );
    const db = this.dbHandle.db;
    const since = new Date(now.getTime() - 7 * 86_400_000);
    const [byStatus, byType, oldestPending, channels] = await Promise.all([
      db
        .select({ status: outboxEvents.status, cnt: count() })
        .from(outboxEvents)
        .groupBy(outboxEvents.status),
      db
        .select({ eventType: outboxEvents.eventType, status: outboxEvents.status, cnt: count() })
        .from(outboxEvents)
        .where(gte(outboxEvents.createdAt, since))
        .groupBy(outboxEvents.eventType, outboxEvents.status)
        .orderBy(desc(count()))
        .limit(50),
      db
        .select({ oldest: sql<Date | null>`min(${outboxEvents.createdAt})` })
        .from(outboxEvents)
        .where(and(eq(outboxEvents.status, "pending"), isNull(outboxEvents.publishedAt))),
      db.select().from(notificationChannelConfigs).orderBy(asc(notificationChannelConfigs.channel)),
    ]);

    const statusCounts: Record<string, number> = {};
    for (const r of byStatus) statusCounts[r.status] = Number(r.cnt);
    const oldest = oldestPending[0]?.oldest ? new Date(oldestPending[0].oldest) : null;

    return {
      generatedAt: now.toISOString(),
      outboxStatusCounts: statusCounts,
      recentByEventType: byType.map((r) => ({
        eventType: r.eventType,
        status: r.status,
        count: Number(r.cnt),
      })),
      recentWindowDays: 7,
      oldestPendingAgeSeconds: oldest
        ? Math.max(0, Math.round((now.getTime() - oldest.getTime()) / 1000))
        : null,
      channels: channels.map((c) => ({
        channel: c.channel,
        enabled: c.enabled,
        delivery: (c.configJson as Record<string, unknown>).delivery ?? null,
      })),
      externalDelivery: "none_configured" as const,
    };
  }
}
