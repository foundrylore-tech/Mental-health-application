import { createHmac } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb, hasDatabaseConfig } from "@/db";
import { getRuntimeEnv } from "@/lib/runtime-env";

export type RateLimitStatus = "allowed" | "limited" | "unavailable";

export type RateLimitResult = {
  status: RateLimitStatus;
  allowed: boolean;
  limited: boolean;
  unavailable: boolean;
};

export const RATE_LIMIT_UNAVAILABLE_MESSAGE =
  "Service protection check is temporarily unavailable. Please try again shortly.";

const memoryWindows = new Map<string, { count: number; startedAt: number }>();
const MAX_MEMORY_KEYS = 5000;

function makeResult(status: RateLimitStatus): RateLimitResult {
  return {
    status,
    allowed: status === "allowed",
    limited: status === "limited",
    unavailable: status === "unavailable",
  };
}

export function isProductionRateLimitRuntime(): boolean {
  const env = getRuntimeEnv("NODE_ENV") ?? process.env.NODE_ENV;
  return env === "production";
}

function resolveRateLimitSecret(): string | null {
  const candidate =
    getRuntimeEnv("RATE_LIMIT_SECRET") ||
    getRuntimeEnv("JOURNAL_ENCRYPTION_KEY") ||
    getRuntimeEnv("BETTER_AUTH_SECRET") ||
    getRuntimeEnv("SUPABASE_SERVICE_ROLE_KEY");

  if (typeof candidate === "string" && candidate.trim().length > 0) {
    return candidate.trim();
  }

  return isProductionRateLimitRuntime() ? null : "kalma-nonprod-local-dev-rate-limit-key";
}

function checkMemoryRateLimit(digest: string, max: number, windowSeconds: number): RateLimitResult {
  const now = Date.now();
  const windowMs = windowSeconds * 1000;
  const existing = memoryWindows.get(digest);
  if (!existing || now - existing.startedAt >= windowMs) {
    if (memoryWindows.size >= MAX_MEMORY_KEYS) {
      memoryWindows.clear();
    }
    memoryWindows.set(digest, { count: 1, startedAt: now });
    return makeResult(1 <= max ? "allowed" : "limited");
  }
  existing.count += 1;
  return makeResult(existing.count <= max ? "allowed" : "limited");
}

export function clearNonProdRateLimitMemory() {
  memoryWindows.clear();
}

/**
 * Fixed-window rate limiter backed by Postgres (`public.api_rate_limits` via Hyperdrive / DATABASE_URL).
 * Fails closed (`status: "unavailable"`) in production whenever the durable backend or HMAC secret is missing/unavailable.
 * Bounded in-memory rate limiting is used ONLY outside production (`NODE_ENV !== "production"`).
 * Never stores raw IP addresses or logs secrets/identifiers.
 */
export async function checkRateLimit(key: string, max: number, windowSeconds: number): Promise<RateLimitResult> {
  const isProd = isProductionRateLimitRuntime();
  const secret = resolveRateLimitSecret();

  if (!secret) {
    console.warn("[rate-limit] HMAC secret missing in production; failing closed.");
    return makeResult("unavailable");
  }

  const digest = createHmac("sha256", secret).update(`kalma-rate-limit:v1:${key}`).digest("hex");

  let dbConfigured = false;
  try {
    dbConfigured = hasDatabaseConfig();
  } catch (error) {
    console.warn(
      "[rate-limit] durable config check failed:",
      error instanceof Error ? error.message : "config error",
    );
    return isProd ? makeResult("unavailable") : checkMemoryRateLimit(digest, max, windowSeconds);
  }

  if (!dbConfigured) {
    if (isProd) {
      console.warn("[rate-limit] durable Postgres store unconfigured in production; failing closed.");
      return makeResult("unavailable");
    }
    return checkMemoryRateLimit(digest, max, windowSeconds);
  }

  try {
    const db = getDb();
    const result = await db.execute(
      sql`INSERT INTO api_rate_limits (key, hit_count, window_started) VALUES (${digest}, 1, now()) ON CONFLICT (key) DO UPDATE SET hit_count = CASE WHEN api_rate_limits.window_started <= now() - (${windowSeconds} * interval '1 second') THEN 1 ELSE api_rate_limits.hit_count + 1 END, window_started = CASE WHEN api_rate_limits.window_started <= now() - (${windowSeconds} * interval '1 second') THEN now() ELSE api_rate_limits.window_started END RETURNING hit_count`,
    );
    if (Math.random() < 0.02) {
      void db.execute(sql`DELETE FROM api_rate_limits WHERE window_started <= now() - interval '24 hours'`).catch(() => {});
    }

    const rows = result as unknown as { rows?: Array<{ hit_count?: unknown }> };
    const rawCount = rows?.rows?.[0]?.hit_count;
    const parsedCount =
      typeof rawCount === "number"
        ? rawCount
        : typeof rawCount === "string" && rawCount.trim().length > 0
          ? Number(rawCount)
          : NaN;

    if (!Number.isFinite(parsedCount) || parsedCount < 1) {
      console.warn("[rate-limit] durable store returned invalid counter row.");
      return isProd ? makeResult("unavailable") : checkMemoryRateLimit(digest, max, windowSeconds);
    }

    return makeResult(parsedCount <= max ? "allowed" : "limited");
  } catch (error) {
    console.warn(
      "[rate-limit] durable query error:",
      error instanceof Error ? error.message : "db error",
    );
    if (isProd) {
      return makeResult("unavailable");
    }
    return checkMemoryRateLimit(digest, max, windowSeconds);
  }
}

export function requestAddress(request: Request): string {
  const candidate =
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0] ||
    "unknown";
  const cleaned = candidate.trim().slice(0, 64);
  return /^[a-zA-Z0-9.:-]+$/.test(cleaned) ? cleaned : "unknown";
}
