import { pgTable, text, timestamp, index } from "drizzle-orm/pg-core";
import { user } from "./auth";
export const userConsents = pgTable("user_consents", { id: text("id").primaryKey(), userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }), policyType: text("policy_type", { enum: ["terms", "privacy", "community_guidelines", "age_18_plus", "disclaimer"] }).notNull(), policyVersion: text("policy_version").notNull(), acceptedAt: timestamp("accepted_at").notNull().defaultNow() }, t => [index("user_consents_user_id_idx").on(t.userId)]);
