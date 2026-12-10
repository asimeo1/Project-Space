import { sql } from "drizzle-orm";
import type { Database, Tx } from "./client.js";
import { communityCategories, communityConfig } from "./schema/communities.js";
import { messagingConfig } from "./schema/messaging.js";

export interface CommunityCategorySeed {
  slug: string;
  name: string;
  description: string;
  sortOrder: number;
}

/**
 * Proposed classic community categories (admin-configurable via `/admin/communities`).
 * Strictly zero external competitor brand references.
 */
export const PHASE8_COMMUNITY_CATEGORY_SEEDS: readonly CommunityCategorySeed[] = [
  {
    slug: "retro-web-and-nostalgia",
    name: "Retro Web & Nostalgia",
    description: "Classic internet culture, HTML tables, pixel art, and early-2000s web nostalgia.",
    sortOrder: 10,
  },
  {
    slug: "music-and-bands",
    name: "Music & Bands",
    description: "Fan clubs, indie scenes, playlists, albums, and concert discussions.",
    sortOrder: 20,
  },
  {
    slug: "art-writing-and-zines",
    name: "Art, Writing & Zines",
    description: "Original illustration, poetry circles, photography, and independent zines.",
    sortOrder: 30,
  },
  {
    slug: "gaming-and-arcades",
    name: "Gaming & Arcades",
    description: "Retro consoles, PC classics, tabletop groups, and indie games.",
    sortOrder: 40,
  },
  {
    slug: "tech-and-coding",
    name: "Tech & Coding",
    description: "Programming clubs, CSS tinkering, hardware hobbies, and open-source projects.",
    sortOrder: 50,
  },
  {
    slug: "film-tv-and-books",
    name: "Film, TV & Books",
    description: "Book clubs, cinema enthusiasts, animation, and classic television.",
    sortOrder: 60,
  },
  {
    slug: "hobbies-and-crafts",
    name: "Hobbies & Crafts",
    description: "Cooking, DIY crafts, collections, fashion, and everyday creative hobbies.",
    sortOrder: 70,
  },
  {
    slug: "study-and-careers",
    name: "Study & Careers",
    description: "Campus clubs, study groups, portfolio feedback, and career support.",
    sortOrder: 80,
  },
  {
    slug: "local-and-social-clubs",
    name: "Social & Interest Clubs",
    description: "General hangout circles, pen-pal clubs, and shared-interest communities.",
    sortOrder: 90,
  },
  {
    slug: "official-platform-clubs",
    name: "Official Platform Clubs",
    description: "Official community spaces curated by platform staff.",
    sortOrder: 100,
  },
] as const;

/**
 * Idempotently seeds Phase 8 community categories and initial active messaging/community config rows.
 */
export async function seedPhase8CommunitiesAndMessaging(
  db: Database | Tx,
  options?: { localEligibilityMode?: boolean },
): Promise<void> {
  for (const cat of PHASE8_COMMUNITY_CATEGORY_SEEDS) {
    await db
      .insert(communityCategories)
      .values({
        slug: cat.slug,
        name: cat.name,
        description: cat.description,
        sortOrder: cat.sortOrder,
        isActive: true,
      })
      .onConflictDoUpdate({
        target: communityCategories.slug,
        set: {
          name: cat.name,
          description: cat.description,
          sortOrder: cat.sortOrder,
          updatedAt: sql`now()`,
        },
      });
  }

  await db
    .insert(messagingConfig)
    .values({
      version: 1,
      isActive: true,
      maxGroupParticipants: 25,
      maxGroupInvitesPerDay: 20,
      maxWsConnectionsPerUser: 5,
      maxImBodyChars: 4000,
      maxMailBodyChars: 16000,
      maxAttachmentsPerMessage: 4,
      defaultRetentionDays: null,
      messageBodyPurgeEnabled: false,
      changeReason: "phase8_provisional_default",
    })
    .onConflictDoNothing();

  await db
    .insert(communityConfig)
    .values({
      version: 1,
      isActive: true,
      eligibilityMode: options?.localEligibilityMode
        ? "local_trust_only"
        : "phase9_progression_required",
      minAccountAgeDays: options?.localEligibilityMode ? 0 : 7,
      maxOwnedCommunitiesPerUser: 3,
      maxCommunityInvitesPerDay: 20,
      requireHumanApprovalForPublic: false,
      changeReason: "phase8_provisional_default",
    })
    .onConflictDoNothing();
}
