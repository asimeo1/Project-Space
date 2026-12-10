import type pg from "pg";

export interface BlogCategorySeed {
  slug: string;
  name: string;
  groupKey:
    | "arts_creativity"
    | "personal_social"
    | "technology_internet"
    | "lifestyle"
    | "education_discussion"
    | "platform_community";
  groupLabel: string;
  description: string;
  qualityProfileKey:
    | "creative_short_form"
    | "personal_journal"
    | "technical_guide"
    | "discussion"
    | "lifestyle"
    | "announcement";
  isStaffOnly: boolean;
  sortOrder: number;
}

/**
 * Canonical 41 Blog Categories across 6 Groups (`docs/BLOGS_SPECIFICATION.md` §8, `REQ-BLOG-CAT-001`..`041`).
 * Zero SpaceHey category; #41 Official Announcements is strictly staff-only (`isStaffOnly: true`).
 */
export const PHASE6_BLOG_CATEGORIES: readonly BlogCategorySeed[] = [
  // Group 1: Arts & Creativity (1-7)
  {
    slug: "art-and-photography",
    name: "Art and Photography",
    groupKey: "arts_creativity",
    groupLabel: "Arts & Creativity",
    description: "Original visual artwork, illustrations, film & digital photography.",
    qualityProfileKey: "creative_short_form",
    isStaffOnly: false,
    sortOrder: 1,
  },
  {
    slug: "books-and-stories",
    name: "Books and Stories",
    groupKey: "arts_creativity",
    groupLabel: "Arts & Creativity",
    description: "Book reviews, reading lists, short fiction, and serialized stories.",
    qualityProfileKey: "creative_short_form",
    isStaffOnly: false,
    sortOrder: 2,
  },
  {
    slug: "writing-and-poetry",
    name: "Writing and Poetry",
    groupKey: "arts_creativity",
    groupLabel: "Arts & Creativity",
    description: "Poetry, verses, haiku, essays, and creative writing craft.",
    qualityProfileKey: "creative_short_form",
    isStaffOnly: false,
    sortOrder: 3,
  },
  {
    slug: "music",
    name: "Music",
    groupKey: "arts_creativity",
    groupLabel: "Arts & Creativity",
    description: "Album reviews, vinyl finds, playlists, instruments, and songwriting.",
    qualityProfileKey: "discussion",
    isStaffOnly: false,
    sortOrder: 4,
  },
  {
    slug: "film-tv-entertainment",
    name: "Film, TV and Entertainment",
    groupKey: "arts_creativity",
    groupLabel: "Arts & Creativity",
    description: "Cinema critiques, classic television, animation, and pop culture.",
    qualityProfileKey: "discussion",
    isStaffOnly: false,
    sortOrder: 5,
  },
  {
    slug: "fashion-and-style",
    name: "Fashion and Style",
    groupKey: "arts_creativity",
    groupLabel: "Arts & Creativity",
    description: "Personal style, vintage thrifting, DIY clothing, and streetwear.",
    qualityProfileKey: "lifestyle",
    isStaffOnly: false,
    sortOrder: 6,
  },
  {
    slug: "design-and-creativity",
    name: "Design and Creativity",
    groupKey: "arts_creativity",
    groupLabel: "Arts & Creativity",
    description: "Graphic design, typography, zines, pixel art, and creative processes.",
    qualityProfileKey: "creative_short_form",
    isStaffOnly: false,
    sortOrder: 7,
  },

  // Group 2: Personal & Social (8-14)
  {
    slug: "personal-life",
    name: "Personal Life",
    groupKey: "personal_social",
    groupLabel: "Personal & Social",
    description: "Everyday reflections, milestones, and candid life updates.",
    qualityProfileKey: "personal_journal",
    isStaffOnly: false,
    sortOrder: 8,
  },
  {
    slug: "blogging-and-journals",
    name: "Blogging and Journals",
    groupKey: "personal_social",
    groupLabel: "Personal & Social",
    description: "Classic web diary entries, daily logs, and journaling habits.",
    qualityProfileKey: "personal_journal",
    isStaffOnly: false,
    sortOrder: 9,
  },
  {
    slug: "friends-and-friendship",
    name: "Friends and Friendship",
    groupKey: "personal_social",
    groupLabel: "Personal & Social",
    description: "Stories about friends, pen pals, community bonds, and memories.",
    qualityProfileKey: "personal_journal",
    isStaffOnly: false,
    sortOrder: 10,
  },
  {
    slug: "goals-plans-hopes",
    name: "Goals, Plans and Hopes",
    groupKey: "personal_social",
    groupLabel: "Personal & Social",
    description: "Resolutions, bucket lists, future dreams, and project roadmaps.",
    qualityProfileKey: "personal_journal",
    isStaffOnly: false,
    sortOrder: 11,
  },
  {
    slug: "romance-and-relationships",
    name: "Romance and Relationships",
    groupKey: "personal_social",
    groupLabel: "Personal & Social",
    description: "Thoughtful reflections on love, dating, partnerships, and family.",
    qualityProfileKey: "personal_journal",
    isStaffOnly: false,
    sortOrder: 12,
  },
  {
    slug: "personal-development",
    name: "Personal Development",
    groupKey: "personal_social",
    groupLabel: "Personal & Social",
    description: "Habits, mindfulness, self-reflection, and lifelong learning.",
    qualityProfileKey: "discussion",
    isStaffOnly: false,
    sortOrder: 13,
  },
  {
    slug: "quizzes-and-surveys",
    name: "Quizzes and Surveys",
    groupKey: "personal_social",
    groupLabel: "Personal & Social",
    description: "Classic early-2000s get-to-know-me surveys, questionnaires, and prompts.",
    qualityProfileKey: "personal_journal",
    isStaffOnly: false,
    sortOrder: 14,
  },

  // Group 3: Technology & Internet (15-21)
  {
    slug: "web-html-css",
    name: "Web, HTML and CSS",
    groupKey: "technology_internet",
    groupLabel: "Technology & Internet",
    description: "Hand-coded web pages, CSS layouts, indie web craft, and standards.",
    qualityProfileKey: "technical_guide",
    isStaffOnly: false,
    sortOrder: 15,
  },
  {
    slug: "technology",
    name: "Technology",
    groupKey: "technology_internet",
    groupLabel: "Technology & Internet",
    description: "Hardware, gadgets, open-source tools, and digital privacy.",
    qualityProfileKey: "technical_guide",
    isStaffOnly: false,
    sortOrder: 16,
  },
  {
    slug: "programming",
    name: "Programming",
    groupKey: "technology_internet",
    groupLabel: "Technology & Internet",
    description: "Software engineering, algorithms, build logs, and code walkthroughs.",
    qualityProfileKey: "technical_guide",
    isStaffOnly: false,
    sortOrder: 17,
  },
  {
    slug: "gaming",
    name: "Gaming",
    groupKey: "technology_internet",
    groupLabel: "Technology & Internet",
    description: "Video game reviews, indie games, consoles, tabletop, and RPGs.",
    qualityProfileKey: "discussion",
    isStaffOnly: false,
    sortOrder: 18,
  },
  {
    slug: "retro-technology",
    name: "Retro Technology",
    groupKey: "technology_internet",
    groupLabel: "Technology & Internet",
    description: "CRT monitors, vintage PCs, cassette decks, MD players, and restorations.",
    qualityProfileKey: "technical_guide",
    isStaffOnly: false,
    sortOrder: 19,
  },
  {
    slug: "internet-culture",
    name: "Internet Culture",
    groupKey: "technology_internet",
    groupLabel: "Technology & Internet",
    description: "Web history, forums, digital folklore, and online communities.",
    qualityProfileKey: "discussion",
    isStaffOnly: false,
    sortOrder: 20,
  },
  {
    slug: "podcasts",
    name: "Podcasts",
    groupKey: "technology_internet",
    groupLabel: "Technology & Internet",
    description: "Audio shows, episode notes, independent radio, and storytelling.",
    qualityProfileKey: "discussion",
    isStaffOnly: false,
    sortOrder: 21,
  },

  // Group 4: Lifestyle (22-28)
  {
    slug: "food-and-restaurants",
    name: "Food and Restaurants",
    groupKey: "lifestyle",
    groupLabel: "Lifestyle",
    description: "Home cooking, favorite diners, recipes, coffee, and baking.",
    qualityProfileKey: "lifestyle",
    isStaffOnly: false,
    sortOrder: 22,
  },
  {
    slug: "travel-and-places",
    name: "Travel and Places",
    groupKey: "lifestyle",
    groupLabel: "Lifestyle",
    description: "Road trips, local neighborhoods, transit diaries, and travelogues.",
    qualityProfileKey: "lifestyle",
    isStaffOnly: false,
    sortOrder: 23,
  },
  {
    slug: "sports-and-fitness",
    name: "Sports and Fitness",
    groupKey: "lifestyle",
    groupLabel: "Lifestyle",
    description: "Athletics, running logs, cycling, skateboarding, and team sports.",
    qualityProfileKey: "lifestyle",
    isStaffOnly: false,
    sortOrder: 24,
  },
  {
    slug: "automotive",
    name: "Automotive",
    groupKey: "lifestyle",
    groupLabel: "Lifestyle",
    description: "Classic cars, motorcycles, wrenching logs, and motorsport.",
    qualityProfileKey: "lifestyle",
    isStaffOnly: false,
    sortOrder: 25,
  },
  {
    slug: "pets-and-animals",
    name: "Pets and Animals",
    groupKey: "lifestyle",
    groupLabel: "Lifestyle",
    description: "Cats, dogs, companion animals, wildlife spotting, and pet care.",
    qualityProfileKey: "lifestyle",
    isStaffOnly: false,
    sortOrder: 26,
  },
  {
    slug: "nature-and-outdoors",
    name: "Nature and Outdoors",
    groupKey: "lifestyle",
    groupLabel: "Lifestyle",
    description: "Hiking, gardening, botany, stargazing, and conservation.",
    qualityProfileKey: "lifestyle",
    isStaffOnly: false,
    sortOrder: 27,
  },
  {
    slug: "parties-and-nightlife",
    name: "Parties and Nightlife",
    groupKey: "lifestyle",
    groupLabel: "Lifestyle",
    description: "Local gigs, concerts, arcade nights, and community gatherings.",
    qualityProfileKey: "lifestyle",
    isStaffOnly: false,
    sortOrder: 28,
  },

  // Group 5: Education & Discussion (29-35)
  {
    slug: "school-college-university",
    name: "School, College and University",
    groupKey: "education_discussion",
    groupLabel: "Education & Discussion",
    description: "Study notes, campus life, academic subjects, and learning journeys.",
    qualityProfileKey: "discussion",
    isStaffOnly: false,
    sortOrder: 29,
  },
  {
    slug: "jobs-work-careers",
    name: "Jobs, Work and Careers",
    groupKey: "education_discussion",
    groupLabel: "Education & Discussion",
    description: "Career reflections, trades, workplace lessons, and portfolio tips.",
    qualityProfileKey: "discussion",
    isStaffOnly: false,
    sortOrder: 30,
  },
  {
    slug: "business-and-entrepreneurship",
    name: "Business and Entrepreneurship",
    groupKey: "education_discussion",
    groupLabel: "Education & Discussion",
    description: "Small shops, indie studios, craft businesses, and bootstrapped ventures.",
    qualityProfileKey: "discussion",
    isStaffOnly: false,
    sortOrder: 31,
  },
  {
    slug: "science-and-education",
    name: "Science and Education",
    groupKey: "education_discussion",
    groupLabel: "Education & Discussion",
    description: "Astronomy, physics, biology, history, and accessible explainers.",
    qualityProfileKey: "technical_guide",
    isStaffOnly: false,
    sortOrder: 32,
  },
  {
    slug: "news-and-politics",
    name: "News and Politics",
    groupKey: "education_discussion",
    groupLabel: "Education & Discussion",
    description: "Civic commentary, local journalism, media literacy, and policy discussion.",
    qualityProfileKey: "discussion",
    isStaffOnly: false,
    sortOrder: 33,
  },
  {
    slug: "religion-and-philosophy",
    name: "Religion and Philosophy",
    groupKey: "education_discussion",
    groupLabel: "Education & Discussion",
    description: "Ethics, philosophical essays, traditions, and respectful dialogue.",
    qualityProfileKey: "discussion",
    isStaffOnly: false,
    sortOrder: 34,
  },
  {
    slug: "dreams-and-the-supernatural",
    name: "Dreams and the Supernatural",
    groupKey: "education_discussion",
    groupLabel: "Education & Discussion",
    description: "Dream journals, folklore, mysteries, and speculative storytelling.",
    qualityProfileKey: "creative_short_form",
    isStaffOnly: false,
    sortOrder: 35,
  },

  // Group 6: Platform & Community (36-41)
  {
    slug: "community-discussions",
    name: "Community Discussions",
    groupKey: "platform_community",
    groupLabel: "Platform & Community",
    description: "Open topics, community prompts, and member conversations.",
    qualityProfileKey: "discussion",
    isStaffOnly: false,
    sortOrder: 36,
  },
  {
    slug: "profile-customisation",
    name: "Profile Customisation",
    groupKey: "platform_community",
    groupLabel: "Platform & Community",
    description: "Profile Studio showcases, CSS tricks, palettes, and layout guides.",
    qualityProfileKey: "technical_guide",
    isStaffOnly: false,
    sortOrder: 37,
  },
  {
    slug: "creative-projects",
    name: "Creative Projects",
    groupKey: "platform_community",
    groupLabel: "Platform & Community",
    description: "Work-in-progress logs, zines, art trades, and collaborative builds.",
    qualityProfileKey: "creative_short_form",
    isStaffOnly: false,
    sortOrder: 38,
  },
  {
    slug: "community-events",
    name: "Community Events",
    groupKey: "platform_community",
    groupLabel: "Platform & Community",
    description: "Member-organized watch parties, creative jams, and seasonal themes.",
    qualityProfileKey: "discussion",
    isStaffOnly: false,
    sortOrder: 39,
  },
  {
    slug: "suggestions-and-feedback",
    name: "Suggestions and Feedback",
    groupKey: "platform_community",
    groupLabel: "Platform & Community",
    description: "Constructive feature ideas, usability feedback, and community proposals.",
    qualityProfileKey: "discussion",
    isStaffOnly: false,
    sortOrder: 40,
  },
  {
    slug: "official-announcements",
    name: "Official Announcements",
    groupKey: "platform_community",
    groupLabel: "Platform & Community",
    description: "Official platform releases, policy updates, and staff announcements.",
    qualityProfileKey: "announcement",
    isStaffOnly: true,
    sortOrder: 41,
  },
] as const;

/**
 * Idempotently seeds all 41 canonical Phase 6 Blog Categories plus default active
 * Version 1 Quality Engine Config (25/15/15/10/10/15/10) and Ranking Config (35/25/15/10/10/5).
 */
export async function seedPhase6Catalogue(
  poolOrClient: Pick<pg.Pool, "query"> | Pick<pg.PoolClient, "query">,
): Promise<{ categoriesSeeded: number }> {
  for (const cat of PHASE6_BLOG_CATEGORIES) {
    await poolOrClient.query(
      `INSERT INTO app.blog_categories
         (slug, name, group_key, group_label, description, quality_profile_key, is_staff_only, is_active, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, true, $8)
       ON CONFLICT (slug) DO UPDATE SET
         name = EXCLUDED.name,
         group_key = EXCLUDED.group_key,
         group_label = EXCLUDED.group_label,
         description = EXCLUDED.description,
         quality_profile_key = EXCLUDED.quality_profile_key,
         is_staff_only = EXCLUDED.is_staff_only,
         sort_order = EXCLUDED.sort_order`,
      [
        cat.slug,
        cat.name,
        cat.groupKey,
        cat.groupLabel,
        cat.description,
        cat.qualityProfileKey,
        cat.isStaffOnly,
        cat.sortOrder,
      ],
    );
  }

  // Seed default active Version 1 Quality Engine configuration (Decision Register BLOG-QUALITY-WEIGHTS Proposed)
  await poolOrClient.query(
    `INSERT INTO app.blog_quality_configs
       (version, is_active, weight_substance, weight_coherence, weight_originality,
        weight_category_relevance, weight_title_consistency, weight_reader_value, weight_spam_free,
        discoverable_min_score, limited_min_score, review_confidence_min, burst_limit_per_hour, notes, activated_at)
     VALUES (1, true, 25, 15, 15, 10, 10, 15, 10, 60, 35, 0.55, 8, 'Default Phase 6 proposed baseline (BLOG-QUALITY-WEIGHTS)', NOW())
     ON CONFLICT (version) DO NOTHING`,
  );

  // Seed default active Version 1 Ranking configuration (Decision Register BLOG-RANKING-WEIGHTS Proposed)
  await poolOrClient.query(
    `INSERT INTO app.blog_ranking_configs
       (version, is_active, weight_quality, weight_engagement, weight_reading,
        weight_recency, weight_author_reliability, weight_new_author_discovery, notes, activated_at)
     VALUES (1, true, 35, 25, 15, 10, 10, 5, 'Default Phase 6 proposed baseline (BLOG-RANKING-WEIGHTS)', NOW())
     ON CONFLICT (version) DO NOTHING`,
  );

  return { categoriesSeeded: PHASE6_BLOG_CATEGORIES.length };
}
