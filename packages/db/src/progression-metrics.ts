import type pg from "pg";

export const MANUAL_OR_ARCHIVED_ACHIEVEMENT_METRICS = new Set<string>([
  "manual_or_era_grant",
  "staff_audited_grant",
  "retired_historical",
]);

export interface AchievementCriteriaEvaluation {
  computable: boolean;
  metricKey: string | null;
  currentValue: number;
  targetValue: number;
  qualified: boolean;
}

/**
 * Authoritative unified user metrics collector for ALL 104 Phase 9 achievements.
 * Used identically by both `AchievementsService` (API) and `AchievementEvaluationWorker` (worker).
 *
 * SECURITY INVARIANT:
 * - Strictly reads public/community/moderation-approved tables ONLY.
 * - NEVER touches private messages (`app.messages`, `app.message_bodies`, `app.message_drafts`,
 *   `app.conversations`) or moderation reports (`app.moderation_reports`).
 */
export async function collectProgressionAchievementMetrics(
  pool: pg.Pool,
  userId: string,
  now: Date = new Date(),
): Promise<Record<string, number>> {
  const nowIso = now.toISOString();
  const res = await pool.query<Record<string, number>>(
    `SELECT
      CASE WHEN u.email_verified_at IS NOT NULL THEN 1 ELSE 0 END::int AS email_verified,
      GREATEST(0, FLOOR(EXTRACT(EPOCH FROM ($2::timestamptz - u.created_at)) / 86400))::int AS account_age_days,
      COALESCE((SELECT CASE WHEN p.profile_completed_at IS NOT NULL THEN 1 ELSE 0 END FROM app.profiles p WHERE p.user_id = $1::uuid LIMIT 1), 0)::int AS profile_completed,
      COALESCE((SELECT CASE WHEN p.banner_media_id IS NOT NULL THEN 1 ELSE 0 END FROM app.profiles p WHERE p.user_id = $1::uuid LIMIT 1), 0)::int AS profile_banner_approved,
      (SELECT count(*)::int FROM app.profile_sections ps WHERE ps.user_id = $1::uuid) AS approved_profile_sections,
      (SELECT count(*)::int FROM app.featured_friends ff WHERE ff.user_id = $1::uuid) AS featured_friends_count,
      (SELECT count(*)::int FROM app.profile_layout_revisions plr WHERE plr.user_id = $1::uuid AND plr.status = 'approved_published') AS approved_studio_revisions,
      (SELECT count(*)::int FROM app.profile_layout_revisions plr WHERE plr.user_id = $1::uuid AND plr.status = 'approved_published' AND plr.editor_mode IN ('code', 'hybrid')) AS approved_studio_code_revision,
      COALESCE((SELECT CASE WHEN pl.has_custom_layout = false AND pl.published_revision_number > 0 THEN 1 ELSE 0 END FROM app.profile_layouts pl WHERE pl.user_id = $1::uuid LIMIT 1), 0)::int AS standard_profile_toggle_with_layout,
      (SELECT count(*)::int FROM app.user_favorite_assets ufa WHERE ufa.user_id = $1::uuid AND ufa.is_favorite = true) AS favorited_assets_count,
      (SELECT count(*)::int FROM app.forum_signatures fs WHERE fs.user_id = $1::uuid AND fs.status = 'published') AS approved_forum_signature,
      (SELECT count(*)::int FROM app.friendships f WHERE f.user_low_id = $1::uuid OR f.user_high_id = $1::uuid) AS mutual_friends_count,
      (SELECT count(*)::int FROM app.posts po WHERE po.author_user_id = $1::uuid AND po.status = 'published') AS approved_posts,
      (
        (SELECT count(DISTINCT pm.post_id)::int FROM app.post_media pm INNER JOIN app.posts po ON po.id = pm.post_id WHERE po.author_user_id = $1::uuid AND po.status = 'published')
        +
        (SELECT count(DISTINCT bm.blog_id)::int FROM app.blog_media bm INNER JOIN app.blogs b ON b.id = bm.blog_id WHERE b.author_user_id = $1::uuid AND b.status = 'published')
      )::int AS approved_media_posts,
      (SELECT count(*)::int FROM app.content_comments cc WHERE cc.author_user_id = $1::uuid AND cc.status = 'published') AS approved_post_comments,
      (SELECT count(*)::int FROM app.bulletins bu WHERE bu.author_user_id = $1::uuid AND bu.status = 'published') AS approved_bulletins,
      (SELECT count(*)::int FROM app.blogs b WHERE b.author_user_id = $1::uuid AND b.status = 'published') AS discoverable_blogs,
      (SELECT COALESCE(SUM(b.kudos_count), 0)::int FROM app.blogs b WHERE b.author_user_id = $1::uuid AND b.status = 'published') AS verified_blog_kudos_received,
      (SELECT count(DISTINCT b.category_id)::int FROM app.blogs b WHERE b.author_user_id = $1::uuid AND b.status = 'published' AND b.category_id IS NOT NULL) AS distinct_blog_categories,
      (SELECT count(*)::int FROM app.blog_subscriptions bs WHERE bs.author_user_id = $1::uuid) AS blog_subscribers_count,
      (SELECT count(*)::int FROM app.blog_subscriptions bs WHERE bs.subscriber_user_id = $1::uuid) AS blogs_subscribed_to,
      (SELECT count(*)::int FROM app.blog_featured_entries bf INNER JOIN app.blogs b ON b.id = bf.blog_id WHERE b.author_user_id = $1::uuid AND b.status = 'published') AS editorial_featured_blogs,
      (SELECT count(*)::int FROM app.blogs b WHERE b.author_user_id = $1::uuid AND b.status = 'published' AND b.estimated_read_minutes >= 5 AND b.kudos_count >= 5) AS longform_blog_with_kudos,
      COALESCE((
        SELECT MAX(sub.distinct_commenters)::int FROM (
          SELECT count(DISTINCT cc.author_user_id)::int AS distinct_commenters
          FROM app.blogs b
          INNER JOIN app.content_comments cc ON cc.target_type = 'blog_entry' AND cc.target_id = b.id AND cc.status = 'published' AND cc.author_user_id <> $1::uuid
          WHERE b.author_user_id = $1::uuid AND b.status = 'published'
          GROUP BY b.id
        ) sub
      ), 0)::int AS blog_max_distinct_commenters,
      COALESCE((
        SELECT MAX(sub.comment_count)::int FROM (
          SELECT count(*)::int AS comment_count
          FROM app.blogs b
          INNER JOIN app.content_comments cc ON cc.target_type = 'blog_entry' AND cc.target_id = b.id AND cc.status = 'published' AND cc.author_user_id <> $1::uuid
          WHERE b.author_user_id = $1::uuid AND b.status = 'published'
          GROUP BY b.id
        ) sub
      ), 0)::int AS blog_max_comments,
      (
        SELECT count(DISTINCT b.author_user_id)::int
        FROM app.content_comments cc
        INNER JOIN app.blogs b ON cc.target_type = 'blog_entry' AND cc.target_id = b.id
        WHERE cc.author_user_id = $1::uuid
          AND cc.status = 'published'
          AND char_length(cc.body_text) >= 40
          AND b.author_user_id <> $1::uuid
          AND b.status = 'published'
      ) AS distinct_blog_authors_commented,
      (SELECT count(*)::int FROM app.forum_topics ft INNER JOIN app.forums fo ON fo.id = ft.forum_id WHERE ft.author_user_id = $1::uuid AND ft.status = 'published' AND fo.scope_type = 'global') AS approved_forum_topics,
      (SELECT count(*)::int FROM app.forum_replies fr INNER JOIN app.forum_topics ft ON ft.id = fr.topic_id INNER JOIN app.forums fo ON fo.id = ft.forum_id WHERE fr.author_user_id = $1::uuid AND fr.status = 'published' AND fo.scope_type = 'global') AS approved_forum_replies,
      (SELECT count(DISTINCT ft.forum_id)::int FROM app.forum_topics ft WHERE ft.author_user_id = $1::uuid AND ft.status = 'published') AS distinct_forum_boards,
      (SELECT count(*)::int FROM app.forum_poll_votes fpv WHERE fpv.user_id = $1::uuid) AS forum_polls_voted,
      COALESCE((
        SELECT MAX(sub.voters)::int FROM (
          SELECT count(DISTINCT fpv.user_id)::int AS voters
          FROM app.forum_polls fp
          INNER JOIN app.forum_topics ft ON ft.id = fp.topic_id
          INNER JOIN app.forum_poll_votes fpv ON fpv.poll_id = fp.id AND fpv.user_id <> $1::uuid
          WHERE ft.author_user_id = $1::uuid AND fp.status = 'published'
          GROUP BY fp.id
        ) sub
      ), 0)::int AS forum_poll_votes_received,
      (
        SELECT count(*)::int
        FROM app.content_reactions cr
        INNER JOIN app.forum_replies fr ON cr.target_type = 'forum_reply' AND cr.target_id = fr.id
        WHERE fr.author_user_id = $1::uuid AND fr.status = 'published' AND cr.user_id <> $1::uuid
      ) AS forum_reactions_received,
      COALESCE((
        SELECT MAX(sub.distinct_repliers)::int FROM (
          SELECT count(DISTINCT fr.author_user_id)::int AS distinct_repliers
          FROM app.forum_topics ft
          INNER JOIN app.forum_replies fr ON fr.topic_id = ft.id AND fr.status = 'published' AND fr.author_user_id <> $1::uuid
          WHERE ft.author_user_id = $1::uuid AND ft.status = 'published'
          GROUP BY ft.id
        ) sub
      ), 0)::int AS forum_topic_distinct_repliers,
      COALESCE((
        SELECT MAX(sub.reply_count)::int FROM (
          SELECT count(*)::int AS reply_count
          FROM app.forum_topics ft
          INNER JOIN app.forum_replies fr ON fr.topic_id = ft.id AND fr.status = 'published' AND fr.author_user_id <> $1::uuid
          WHERE ft.author_user_id = $1::uuid AND ft.status = 'published'
          GROUP BY ft.id
        ) sub
      ), 0)::int AS forum_topic_max_replies,
      (SELECT count(*)::int FROM app.community_members cm WHERE cm.user_id = $1::uuid AND cm.status = 'active') AS active_communities_joined,
      (SELECT count(*)::int FROM app.communities c WHERE c.owner_user_id = $1::uuid AND c.status = 'active') AS active_communities_owned,
      COALESCE((SELECT MAX(c.member_count)::int FROM app.communities c WHERE c.owner_user_id = $1::uuid AND c.status = 'active'), 0)::int AS max_owned_community_members,
      (SELECT count(*)::int FROM app.forum_topics ft INNER JOIN app.forums fo ON fo.id = ft.forum_id WHERE ft.author_user_id = $1::uuid AND ft.status = 'published' AND fo.scope_type = 'community') AS approved_community_topics,
      (SELECT count(*)::int FROM app.forum_replies fr INNER JOIN app.forum_topics ft ON ft.id = fr.topic_id INNER JOIN app.forums fo ON fo.id = ft.forum_id WHERE fr.author_user_id = $1::uuid AND fr.status = 'published' AND fo.scope_type = 'community') AS approved_community_replies,
      (SELECT count(*)::int FROM app.community_announcements ca WHERE ca.author_user_id = $1::uuid AND ca.status = 'published') AS approved_community_announcements,
      (
        SELECT count(*)::int
        FROM app.communities c
        WHERE c.owner_user_id = $1::uuid
          AND c.status = 'active'
          AND c.emblem_asset_slug IS NOT NULL
          AND c.theme_config_json <> '{}'::jsonb
      ) AS customized_community_theme,
      (
        SELECT count(*)::int
        FROM app.xp_ledger xl
        WHERE xl.recipient_user_id = $1::uuid
          AND xl.source_event_type = 'community.stewardship_monthly'
          AND xl.entry_type = 'award'
          AND NOT EXISTS (SELECT 1 FROM app.xp_ledger r WHERE r.reverses_ledger_id = xl.id)
      ) AS stewardship_months_earned,
      COALESCE((
        SELECT MAX(GREATEST(0, FLOOR(EXTRACT(EPOCH FROM ($2::timestamptz - cm.joined_at)) / 86400)))::int
        FROM app.community_members cm
        WHERE cm.user_id = $1::uuid AND cm.status = 'active' AND cm.role IN ('moderator', 'admin')
      ), 0)::int AS community_mod_days,
      COALESCE((
        SELECT MAX(sub.months_cnt)::int FROM (
          SELECT fo.community_id, count(DISTINCT to_char(COALESCE(fr.published_at, fr.created_at) AT TIME ZONE 'UTC', 'YYYY-MM'))::int AS months_cnt
          FROM app.forum_replies fr
          INNER JOIN app.forum_topics ft ON ft.id = fr.topic_id
          INNER JOIN app.forums fo ON fo.id = ft.forum_id
          WHERE fr.author_user_id = $1::uuid AND fr.status = 'published' AND fo.scope_type = 'community' AND fo.community_id IS NOT NULL
          GROUP BY fo.community_id
        ) sub
      ), 0)::int AS same_community_active_months,
      (
        SELECT count(DISTINCT c.category_id)::int
        FROM app.forum_topics ft
        INNER JOIN app.forums fo ON fo.id = ft.forum_id
        INNER JOIN app.communities c ON c.id = fo.community_id
        WHERE ft.author_user_id = $1::uuid AND ft.status = 'published' AND fo.scope_type = 'community'
      ) AS distinct_community_categories,
      (
        SELECT count(*)::int
        FROM app.forum_replies fr
        INNER JOIN app.forum_topics ft ON ft.id = fr.topic_id
        INNER JOIN app.forums fo ON fo.id = ft.forum_id
        INNER JOIN app.community_members cm ON cm.community_id = fo.community_id AND cm.user_id = $1::uuid
        WHERE fr.author_user_id = $1::uuid
          AND fr.status = 'published'
          AND fo.scope_type = 'community'
          AND fr.created_at >= cm.joined_at
          AND fr.created_at <= cm.joined_at + interval '24 hours'
      ) AS first_day_community_reply,
      (SELECT count(*)::int FROM app.community_layouts cl WHERE cl.creator_user_id = $1::uuid) AS submitted_community_layouts,
      (SELECT count(*)::int FROM app.community_layouts cl WHERE cl.creator_user_id = $1::uuid AND cl.status = 'published') AS approved_community_layouts,
      (SELECT count(*)::int FROM app.community_layouts cl WHERE cl.creator_user_id = $1::uuid AND cl.status = 'published' AND cl.is_featured = true) AS featured_community_layouts,
      (SELECT COALESCE(SUM(cl.qualified_apply_count), 0)::int FROM app.community_layouts cl WHERE cl.creator_user_id = $1::uuid AND cl.status = 'published') AS qualified_layout_adoptions,
      (SELECT COALESCE(SUM(cl.favorites_count), 0)::int FROM app.community_layouts cl WHERE cl.creator_user_id = $1::uuid AND cl.status = 'published') AS layout_favorites_received,
      (
        SELECT count(DISTINCT ch.hashtag_id)::int
        FROM app.content_hashtags ch
        WHERE (
          ch.target_type = 'post' AND EXISTS (SELECT 1 FROM app.posts po WHERE po.id = ch.target_id AND po.author_user_id = $1::uuid AND po.status = 'published')
        ) OR (
          ch.target_type = 'blog_entry' AND EXISTS (SELECT 1 FROM app.blogs b WHERE b.id = ch.target_id AND b.author_user_id = $1::uuid AND b.status = 'published')
        )
      ) AS distinct_hashtags_used,
      (
        SELECT count(DISTINCT m.mood_val)::int FROM (
          SELECT trim(po.mood_text) AS mood_val FROM app.posts po WHERE po.author_user_id = $1::uuid AND po.status = 'published' AND po.mood_text IS NOT NULL AND trim(po.mood_text) <> ''
          UNION
          SELECT trim(b.mood_text) AS mood_val FROM app.blogs b WHERE b.author_user_id = $1::uuid AND b.status = 'published' AND b.mood_text IS NOT NULL AND trim(b.mood_text) <> ''
        ) m
      ) AS distinct_moods_used,
      (
        SELECT count(DISTINCT bk.saver_id)::int FROM (
          SELECT sp.user_id AS saver_id FROM app.saved_posts sp INNER JOIN app.posts po ON po.id = sp.post_id WHERE po.author_user_id = $1::uuid AND po.status = 'published' AND sp.user_id <> $1::uuid
          UNION
          SELECT sb.user_id AS saver_id FROM app.saved_blogs sb INNER JOIN app.blogs b ON b.id = sb.blog_id WHERE b.author_user_id = $1::uuid AND b.status = 'published' AND sb.user_id <> $1::uuid
        ) bk
      ) AS unique_bookmarks_received,
      (
        SELECT count(DISTINCT po.author_user_id)::int
        FROM app.content_comments cc
        INNER JOIN app.posts po ON cc.target_type = 'post' AND cc.target_id = po.id
        INNER JOIN app.users au ON au.id = po.author_user_id
        WHERE cc.author_user_id = $1::uuid
          AND cc.status = 'published'
          AND po.author_user_id <> $1::uuid
          AND cc.created_at <= au.created_at + interval '14 days'
      ) AS newcomer_welcomes,
      (
        (SELECT count(*)::int FROM app.favorites fav WHERE fav.user_id = $1::uuid)
        +
        (SELECT count(*)::int FROM app.saved_posts sp WHERE sp.user_id = $1::uuid)
        +
        (SELECT count(*)::int FROM app.saved_blogs sb WHERE sb.user_id = $1::uuid)
      )::int AS favorites_and_saves_given,
      (
        (SELECT count(*)::int FROM app.blogs b WHERE b.author_user_id = $1::uuid AND b.status = 'published' AND EXTRACT(HOUR FROM COALESCE(b.published_at, b.created_at) AT TIME ZONE 'UTC') BETWEEN 1 AND 3)
        +
        (SELECT count(*)::int FROM app.community_layouts cl WHERE cl.creator_user_id = $1::uuid AND cl.status = 'published' AND EXTRACT(HOUR FROM cl.created_at AT TIME ZONE 'UTC') BETWEEN 1 AND 3)
      )::int AS night_owl_publish_utc,
      (
        SELECT count(*)::int
        FROM app.forum_replies fr
        WHERE fr.author_user_id = $1::uuid
          AND fr.status = 'published'
          AND fr.reply_number >= 11
          AND fr.reply_number::text = reverse(fr.reply_number::text)
      ) AS palindrome_reply_index,
      (
        SELECT count(*)::int FROM app.account_enforcements ae
        WHERE ae.user_id = $1::uuid AND ae.reversed_at IS NULL
      ) AS upheld_enforcements_count,
      (
        (SELECT count(*)::int FROM app.blogs b WHERE b.author_user_id = $1::uuid AND b.status = 'published' AND EXTRACT(MONTH FROM COALESCE(b.published_at, b.created_at) AT TIME ZONE 'UTC') IN (3, 4, 5))
        +
        (SELECT count(*)::int FROM app.community_layouts cl WHERE cl.creator_user_id = $1::uuid AND cl.status = 'published' AND EXTRACT(MONTH FROM cl.created_at AT TIME ZONE 'UTC') IN (3, 4, 5))
        +
        (SELECT count(*)::int FROM app.posts po WHERE po.author_user_id = $1::uuid AND po.status = 'published' AND EXTRACT(MONTH FROM COALESCE(po.published_at, po.created_at) AT TIME ZONE 'UTC') IN (3, 4, 5))
      )::int AS seasonal_creative_post,
      (
        (SELECT count(*)::int FROM app.profile_layout_revisions plr WHERE plr.user_id = $1::uuid AND plr.status = 'approved_published' AND EXTRACT(MONTH FROM COALESCE(plr.published_at, plr.created_at) AT TIME ZONE 'UTC') IN (6, 7, 8))
        +
        (SELECT count(*)::int FROM app.community_layouts cl WHERE cl.creator_user_id = $1::uuid AND cl.status = 'published' AND EXTRACT(MONTH FROM cl.created_at AT TIME ZONE 'UTC') IN (6, 7, 8))
      )::int AS seasonal_layout_publish,
      (
        (SELECT count(*)::int FROM app.blogs b WHERE b.author_user_id = $1::uuid AND b.status = 'published' AND EXTRACT(MONTH FROM COALESCE(b.published_at, b.created_at) AT TIME ZONE 'UTC') IN (9, 10, 11))
        +
        (SELECT count(*)::int FROM app.forum_topics ft WHERE ft.author_user_id = $1::uuid AND ft.status = 'published' AND EXTRACT(MONTH FROM COALESCE(ft.published_at, ft.created_at) AT TIME ZONE 'UTC') IN (9, 10, 11))
      )::int AS seasonal_writing,
      (
        SELECT count(*)::int FROM app.forum_replies fr
        WHERE fr.author_user_id = $1::uuid AND fr.status = 'published'
          AND EXTRACT(MONTH FROM COALESCE(fr.published_at, fr.created_at) AT TIME ZONE 'UTC') IN (12, 1, 2)
      ) AS seasonal_discussions,
      (
        (SELECT count(*)::int FROM app.blogs b WHERE b.author_user_id = $1::uuid AND b.status = 'published' AND ((EXTRACT(MONTH FROM COALESCE(b.published_at, b.created_at) AT TIME ZONE 'UTC') = 12 AND EXTRACT(DAY FROM COALESCE(b.published_at, b.created_at) AT TIME ZONE 'UTC') >= 28) OR (EXTRACT(MONTH FROM COALESCE(b.published_at, b.created_at) AT TIME ZONE 'UTC') = 1 AND EXTRACT(DAY FROM COALESCE(b.published_at, b.created_at) AT TIME ZONE 'UTC') <= 7)))
        +
        (SELECT count(*)::int FROM app.bulletins bu WHERE bu.author_user_id = $1::uuid AND bu.status = 'published' AND ((EXTRACT(MONTH FROM COALESCE(bu.published_at, bu.created_at) AT TIME ZONE 'UTC') = 12 AND EXTRACT(DAY FROM COALESCE(bu.published_at, bu.created_at) AT TIME ZONE 'UTC') >= 28) OR (EXTRACT(MONTH FROM COALESCE(bu.published_at, bu.created_at) AT TIME ZONE 'UTC') = 1 AND EXTRACT(DAY FROM COALESCE(bu.published_at, bu.created_at) AT TIME ZONE 'UTC') <= 7)))
      )::int AS seasonal_new_year_post,
      (
        (CASE WHEN EXISTS (SELECT 1 FROM app.posts po WHERE po.author_user_id = $1::uuid AND po.status = 'published' AND EXTRACT(MONTH FROM COALESCE(po.published_at, po.created_at) AT TIME ZONE 'UTC') = 8 AND EXTRACT(DAY FROM COALESCE(po.published_at, po.created_at) AT TIME ZONE 'UTC') BETWEEN 1 AND 14) THEN 1 ELSE 0 END)
        +
        (CASE WHEN EXISTS (SELECT 1 FROM app.blogs b WHERE b.author_user_id = $1::uuid AND b.status = 'published' AND EXTRACT(MONTH FROM COALESCE(b.published_at, b.created_at) AT TIME ZONE 'UTC') = 8 AND EXTRACT(DAY FROM COALESCE(b.published_at, b.created_at) AT TIME ZONE 'UTC') BETWEEN 1 AND 14) THEN 1 ELSE 0 END)
        +
        (CASE WHEN EXISTS (SELECT 1 FROM app.forum_topics ft WHERE ft.author_user_id = $1::uuid AND ft.status = 'published' AND EXTRACT(MONTH FROM COALESCE(ft.published_at, ft.created_at) AT TIME ZONE 'UTC') = 8 AND EXTRACT(DAY FROM COALESCE(ft.published_at, ft.created_at) AT TIME ZONE 'UTC') BETWEEN 1 AND 14) THEN 1 ELSE 0 END)
        +
        (CASE WHEN EXISTS (SELECT 1 FROM app.profile_layout_revisions plr WHERE plr.user_id = $1::uuid AND plr.status = 'approved_published' AND EXTRACT(MONTH FROM COALESCE(plr.published_at, plr.created_at) AT TIME ZONE 'UTC') = 8 AND EXTRACT(DAY FROM COALESCE(plr.published_at, plr.created_at) AT TIME ZONE 'UTC') BETWEEN 1 AND 14) THEN 1 ELSE 0 END)
      )::int AS seasonal_retro_week,
      COALESCE((SELECT ups.current_level FROM app.user_progression_state ups WHERE ups.user_id = $1::uuid LIMIT 1), 1)::int AS current_level,
      (SELECT count(*)::int FROM app.user_achievements ua WHERE ua.user_id = $1::uuid AND ua.status = 'earned' AND ua.revoked_at IS NULL) AS achievements_earned_count
    FROM app.users u
    WHERE u.id = $1::uuid
    LIMIT 1`,
    [userId, nowIso],
  );

  const row = res.rows[0] ?? {};
  const totalApprovedContributions =
    Number(row.approved_posts ?? 0) +
    Number(row.discoverable_blogs ?? 0) +
    Number(row.approved_forum_topics ?? 0) +
    Number(row.approved_forum_replies ?? 0) +
    Number(row.approved_community_topics ?? 0) +
    Number(row.approved_community_replies ?? 0) +
    Number(row.approved_community_layouts ?? 0) +
    Number(row.approved_post_comments ?? 0);

  const cleanStandingYear =
    Number(row.account_age_days ?? 0) >= 365 && Number(row.upheld_enforcements_count ?? 0) === 0
      ? totalApprovedContributions
      : 0;

  const distinctSurfaces =
    (Number(row.approved_posts ?? 0) > 0 ? 1 : 0) +
    (Number(row.discoverable_blogs ?? 0) > 0 ? 1 : 0) +
    (Number(row.approved_forum_topics ?? 0) + Number(row.approved_forum_replies ?? 0) > 0 ? 1 : 0) +
    (Number(row.active_communities_joined ?? 0) > 0 ? 1 : 0) +
    (Number(row.approved_studio_revisions ?? 0) + Number(row.approved_community_layouts ?? 0) > 0
      ? 1
      : 0);

  const creativeTrifecta =
    (Number(row.discoverable_blogs ?? 0) > 0 ? 1 : 0) +
    (Number(row.approved_community_layouts ?? 0) > 0 ? 1 : 0) +
    (Number(row.approved_forum_topics ?? 0) + Number(row.approved_forum_replies ?? 0) > 0 ? 1 : 0);

  return {
    ...row,
    total_approved_contributions: totalApprovedContributions,
    clean_standing_year: cleanStandingYear,
    distinct_surfaces: distinctSurfaces,
    creative_trifecta: creativeTrifecta,
  };
}

/**
 * Evaluates an achievement definition against collected user metrics,
 * respecting secondary criteria (`minApprovedContributions`, `minComments`, `minReplies`)
 * and seasonal active windows.
 */
export function evaluateAchievementDefinitionCriteria(
  def: {
    criteriaJson: unknown;
    seasonStartsAt?: Date | null;
    seasonEndsAt?: Date | null;
  },
  metrics: Record<string, number>,
  now: Date = new Date(),
): AchievementCriteriaEvaluation {
  const criteria = (def.criteriaJson ?? {}) as Record<string, unknown>;
  const metricKey = typeof criteria.metric === "string" ? criteria.metric : null;
  const targetValue = typeof criteria.target === "number" ? criteria.target : 1;

  if (!metricKey || MANUAL_OR_ARCHIVED_ACHIEVEMENT_METRICS.has(metricKey)) {
    return {
      computable: false,
      metricKey,
      currentValue: 0,
      targetValue,
      qualified: false,
    };
  }

  if (def.seasonStartsAt && now < def.seasonStartsAt) {
    return { computable: true, metricKey, currentValue: 0, targetValue, qualified: false };
  }
  if (def.seasonEndsAt && now > def.seasonEndsAt) {
    return { computable: true, metricKey, currentValue: 0, targetValue, qualified: false };
  }

  const currentValue = Math.max(0, Number(metrics[metricKey] ?? 0));
  let qualified = currentValue >= targetValue;

  if (qualified && typeof criteria.minApprovedContributions === "number") {
    if (Number(metrics.total_approved_contributions ?? 0) < criteria.minApprovedContributions) {
      qualified = false;
    }
  }
  if (qualified && typeof criteria.minComments === "number") {
    if (Number(metrics.blog_max_comments ?? 0) < criteria.minComments) {
      qualified = false;
    }
  }
  if (qualified && typeof criteria.minReplies === "number") {
    if (Number(metrics.forum_topic_max_replies ?? 0) < criteria.minReplies) {
      qualified = false;
    }
  }

  return {
    computable: true,
    metricKey,
    currentValue: Math.min(currentValue, targetValue),
    targetValue,
    qualified,
  };
}
