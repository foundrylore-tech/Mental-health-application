import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";

/** Atomic Postgres-backed fixed-window counter; shared across app instances. Never persist raw IP addresses. */
export async function allowRateLimit(key: string, max: number, windowSeconds: number): Promise<boolean> {
 const salt = process.env.BETTER_AUTH_SECRET || "local-rate-limit";
 const digest = createHash("sha256").update(`${salt}:${key}`).digest("hex");
 const result = await getDb().execute(sql`INSERT INTO api_rate_limits (key, hit_count, window_started) VALUES (${digest}, 1, now()) ON CONFLICT (key) DO UPDATE SET hit_count = CASE WHEN api_rate_limits.window_started <= now() - (${windowSeconds} * interval '1 second') THEN 1 ELSE api_rate_limits.hit_count + 1 END, window_started = CASE WHEN api_rate_limits.window_started <= now() - (${windowSeconds} * interval '1 second') THEN now() ELSE api_rate_limits.window_started END RETURNING hit_count`);
 const rows = result as unknown as { rows?: Array<{ hit_count: number }> };
 const count = rows.rows?.[0]?.hit_count;
 return typeof count === "number" && count <= max;
}
export function requestAddress(request: Request) { return request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"; }
