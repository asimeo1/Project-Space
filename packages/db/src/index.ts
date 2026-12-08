/**
 * `@retro-social/db` — schema types and pure helpers.
 *
 * Server-only connection APIs: `@retro-social/db/client`
 * Migrations: `@retro-social/db/migrate`
 * Seeds: `@retro-social/db/seed`
 * Test helpers: `@retro-social/db/test-utils`
 *
 * Browser / Next.js client bundles and sandbox-renderer must NOT import `/client`.
 */

export const dbPackageVersion = "0.1.0";

export * from "./schema/index.js";
export * from "./identity.js";
export { consumeAccountToken } from "./tokens.js";
export { withTransaction, type Tx } from "./tx.js";
