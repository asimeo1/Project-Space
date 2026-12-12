import { createHash, randomBytes } from "node:crypto";
import { HttpStatus } from "@nestjs/common";
import { launchInvites } from "@retro-social/db";
import { and, desc, eq, isNull, type DbHandle } from "@retro-social/db/client";
import { AuthApiError } from "./auth.errors.js";
import { validateAndNormalizeEmail } from "./identity-policy.js";

export interface CreateLaunchInviteInput {
  email?: string;
  label?: string;
  maxUses?: number;
  ttlHours?: number;
  notes?: string;
  createdByUserId: string | null;
}

export interface LaunchInviteCreateResult {
  inviteId: string;
  /** Returned once — never stored in plaintext. */
  rawToken: string;
  expiresAt: string;
  maxUses: number;
  emailNormalized: string | null;
  label: string | null;
}

/**
 * Phase 13 controlled-launch invite issuer.
 * Tokens are SHA-256 hashed at rest; raw token returned once for manual hand-off.
 */
export class LaunchInvitesService {
  constructor(private readonly dbHandle: DbHandle) {}

  async createInvite(
    input: CreateLaunchInviteInput,
    now: Date = new Date(),
  ): Promise<LaunchInviteCreateResult> {
    const ttlHours = Math.min(Math.max(input.ttlHours ?? 168, 1), 24 * 90);
    const maxUses = Math.min(Math.max(input.maxUses ?? 1, 1), 10_000);
    let emailNormalized: string | null = null;
    if (input.email?.trim()) {
      const emailCheck = validateAndNormalizeEmail(input.email);
      if (!emailCheck.ok) {
        throw new AuthApiError({
          statusCode: HttpStatus.BAD_REQUEST,
          code: "INVALID_EMAIL",
          message: emailCheck.message,
        });
      }
      emailNormalized = emailCheck.emailNormalized;
    }

    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(rawToken, "utf8").digest("hex");
    const expiresAt = new Date(now.getTime() + ttlHours * 3_600_000);

    const [row] = await this.dbHandle.db
      .insert(launchInvites)
      .values({
        tokenHash,
        emailNormalized,
        label: input.label?.trim().slice(0, 120) || null,
        maxUses,
        useCount: 0,
        expiresAt,
        createdByUserId: input.createdByUserId,
        createdAt: now,
        notes: input.notes?.trim().slice(0, 2000) || null,
      })
      .returning({ id: launchInvites.id, expiresAt: launchInvites.expiresAt });

    if (!row) {
      throw new Error("Failed to insert launch invite");
    }

    return {
      inviteId: row.id,
      rawToken,
      expiresAt: row.expiresAt.toISOString(),
      maxUses,
      emailNormalized,
      label: input.label?.trim().slice(0, 120) || null,
    };
  }

  async revokeInvite(inviteId: string, revokedByUserId: string | null, now: Date = new Date()) {
    const [row] = await this.dbHandle.db
      .update(launchInvites)
      .set({ revokedAt: now, revokedByUserId })
      .where(and(eq(launchInvites.id, inviteId), isNull(launchInvites.revokedAt)))
      .returning({ id: launchInvites.id });

    if (!row) {
      throw new AuthApiError({
        statusCode: HttpStatus.NOT_FOUND,
        code: "INVITE_NOT_FOUND",
        message: "Launch invite not found or already revoked.",
      });
    }
    return { revoked: true as const, inviteId: row.id };
  }

  async listInvites(limit = 50) {
    const rows = await this.dbHandle.db
      .select({
        id: launchInvites.id,
        emailNormalized: launchInvites.emailNormalized,
        label: launchInvites.label,
        maxUses: launchInvites.maxUses,
        useCount: launchInvites.useCount,
        expiresAt: launchInvites.expiresAt,
        revokedAt: launchInvites.revokedAt,
        createdAt: launchInvites.createdAt,
      })
      .from(launchInvites)
      .orderBy(desc(launchInvites.createdAt))
      .limit(Math.min(Math.max(limit, 1), 200));
    return rows.map((r) => ({
      ...r,
      expiresAt: r.expiresAt.toISOString(),
      revokedAt: r.revokedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async previewInviteToken(rawToken: string, now: Date = new Date()) {
    const tokenHash = createHash("sha256").update(rawToken, "utf8").digest("hex");
    const [row] = await this.dbHandle.db
      .select({
        id: launchInvites.id,
        emailNormalized: launchInvites.emailNormalized,
        label: launchInvites.label,
        maxUses: launchInvites.maxUses,
        useCount: launchInvites.useCount,
        expiresAt: launchInvites.expiresAt,
        revokedAt: launchInvites.revokedAt,
      })
      .from(launchInvites)
      .where(eq(launchInvites.tokenHash, tokenHash))
      .limit(1);

    if (
      !row ||
      row.revokedAt ||
      row.expiresAt.getTime() <= now.getTime() ||
      row.useCount >= row.maxUses
    ) {
      return { valid: false as const };
    }
    return {
      valid: true as const,
      emailBound: Boolean(row.emailNormalized),
      label: row.label,
      expiresAt: row.expiresAt.toISOString(),
      remainingUses: row.maxUses - row.useCount,
    };
  }
}
