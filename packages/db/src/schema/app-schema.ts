import { pgSchema } from "drizzle-orm/pg-core";

/**
 * Dedicated PostgreSQL application schema for Project Space (`app`).
 * Isolates all Project Space application tables from PostgreSQL's default `public` schema
 * and from Supabase-managed schemas (`auth`, `storage`, `realtime`, `extensions`, etc.).
 *
 * Isolation alone is not security: least-privilege grants, explicit schema qualification,
 * `REVOKE ALL ON SCHEMA app FROM PUBLIC`, and secure `search_path` remain mandatory.
 */
export const APP_SCHEMA_NAME = "app" as const;
export const appSchema = pgSchema(APP_SCHEMA_NAME);
