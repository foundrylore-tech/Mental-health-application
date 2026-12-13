import { sql } from "drizzle-orm";
import { check, index, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth";
export const moodValues = ["really-hard", "low", "okay", "good", "great"] as const;
export type MoodValue = (typeof moodValues)[number];
export const moodEntries = pgTable("mood_entries", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  mood: text("mood").$type<MoodValue>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("mood_entries_user_created_idx").on(t.userId, t.createdAt), check("mood_entries_mood_check", sql`${t.mood} IN ('really-hard', 'low', 'okay', 'good', 'great')`)]);
