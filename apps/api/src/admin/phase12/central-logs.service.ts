import { auditLogs, opsStructuredEvents, securityEvents } from "@retro-social/db";
import {
  and,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  lte,
  or,
  type DbHandle,
} from "@retro-social/db/client";
import type { ValidatedSessionContext } from "../../auth/session.service.js";
import { RbacService, type RbacRequestContext } from "../../rbac/rbac.service.js";
import {
  badRequest,
  clampLimit,
  clampOffset,
  escapeLikePattern,
} from "../phase11/phase11-common.js";
import { LOG_REDACTION_POLICY, redactLogMetadata, redactLogString } from "./ops-redaction.js";

export const LOG_SOURCES = ["ops_structured_events", "security_events", "audit_logs"] as const;
export type LogSource = (typeof LOG_SOURCES)[number];

export const LOG_SEVERITIES = ["debug", "info", "warning", "error", "critical"] as const;
export type LogSeverity = (typeof LOG_SEVERITIES)[number];

const SOURCE_LABELS: Record<LogSource, string> = {
  ops_structured_events: "Operational structured events (ops_structured_events)",
  security_events: "Security events (security_events)",
  audit_logs: "Privileged admin audit log (audit_logs)",
};

/** security_events / audit_logs have no severity column; severity is DERIVED from outcome. */
const OUTCOME_TO_SEVERITY: Record<string, LogSeverity> = {
  success: "info",
  denied: "warning",
  failure: "warning",
  error: "error",
};

function outcomesForSeverity(severity: LogSeverity): string[] {
  return Object.entries(OUTCOME_TO_SEVERITY)
    .filter(([, sev]) => sev === severity)
    .map(([outcome]) => outcome);
}

export type LogSourceStatus = "ok" | "zero" | "unavailable" | "excluded_by_filter";

export interface CentralLogFilters {
  sources?: readonly LogSource[];
  severity?: LogSeverity;
  service?: string;
  category?: string;
  outcome?: string;
  q?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

export interface CentralLogEntry {
  id: string;
  source: LogSource;
  sourceLabel: string;
  createdAt: string;
  severity: LogSeverity;
  /** `true` when severity was derived from `outcome` rather than stored. */
  severityDerived: boolean;
  service: string | null;
  category: string;
  outcome: string | null;
  message: string;
  requestId: string | null;
  correlationId: string | null;
  environment: string | null;
  metadata: Record<string, unknown>;
}

interface SourceFetch {
  source: LogSource;
  status: LogSourceStatus;
  total: number | null;
  rows: CentralLogEntry[];
}

type Cond = ReturnType<typeof eq>;

const MAX_WINDOW = 1_000;

function parseBoundary(raw: string | undefined, label: string): Date | null {
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    throw badRequest("INVALID_DATE_RANGE", `${label} must be a valid ISO-8601 date/time.`);
  }
  return d;
}

function likeFragment(raw: string): string {
  return `%${escapeLikePattern(raw.trim().slice(0, 64))}%`;
}

/**
 * Phase 12 central log viewer (`GET /v1/admin/logs`).
 *
 * Reads THREE distinct database tables side by side and labels every row with its source. It does
 * not merge them into one trusted store: these are ordinary PostgreSQL tables protected by
 * database-grant append-only for runtime roles. They are NOT tamper-proof, hash-chained, or
 * archived to external WORM storage (Production Readiness Register #14). Responses always say so.
 *
 * Honesty: a source that cannot be queried is reported `unavailable` (never silently zero); a
 * source that is queried and empty is `zero`. All metadata passes through `redactLogMetadata`;
 * IP addresses, user agents, and user identifiers are never returned.
 */
export class CentralLogsService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly rbacService: RbacService,
    private readonly environment: string,
  ) {}

  async listLogs(
    actor: ValidatedSessionContext,
    filters: CentralLogFilters,
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(actor, { permission: "ops.logs.read" }, ctx, now);

    const limit = clampLimit(filters.limit, 50, 100);
    const offset = Math.min(clampOffset(filters.offset), MAX_WINDOW);
    const window = limit + offset;
    const from = parseBoundary(filters.from, "from");
    const to = parseBoundary(filters.to, "to");
    if (from && to && from.getTime() > to.getTime()) {
      throw badRequest("INVALID_DATE_RANGE", "`from` must not be after `to`.");
    }
    const requested = new Set<LogSource>(
      filters.sources && filters.sources.length > 0 ? filters.sources : LOG_SOURCES,
    );

    const resolved: SourceFetch[] = await Promise.all(
      LOG_SOURCES.map((source) =>
        requested.has(source)
          ? this.fetchSource(source, filters, from, to, window)
          : Promise.resolve<SourceFetch>({
              source,
              status: "excluded_by_filter",
              total: null,
              rows: [],
            }),
      ),
    );

    const merged = resolved
      .flatMap((r) => r.rows)
      .sort((a, b) =>
        a.createdAt === b.createdAt ? (a.id < b.id ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1,
      );
    const items = merged.slice(offset, offset + limit);

    const queried = resolved.filter((r) => r.status === "ok" || r.status === "zero");
    const unavailable = resolved.filter((r) => r.status === "unavailable");
    const total = queried.length > 0 ? queried.reduce((sum, r) => sum + (r.total ?? 0), 0) : null;

    return {
      generatedAt: now.toISOString(),
      environment: this.environment,
      limit,
      offset,
      total,
      partial: unavailable.length > 0,
      sources: resolved.map((r) => ({
        source: r.source,
        label: SOURCE_LABELS[r.source],
        status: r.status,
        total: r.total,
      })),
      items,
      redaction: {
        policy: LOG_REDACTION_POLICY,
        applied: true,
        note: "Secrets, tokens, emails, IP addresses, user agents, and user identifiers are never returned by this viewer.",
      },
      severityMapping: {
        note: "security_events and audit_logs store an outcome, not a severity. Severity shown for them is derived: success→info, denied/failure→warning, error→error.",
      },
      integrity: {
        tamperEvident: false,
        hashChain: "not_configured",
        wormArchive: "not_configured",
        externalLogSink: "not_configured",
        note: "These are ordinary PostgreSQL tables. Runtime roles are database-grant append-only (INSERT+SELECT), which limits application writes but is NOT tamper-proof and NOT WORM archival. Do not treat this view as an immutable audit record.",
      },
    };
  }

  private async fetchSource(
    source: LogSource,
    filters: CentralLogFilters,
    from: Date | null,
    to: Date | null,
    window: number,
  ): Promise<SourceFetch> {
    const excluded = (): SourceFetch => ({
      source,
      status: "excluded_by_filter",
      total: null,
      rows: [],
    });

    try {
      if (source === "ops_structured_events") {
        // `outcome` is not an ops-event concept.
        if (filters.outcome) return excluded();
        const t = opsStructuredEvents;
        const conds: Cond[] = [];
        if (filters.severity) conds.push(eq(t.severity, filters.severity));
        if (filters.service) conds.push(eq(t.service, filters.service.trim().slice(0, 64)));
        if (filters.category) conds.push(ilike(t.category, likeFragment(filters.category)));
        if (filters.q) {
          const p = likeFragment(filters.q);
          conds.push(or(ilike(t.message, p), ilike(t.category, p))!);
        }
        if (from) conds.push(gte(t.createdAt, from));
        if (to) conds.push(lte(t.createdAt, to));
        const where = conds.length > 0 ? and(...conds) : undefined;
        const [totalRow] = await this.dbHandle.db.select({ cnt: count() }).from(t).where(where);
        const rows = await this.dbHandle.db
          .select()
          .from(t)
          .where(where)
          .orderBy(desc(t.createdAt), desc(t.id))
          .limit(window);
        const total = Number(totalRow?.cnt ?? 0);
        return {
          source,
          status: total === 0 ? "zero" : "ok",
          total,
          rows: rows.map((r) => ({
            id: `${source}:${r.id}`,
            source,
            sourceLabel: SOURCE_LABELS[source],
            createdAt: r.createdAt.toISOString(),
            severity: r.severity as LogSeverity,
            severityDerived: false,
            service: r.service,
            category: r.category,
            outcome: null,
            message: redactLogString(r.message),
            requestId: r.requestId,
            correlationId: r.correlationId,
            environment: r.environment,
            metadata: redactLogMetadata(r.metadataJson),
          })),
        };
      }

      // security_events / audit_logs share outcome-derived severity and have no service column.
      if (filters.service) return excluded();
      const t = source === "security_events" ? securityEvents : auditLogs;
      const conds: Cond[] = [];
      if (filters.severity) {
        const outcomes = outcomesForSeverity(filters.severity);
        if (outcomes.length === 0) return excluded();
        conds.push(inArray(t.outcome, outcomes));
      }
      if (filters.outcome) conds.push(eq(t.outcome, filters.outcome));
      if (filters.category) conds.push(ilike(t.category, likeFragment(filters.category)));
      if (filters.q) conds.push(ilike(t.category, likeFragment(filters.q)));
      if (from) conds.push(gte(t.createdAt, from));
      if (to) conds.push(lte(t.createdAt, to));
      const where = conds.length > 0 ? and(...conds) : undefined;
      const [totalRow] = await this.dbHandle.db.select({ cnt: count() }).from(t).where(where);
      const rows = await this.dbHandle.db
        .select({
          id: t.id,
          category: t.category,
          outcome: t.outcome,
          requestId: t.requestId,
          meta: t.meta,
          createdAt: t.createdAt,
        })
        .from(t)
        .where(where)
        .orderBy(desc(t.createdAt), desc(t.id))
        .limit(window);
      const total = Number(totalRow?.cnt ?? 0);
      return {
        source,
        status: total === 0 ? "zero" : "ok",
        total,
        rows: rows.map((r) => ({
          id: `${source}:${r.id}`,
          source,
          sourceLabel: SOURCE_LABELS[source],
          createdAt: r.createdAt.toISOString(),
          severity: OUTCOME_TO_SEVERITY[r.outcome] ?? "info",
          severityDerived: true,
          service: null,
          category: r.category,
          outcome: r.outcome,
          message: `${r.category} (${r.outcome})`,
          requestId: r.requestId,
          correlationId: null,
          environment: null,
          metadata: redactLogMetadata(r.meta),
        })),
      };
    } catch {
      // Honest degradation: an unreadable source is "unavailable", never silently zero.
      return { source, status: "unavailable", total: null, rows: [] };
    }
  }
}
