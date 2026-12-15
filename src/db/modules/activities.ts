import { sql } from "drizzle-orm";
import { check, date, index, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { user } from "./auth";

export const userActivityFavorites = pgTable(
  "user_activity_favorites",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    activityId: text("activity_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("user_activity_favorites_user_activity_unique").on(t.userId, t.activityId),
    index("user_activity_favorites_user_created_idx").on(t.userId, t.createdAt),
    check("user_activity_favorites_activity_id_nonempty", sql`length(trim(${t.activityId})) > 0`),
  ],
);

export const dailyChallengeCompletions = pgTable(
  "daily_challenge_completions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    challengeId: text("challenge_id").notNull(),
    challengeDate: date("challenge_date", { mode: "string" }).notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("daily_challenge_completions_user_date_unique").on(t.userId, t.challengeDate),
    index("daily_challenge_completions_user_date_idx").on(t.userId, t.challengeDate),
    check("daily_challenge_completions_id_nonempty", sql`length(trim(${t.challengeId})) > 0`),
  ],
);
