import { pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth";
export const userAccess = pgTable("user_access", { id: text("id").primaryKey(), userId: text("user_id").notNull().unique().references(() => user.id, { onDelete: "cascade" }), role: text("role", { enum: ["member", "moderator", "admin"] }).notNull().default("member"), accountStatus: text("account_status", { enum: ["active", "suspended"] }).notNull().default("active"), createdAt: timestamp("created_at").notNull().defaultNow(), updatedAt: timestamp("updated_at").notNull().defaultNow() });
