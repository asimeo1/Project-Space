import type { Database } from "./client.js";

export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Run work inside a database transaction. */
export async function withTransaction<T>(db: Database, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => fn(tx));
}
