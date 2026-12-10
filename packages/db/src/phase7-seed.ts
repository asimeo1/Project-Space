import type pg from "pg";
import { PHASE7_EMOTICONS } from "./phase7-emoticons.js";

export interface ForumCategoryGroupSeed {
  groupKey: string;
  name: string;
  description: string;
  sortOrder: number;
}

export interface ForumBoardSeed {
  groupKey: string;
  slug: string;
  name: string;
  description: string;
  iconKey: string;
  sortOrder: number;
  visibility?: "public" | "members_only" | "staff_only";
  postingPolicy?: "members" | "staff_only_topics" | "staff_only_all" | "read_only";
  isStaffOnlyTopics?: boolean;
  subjectNeutralModeration?: boolean;
  safetyNotice?: string | null;
}

export const PHASE7_FORUM_GROUPS: readonly ForumCategoryGroupSeed[] = [
  {
    groupKey: "community_everyday_life",
    name: "Community and Everyday Life",
    description: "Everyday discussion, introductions, goals, support, and friendships.",
    sortOrder: 1,
  },
  {
    groupKey: "creativity_entertainment",
    name: "Creativity and Entertainment",
    description: "Art, writing, books, music, film, gaming, and podcasts.",
    sortOrder: 2,
  },
  {
    groupKey: "lifestyle_interests",
    name: "Lifestyle and Interests",
    description: "Style, cooking, travel, pets, vehicles, and fitness.",
    sortOrder: 3,
  },
  {
    groupKey: "technology_nostalgia",
    name: "Technology and Nostalgia",
    description: "Web craft, coding, profile layouts, and classic internet culture.",
    sortOrder: 4,
  },
  {
    groupKey: "education_discussion",
    name: "Education and Discussion",
    description: "Study, careers, news, philosophy, and thoughtful debate.",
    sortOrder: 5,
  },
  {
    groupKey: "official_platform_forums",
    name: "Official Platform Forums",
    description: "Platform announcements, suggestions, technical help, and community polls.",
    sortOrder: 6,
  },
] as const;

/**
 * All 32 canonical forums verbatim from `docs/ORIGINAL_MASTER_SPECIFICATION.md` §15.1.
 * Zero SpaceHey references. Fully editable from `/admin/forums` without migrations.
 */
export const PHASE7_FORUM_BOARDS: readonly ForumBoardSeed[] = [
  // Group 1: Community and Everyday Life (6)
  {
    groupKey: "community_everyday_life",
    slug: "general-discussion",
    name: "General Discussion",
    description: "Everyday conversation and community chat.",
    iconKey: "folder_blue",
    sortOrder: 1,
  },
  {
    groupKey: "community_everyday_life",
    slug: "introductions-and-friends",
    name: "Introductions and Friends",
    description: "Say hello, share your interests, and meet fellow members.",
    iconKey: "folder_green",
    sortOrder: 2,
  },
  {
    groupKey: "community_everyday_life",
    slug: "life-and-personal-growth",
    name: "Life and Personal Growth",
    description: "Reflections, habits, milestones, and personal growth.",
    iconKey: "folder_teal",
    sortOrder: 3,
  },
  {
    groupKey: "community_everyday_life",
    slug: "goals-plans-and-dreams",
    name: "Goals, Plans and Dreams",
    description: "Share upcoming projects, bucket lists, and future plans.",
    iconKey: "folder_gold",
    sortOrder: 4,
  },
  {
    groupKey: "community_everyday_life",
    slug: "helping-each-other",
    name: "Helping Each Other",
    description: "Ask questions, offer practical advice, and support fellow members.",
    iconKey: "folder_orange",
    sortOrder: 5,
  },
  {
    groupKey: "community_everyday_life",
    slug: "relationships-and-friendships",
    name: "Relationships and Friendships",
    description: "Thoughtful advice on friendships, family, and healthy relationships.",
    iconKey: "folder_rose",
    sortOrder: 6,
    safetyNotice:
      "Safety reminder: Dating advertisements, sexual solicitation, and adults targeting minors are strictly prohibited and subject to immediate moderation.",
  },

  // Group 2: Creativity and Entertainment (7)
  {
    groupKey: "creativity_entertainment",
    slug: "art-and-photography",
    name: "Art and Photography",
    description: "Original drawings, pixel art, photography, and creative critique.",
    iconKey: "folder_purple",
    sortOrder: 7,
  },
  {
    groupKey: "creativity_entertainment",
    slug: "books-and-stories",
    name: "Books and Stories",
    description: "Book clubs, reading lists, and favourite stories.",
    iconKey: "folder_brown",
    sortOrder: 8,
  },
  {
    groupKey: "creativity_entertainment",
    slug: "writing-and-poetry",
    name: "Writing and Poetry",
    description: "Share drafts, poems, writing prompts, and feedback.",
    iconKey: "folder_indigo",
    sortOrder: 9,
  },
  {
    groupKey: "creativity_entertainment",
    slug: "music",
    name: "Music",
    description: "Albums, bands, playlists, instruments, and live shows.",
    iconKey: "folder_magenta",
    sortOrder: 10,
  },
  {
    groupKey: "creativity_entertainment",
    slug: "movies-tv-and-celebrities",
    name: "Movies, TV and Celebrities",
    description: "Cinema, classic television, series discussion, and pop culture.",
    iconKey: "folder_red",
    sortOrder: 11,
  },
  {
    groupKey: "creativity_entertainment",
    slug: "gaming",
    name: "Gaming",
    description: "Retro consoles, PC gaming, indie releases, and tabletop games.",
    iconKey: "folder_cyan",
    sortOrder: 12,
  },
  {
    groupKey: "creativity_entertainment",
    slug: "podcasts",
    name: "Podcasts",
    description: "Podcast recommendations, episode discussions, and audio storytelling.",
    iconKey: "folder_violet",
    sortOrder: 13,
  },

  // Group 3: Lifestyle and Interests (6)
  {
    groupKey: "lifestyle_interests",
    slug: "fashion-and-style",
    name: "Fashion and Style",
    description: "Outfits, thrift finds, subculture aesthetics, and DIY accessories.",
    iconKey: "folder_pink",
    sortOrder: 14,
  },
  {
    groupKey: "lifestyle_interests",
    slug: "food-and-cooking",
    name: "Food and Cooking",
    description: "Recipes, baking experiments, regional dishes, and kitchen tips.",
    iconKey: "folder_orange",
    sortOrder: 15,
  },
  {
    groupKey: "lifestyle_interests",
    slug: "travel-and-places",
    name: "Travel and Places",
    description: "Trip reports, hometown highlights, and places to explore.",
    iconKey: "folder_teal",
    sortOrder: 16,
  },
  {
    groupKey: "lifestyle_interests",
    slug: "pets-and-animals",
    name: "Pets and Animals",
    description: "Companion animals, care tips, and wildlife appreciation.",
    iconKey: "folder_green",
    sortOrder: 17,
  },
  {
    groupKey: "lifestyle_interests",
    slug: "automotive",
    name: "Automotive",
    description: "Cars, motorcycles, maintenance, and classic automotive culture.",
    iconKey: "folder_slate",
    sortOrder: 18,
  },
  {
    groupKey: "lifestyle_interests",
    slug: "sports-and-fitness",
    name: "Sports and Fitness",
    description: "Sports teams, workouts, running, cycling, and outdoor activities.",
    iconKey: "folder_blue",
    sortOrder: 19,
  },

  // Group 4: Technology and Nostalgia (4)
  {
    groupKey: "technology_nostalgia",
    slug: "web-html-and-css",
    name: "Web, HTML and CSS",
    description: "Classic web design, semantic markup, stylesheets, and accessibility.",
    iconKey: "folder_cyan",
    sortOrder: 20,
  },
  {
    groupKey: "technology_nostalgia",
    slug: "technology-and-programming",
    name: "Technology and Programming",
    description: "Software engineering, hardware builds, open source, and computing.",
    iconKey: "folder_indigo",
    sortOrder: 21,
  },
  {
    groupKey: "technology_nostalgia",
    slug: "profile-design-and-layouts",
    name: "Profile Design and Layouts",
    description: "Showcase custom profiles, share CSS tricks, and discuss community layouts.",
    iconKey: "folder_purple",
    sortOrder: 22,
  },
  {
    groupKey: "technology_nostalgia",
    slug: "retro-internet-and-nostalgia",
    name: "Retro Internet and Nostalgia",
    description: "Early web memories, classic software, CRTs, and 2000s nostalgia.",
    iconKey: "folder_gold",
    sortOrder: 23,
  },

  // Group 5: Education and Discussion (5)
  {
    groupKey: "education_discussion",
    slug: "school-college-and-university",
    name: "School, College and University",
    description: "Study tips, courses, exams, and student life.",
    iconKey: "folder_blue",
    sortOrder: 24,
  },
  {
    groupKey: "education_discussion",
    slug: "jobs-work-and-careers",
    name: "Jobs, Work and Careers",
    description: "Career paths, interviews, workplace advice, and freelancing.",
    iconKey: "folder_slate",
    sortOrder: 25,
  },
  {
    groupKey: "education_discussion",
    slug: "news-and-politics",
    name: "News and Politics",
    description: "Current events and civic debate. Hate speech and abuse remain prohibited.",
    iconKey: "folder_red",
    sortOrder: 26,
    subjectNeutralModeration: true,
  },
  {
    groupKey: "education_discussion",
    slug: "religion-and-philosophy",
    name: "Religion and Philosophy",
    description: "Worldviews, ethics, and philosophical inquiry conducted respectfully.",
    iconKey: "folder_violet",
    sortOrder: 27,
    subjectNeutralModeration: true,
  },
  {
    groupKey: "education_discussion",
    slug: "dreams-and-the-supernatural",
    name: "Dreams and the Supernatural",
    description: "Dream journals, folklore, mysteries, and unexplained tales.",
    iconKey: "folder_purple",
    sortOrder: 28,
  },

  // Group 6: Official Platform Forums (4)
  {
    groupKey: "official_platform_forums",
    slug: "announcements",
    name: "Announcements",
    description: "Official platform updates, maintenance notices, and release notes.",
    iconKey: "folder_megaphone",
    sortOrder: 29,
    visibility: "public",
    postingPolicy: "staff_only_topics",
    isStaffOnlyTopics: true,
  },
  {
    groupKey: "official_platform_forums",
    slug: "suggestions-and-feedback",
    name: "Suggestions and Feedback",
    description: "Feature ideas, constructive feedback, and community proposals.",
    iconKey: "folder_gold",
    sortOrder: 30,
  },
  {
    groupKey: "official_platform_forums",
    slug: "technical-support",
    name: "Technical Support",
    description: "Help with account features, browser compatibility, and bug reports.",
    iconKey: "folder_teal",
    sortOrder: 31,
  },
  {
    groupKey: "official_platform_forums",
    slug: "quizzes-and-surveys",
    name: "Quizzes and Surveys",
    description: "Classic community polls, fun questionnaires, and member surveys.",
    iconKey: "folder_green",
    sortOrder: 32,
  },
] as const;

/**
 * Idempotently seeds all 6 forum category groups, 32 canonical forums, and 48 original CC0 emoticons.
 */
export async function seedPhase7ForumCatalogue(pool: pg.Pool): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const groupIdByKey = new Map<string, string>();
    for (const g of PHASE7_FORUM_GROUPS) {
      const res = await client.query<{ id: string }>(
        `INSERT INTO "app"."forum_category_groups" ("group_key", "name", "description", "sort_order")
         VALUES ($1, $2, $3, $4)
         ON CONFLICT ("group_key") DO UPDATE
         SET "name" = EXCLUDED."name",
             "description" = EXCLUDED."description",
             "sort_order" = EXCLUDED."sort_order",
             "updated_at" = now()
         RETURNING "id"`,
        [g.groupKey, g.name, g.description, g.sortOrder],
      );
      groupIdByKey.set(g.groupKey, res.rows[0]!.id);
    }

    for (const b of PHASE7_FORUM_BOARDS) {
      const groupId = groupIdByKey.get(b.groupKey);
      if (!groupId) {
        throw new Error(`Missing group_id for forum group_key "${b.groupKey}"`);
      }
      await client.query(
        `INSERT INTO "app"."forums" (
           "group_id",
           "slug",
           "name",
           "description",
           "icon_key",
           "sort_order",
           "visibility",
           "posting_policy",
           "is_staff_only_topics",
           "subject_neutral_moderation",
           "safety_notice"
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT ("slug") DO UPDATE
         SET "group_id" = EXCLUDED."group_id",
             "name" = EXCLUDED."name",
             "description" = EXCLUDED."description",
             "icon_key" = EXCLUDED."icon_key",
             "sort_order" = EXCLUDED."sort_order",
             "visibility" = EXCLUDED."visibility",
             "posting_policy" = EXCLUDED."posting_policy",
             "is_staff_only_topics" = EXCLUDED."is_staff_only_topics",
             "subject_neutral_moderation" = EXCLUDED."subject_neutral_moderation",
             "safety_notice" = EXCLUDED."safety_notice",
             "updated_at" = now()`,
        [
          groupId,
          b.slug,
          b.name,
          b.description,
          b.iconKey,
          b.sortOrder,
          b.visibility ?? "public",
          b.postingPolicy ?? "members",
          b.isStaffOnlyTopics ?? false,
          b.subjectNeutralModeration ?? false,
          b.safetyNotice ?? null,
        ],
      );
    }

    for (const e of PHASE7_EMOTICONS) {
      await client.query(
        `INSERT INTO "app"."forum_emoticons" (
           "emoticon_key",
           "shortcode",
           "label",
           "category",
           "svg_markup",
           "license",
           "sort_order"
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT ("emoticon_key") DO UPDATE
         SET "shortcode" = EXCLUDED."shortcode",
             "label" = EXCLUDED."label",
             "category" = EXCLUDED."category",
             "svg_markup" = EXCLUDED."svg_markup",
             "license" = EXCLUDED."license",
             "sort_order" = EXCLUDED."sort_order",
             "updated_at" = now()`,
        [e.key, e.shortcode, e.label, e.category, e.svgMarkup, e.license, e.sortOrder],
      );
    }

    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
