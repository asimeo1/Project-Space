import {
  progressionEvents,
  progressionLevelConfigs,
  progressionRankConfigs,
  userProgressionState,
  xpLedger,
} from "@retro-social/db";
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  or,
  sql,
  type Database,
  type Tx,
} from "@retro-social/db/client";
import { computeLevelFromXp } from "@retro-social/shared";
import { FORBIDDEN_PROGRESSION_SOURCES } from "./progression-ledger.service.js";

export interface HookProgressionEvent {
  userId: string;
  actorUserId?: string | null;
  eventType: string;
  sourceEntityType: string;
  sourceEntityId: string;
  idempotencyKey: string;
  metadata?: Record<string, unknown>;
  occurredAt?: Date;
}

/**
 * Lightweight, fail-safe server-side progression event enqueuer.
 * Strictly blocks any forbidden private messaging / moderation report source.
 */
export async function enqueueProgressionEventSafe(
  runner: Database | Tx,
  evt: HookProgressionEvent,
): Promise<void> {
  if (
    FORBIDDEN_PROGRESSION_SOURCES.has(evt.sourceEntityType) ||
    FORBIDDEN_PROGRESSION_SOURCES.has(evt.eventType)
  ) {
    return;
  }
  await runner
    .insert(progressionEvents)
    .values({
      dedupeKey: evt.idempotencyKey.slice(0, 220),
      eventType: evt.eventType,
      recipientUserId: evt.userId,
      actorUserId: evt.actorUserId ?? null,
      sourceEntityType: evt.sourceEntityType,
      sourceEntityId: evt.sourceEntityId,
      payloadJson: evt.metadata ?? {},
      status: "pending",
      createdAt: evt.occurredAt ?? new Date(),
    })
    .onConflictDoNothing({ target: progressionEvents.dedupeKey });
}

/**
 * Append-only compensating XP reversal inside an existing DB transaction.
 * Never mutates or deletes existing xp_ledger rows!
 * Used by RemovalPropagationService (moderation removal / <24h anti-churn delete)
 * and SecurityRevocationService (revoked layouts).
 */
export async function reverseProgressionXpForSourceInTx(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tx: any,
  params: {
    sourceEntityType: string;
    sourceEntityId: string;
    reasonCode: string;
    reasonText: string;
    maxAgeHours?: number;
    now: Date;
  },
): Promise<{ reversedCount: number }> {
  if (FORBIDDEN_PROGRESSION_SOURCES.has(params.sourceEntityType)) {
    return { reversedCount: 0 };
  }

  const candidates = await tx
    .select()
    .from(xpLedger)
    .where(
      and(
        eq(xpLedger.sourceEntityType, params.sourceEntityType),
        eq(xpLedger.sourceEntityId, params.sourceEntityId),
        inArray(xpLedger.entryType, ["award", "pending_hold", "hold_release"]),
      ),
    )
    .orderBy(asc(xpLedger.createdAt));

  if (candidates.length === 0) return { reversedCount: 0 };

  const affectedUsers = new Set<string>();
  const lockedUsers = new Set<string>();
  let reversedCount = 0;

  for (const orig of candidates) {
    if (params.maxAgeHours !== undefined) {
      const ageHours = (params.now.getTime() - new Date(orig.createdAt).getTime()) / 3_600_000;
      if (ageHours > params.maxAgeHours) continue;
    }

    if (!lockedUsers.has(orig.recipientUserId)) {
      await tx.execute(sql`
        SELECT user_id FROM app.user_progression_state
        WHERE user_id = ${orig.recipientUserId}::uuid
        FOR UPDATE
      `);
      lockedUsers.add(orig.recipientUserId);
    }

    const existingRev = await tx
      .select({ id: xpLedger.id })
      .from(xpLedger)
      .where(eq(xpLedger.reversesLedgerId, orig.id))
      .limit(1);
    if (existingRev[0]) continue;

    if (orig.entryType === "pending_hold") {
      const existingRel = await tx
        .select({ id: xpLedger.id })
        .from(xpLedger)
        .where(eq(xpLedger.releasesLedgerId, orig.id))
        .limit(1);
      if (existingRel[0]) continue;
    }

    const isPendingHold = orig.entryType === "pending_hold";
    const xpDelta = isPendingHold ? 0 : -Math.abs(orig.xpDelta);
    const pendingXpDelta = isPendingHold ? -Math.abs(orig.pendingXpDelta || orig.xpDelta) : 0;

    const inserted = await tx
      .insert(xpLedger)
      .values({
        idempotencyKey: `rev:${orig.id}`,
        entryType: "reversal",
        sourceEventType: orig.sourceEventType,
        sourceEntityType: orig.sourceEntityType,
        sourceEntityId: orig.sourceEntityId,
        recipientUserId: orig.recipientUserId,
        ruleVersion: orig.ruleVersion,
        xpDelta,
        pendingXpDelta,
        awardState: "reversed",
        reversesLedgerId: orig.id,
        reasonCode: params.reasonCode,
        metadataJson: { reasonText: params.reasonText, reversedLedgerId: orig.id },
        createdAt: params.now,
      })
      .onConflictDoNothing({ target: xpLedger.idempotencyKey })
      .returning({ id: xpLedger.id });

    if (inserted[0]) {
      affectedUsers.add(orig.recipientUserId);
      reversedCount += 1;
    }
  }

  if (affectedUsers.size > 0) {
    await recomputeAffectedUsersInTx(tx, affectedUsers, params.now, true);
  }

  return { reversedCount };
}

/**
 * Append-only compensating XP restoration when a moderator RESTORES content previously
 * removed/quarantined under `MODERATION_REMOVAL`.
 *
 * Anti-farming invariants:
 * - ONLY restores entries reversed with `reasonCode = 'MODERATION_REMOVAL'` (never voluntary
 *   `<24h` deletes or fraud invalidations).
 * - Uses deterministic idempotency key `restore:${revRow.id}` so repeated moderation
 *   remove/restore cycles CANNOT mint duplicate XP.
 */
export async function restoreModerationReversedXpInTx(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tx: any,
  params: {
    sourceEntityType: string;
    sourceEntityId: string;
    reasonText: string;
    now: Date;
  },
): Promise<{ restoredCount: number }> {
  if (FORBIDDEN_PROGRESSION_SOURCES.has(params.sourceEntityType)) {
    return { restoredCount: 0 };
  }

  const reversals = await tx
    .select()
    .from(xpLedger)
    .where(
      and(
        eq(xpLedger.sourceEntityType, params.sourceEntityType),
        eq(xpLedger.sourceEntityId, params.sourceEntityId),
        eq(xpLedger.entryType, "reversal"),
        eq(xpLedger.reasonCode, "MODERATION_REMOVAL"),
      ),
    )
    .orderBy(asc(xpLedger.createdAt));

  if (reversals.length === 0) return { restoredCount: 0 };

  const affectedUsers = new Set<string>();
  let restoredCount = 0;

  for (const rev of reversals) {
    const restoreXp = Math.abs(rev.xpDelta);
    if (restoreXp <= 0) continue;

    await tx.execute(sql`
      SELECT user_id FROM app.user_progression_state
      WHERE user_id = ${rev.recipientUserId}::uuid
      FOR UPDATE
    `);

    const inserted = await tx
      .insert(xpLedger)
      .values({
        idempotencyKey: `restore:${rev.id}`,
        entryType: "award",
        sourceEventType: rev.sourceEventType,
        sourceEntityType: rev.sourceEntityType,
        sourceEntityId: rev.sourceEntityId,
        recipientUserId: rev.recipientUserId,
        ruleVersion: rev.ruleVersion,
        xpDelta: restoreXp,
        pendingXpDelta: 0,
        awardState: "finalized",
        reasonCode: "MODERATION_RESTORATION",
        metadataJson: { reasonText: params.reasonText, restoredFromReversalId: rev.id },
        createdAt: params.now,
      })
      .onConflictDoNothing({ target: xpLedger.idempotencyKey })
      .returning({ id: xpLedger.id });

    if (inserted[0]) {
      affectedUsers.add(rev.recipientUserId);
      restoredCount += 1;
    }
  }

  if (affectedUsers.size > 0) {
    await recomputeAffectedUsersInTx(tx, affectedUsers, params.now, false);
  }

  return { restoredCount };
}

async function recomputeAffectedUsersInTx(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tx: any,
  affectedUsers: Set<string>,
  now: Date,
  clampGrandfather: boolean,
): Promise<void> {
  const curve = await tx
    .select({
      level: progressionLevelConfigs.level,
      cumulativeXp: progressionLevelConfigs.cumulativeXp,
      xpToNext: progressionLevelConfigs.xpToNext,
    })
    .from(progressionLevelConfigs)
    .where(eq(progressionLevelConfigs.isActive, true))
    .orderBy(asc(progressionLevelConfigs.level));

  for (const uid of affectedUsers) {
    const agg = await tx.execute(sql`
      SELECT
        COALESCE(SUM(xp_delta), 0)::text AS posted_net,
        COALESCE(SUM(CASE WHEN xp_delta > 0 THEN xp_delta ELSE 0 END), 0)::text AS lifetime_earned,
        COALESCE(SUM(CASE WHEN xp_delta < 0 THEN ABS(xp_delta) ELSE 0 END), 0)::text AS lifetime_reversed,
        COALESCE(SUM(pending_xp_delta), 0)::text AS pending_net
      FROM app.xp_ledger
      WHERE recipient_user_id = ${uid}::uuid
    `);
    const r = agg.rows[0] as
      | {
          posted_net: string;
          lifetime_earned: string;
          lifetime_reversed: string;
          pending_net: string;
        }
      | undefined;
    const totalXp = Math.max(0, Number(r?.posted_net ?? 0));
    const lifetimeEarnedXp = Math.max(0, Number(r?.lifetime_earned ?? 0));
    const lifetimeReversedXp = Math.max(0, Number(r?.lifetime_reversed ?? 0));
    const pendingXp = Math.max(0, Number(r?.pending_net ?? 0));

    const [stateRow] = await tx
      .select({ grandfatheredMinLevel: userProgressionState.grandfatheredMinLevel })
      .from(userProgressionState)
      .where(eq(userProgressionState.userId, uid))
      .limit(1);

    const rawLevel = computeLevelFromXp(totalXp, curve, 1).level;
    const prevGrandfather = stateRow?.grandfatheredMinLevel ?? 1;
    const effectiveGrandfather = clampGrandfather
      ? Math.min(prevGrandfather, rawLevel)
      : prevGrandfather;
    const levelInfo = computeLevelFromXp(totalXp, curve, effectiveGrandfather);

    const [rank] = await tx
      .select({ rankKey: progressionRankConfigs.rankKey })
      .from(progressionRankConfigs)
      .where(
        and(
          eq(progressionRankConfigs.isActive, true),
          lte(progressionRankConfigs.minLevel, levelInfo.level),
          or(
            isNull(progressionRankConfigs.maxLevel),
            gte(progressionRankConfigs.maxLevel, levelInfo.level),
          ),
        ),
      )
      .orderBy(desc(progressionRankConfigs.minLevel))
      .limit(1);

    await tx
      .update(userProgressionState)
      .set({
        totalXp,
        pendingXp,
        lifetimeEarnedXp,
        lifetimeReversedXp,
        currentLevel: levelInfo.level,
        grandfatheredMinLevel: effectiveGrandfather,
        currentRankKey: rank?.rankKey ?? "guestbook_signer",
        reconciledAt: now,
        updatedAt: now,
      })
      .where(eq(userProgressionState.userId, uid));
  }
}
