import {
  analyticsDailySnapshots,
  blogs,
  forumTopics,
  membershipEntitlementGrants,
  sessions,
  users,
} from "@retro-social/db";
import {
  and,
  asc,
  count,
  eq,
  gte,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  recordAuditLog,
  sql,
  type DbHandle,
} from "@retro-social/db/client";
import type { ValidatedSessionContext } from "../../auth/session.service.js";
import { RbacService, type RbacRequestContext } from "../../rbac/rbac.service.js";
import { badRequest } from "./phase11-common.js";

/** Cohorts smaller than this are never disclosed (privacy suppression). */
export const ANALYTICS_MIN_COHORT = 5;
export const ANALYTICS_DEFINITION_VERSION = "analytics-v1";
const MAX_RANGE_DAYS = 366;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export type AnalyticsMetricStatus =
  "ok" | "zero" | "unavailable" | "unauthorized" | "insufficient_data" | "suppressed_small_cohort";

export interface AnalyticsMetric {
  status: AnalyticsMetricStatus;
  value: number | null;
  definition: string;
}

/** Converts a raw non-negative count into an honest metric (zero / ok / suppressed). */
export function buildCountMetric(n: number, definition: string): AnalyticsMetric {
  if (n === 0) return { status: "zero", value: 0, definition };
  if (n < ANALYTICS_MIN_COHORT) {
    return { status: "suppressed_small_cohort", value: null, definition };
  }
  return { status: "ok", value: n, definition };
}

function unavailableMetric(definition: string): AnalyticsMetric {
  return { status: "unavailable", value: null, definition };
}

export function parseUtcDateRange(
  from: string | undefined,
  to: string | undefined,
): { from: string; to: string; start: Date; endExclusive: Date } {
  if (!from || !to || !DATE_RE.test(from) || !DATE_RE.test(to)) {
    throw badRequest(
      "ANALYTICS_RANGE_REQUIRED",
      "Provide explicit UTC `from` and `to` dates in YYYY-MM-DD format.",
    );
  }
  const start = new Date(`${from}T00:00:00.000Z`);
  const endDay = new Date(`${to}T00:00:00.000Z`);
  if (
    Number.isNaN(start.getTime()) ||
    Number.isNaN(endDay.getTime()) ||
    start.toISOString().slice(0, 10) !== from ||
    endDay.toISOString().slice(0, 10) !== to
  ) {
    throw badRequest("ANALYTICS_RANGE_INVALID", "Dates must be valid calendar dates (UTC).");
  }
  if (start.getTime() > endDay.getTime()) {
    throw badRequest("ANALYTICS_RANGE_INVALID", "`from` must not be after `to`.");
  }
  const days = Math.round((endDay.getTime() - start.getTime()) / 86_400_000) + 1;
  if (days > MAX_RANGE_DAYS) {
    throw badRequest(
      "ANALYTICS_RANGE_TOO_LARGE",
      `Date range may not exceed ${MAX_RANGE_DAYS} days.`,
    );
  }
  return { from, to, start, endExclusive: new Date(endDay.getTime() + 86_400_000) };
}

/**
 * Phase 11 aggregated analytics (`GET /v1/admin/analytics`).
 *
 * Honesty rules: every number is a live SQL aggregate or a persisted snapshot; there is NO
 * fabricated/demo data. Small cohorts (0 < n < 5) are suppressed, private messaging is
 * intentionally never queried, only UTC calendar boundaries are used, and results contain no PII.
 */
export class AnalyticsService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly rbacService: RbacService,
  ) {}

  async getAggregatedMetrics(
    actor: ValidatedSessionContext,
    query: { from?: string; to?: string },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "analytics.aggregated" },
      ctx,
      now,
    );
    const range = parseUtcDateRange(query.from, query.to);
    const { start, endExclusive } = range;
    const db = this.dbHandle.db;

    const [
      registrationsRow,
      verifiedRow,
      activeRow,
      sessionHistoryRow,
      newGrantsRow,
      activeGrantsRow,
      grantsByKeyRows,
      blogsRow,
      topicsRow,
      snapshotRows,
    ] = await Promise.all([
      db
        .select({ cnt: count() })
        .from(users)
        .where(and(gte(users.createdAt, start), lt(users.createdAt, endExclusive))),
      db
        .select({ cnt: count() })
        .from(users)
        .where(
          and(
            isNotNull(users.emailVerifiedAt),
            gte(users.emailVerifiedAt, start),
            lt(users.emailVerifiedAt, endExclusive),
          ),
        ),
      db
        .select({ cnt: sql<number>`count(distinct ${sessions.userId})::int` })
        .from(sessions)
        .where(
          and(
            eq(sessions.sessionScope, "standard"),
            lt(sessions.createdAt, endExclusive),
            gte(sessions.lastSeenAt, start),
          ),
        ),
      db.select({ earliest: sql<Date | null>`min(${sessions.createdAt})` }).from(sessions),
      db
        .select({ cnt: count() })
        .from(membershipEntitlementGrants)
        .where(
          and(
            gte(membershipEntitlementGrants.grantedAt, start),
            lt(membershipEntitlementGrants.grantedAt, endExclusive),
          ),
        ),
      db
        .select({ cnt: count() })
        .from(membershipEntitlementGrants)
        .where(this.activeAsOf(endExclusive)),
      db
        .select({
          entitlementKey: membershipEntitlementGrants.entitlementKey,
          cnt: count(),
        })
        .from(membershipEntitlementGrants)
        .where(this.activeAsOf(endExclusive))
        .groupBy(membershipEntitlementGrants.entitlementKey)
        .orderBy(asc(membershipEntitlementGrants.entitlementKey)),
      db
        .select({ cnt: count() })
        .from(blogs)
        .where(
          and(
            eq(blogs.status, "published"),
            isNull(blogs.deletedAt),
            gte(blogs.publishedAt, start),
            lt(blogs.publishedAt, endExclusive),
          ),
        ),
      db
        .select({ cnt: count() })
        .from(forumTopics)
        .where(
          and(
            eq(forumTopics.status, "published"),
            gte(forumTopics.createdAt, start),
            lt(forumTopics.createdAt, endExclusive),
          ),
        ),
      db
        .select()
        .from(analyticsDailySnapshots)
        .where(
          and(
            gte(analyticsDailySnapshots.statDate, range.from),
            lte(analyticsDailySnapshots.statDate, range.to),
          ),
        )
        .orderBy(asc(analyticsDailySnapshots.metricKey), asc(analyticsDailySnapshots.statDate)),
    ]);

    const earliestSession = sessionHistoryRow[0]?.earliest ?? null;
    const hasSessionHistory =
      earliestSession !== null && new Date(earliestSession).getTime() < endExclusive.getTime();

    const activeUsers: AnalyticsMetric = hasSessionHistory
      ? buildCountMetric(
          Number(activeRow[0]?.cnt ?? 0),
          "Approximate distinct accounts whose standard session was alive during the UTC range (session created before range end and last seen on/after range start). Session retention limits accuracy; not a precise DAU/MAU.",
        )
      : {
          status: "insufficient_data",
          value: null,
          definition:
            "Approximate distinct active accounts from session records; no session history exists before the end of the range.",
        };

    const breakdownByKey = grantsByKeyRows.map((r) => ({
      entitlementKey: r.entitlementKey,
      metric: buildCountMetric(
        Number(r.cnt),
        "Entitlement grants of this key active as of the end of the UTC range (granted before range end and not revoked before it).",
      ),
    }));

    const series = new Map<
      string,
      Array<{ date: string; status: AnalyticsMetricStatus; value: number | null }>
    >();
    for (const row of snapshotRows) {
      const suppressed =
        row.suppressedSmallCohort ||
        (row.cohortSize !== null && row.cohortSize < ANALYTICS_MIN_COHORT) ||
        (row.cohortSize === null && row.metricValue > 0 && row.metricValue < ANALYTICS_MIN_COHORT);
      const point = suppressed
        ? { date: row.statDate, status: "suppressed_small_cohort" as const, value: null }
        : {
            date: row.statDate,
            status: (row.metricValue === 0 ? "zero" : "ok") as AnalyticsMetricStatus,
            value: row.metricValue,
          };
      const list = series.get(row.metricKey) ?? [];
      list.push(point);
      series.set(row.metricKey, list);
    }

    await recordAuditLog(db, {
      category: "admin.analytics.viewed",
      outcome: "success",
      actorUserId: actor.userId,
      requestId: ctx.requestId,
      sourceContext: "admin.phase11.analytics",
      meta: { from: range.from, to: range.to },
    });

    return {
      generatedAt: now.toISOString(),
      timezone: "UTC" as const,
      definitionVersion: ANALYTICS_DEFINITION_VERSION,
      minimumCohortSize: ANALYTICS_MIN_COHORT,
      range: { from: range.from, to: range.to },
      metrics: {
        "registrations.new_accounts": buildCountMetric(
          Number(registrationsRow[0]?.cnt ?? 0),
          "Accounts created within the UTC range, any status.",
        ),
        "registrations.email_verified": buildCountMetric(
          Number(verifiedRow[0]?.cnt ?? 0),
          "Accounts whose email verification completed within the UTC range.",
        ),
        "users.active_approx": activeUsers,
        "subscriptions.new_entitlement_grants": buildCountMetric(
          Number(newGrantsRow[0]?.cnt ?? 0),
          "Membership entitlement grants (including complimentary) created within the UTC range.",
        ),
        "subscriptions.active_entitlement_grants": buildCountMetric(
          Number(activeGrantsRow[0]?.cnt ?? 0),
          "Membership entitlement grants active as of the end of the UTC range.",
        ),
        "content.blogs_published": buildCountMetric(
          Number(blogsRow[0]?.cnt ?? 0),
          "Blog entries published (status published, not deleted) within the UTC range, all visibilities; counts only.",
        ),
        "content.forum_topics_created": buildCountMetric(
          Number(topicsRow[0]?.cnt ?? 0),
          "Published forum topics created within the UTC range; counts only.",
        ),
        "messaging.private_activity": unavailableMetric(
          "Intentionally not computed: private messaging content and activity are excluded from analytics.",
        ),
      },
      breakdowns: {
        "subscriptions.active_by_entitlement": breakdownByKey,
      },
      snapshots: {
        status: snapshotRows.length === 0 ? ("unavailable" as const) : ("ok" as const),
        note:
          snapshotRows.length === 0
            ? "No persisted daily snapshots exist for this range; only live aggregates above are reported."
            : "Persisted daily snapshots written by the analytics worker.",
        series: Object.fromEntries(series),
      },
    };
  }

  private activeAsOf(endExclusive: Date) {
    return and(
      lt(membershipEntitlementGrants.grantedAt, endExclusive),
      or(
        isNull(membershipEntitlementGrants.revokedAt),
        gte(membershipEntitlementGrants.revokedAt, endExclusive),
      ),
    );
  }
}
