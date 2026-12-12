import { HttpStatus } from "@nestjs/common";
import { platformConfigRevisions, validateSafeJsonObject } from "@retro-social/db";
import {
  and,
  count,
  desc,
  eq,
  recordAuditLog,
  sql,
  withTransaction,
  type DbHandle,
  type PermissionKey,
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
  forbidden,
  isoOrNull,
  notFound,
} from "./phase11-common.js";

export const PLATFORM_CONFIG_KEY_RE = /^[a-z0-9._-]{3,64}$/;
const MAX_PAYLOAD_BYTES = 16_384;

// ---------------------------------------------------------------------------
// Dangerous-key blocklist (FINANCE-PRODUCTION-ACTIVATION-GATE, live payments, public registration)
// ---------------------------------------------------------------------------

/** Splits camelCase / snake / kebab / dotted identifiers into lowercase tokens. */
function tokenize(raw: string): string[] {
  return raw
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 0);
}

const PAYMENT_SCOPE_TOKENS = new Set([
  "payment",
  "payments",
  "finance",
  "financial",
  "crypto",
  "checkout",
  "billing",
  "stripe",
  "paypal",
  "wallet",
  "treasury",
]);

/**
 * True when an identifier could (a) bypass the finance production activation gate, (b) turn on
 * live/production payments, or (c) open PUBLIC_REGISTRATION. Token based so it also catches
 * `payment.live_enabled`, `paymentLiveEnabled`, `public_registration_enabled`,
 * `finance.activation`, `finance-production-activation-gate`, and `bypass_*` flags.
 */
export function isBlockedConfigIdentifier(raw: string): boolean {
  const tokens = tokenize(raw);
  if (tokens.length === 0) return false;
  const has = (t: string) => tokens.includes(t);
  const hasPaymentScope = tokens.some((t) => PAYMENT_SCOPE_TOKENS.has(t));
  if (has("bypass")) return true;
  if (has("live") && hasPaymentScope) return true;
  if (has("production") && hasPaymentScope) return true;
  if (has("activation") && (hasPaymentScope || has("gate") || has("production"))) return true;
  if (has("gate") && (has("activation") || has("finance") || has("production"))) return true;
  if (has("public") && has("registration")) return true;
  if (has("registration") && has("open") && has("public")) return true;
  return false;
}

function scanForBlockedIdentifiers(value: unknown, depth = 0): boolean {
  if (depth > 8) return true; // unreasonably deep structures are rejected outright
  if (typeof value === "string") {
    return value.length <= 160 && isBlockedConfigIdentifier(value);
  }
  if (Array.isArray(value)) return value.some((v) => scanForBlockedIdentifiers(v, depth + 1));
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).some(
      ([k, v]) => isBlockedConfigIdentifier(k) || scanForBlockedIdentifiers(v, depth + 1),
    );
  }
  return false;
}

const BLOCKED_ERROR = () =>
  new AuthApiError({
    statusCode: HttpStatus.FORBIDDEN,
    code: "CONFIG_KEY_BLOCKED",
    message:
      "This configuration cannot be managed through revisions: it could bypass the finance production activation gate, enable live payments, or open public registration.",
  });

/** Throws if the key or ANY nested key/value could bypass finance/registration safeguards. */
export function assertConfigNotDangerous(
  configKey: string,
  payload: Record<string, unknown>,
): void {
  if (isBlockedConfigIdentifier(configKey) || scanForBlockedIdentifiers(payload)) {
    throw BLOCKED_ERROR();
  }
}

function assertSafePayload(payload: Record<string, unknown>): void {
  if (
    payload === null ||
    typeof payload !== "object" ||
    Array.isArray(payload) ||
    Object.keys(payload).length === 0
  ) {
    throw badRequest("INVALID_CONFIG_PAYLOAD", "Payload must be a non-empty JSON object.");
  }
  try {
    validateSafeJsonObject(payload, MAX_PAYLOAD_BYTES, "config payload");
  } catch {
    throw badRequest(
      "UNSAFE_CONFIG_PAYLOAD",
      "Payload is too large, too deeply nested, or contains secret-like fields or values.",
    );
  }
}

type RevisionRow = typeof platformConfigRevisions.$inferSelect;

function mapRevision(r: RevisionRow) {
  return {
    id: r.id,
    configKey: r.configKey,
    revision: r.revision,
    status: r.status,
    payload: r.payloadJson,
    changeSummary: r.changeSummary,
    proposedByUserId: r.proposedByUserId,
    approvedByUserId: r.approvedByUserId,
    proposedAt: r.proposedAt.toISOString(),
    approvedAt: isoOrNull(r.approvedAt),
    activatedAt: isoOrNull(r.activatedAt),
    retiredAt: isoOrNull(r.retiredAt),
  };
}

const SELF_APPROVAL_ERROR = () =>
  forbidden(
    "SELF_APPROVAL_FORBIDDEN",
    "Dual control: a configuration revision cannot be approved by its proposer.",
  );

/**
 * Phase 11 platform configuration revisions (`/v1/admin/config/*`).
 *
 * Dual control: proposer !== approver (service check + DB CHECK constraint). Dangerous keys
 * (live payments, finance activation gate bypass, PUBLIC_REGISTRATION) are rejected at propose,
 * approve, activate, and rollback time. Nothing in this service enables payments or registration.
 */
export class PlatformConfigService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly rbacService: RbacService,
  ) {}

  async proposeRevision(
    actor: ValidatedSessionContext,
    input: { configKey: string; payload: Record<string, unknown>; changeSummary: string },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "config.revisions.propose" },
      ctx,
      now,
    );
    if (!PLATFORM_CONFIG_KEY_RE.test(input.configKey)) {
      throw badRequest("INVALID_CONFIG_KEY", "configKey must be 3-64 chars of [a-z0-9._-].");
    }
    const changeSummary = input.changeSummary.trim();
    if (changeSummary.length < 10 || changeSummary.length > 1000) {
      throw badRequest("INVALID_CHANGE_SUMMARY", "changeSummary must be 10-1000 characters.");
    }
    assertSafePayload(input.payload);
    try {
      assertConfigNotDangerous(input.configKey, input.payload);
    } catch (err) {
      await recordAuditLog(this.dbHandle.db, {
        category: "admin.config.proposal_blocked",
        outcome: "denied",
        actorUserId: actor.userId,
        requestId: ctx.requestId,
        sourceContext: "admin.phase11.config",
        meta: { configKey: input.configKey },
      }).catch(() => undefined);
      throw err;
    }

    return withTransaction(this.dbHandle.db, async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${`platform-config:${input.configKey}`}))`,
      );
      const [maxRow] = await tx
        .select({ v: sql<number | null>`max(${platformConfigRevisions.revision})` })
        .from(platformConfigRevisions)
        .where(eq(platformConfigRevisions.configKey, input.configKey));
      const revision = (maxRow?.v ?? 0) + 1;
      const [row] = await tx
        .insert(platformConfigRevisions)
        .values({
          configKey: input.configKey,
          revision,
          status: "proposed",
          payloadJson: input.payload,
          changeSummary,
          proposedByUserId: actor.userId,
          proposedAt: now,
        })
        .returning();
      await recordAuditLog(tx, {
        category: "admin.config.proposed",
        outcome: "success",
        actorUserId: actor.userId,
        requestId: ctx.requestId,
        sourceContext: "admin.phase11.config",
        meta: { revisionId: row!.id, configKey: input.configKey, revision },
      });
      return mapRevision(row!);
    });
  }

  async approveRevision(
    actor: ValidatedSessionContext,
    revisionId: string,
    input: { decisionNote: string },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "config.revisions.approve", requireStepUp: true },
      ctx,
      now,
    );
    const decisionNote = this.requireNote(input.decisionNote);
    try {
      return await withTransaction(this.dbHandle.db, async (tx) => {
        const row = await this.lockRevision(tx, revisionId);
        if (row.status !== "proposed") {
          throw conflict(
            "CONFIG_REVISION_NOT_PROPOSED",
            "Only proposed revisions can be approved.",
          );
        }
        if (row.proposedByUserId === actor.userId) {
          await recordAuditLog(tx, {
            category: "admin.config.self_approval_denied",
            outcome: "denied",
            actorUserId: actor.userId,
            requestId: ctx.requestId,
            sourceContext: "admin.phase11.config",
            meta: { revisionId, configKey: row.configKey },
          });
          throw SELF_APPROVAL_ERROR();
        }
        assertConfigNotDangerous(row.configKey, row.payloadJson);
        const [updated] = await tx
          .update(platformConfigRevisions)
          .set({ status: "approved", approvedByUserId: actor.userId, approvedAt: now })
          .where(eq(platformConfigRevisions.id, revisionId))
          .returning();
        await recordAuditLog(tx, {
          category: "admin.config.approved",
          outcome: "success",
          actorUserId: actor.userId,
          requestId: ctx.requestId,
          sourceContext: "admin.phase11.config",
          meta: {
            revisionId,
            configKey: row.configKey,
            revision: row.revision,
            decisionNote,
          },
        });
        return mapRevision(updated!);
      });
    } catch (err) {
      if (
        extractPgErrorCodeAndConstraint(err).constraint ===
        "platform_config_revisions_no_self_approve_chk"
      ) {
        throw SELF_APPROVAL_ERROR();
      }
      throw err;
    }
  }

  async rejectRevision(
    actor: ValidatedSessionContext,
    revisionId: string,
    input: { decisionNote: string },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "config.revisions.approve", requireStepUp: true },
      ctx,
      now,
    );
    const decisionNote = this.requireNote(input.decisionNote);
    return withTransaction(this.dbHandle.db, async (tx) => {
      const row = await this.lockRevision(tx, revisionId);
      if (row.status !== "proposed") {
        throw conflict("CONFIG_REVISION_NOT_PROPOSED", "Only proposed revisions can be rejected.");
      }
      const [updated] = await tx
        .update(platformConfigRevisions)
        .set({ status: "rejected", retiredAt: now })
        .where(eq(platformConfigRevisions.id, revisionId))
        .returning();
      await recordAuditLog(tx, {
        category: "admin.config.rejected",
        outcome: "success",
        actorUserId: actor.userId,
        requestId: ctx.requestId,
        sourceContext: "admin.phase11.config",
        meta: { revisionId, configKey: row.configKey, revision: row.revision, decisionNote },
      });
      return mapRevision(updated!);
    });
  }

  async activateRevision(
    actor: ValidatedSessionContext,
    revisionId: string,
    input: { reason: string },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "config.revisions.approve", requireStepUp: true },
      ctx,
      now,
    );
    const reason = this.requireNote(input.reason);
    return withTransaction(this.dbHandle.db, async (tx) => {
      const row = await this.lockRevision(tx, revisionId);
      if (row.status !== "approved") {
        throw conflict(
          "CONFIG_REVISION_NOT_APPROVED",
          "Only dual-control approved revisions can be activated.",
        );
      }
      if (!row.approvedByUserId || row.approvedByUserId === row.proposedByUserId) {
        throw SELF_APPROVAL_ERROR();
      }
      assertConfigNotDangerous(row.configKey, row.payloadJson);
      const retired = await tx
        .update(platformConfigRevisions)
        .set({ status: "retired", retiredAt: now })
        .where(
          and(
            eq(platformConfigRevisions.configKey, row.configKey),
            eq(platformConfigRevisions.status, "active"),
          ),
        )
        .returning({ revision: platformConfigRevisions.revision });
      const [updated] = await tx
        .update(platformConfigRevisions)
        .set({ status: "active", activatedAt: now, retiredAt: null })
        .where(eq(platformConfigRevisions.id, revisionId))
        .returning();
      await recordAuditLog(tx, {
        category: "admin.config.activated",
        outcome: "success",
        actorUserId: actor.userId,
        requestId: ctx.requestId,
        sourceContext: "admin.phase11.config",
        meta: {
          revisionId,
          configKey: row.configKey,
          revision: row.revision,
          retiredRevision: retired[0]?.revision ?? null,
          reason,
        },
      });
      return mapRevision(updated!);
    });
  }

  /**
   * Re-activates a previously active (retired) revision, retiring the current one. The target
   * already passed dual control when first activated; dangerous-key rules are re-checked anyway.
   */
  async rollback(
    actor: ValidatedSessionContext,
    configKey: string,
    input: { targetRevisionId?: string; reason: string },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "config.revisions.approve", requireStepUp: true },
      ctx,
      now,
    );
    const reason = this.requireNote(input.reason);
    return withTransaction(this.dbHandle.db, async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${`platform-config:${configKey}`}))`,
      );
      const [current] = await tx
        .select()
        .from(platformConfigRevisions)
        .where(
          and(
            eq(platformConfigRevisions.configKey, configKey),
            eq(platformConfigRevisions.status, "active"),
          ),
        )
        .for("update");
      if (!current) {
        throw conflict("CONFIG_NO_ACTIVE_REVISION", "No active revision exists to roll back from.");
      }

      const candidates = await tx
        .select()
        .from(platformConfigRevisions)
        .where(
          and(
            eq(platformConfigRevisions.configKey, configKey),
            eq(platformConfigRevisions.status, "retired"),
            sql`${platformConfigRevisions.activatedAt} is not null`,
            sql`${platformConfigRevisions.revision} < ${current.revision}`,
            ...(input.targetRevisionId
              ? [eq(platformConfigRevisions.id, input.targetRevisionId)]
              : []),
          ),
        )
        .orderBy(desc(platformConfigRevisions.revision))
        .limit(1)
        .for("update");
      const target = candidates[0];
      if (!target) {
        throw notFound(
          "CONFIG_ROLLBACK_TARGET_NOT_FOUND",
          "No previously activated revision is available to roll back to.",
        );
      }
      assertConfigNotDangerous(target.configKey, target.payloadJson);

      await tx
        .update(platformConfigRevisions)
        .set({ status: "retired", retiredAt: now })
        .where(eq(platformConfigRevisions.id, current.id));
      const [restored] = await tx
        .update(platformConfigRevisions)
        .set({ status: "active", activatedAt: now, retiredAt: null })
        .where(eq(platformConfigRevisions.id, target.id))
        .returning();
      await recordAuditLog(tx, {
        category: "admin.config.rolled_back",
        outcome: "success",
        actorUserId: actor.userId,
        requestId: ctx.requestId,
        sourceContext: "admin.phase11.config",
        meta: {
          configKey,
          fromRevision: current.revision,
          toRevision: target.revision,
          reason,
        },
      });
      return mapRevision(restored!);
    });
  }

  async listRevisions(
    actor: ValidatedSessionContext,
    filters: { configKey?: string; status?: string; limit?: number; offset?: number },
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.assertAnyPermission(actor, ctx, now);
    const limit = clampLimit(filters.limit, 25, 100);
    const offset = clampOffset(filters.offset);
    const conditions = [];
    if (filters.configKey)
      conditions.push(eq(platformConfigRevisions.configKey, filters.configKey));
    if (filters.status) conditions.push(eq(platformConfigRevisions.status, filters.status));
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [totalRow] = await this.dbHandle.db
      .select({ cnt: count() })
      .from(platformConfigRevisions)
      .where(where);
    const rows = await this.dbHandle.db
      .select()
      .from(platformConfigRevisions)
      .where(where)
      .orderBy(desc(platformConfigRevisions.proposedAt), desc(platformConfigRevisions.revision))
      .limit(limit)
      .offset(offset);
    return { total: Number(totalRow?.cnt ?? 0), limit, offset, items: rows.map(mapRevision) };
  }

  async listActive(
    actor: ValidatedSessionContext,
    ctx: RbacRequestContext,
    now: Date = new Date(),
  ) {
    await this.assertAnyPermission(actor, ctx, now);
    const rows = await this.dbHandle.db
      .select()
      .from(platformConfigRevisions)
      .where(eq(platformConfigRevisions.status, "active"))
      .orderBy(platformConfigRevisions.configKey);
    return { items: rows.map(mapRevision) };
  }

  // ---- internals ----------------------------------------------------------

  private async assertAnyPermission(
    actor: ValidatedSessionContext,
    ctx: RbacRequestContext,
    now: Date,
  ): Promise<void> {
    const snapshot = await this.rbacService.assertAuthorized(actor, {}, ctx, now);
    const needed: PermissionKey[] = ["config.revisions.propose", "config.revisions.approve"];
    if (!needed.some((p) => snapshot.permissions.has(p))) {
      throw forbidden(
        "INSUFFICIENT_PERMISSIONS",
        "You do not have the required permission for this action.",
      );
    }
  }

  private requireNote(note: string): string {
    const clean = note.trim();
    if (clean.length < 4 || clean.length > 500) {
      throw badRequest("INVALID_DECISION_NOTE", "A note of 4-500 characters is required.");
    }
    return clean;
  }

  private async lockRevision(tx: Tx, revisionId: string): Promise<RevisionRow> {
    const [row] = await tx
      .select()
      .from(platformConfigRevisions)
      .where(eq(platformConfigRevisions.id, revisionId))
      .for("update");
    if (!row) throw notFound("CONFIG_REVISION_NOT_FOUND", "Configuration revision not found.");
    return row;
  }
}
