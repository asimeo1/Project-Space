import { and, eq, isNull, sql } from "drizzle-orm";
import type { Database } from "./client.js";
import type { Tx } from "./tx.js";
import { accountTokens } from "./schema/tokens.js";
import { assertCanonicalTokenDigest } from "./crypto-format.js";
import { normalizeEmail } from "./identity.js";

type DbOrTx = Database | Tx;

export type AccountTokenPurpose =
  "email_verification" | "email_change_verification" | "password_recovery" | "account_recovery";

export interface ConsumedAccountToken {
  id: string;
  userId: string;
  targetEmailId: string | null;
  targetEmailNormalized: string | null;
}

export interface ConsumeAccountTokenOptions {
  /** Required when purpose is `email_verification` or `email_change_verification` to prevent cross-email verification. */
  expectedTargetEmailNormalized?: string;
  now?: Date;
}

/**
 * Atomically consume a single-use account token (P1B-06, Stage 1C.3).
 *
 * - Rejects malformed token digests before querying the DB.
 * - For `email_verification` and `email_change_verification`, requires
 *   `expectedTargetEmailNormalized` and matches it against
 *   `account_tokens.target_email_normalized` so a token issued for one email
 *   can never verify a different address.
 * - Concurrent consumers: only one UPDATE wins (`consumed_at IS NULL AND revoked_at IS NULL`).
 */
export async function consumeAccountToken(
  db: DbOrTx,
  tokenHash: string,
  purpose: AccountTokenPurpose,
  nowOrOptions: Date | ConsumeAccountTokenOptions = new Date(),
): Promise<ConsumedAccountToken | null> {
  assertCanonicalTokenDigest(tokenHash, "account tokenHash");

  const opts: ConsumeAccountTokenOptions =
    nowOrOptions instanceof Date ? { now: nowOrOptions } : nowOrOptions;
  const now = opts.now ?? new Date();

  const conditions = [
    eq(accountTokens.tokenHash, tokenHash),
    eq(accountTokens.purpose, purpose),
    isNull(accountTokens.consumedAt),
    isNull(accountTokens.revokedAt),
    sql`${accountTokens.expiresAt} > ${now}`,
  ];

  if (purpose === "email_verification" || purpose === "email_change_verification") {
    if (!opts.expectedTargetEmailNormalized?.trim()) {
      throw new Error(
        `expectedTargetEmailNormalized is required when consuming an ${purpose} token`,
      );
    }
    const normalizedExpected = normalizeEmail(opts.expectedTargetEmailNormalized);
    conditions.push(eq(accountTokens.targetEmailNormalized, normalizedExpected));
  }

  const rows = await db
    .update(accountTokens)
    .set({ consumedAt: now })
    .where(and(...conditions))
    .returning({
      id: accountTokens.id,
      userId: accountTokens.userId,
      targetEmailId: accountTokens.targetEmailId,
      targetEmailNormalized: accountTokens.targetEmailNormalized,
    });

  return rows[0] ?? null;
}
