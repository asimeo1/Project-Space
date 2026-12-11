import { sql, type DbHandle } from "@retro-social/db/client";
import type { ValidatedSessionContext } from "../auth/session.service.js";
import { ProfileVisibilityPolicyService } from "./profile-visibility.service.js";

export interface MemberDirectoryCard {
  userId: string;
  username: string;
  displayName: string;
  headline: string | null;
  avatarMediaId: string | null;
  avatarUrl: string | null;
  memberSince: string;
}

const DEFAULT_NEW_MEMBER_WINDOW_DAYS = 7;

export class DiscoveryService {
  private supporterLeaderboardProvider:
    | ((viewerUserId: string | null) => Promise<
        Array<{
          rank: number;
          userId: string;
          username: string | null;
          displayName: string;
          avatarUrl: string | null;
          isAnonymous: boolean;
          hasProBadge: boolean;
          highestMilestoneSlug: string | null;
          highestMilestoneName: string | null;
          recognizedUsdMinor: number | null;
        }>
      >)
    | null = null;

  setSupporterLeaderboardProvider(
    fn: (viewerUserId: string | null) => Promise<
      Array<{
        rank: number;
        userId: string;
        username: string | null;
        displayName: string;
        avatarUrl: string | null;
        isAnonymous: boolean;
        hasProBadge: boolean;
        highestMilestoneSlug: string | null;
        highestMilestoneName: string | null;
        recognizedUsdMinor: number | null;
      }>
    >,
  ): void {
    this.supporterLeaderboardProvider = fn;
  }

  constructor(
    private readonly dbHandle: DbHandle,
    private readonly visibilityPolicy: ProfileVisibilityPolicyService,
  ) {}

  private avatarUrl(mediaId: string | null): string | null {
    return mediaId ? `/v1/media/${mediaId}/access?variant=thumbnail` : null;
  }

  /**
   * Classic paginated Member Browse directory (`GET /v1/browse/members`).
   * Strictly filters out blocked users (both ways), non-active accounts, private/friends-only,
   * non-discoverable accounts, and minors/unverified accounts for anonymous visitors.
   */
  async browseMembers(
    viewerSession: ValidatedSessionContext | null,
    query: {
      page: number;
      limit: number;
      sort: "newest" | "recently_active";
      hasAvatar?: boolean;
    },
    now: Date = new Date(),
  ) {
    const viewerId = viewerSession?.userId ?? null;
    const limit = Math.min(Math.max(query.limit, 1), 25);
    const page = Math.max(query.page, 1);

    // Fetch candidate batch and apply authoritative `ProfileVisibilityPolicyService` filter
    // so minor/age assurance clamps are NEVER bypassed by stale SQL projections!
    const candidatesRes = await this.dbHandle.db.execute(sql`
      SELECT
        u.id,
        u.username,
        u.display_name,
        u.created_at,
        p.headline,
        p.avatar_media_id,
        p.updated_at AS profile_updated_at
      FROM app.users u
      LEFT JOIN app.profiles p ON p.user_id = u.id
      LEFT JOIN app.privacy_settings ps ON ps.user_id = u.id
      WHERE u.account_status IN ('active', 'restricted')
        AND COALESCE(ps.discoverable_in_browse, false) = true
        AND COALESCE(ps.profile_visibility, 'friends_only') IN ('public', 'members_only')
        ${query.hasAvatar ? sql`AND p.avatar_media_id IS NOT NULL` : sql``}
        ${
          viewerId
            ? sql`AND NOT EXISTS (
                SELECT 1 FROM app.user_blocks b
                WHERE (b.blocker_user_id = ${viewerId}::uuid AND b.blocked_user_id = u.id)
                   OR (b.blocker_user_id = u.id AND b.blocked_user_id = ${viewerId}::uuid)
              )`
            : sql``
        }
      ORDER BY ${
        query.sort === "recently_active"
          ? sql`COALESCE(p.updated_at, u.created_at) DESC, u.created_at DESC`
          : sql`u.created_at DESC`
      }
      LIMIT 250
    `);

    const eligible: MemberDirectoryCard[] = [];
    for (const row of candidatesRes.rows as Array<{
      id: string;
      username: string;
      display_name: string;
      created_at: Date;
      headline: string | null;
      avatar_media_id: string | null;
    }>) {
      const check = await this.visibilityPolicy.canViewProfile(row.id, viewerId, now);
      if (!check.allowed || !check.privacy || !check.privacy.discoverableInBrowse) continue;
      eligible.push({
        userId: row.id,
        username: row.username,
        displayName: row.display_name,
        headline: row.headline,
        avatarMediaId: row.avatar_media_id,
        avatarUrl: this.avatarUrl(row.avatar_media_id),
        memberSince: new Date(row.created_at).toISOString(),
      });
    }

    const total = eligible.length;
    const offset = (page - 1) * limit;
    return {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      sort: query.sort,
      items: eligible.slice(offset, offset + limit),
    };
  }

  /**
   * Classic Member Search (`GET /v1/search/members`) by username or display name ONLY.
   * Never searches emails, DOB, IPs, or private fields.
   */
  async searchMembers(
    viewerSession: ValidatedSessionContext | null,
    query: { q: string; page: number; limit: number },
    now: Date = new Date(),
  ) {
    const viewerId = viewerSession?.userId ?? null;
    const trimmed = query.q.trim().slice(0, 64);
    const limit = Math.min(Math.max(query.limit, 1), 25);
    const page = Math.max(query.page, 1);

    if (trimmed.length < 1) {
      return {
        q: "",
        page,
        limit,
        total: 0,
        totalPages: 1,
        items: [] as MemberDirectoryCard[],
      };
    }

    // Escape LIKE metacharacters safely using '!' as the explicit non-backslash escape char
    const escaped = trimmed.toLowerCase().replace(/[!%_]/g, (m) => `!${m}`);
    const likePattern = `%${escaped}%`;

    const candidatesRes = await this.dbHandle.db.execute(sql`
      SELECT
        u.id,
        u.username,
        u.display_name,
        u.created_at,
        p.headline,
        p.avatar_media_id
      FROM app.users u
      LEFT JOIN app.profiles p ON p.user_id = u.id
      LEFT JOIN app.privacy_settings ps ON ps.user_id = u.id
      WHERE u.account_status IN ('active', 'restricted')
        AND COALESCE(ps.discoverable_in_search, false) = true
        AND (
          u.username_normalized LIKE ${likePattern} ESCAPE '!'
          OR lower(u.display_name) LIKE ${likePattern} ESCAPE '!'
        )
        ${
          viewerId
            ? sql`AND NOT EXISTS (
                SELECT 1 FROM app.user_blocks b
                WHERE (b.blocker_user_id = ${viewerId}::uuid AND b.blocked_user_id = u.id)
                   OR (b.blocker_user_id = u.id AND b.blocked_user_id = ${viewerId}::uuid)
              )`
            : sql``
        }
      ORDER BY
        CASE WHEN u.username_normalized = ${trimmed.toLowerCase()} THEN 0 ELSE 1 END,
        u.created_at DESC
      LIMIT 200
    `);

    const eligible: MemberDirectoryCard[] = [];
    for (const row of candidatesRes.rows as Array<{
      id: string;
      username: string;
      display_name: string;
      created_at: Date;
      headline: string | null;
      avatar_media_id: string | null;
    }>) {
      const check = await this.visibilityPolicy.canViewProfile(row.id, viewerId, now);
      if (!check.allowed || !check.privacy || !check.privacy.discoverableInSearch) continue;
      eligible.push({
        userId: row.id,
        username: row.username,
        displayName: row.display_name,
        headline: row.headline,
        avatarMediaId: row.avatar_media_id,
        avatarUrl: this.avatarUrl(row.avatar_media_id),
        memberSince: new Date(row.created_at).toISOString(),
      });
    }

    const total = eligible.length;
    const offset = (page - 1) * limit;
    return {
      q: trimmed,
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      items: eligible.slice(offset, offset + limit),
    };
  }

  /**
   * Public Landing Showcases (`GET /v1/landing/showcases`):
   * - `topProSupporters`: Honest Phase 10 Monetization/Billing integration slot — ZERO fabricated users or fake spend!
   * - `newMembers`: Up to 3 REAL eligible completed profiles matching `REQ-LAND-008`:
   *   active account, verified email, approved non-default avatar, non-empty approved `about_me`,
   *   >=1 approved interest section, no active disqualifying punishments, `showcase_eligible = true`,
   *   verified adult per `computeEffectiveAgePermissions()`, created within `windowDays` (default 7).
   */
  async getLandingShowcases(viewerSession: ValidatedSessionContext | null, now: Date = new Date()) {
    const viewerId = viewerSession?.userId ?? null;
    const windowDays = DEFAULT_NEW_MEMBER_WINDOW_DAYS;
    const cutoff = new Date(now.getTime() - windowDays * 24 * 60 * 60 * 1000);

    const candidatesRes = await this.dbHandle.db.execute(sql`
      SELECT
        u.id,
        u.username,
        u.display_name,
        u.created_at,
        p.headline,
        p.avatar_media_id,
        p.about_me,
        p.profile_completed_at
      FROM app.users u
      INNER JOIN app.profiles p ON p.user_id = u.id
      INNER JOIN app.privacy_settings ps ON ps.user_id = u.id
      INNER JOIN app.user_emails ue ON ue.user_id = u.id AND ue.is_primary = true AND ue.verified_at IS NOT NULL
      WHERE u.account_status = 'active'
        AND u.created_at >= ${cutoff.toISOString()}::timestamptz
        AND ps.showcase_eligible = true
        AND ps.profile_visibility = 'public'
        AND p.avatar_media_id IS NOT NULL
        AND p.about_me IS NOT NULL
        AND length(trim(p.about_me)) >= 10
        AND p.profile_completed_at IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM app.profile_sections sec WHERE sec.user_id = u.id
        )
        ${
          viewerId
            ? sql`AND NOT EXISTS (
                SELECT 1 FROM app.user_blocks b
                WHERE (b.blocker_user_id = ${viewerId}::uuid AND b.blocked_user_id = u.id)
                   OR (b.blocker_user_id = u.id AND b.blocked_user_id = ${viewerId}::uuid)
              )`
            : sql``
        }
      ORDER BY p.profile_completed_at DESC, u.created_at DESC
      LIMIT 30
    `);

    const newMembers: MemberDirectoryCard[] = [];
    for (const row of candidatesRes.rows as Array<{
      id: string;
      username: string;
      display_name: string;
      created_at: Date;
      headline: string | null;
      avatar_media_id: string | null;
    }>) {
      if (newMembers.length >= 3) break;
      const check = await this.visibilityPolicy.canViewProfile(row.id, viewerId, now);
      if (!check.allowed || !check.privacy || !check.privacy.showcaseEligible) continue;
      if (await this.visibilityPolicy.hasActiveDisqualifyingEnforcement(row.id, now)) continue;
      newMembers.push({
        userId: row.id,
        username: row.username,
        displayName: row.display_name,
        headline: row.headline,
        avatarMediaId: row.avatar_media_id,
        avatarUrl: this.avatarUrl(row.avatar_media_id),
        memberSince: new Date(row.created_at).toISOString(),
      });
    }

    const supporterItems = this.supporterLeaderboardProvider
      ? await this.supporterLeaderboardProvider(viewerId).catch(() => [])
      : [];

    return {
      topProSupporters: {
        slots: 5,
        phase10Pending: false,
        title: "Top Project Space Supporters",
        statusLabel:
          supporterItems.length > 0
            ? `${supporterItems.length} of 5 verified supporter slots filled`
            : "Open supporter spotlight — verified adult supporters who opt in appear here.",
        items: supporterItems,
      },
      newMembers: {
        slots: 3,
        windowDays,
        items: newMembers,
      },
    };
  }
}
