import { and, eq, isNull, sql } from "drizzle-orm";
import type { Database } from "./client.js";
import type { Tx } from "./tx.js";
import { accountTokens } from "./schema/tokens.js";

type DbOrTx = Database | Tx;

/**
 * Atomically consume a single-use account token.
 * Concurrent consumers: only one UPDATE wins (consumed_at IS NULL guard).
 */
export async function consumeAccountToken(
  db: DbOrTx,
  tokenHash: string,
  purpose: string,
  now = new Date(),
): Promise<{ id: string; userId: string } | null> {
  const rows = await db
    .update(accountTokens)
    .set({ consumedAt: now })
    .where(
      and(
        eq(accountTokens.tokenHash, tokenHash),
        eq(accountTokens.purpose, purpose),
        isNull(accountTokens.consumedAt),
        isNull(accountTokens.revokedAt),
        sql`${accountTokens.expiresAt} > ${now}`,
      ),
    )
    .returning({ id: accountTokens.id, userId: accountTokens.userId });

  return rows[0] ?? null;
}
