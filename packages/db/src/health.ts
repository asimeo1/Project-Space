import type { Pool } from "pg";

export async function checkDatabaseHealth(
  pool: Pool,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const result = await pool.query("select 1 as ok");
    if (result.rows[0]?.ok !== 1) {
      return { ok: false, error: "unexpected health query result" };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "unknown error" };
  }
}
