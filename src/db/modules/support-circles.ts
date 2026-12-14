import { boolean, check, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const supportCircles = pgTable(
  "support_circles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull(),
    guidelines: text("guidelines").notNull(),
    guidelinesVersion: integer("guidelines_version").default(1).notNull(),
    topic: text("topic").notNull(),
    visibility: text("visibility").default("listed").notNull(),
    joinPolicy: text("join_policy").default("open").notNull(),
    themeTone: text("theme_tone").default("lavender").notNull(),
    memberLimit: integer("member_limit").default(12).notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("support_circles_directory_idx").on(table.visibility, table.topic, table.createdAt),
    index("support_circles_owner_idx").on(table.ownerId),
    check("support_circles_limit_check", sql`${table.memberLimit} >= 3 AND ${table.memberLimit} <= 12`),
  ],
);

export const supportCircleMemberships = pgTable(
  "support_circle_memberships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    circleId: uuid("circle_id")
      .notNull()
      .references(() => supportCircles.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull(),
    role: text("role").default("member").notNull(),
    status: text("status").default("active").notNull(),
    guidelinesAcceptedAt: timestamp("guidelines_accepted_at", { withTimezone: true }),
    guidelinesAcceptedVersion: integer("guidelines_accepted_version"),
    joinedAt: timestamp("joined_at", { withTimezone: true }),
    leftAt: timestamp("left_at", { withTimezone: true }),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    bannedAt: timestamp("banned_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("support_circle_memberships_circle_user_uidx").on(table.circleId, table.userId),
    index("support_circle_memberships_user_status_idx").on(table.userId, table.status),
  ],
);

export const supportCircleInvitations = pgTable(
  "support_circle_invitations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    circleId: uuid("circle_id")
      .notNull()
      .references(() => supportCircles.id, { onDelete: "cascade" }),
    inviterId: uuid("inviter_id").notNull(),
    inviteeId: uuid("invitee_id").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    status: text("status").default("pending").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("support_circle_invitations_invitee_idx").on(table.inviteeId, table.status, table.expiresAt),
  ],
);

export const supportCirclePosts = pgTable(
  "support_circle_posts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    circleId: uuid("circle_id")
      .notNull()
      .references(() => supportCircles.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").notNull(),
    postType: text("post_type").default("discussion").notNull(),
    content: text("content").notNull(),
    contentWarning: text("content_warning"),
    status: text("status").default("approved").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [index("support_circle_posts_circle_created_idx").on(table.circleId, table.createdAt)],
);

export const supportCircleComments = pgTable(
  "support_circle_comments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    circleId: uuid("circle_id")
      .notNull()
      .references(() => supportCircles.id, { onDelete: "cascade" }),
    postId: uuid("post_id")
      .notNull()
      .references(() => supportCirclePosts.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").notNull(),
    content: text("content").notNull(),
    status: text("status").default("approved").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [index("support_circle_comments_post_created_idx").on(table.postId, table.createdAt)],
);

export const supportCircleReports = pgTable(
  "support_circle_reports",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    circleId: uuid("circle_id")
      .notNull()
      .references(() => supportCircles.id, { onDelete: "cascade" }),
    reporterId: uuid("reporter_id").notNull(),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id").notNull(),
    reason: text("reason").notNull(),
    description: text("description"),
    status: text("status").default("pending").notNull(),
    escalatedToGlobal: boolean("escalated_to_global").default(false).notNull(),
    reviewedBy: uuid("reviewed_by"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("support_circle_reports_circle_status_idx").on(table.circleId, table.status)],
);

export const supportCircleActions = pgTable(
  "support_circle_actions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    circleId: uuid("circle_id")
      .notNull()
      .references(() => supportCircles.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id").notNull(),
    actionType: text("action_type").notNull(),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id").notNull(),
    reportId: uuid("report_id").references(() => supportCircleReports.id, { onDelete: "set null" }),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("support_circle_actions_circle_created_idx").on(table.circleId, table.createdAt)],
);

export const supportCircleNotifications = pgTable(
  "support_circle_notifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").notNull(),
    circleId: uuid("circle_id").references(() => supportCircles.id, { onDelete: "cascade" }),
    eventType: text("event_type").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("support_circle_notifications_user_created_idx").on(table.userId, table.createdAt)],
);
