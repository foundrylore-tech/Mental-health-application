import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb, hasDatabaseConfig } from "@/db";
import { getRuntimeEnv } from "@/lib/runtime-env";

const memoryWindows = new Map<string, { count: number; startedAt: number }>();
const MAX_MEMORY_KEYS = 5000;

function allowMemoryRateLimit(digest: string, max: number, windowSeconds: number): boolean {
  const now = Date.now();
  const windowMs = windowSeconds * 1000;
  const existing = memoryWindows.get(digest);
  if (!existing || now - existing.startedAt >= windowMs) {
    if (memoryWindows.size >= MAX_MEMORY_KEYS) {
      memoryWindows.clear();
    }
    memoryWindows.set(digest, { count: 1, startedAt: now });
    return true;
  }
  existing.count += 1;
  return existing.count <= max;
}

/** Fixed-window rate limiter; uses Postgres when DATABASE_URL/Hyperdrive is bound, or bounded memory store otherwise. Never stores raw IPs. */
export async function allowRateLimit(key: string, max: number, windowSeconds: number): Promise<boolean> {
  const salt = getRuntimeEnv("BETTER_AUTH_SECRET") || getRuntimeEnv("SUPABASE_ANON_KEY") || "kalma-rate-limit";
  const digest = createHash("sha256").update(`${salt}:${key}`).digest("hex");

  if (!hasDatabaseConfig()) {
    return allowMemoryRateLimit(digest, max, windowSeconds);
  }

  try {
    const result = await getDb().execute(
      sql`INSERT INTO api_rate_limits (key, hit_count, window_started) VALUES (${digest}, 1, now()) ON CONFLICT (key) DO UPDATE SET hit_count = CASE WHEN api_rate_limits.window_started <= now() - (${windowSeconds} * interval '1 second') THEN 1 ELSE api_rate_limits.hit_count + 1 END, window_started = CASE WHEN api_rate_limits.window_started <= now() - (${windowSeconds} * interval '1 second') THEN now() ELSE api_rate_limits.window_started END RETURNING hit_count`,
    );
    const rows = result as unknown as { rows?: Array<{ hit_count: number }> };
    const count = rows.rows?.[0]?.hit_count;
    return typeof count === "number" && count <= max;
  } catch (error) {
    console.warn("[rate-limit] falling back to memory store:", error instanceof Error ? error.message : "db error");
    return allowMemoryRateLimit(digest, max, windowSeconds);
  }
}

export function requestAddress(request: Request) {
  return request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}
