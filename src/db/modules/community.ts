import { sql } from "drizzle-orm";
import { check, index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

/**
 * Modular Phase 6 Community & Moderation table definitions aligned with the live
 * Supabase Auth UUID schema (`auth.users(id)`).
 *
 * Authoritative DDL, RLS policies, grants, and SECURITY DEFINER moderation RPCs
 * live in `docs/supabase-phase6-community.sql` (and Section 7 of `docs/supabase-rls-schema.sql`).
 * Note: Legacy Better Auth tables in `./auth.ts` use text IDs and are intentionally
 * kept separate without generating conflicting cross-type Drizzle FKs.
 */

export const communityPosts = pgTable(
  "community_posts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    authorId: uuid("author_id").notNull(),
    topic: text("topic").notNull(),
    postType: text("post_type").notNull(),
    content: text("content").notNull(),
    contentWarning: text("content_warning"),
    status: text("status").notNull().default("approved"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    index("community_posts_feed_idx").on(t.status, t.createdAt, t.id),
    index("community_posts_topic_idx").on(t.topic, t.createdAt, t.id),
    index("community_posts_author_idx").on(t.authorId, t.createdAt),
    check(
      "community_posts_type_check",
      sql`${t.postType} IN ('discussion', 'question', 'small-win', 'encouragement')`,
    ),
    check(
      "community_posts_status_check",
      sql`${t.status} IN ('approved', 'hidden', 'removed', 'deleted')`,
    ),
  ],
);

export const communityComments = pgTable(
  "community_comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    postId: uuid("post_id")
      .notNull()
      .references(() => communityPosts.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").notNull(),
    content: text("content").notNull(),
    status: text("status").notNull().default("approved"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    index("community_comments_post_created_idx").on(t.postId, t.createdAt, t.id),
    index("community_comments_author_idx").on(t.authorId, t.createdAt),
    check(
      "community_comments_status_check",
      sql`${t.status} IN ('approved', 'hidden', 'removed', 'deleted')`,
    ),
  ],
);

export const communityReactions = pgTable(
  "community_reactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    postId: uuid("post_id")
      .notNull()
      .references(() => communityPosts.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull(),
    reactionType: text("reaction_type").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("community_reactions_post_user_unique").on(t.postId, t.userId),
    index("community_reactions_post_idx").on(t.postId, t.reactionType),
    check(
      "community_reactions_type_check",
      sql`${t.reactionType} IN ('sending-support', 'i-understand', 'thank-you', 'celebrating-you')`,
    ),
  ],
);

export const userBlocks = pgTable(
  "user_blocks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    blockerId: uuid("blocker_id").notNull(),
    blockedId: uuid("blocked_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("user_blocks_pair_unique").on(t.blockerId, t.blockedId),
    index("user_blocks_blocker_idx").on(t.blockerId, t.createdAt),
    index("user_blocks_blocked_idx").on(t.blockedId),
    check("user_blocks_no_self", sql`${t.blockerId} <> ${t.blockedId}`),
  ],
);

export const communityReports = pgTable(
  "community_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reporterId: uuid("reporter_id").notNull(),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id").notNull(),
    reason: text("reason").notNull(),
    description: text("description"),
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewedBy: uuid("reviewed_by"),
  },
  (t) => [
    index("community_reports_status_created_idx").on(t.status, t.createdAt),
    index("community_reports_target_idx").on(t.targetType, t.targetId),
    check(
      "community_reports_target_type_check",
      sql`${t.targetType} IN ('post', 'comment', 'user')`,
    ),
    check(
      "community_reports_status_check",
      sql`${t.status} IN ('pending', 'under_review', 'actioned', 'dismissed')`,
    ),
  ],
);

export const moderationActions = pgTable(
  "moderation_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    moderatorId: uuid("moderator_id").notNull(),
    actionType: text("action_type").notNull(),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id").notNull(),
    reportId: uuid("report_id").references(() => communityReports.id, { onDelete: "set null" }),
    reason: text("reason").notNull(),
    internalNote: text("internal_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("moderation_actions_created_idx").on(t.createdAt),
    index("moderation_actions_target_idx").on(t.targetType, t.targetId),
    index("moderation_actions_report_idx").on(t.reportId),
  ],
);

export const accountWarnings = pgTable(
  "account_warnings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    issuedBy: uuid("issued_by").notNull(),
    moderationActionId: uuid("moderation_action_id").references(() => moderationActions.id, {
      onDelete: "set null",
    }),
    reportId: uuid("report_id").references(() => communityReports.id, { onDelete: "set null" }),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id"),
    policyReason: text("policy_reason").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
  },
  (t) => [
    index("account_warnings_user_created_idx").on(t.userId, t.createdAt),
    check(
      "account_warnings_target_type_check",
      sql`${t.targetType} IN ('post', 'comment', 'user', 'circle_post', 'circle_comment', 'circle_member')`,
    ),
  ],
);
