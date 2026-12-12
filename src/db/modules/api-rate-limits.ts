import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
export const apiRateLimits = pgTable("api_rate_limits", { key: text("key").primaryKey(), hitCount: integer("hit_count").notNull(), windowStarted: timestamp("window_started", { withTimezone: true }).notNull() });
