import {
  blogs,
  privacySettings,
  profiles,
  seoPageOverrides,
  seoSiteSettings,
  userAgeState,
  users,
} from "@retro-social/db";
import {
  and,
  asc,
  desc,
  eq,
  isNull,
  recordAuditLog,
  sql,
  withTransaction,
  type DbHandle,
} from "@retro-social/db/client";
import { extractPgErrorCodeAndConstraint } from "../../auth/auth.errors.js";
import type { ValidatedSessionContext } from "../../auth/session.service.js";
import { RbacService, type RbacRequestContext } from "../../rbac/rbac.service.js";
import { badRequest, clampLimit, conflict, isoOrNull, notFound } from "./phase11-common.js";

// ---------------------------------------------------------------------------
// Public-facing helpers (pure). Privacy enforcement here is HARD-CODED: no stored setting,
// override, or caller flag can loosen it.
// ---------------------------------------------------------------------------

/** Path prefixes that must never be indexable regardless of any stored override. */
export const SEO_PRIVATE_PATH_PREFIXES = [
  "/admin",
  "/api",
  "/v1",
  "/auth",
  "/login",
  "/register",
  "/settings",
  "/account",
  "/messages",
  "/mail",
  "/studio",
] as const;

/** Profile pages are governed exclusively by per-account privacy + age state, never by overrides. */
export const SEO_ENTITY_GOVERNED_PREFIXES = ["/u"] as const;

const REQUIRED_ROBOTS_DISALLOWS = ["/admin", "/api", "/v1"] as const;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000b-\u001f\u007f]/g;

function matchesPrefix(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

export function isPrivateSeoPath(path: string): boolean {
  return SEO_PRIVATE_PATH_PREFIXES.some((p) => matchesPrefix(path, p));
}

export function isEntityGovernedSeoPath(path: string): boolean {
  return SEO_ENTITY_GOVERNED_PREFIXES.some((p) => matchesPrefix(path, p));
}

/**
 * Normalises robots.txt: strips control characters/oversized lines, removes any `Allow:` that
 * would re-open a private prefix, and guarantees the mandatory `Disallow` lines are present.
 */
export function sanitizeRobotsTxt(raw: string): string {
  const lines = raw
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(CONTROL_CHARS_RE, "").trim())
    .filter((l) => l.length > 0 && l.length <= 300)
    .filter((l) => {
      const m = /^allow\s*:\s*(\S*)/i.exec(l);
      if (!m) return true;
      const path = m[1] ?? "";
      return !SEO_PRIVATE_PATH_PREFIXES.some((p) => path.startsWith(p));
    });

  const lower = new Set(lines.map((l) => l.toLowerCase().replace(/\s+/g, "")));
  const missing = REQUIRED_ROBOTS_DISALLOWS.filter((p) => !lower.has(`disallow:${p}`));
  const out = [...lines];
  if (missing.length > 0) {
    out.push("User-agent: *", ...missing.map((p) => `Disallow: ${p}`));
  }
  return `${out.join("\n")}\n`;
}

export interface SeoIndexingSubject {
  /** Entity-level visibility (profile/blog). Only `public` can ever be indexable. */
  visibility: string;
  ageBand: string | null;
  ageEligibility: string | null;
  manualAgeLock: boolean;
  /** The member's own opt-in (`privacy_settings.search_engine_indexing_allowed`). */
  searchEngineIndexingAllowed: boolean;
  /** Optional age-restriction projection flag (`allowSearchIndexing`); `false` forces noindex. */
  allowSearchIndexingByAge?: boolean | null;
}

export interface SeoIndexingDecision {
  indexable: boolean;
  robots: "index,follow" | "noindex,nofollow";
  reasons: string[];
}

/**
 * Final indexing verdict for a public entity. Minors, unverified/age-locked accounts, any
 * non-public visibility, and members who have not opted in are ALWAYS `noindex`. Site-level
 * toggles and per-page overrides can only make the result stricter.
 */
export function resolveIndexingDecision(
  subject: SeoIndexingSubject,
  siteToggleAllowsIndexing = true,
  overrideIndexingAllowed: boolean | null = null,
): SeoIndexingDecision {
  const reasons: string[] = [];
  if (subject.visibility !== "public") reasons.push("non_public_visibility");
  if (subject.manualAgeLock) reasons.push("manual_age_lock");
  if (subject.ageEligibility !== "eligible_16_plus" || subject.ageBand !== "adult") {
    reasons.push("minor_or_unverified_age");
  }
  if (!subject.searchEngineIndexingAllowed) reasons.push("member_opt_out");
  if (subject.allowSearchIndexingByAge === false) reasons.push("age_restriction");
  if (!siteToggleAllowsIndexing) reasons.push("site_toggle_disabled");
  if (overrideIndexingAllowed === false) reasons.push("page_override_noindex");
  const indexable = reasons.length === 0;
  return { indexable, robots: indexable ? "index,follow" : "noindex,nofollow", reasons };
}

// ---------------------------------------------------------------------------
// Admin service
// ---------------------------------------------------------------------------

export const SEO_ROBOTS_DIRECTIVES = [
  "index,follow",
  "noindex,follow",
  "index,nofollow",
  "noindex,nofollow",
] as const;
export type SeoRobotsDirective = (typeof SEO_ROBOTS_DIRECTIVES)[number];

export interface SeoSettingsInput {
  versionTag: string;
  defaultTitleTemplate: string;
  defaultDescription: string;
  defaultOgImagePath?: string | null;
  robotsTxt?: string;
  sitemapEnabled?: boolean;
  indexPublicProfiles?: boolean;
  indexPublicBlogs?: boolean;
  indexPublicForums?: boolean;
  /** Locked: only `true` is ever accepted. */
  forceNoindexMinors?: boolean;
  forceNoindexPrivate?: boolean;
}

export interface SeoOverrideInput {
  pathPattern: string;
  title?: string | null;
  description?: string | null;
  canonicalPath?: string | null;
  ogTitle?: string | null;
  ogDescription?: string | null;
  robotsDirective?: SeoRobotsDirective;
  indexingAllowed?: boolean;
}

type SettingsRow = typeof seoSiteSettings.$inferSelect;
type OverrideRow = typeof seoPageOverrides.$inferSelect;

function mapSettings(r: SettingsRow) {
  return {
    id: r.id,
    versionTag: r.versionTag,
    status: r.status,
    defaultTitleTemplate: r.defaultTitleTemplate,
    defaultDescription: r.defaultDescription,
    defaultOgImagePath: r.defaultOgImagePath,
    robotsTxt: r.robotsTxt,
    sitemapEnabled: r.sitemapEnabled,
    indexPublicProfiles: r.indexPublicProfiles,
    indexPublicBlogs: r.indexPublicBlogs,
    indexPublicForums: r.indexPublicForums,
    forceNoindexMinors: true as const,
    forceNoindexPrivate: true as const,
    activatedAt: isoOrNull(r.activatedAt),
    activatedByUserId: r.activatedByUserId,
    createdByUserId: r.createdByUserId,
    createdAt: r.createdAt.toISOString(),
  };
}

function mapOverride(r: OverrideRow) {
  return {
    id: r.id,
    pathPattern: r.pathPattern,
    title: r.title,
    description: r.description,
    canonicalPath: r.canonicalPath,
    ogTitle: r.ogTitle,
    ogDescription: r.ogDescription,
    robotsDirective: r.robotsDirective as SeoRobotsDirective,
    indexingAllowed: r.indexingAllowed,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

const VERSION_TAG_RE = /^[a-z0-9][a-z0-9._-]{2,63}$/;
const PATH_RE = /^\/[A-Za-z0-9._~/-]*$/;

function assertSettingsInput(input: Partial<SeoSettingsInput>): void {
  if (input.versionTag !== undefined && !VERSION_TAG_RE.test(input.versionTag)) {
    throw badRequest("INVALID_SEO_VERSION_TAG", "versionTag must be 3-64 chars of [a-z0-9._-].");
  }
  if (input.forceNoindexMinors === false || input.forceNoindexPrivate === false) {
    throw badRequest(
      "SEO_PRIVACY_ENFORCEMENT_LOCKED",
      "Minor and private content is always noindex; these enforcement flags cannot be disabled.",
    );
  }
  if (input.defaultOgImagePath) {
    if (!PATH_RE.test(input.defaultOgImagePath) || input.defaultOgImagePath.length > 300) {
      throw badRequest("INVALID_SEO_OG_PATH", "defaultOgImagePath must be a site-relative path.");
    }
  }
}

function assertOverrideConsistency(next: {
  pathPattern: string;
  canonicalPath?: string | null;
  robotsDirective: SeoRobotsDirective;
  indexingAllowed: boolean;
}): void {
  if (!PATH_RE.test(next.pathPattern) || next.pathPattern.length > 200) {
    throw badRequest("INVALID_SEO_PATH", "pathPattern must be a site-relative path.");
  }
  if (next.canonicalPath) {
    if (!PATH_RE.test(next.canonicalPath) || next.canonicalPath.length > 200) {
      throw badRequest("INVALID_SEO_CANONICAL", "canonicalPath must be a site-relative path.");
    }
    if (isPrivateSeoPath(next.canonicalPath)) {
      throw badRequest(
        "SEO_PRIVATE_PATH_INDEXING_FORBIDDEN",
        "Canonical may not target a private path.",
      );
    }
  }
  const directiveIndexes = next.robotsDirective.startsWith("index");
  if (directiveIndexes !== next.indexingAllowed) {
    throw badRequest(
      "SEO_OVERRIDE_INCONSISTENT",
      "indexingAllowed must agree with robotsDirective (index* ⇔ indexingAllowed=true).",
    );
  }
  if (
    next.indexingAllowed &&
    (isPrivateSeoPath(next.pathPattern) || isEntityGovernedSeoPath(next.pathPattern))
  ) {
    throw badRequest(
      "SEO_PRIVATE_PATH_INDEXING_FORBIDDEN",
      "Private paths and member profile pages can never be forced indexable; profile indexing is governed by member privacy and age state.",
    );
  }
}

/**
 * Phase 11 SEO administration (`/v1/admin/seo/*`).
 * Draft/activate site settings (activation requires step-up), CRUD page overrides, and a
 * sitemap CANDIDATE preview that excludes minors, private, non-public, and opted-out content.
 */
export class SeoAdminService {
  constructor(
    private readonly dbHandle: DbHandle,
    private readonly rbacService: RbacService,
  ) {}

  async listSettings(actor: ValidatedSessionContext, ctx: RbacRequestContext, now = new Date()) {
    await this.rbacService.assertAuthorized(actor, { permission: "seo.manage" }, ctx, now);
    const rows = await this.dbHandle.db
      .select()
      .from(seoSiteSettings)
      .orderBy(desc(seoSiteSettings.createdAt), desc(seoSiteSettings.id));
    return { items: rows.map(mapSettings) };
  }

  async createDraft(
    actor: ValidatedSessionContext,
    input: SeoSettingsInput,
    ctx: RbacRequestContext,
    now = new Date(),
  ) {
    await this.rbacService.assertAuthorized(actor, { permission: "seo.manage" }, ctx, now);
    assertSettingsInput(input);
    try {
      return await withTransaction(this.dbHandle.db, async (tx) => {
        const [row] = await tx
          .insert(seoSiteSettings)
          .values({
            versionTag: input.versionTag,
            status: "draft",
            defaultTitleTemplate: input.defaultTitleTemplate.trim(),
            defaultDescription: input.defaultDescription.trim(),
            defaultOgImagePath: input.defaultOgImagePath ?? null,
            ...(input.robotsTxt !== undefined
              ? { robotsTxt: sanitizeRobotsTxt(input.robotsTxt) }
              : {}),
            sitemapEnabled: input.sitemapEnabled ?? true,
            indexPublicProfiles: input.indexPublicProfiles ?? true,
            indexPublicBlogs: input.indexPublicBlogs ?? true,
            indexPublicForums: input.indexPublicForums ?? true,
            forceNoindexMinors: true,
            forceNoindexPrivate: true,
            createdByUserId: actor.userId,
            createdAt: now,
          })
          .returning();
        await recordAuditLog(tx, {
          category: "admin.seo.settings_draft_created",
          outcome: "success",
          actorUserId: actor.userId,
          requestId: ctx.requestId,
          sourceContext: "admin.phase11.seo",
          meta: { settingsId: row!.id, versionTag: row!.versionTag },
        });
        return mapSettings(row!);
      });
    } catch (err) {
      const pg = extractPgErrorCodeAndConstraint(err);
      if (pg.code === "23505") {
        throw conflict(
          "SEO_VERSION_TAG_EXISTS",
          "A settings version with that tag already exists.",
        );
      }
      throw err;
    }
  }

  async updateDraft(
    actor: ValidatedSessionContext,
    settingsId: string,
    input: Partial<Omit<SeoSettingsInput, "versionTag">>,
    ctx: RbacRequestContext,
    now = new Date(),
  ) {
    await this.rbacService.assertAuthorized(actor, { permission: "seo.manage" }, ctx, now);
    assertSettingsInput(input);
    return withTransaction(this.dbHandle.db, async (tx) => {
      const [existing] = await tx
        .select()
        .from(seoSiteSettings)
        .where(eq(seoSiteSettings.id, settingsId))
        .for("update");
      if (!existing) throw notFound("SEO_SETTINGS_NOT_FOUND", "SEO settings version not found.");
      if (existing.status !== "draft") {
        throw conflict("SEO_SETTINGS_NOT_DRAFT", "Only draft settings can be edited.");
      }
      const [row] = await tx
        .update(seoSiteSettings)
        .set({
          ...(input.defaultTitleTemplate !== undefined
            ? { defaultTitleTemplate: input.defaultTitleTemplate.trim() }
            : {}),
          ...(input.defaultDescription !== undefined
            ? { defaultDescription: input.defaultDescription.trim() }
            : {}),
          ...(input.defaultOgImagePath !== undefined
            ? { defaultOgImagePath: input.defaultOgImagePath }
            : {}),
          ...(input.robotsTxt !== undefined
            ? { robotsTxt: sanitizeRobotsTxt(input.robotsTxt) }
            : {}),
          ...(input.sitemapEnabled !== undefined ? { sitemapEnabled: input.sitemapEnabled } : {}),
          ...(input.indexPublicProfiles !== undefined
            ? { indexPublicProfiles: input.indexPublicProfiles }
            : {}),
          ...(input.indexPublicBlogs !== undefined
            ? { indexPublicBlogs: input.indexPublicBlogs }
            : {}),
          ...(input.indexPublicForums !== undefined
            ? { indexPublicForums: input.indexPublicForums }
            : {}),
          forceNoindexMinors: true,
          forceNoindexPrivate: true,
        })
        .where(eq(seoSiteSettings.id, settingsId))
        .returning();
      await recordAuditLog(tx, {
        category: "admin.seo.settings_draft_updated",
        outcome: "success",
        actorUserId: actor.userId,
        requestId: ctx.requestId,
        sourceContext: "admin.phase11.seo",
        meta: { settingsId, versionTag: existing.versionTag },
      });
      return mapSettings(row!);
    });
  }

  /** Activates a draft (or re-activates a retired version). Requires step-up. */
  async activateSettings(
    actor: ValidatedSessionContext,
    settingsId: string,
    input: { reason: string },
    ctx: RbacRequestContext,
    now = new Date(),
  ) {
    await this.rbacService.assertAuthorized(
      actor,
      { permission: "seo.manage", requireStepUp: true },
      ctx,
      now,
    );
    const reason = input.reason.trim();
    if (reason.length < 5 || reason.length > 500) {
      throw badRequest(
        "INVALID_AUDIT_REASON",
        "A documented reason (5-500 characters) is required.",
      );
    }
    return withTransaction(this.dbHandle.db, async (tx) => {
      const [target] = await tx
        .select()
        .from(seoSiteSettings)
        .where(eq(seoSiteSettings.id, settingsId))
        .for("update");
      if (!target) throw notFound("SEO_SETTINGS_NOT_FOUND", "SEO settings version not found.");
      if (target.status === "active") {
        throw conflict("SEO_SETTINGS_ALREADY_ACTIVE", "That version is already active.");
      }
      const retired = await tx
        .update(seoSiteSettings)
        .set({ status: "retired" })
        .where(eq(seoSiteSettings.status, "active"))
        .returning({ id: seoSiteSettings.id, versionTag: seoSiteSettings.versionTag });

      const [row] = await tx
        .update(seoSiteSettings)
        .set({
          status: "active",
          activatedAt: now,
          activatedByUserId: actor.userId,
          forceNoindexMinors: true,
          forceNoindexPrivate: true,
          robotsTxt: sanitizeRobotsTxt(target.robotsTxt),
        })
        .where(eq(seoSiteSettings.id, settingsId))
        .returning();
      await recordAuditLog(tx, {
        category: "admin.seo.settings_activated",
        outcome: "success",
        actorUserId: actor.userId,
        requestId: ctx.requestId,
        sourceContext: "admin.phase11.seo",
        meta: {
          settingsId,
          versionTag: target.versionTag,
          retiredVersionTag: retired[0]?.versionTag ?? null,
          reason,
        },
      });
      return { activated: mapSettings(row!), retiredVersionTag: retired[0]?.versionTag ?? null };
    });
  }

  // ---- page overrides ----------------------------------------------------

  async listOverrides(actor: ValidatedSessionContext, ctx: RbacRequestContext, now = new Date()) {
    await this.rbacService.assertAuthorized(actor, { permission: "seo.manage" }, ctx, now);
    const rows = await this.dbHandle.db
      .select()
      .from(seoPageOverrides)
      .orderBy(asc(seoPageOverrides.pathPattern));
    return { items: rows.map(mapOverride) };
  }

  async createOverride(
    actor: ValidatedSessionContext,
    input: SeoOverrideInput,
    ctx: RbacRequestContext,
    now = new Date(),
  ) {
    await this.rbacService.assertAuthorized(actor, { permission: "seo.manage" }, ctx, now);
    const robotsDirective = input.robotsDirective ?? "index,follow";
    const indexingAllowed = input.indexingAllowed ?? robotsDirective.startsWith("index");
    assertOverrideConsistency({
      pathPattern: input.pathPattern,
      canonicalPath: input.canonicalPath,
      robotsDirective,
      indexingAllowed,
    });
    try {
      return await withTransaction(this.dbHandle.db, async (tx) => {
        const [row] = await tx
          .insert(seoPageOverrides)
          .values({
            pathPattern: input.pathPattern,
            title: input.title ?? null,
            description: input.description ?? null,
            canonicalPath: input.canonicalPath ?? null,
            ogTitle: input.ogTitle ?? null,
            ogDescription: input.ogDescription ?? null,
            robotsDirective,
            indexingAllowed,
            createdByUserId: actor.userId,
            updatedByUserId: actor.userId,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        await recordAuditLog(tx, {
          category: "admin.seo.override_created",
          outcome: "success",
          actorUserId: actor.userId,
          requestId: ctx.requestId,
          sourceContext: "admin.phase11.seo",
          meta: { overrideId: row!.id, pathPattern: row!.pathPattern, robotsDirective },
        });
        return mapOverride(row!);
      });
    } catch (err) {
      if (extractPgErrorCodeAndConstraint(err).code === "23505") {
        throw conflict("SEO_OVERRIDE_EXISTS", "An override for that path already exists.");
      }
      throw err;
    }
  }

  async updateOverride(
    actor: ValidatedSessionContext,
    overrideId: string,
    input: Partial<Omit<SeoOverrideInput, "pathPattern">>,
    ctx: RbacRequestContext,
    now = new Date(),
  ) {
    await this.rbacService.assertAuthorized(actor, { permission: "seo.manage" }, ctx, now);
    return withTransaction(this.dbHandle.db, async (tx) => {
      const [existing] = await tx
        .select()
        .from(seoPageOverrides)
        .where(eq(seoPageOverrides.id, overrideId))
        .for("update");
      if (!existing) throw notFound("SEO_OVERRIDE_NOT_FOUND", "SEO override not found.");

      const robotsDirective =
        input.robotsDirective ?? (existing.robotsDirective as SeoRobotsDirective);
      const indexingAllowed =
        input.indexingAllowed ??
        (input.robotsDirective ? robotsDirective.startsWith("index") : existing.indexingAllowed);
      const canonicalPath =
        input.canonicalPath !== undefined ? input.canonicalPath : existing.canonicalPath;
      assertOverrideConsistency({
        pathPattern: existing.pathPattern,
        canonicalPath,
        robotsDirective,
        indexingAllowed,
      });

      const [row] = await tx
        .update(seoPageOverrides)
        .set({
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          canonicalPath,
          ...(input.ogTitle !== undefined ? { ogTitle: input.ogTitle } : {}),
          ...(input.ogDescription !== undefined ? { ogDescription: input.ogDescription } : {}),
          robotsDirective,
          indexingAllowed,
          updatedByUserId: actor.userId,
          updatedAt: now,
        })
        .where(eq(seoPageOverrides.id, overrideId))
        .returning();
      await recordAuditLog(tx, {
        category: "admin.seo.override_updated",
        outcome: "success",
        actorUserId: actor.userId,
        requestId: ctx.requestId,
        sourceContext: "admin.phase11.seo",
        meta: { overrideId, pathPattern: existing.pathPattern, robotsDirective },
      });
      return mapOverride(row!);
    });
  }

  async deleteOverride(
    actor: ValidatedSessionContext,
    overrideId: string,
    ctx: RbacRequestContext,
    now = new Date(),
  ) {
    await this.rbacService.assertAuthorized(actor, { permission: "seo.manage" }, ctx, now);
    return withTransaction(this.dbHandle.db, async (tx) => {
      const deleted = await tx
        .delete(seoPageOverrides)
        .where(eq(seoPageOverrides.id, overrideId))
        .returning({ id: seoPageOverrides.id, pathPattern: seoPageOverrides.pathPattern });
      if (deleted.length === 0) throw notFound("SEO_OVERRIDE_NOT_FOUND", "SEO override not found.");
      await recordAuditLog(tx, {
        category: "admin.seo.override_deleted",
        outcome: "success",
        actorUserId: actor.userId,
        requestId: ctx.requestId,
        sourceContext: "admin.phase11.seo",
        meta: { overrideId, pathPattern: deleted[0]!.pathPattern },
      });
      return { id: overrideId, deleted: true as const };
    });
  }

  // ---- sitemap preview ----------------------------------------------------

  /**
   * Sitemap CANDIDATE preview (read-only; nothing is published). Candidates are limited to
   * active, verified-adult, publicly visible, search-opted-in accounts and published public blogs
   * by such authors. Minors, private/members/friends-only, and non-opted-in content never appear.
   */
  async previewSitemapCandidates(
    actor: ValidatedSessionContext,
    options: { limit?: number },
    ctx: RbacRequestContext,
    now = new Date(),
  ) {
    await this.rbacService.assertAuthorized(actor, { permission: "seo.manage" }, ctx, now);
    const limit = clampLimit(options.limit, 100, 500);
    const db = this.dbHandle.db;

    const [active] = await db
      .select()
      .from(seoSiteSettings)
      .where(eq(seoSiteSettings.status, "active"))
      .limit(1);
    const settings = {
      sitemapEnabled: active?.sitemapEnabled ?? true,
      indexPublicProfiles: active?.indexPublicProfiles ?? true,
      indexPublicBlogs: active?.indexPublicBlogs ?? true,
    };

    const overrides = await db
      .select({ pathPattern: seoPageOverrides.pathPattern })
      .from(seoPageOverrides)
      .where(eq(seoPageOverrides.indexingAllowed, false));
    const noindexPaths = new Set(overrides.map((o) => o.pathPattern));

    const adultIndexable = and(
      eq(users.accountStatus, "active"),
      isNull(users.deletedAt),
      eq(userAgeState.ageBand, "adult"),
      eq(userAgeState.ageEligibility, "eligible_16_plus"),
      eq(userAgeState.manualAgeLock, false),
      eq(privacySettings.searchEngineIndexingAllowed, true),
      sql`coalesce(${userAgeState.ageRestrictions} -> 'allowSearchIndexing', 'true'::jsonb) <> 'false'::jsonb`,
    );

    let profileItems: Array<{ path: string; lastModified: string }> = [];
    let blogItems: Array<{ path: string; lastModified: string }> = [];
    let profilesTruncated = false;
    let blogsTruncated = false;

    if (settings.sitemapEnabled && settings.indexPublicProfiles) {
      const rows = await db
        .select({ username: users.username, updatedAt: profiles.updatedAt })
        .from(users)
        .innerJoin(profiles, eq(profiles.userId, users.id))
        .innerJoin(privacySettings, eq(privacySettings.userId, users.id))
        .innerJoin(userAgeState, eq(userAgeState.userId, users.id))
        .where(
          and(
            adultIndexable,
            eq(privacySettings.profileVisibility, "public"),
            sql`${profiles.publishedRevisionNumber} > 0`,
          ),
        )
        .orderBy(asc(users.usernameNormalized))
        .limit(limit + 1);
      profilesTruncated = rows.length > limit;
      profileItems = rows
        .slice(0, limit)
        .map((r) => ({
          path: `/u/${encodeURIComponent(r.username)}`,
          lastModified: r.updatedAt.toISOString(),
        }))
        .filter((c) => !noindexPaths.has(c.path));
    }

    if (settings.sitemapEnabled && settings.indexPublicBlogs) {
      const rows = await db
        .select({ slug: blogs.slug, updatedAt: blogs.updatedAt })
        .from(blogs)
        .innerJoin(users, eq(users.id, blogs.authorUserId))
        .innerJoin(privacySettings, eq(privacySettings.userId, users.id))
        .innerJoin(userAgeState, eq(userAgeState.userId, users.id))
        .where(
          and(
            adultIndexable,
            eq(blogs.status, "published"),
            eq(blogs.visibility, "public"),
            eq(blogs.qualityState, "approved_discoverable"),
            isNull(blogs.deletedAt),
          ),
        )
        .orderBy(asc(blogs.slug))
        .limit(limit + 1);
      blogsTruncated = rows.length > limit;
      blogItems = rows
        .slice(0, limit)
        .map((r) => ({
          path: `/blog/${encodeURIComponent(r.slug)}`,
          lastModified: r.updatedAt.toISOString(),
        }))
        .filter((c) => !noindexPaths.has(c.path));
    }

    return {
      generatedAt: now.toISOString(),
      settingsSource: active
        ? ("active" as const)
        : ("conservative_defaults_no_active_version" as const),
      settingsVersionTag: active?.versionTag ?? null,
      sitemapEnabled: settings.sitemapEnabled,
      enforcement: {
        minorsExcluded: true as const,
        nonPublicExcluded: true as const,
        memberOptOutExcluded: true as const,
        note: "Enforcement is hard-coded and independent of stored settings flags.",
      },
      candidates: { profiles: profileItems, blogs: blogItems },
      truncated: { profiles: profilesTruncated, blogs: blogsTruncated },
      limitPerKind: limit,
      publishedByThisEndpoint: false as const,
    };
  }

  // ---- public-facing helper -------------------------------------------------

  /** Sanitised robots.txt for the active version (or a safe default). No authentication. */
  async getPublicRobotsTxt(): Promise<string> {
    const [active] = await this.dbHandle.db
      .select({ robotsTxt: seoSiteSettings.robotsTxt })
      .from(seoSiteSettings)
      .where(eq(seoSiteSettings.status, "active"))
      .limit(1);
    return sanitizeRobotsTxt(active?.robotsTxt ?? "User-agent: *\n");
  }
}
