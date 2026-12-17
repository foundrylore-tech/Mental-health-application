import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  env: new Map<string, string | undefined>(),
  hasDbConfig: true,
  hasDbConfigThrows: false,
  dbThrows: false,
  dbHitCount: 1 as unknown,
  dbMissingRows: false,
  capturedDigests: [] as string[],
  signInCalls: 0,
}));

vi.mock("@/lib/runtime-env", () => ({
  getRuntimeEnv: vi.fn((key: string) => state.env.get(key)),
}));

vi.mock("@/db", () => ({
  hasDatabaseConfig: vi.fn(() => {
    if (state.hasDbConfigThrows) {
      throw new Error("Hyperdrive binding unavailable");
    }
    return state.hasDbConfig;
  }),
  getDb: vi.fn(() => ({
    execute: vi.fn(async (queryObj: { queryChunks?: unknown[] }) => {
      const serialized = JSON.stringify(queryObj ?? {});
      const digestMatch = serialized.match(/[0-9a-f]{64}/);
      if (digestMatch) {
        state.capturedDigests.push(digestMatch[0]);
      }
      if (serialized.includes("DELETE FROM api_rate_limits")) {
        return { rows: [] };
      }
      if (state.dbThrows) {
        throw new Error("connection refused to pg-internal.secret.local");
      }
      if (state.dbMissingRows) {
        return { rows: [] };
      }
      return { rows: [{ hit_count: state.dbHitCount }] };
    }),
  })),
}));

vi.mock("@/lib/supabase/server", () => ({
  hasSupabaseConfig: vi.fn(() => true),
  createSupabaseRouteClient: vi.fn(async () => ({
    supabase: {
      auth: {
        signInWithPassword: vi.fn(async () => {
          state.signInCalls += 1;
          return { data: { user: null }, error: { message: "Invalid" } };
        }),
      },
    },
    applyCookies: <T>(res: T) => res,
    origin: "http://localhost:3000",
  })),
}));

import { POST as signInPost } from "@/app/api/auth/sign-in/route";
import { checkRateLimit, clearNonProdRateLimitMemory } from "@/lib/rate-limit";

describe("Phase 9.2 — Fail-closed durable rate limiter", () => {
  beforeEach(() => {
    state.env.clear();
    state.env.set("NODE_ENV", "production");
    state.env.set("RATE_LIMIT_SECRET", "super-secret-rate-limit-hmac-key");
    state.hasDbConfig = true;
    state.hasDbConfigThrows = false;
    state.dbThrows = false;
    state.dbHitCount = 1;
    state.dbMissingRows = false;
    state.capturedDigests = [];
    state.signInCalls = 0;
    clearNonProdRateLimitMemory();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearNonProdRateLimitMemory();
  });

  it("allows requests below/at the limit and blocks requests above the limit when durable Postgres succeeds", async () => {
    state.dbHitCount = 1;
    const first = await checkRateLimit("auth-signin:203.0.113.10", 5, 300);
    expect(first).toEqual({
      status: "allowed",
      allowed: true,
      limited: false,
      unavailable: false,
    });

    state.dbHitCount = "5";
    const atLimit = await checkRateLimit("auth-signin:203.0.113.10", 5, 300);
    expect(atLimit.status).toBe("allowed");

    state.dbHitCount = 6;
    const overLimit = await checkRateLimit("auth-signin:203.0.113.10", 5, 300);
    expect(overLimit).toEqual({
      status: "limited",
      allowed: false,
      limited: true,
      unavailable: false,
    });
  });

  it("fails closed (`unavailable`) in production when DB config is missing, Hyperdrive throws, secret is missing, or DB errors", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    // 1. Missing DB config in production -> unavailable (never in-memory fallback)
    state.hasDbConfig = false;
    const noDb = await checkRateLimit("auth-signin:203.0.113.10", 5, 300);
    expect(noDb).toEqual({ status: "unavailable", allowed: false, limited: false, unavailable: true });

    // 2. hasDatabaseConfig throws -> unavailable
    state.hasDbConfigThrows = true;
    const cfgThrow = await checkRateLimit("auth-signin:203.0.113.10", 5, 300);
    expect(cfgThrow.unavailable).toBe(true);
    state.hasDbConfigThrows = false;
    state.hasDbConfig = true;

    // 3. Missing HMAC secret in production even when public SUPABASE_ANON_KEY is set -> unavailable
    state.env.delete("RATE_LIMIT_SECRET");
    state.env.set("SUPABASE_ANON_KEY", "public-anon-key-must-not-be-used");
    const noSecret = await checkRateLimit("auth-signin:203.0.113.10", 5, 300);
    expect(noSecret.unavailable).toBe(true);
    state.env.set("RATE_LIMIT_SECRET", "super-secret-rate-limit-hmac-key");

    // 4. DB exception in production -> never becomes allowed
    state.dbThrows = true;
    const dbErr = await checkRateLimit("auth-signin:203.0.113.10", 5, 300);
    expect(dbErr).toEqual({ status: "unavailable", allowed: false, limited: false, unavailable: true });

    // 5. Invalid/empty Postgres return row -> unavailable
    state.dbThrows = false;
    state.dbMissingRows = true;
    const badRow = await checkRateLimit("auth-signin:203.0.113.10", 5, 300);
    expect(badRow.unavailable).toBe(true);

    // Logs must never expose raw IP addresses, secrets, or internal DB exception messages/canaries
    const logged = warnSpy.mock.calls.flat().join(" ");
    expect(logged).not.toContain("203.0.113.10");
    expect(logged).not.toContain("super-secret-rate-limit-hmac-key");
    expect(logged).not.toContain("public-anon-key-must-not-be-used");
    expect(logged).not.toContain("pg-internal.secret.local");
    expect(logged).not.toContain("Hyperdrive binding unavailable");
  });

  it("hashes identifiers with HMAC-SHA256 without storing raw IPs or secrets, and fails closed in /api/auth/sign-in with 503", async () => {
    const rawIp = "198.51.100.77";
    const secret = "super-secret-rate-limit-hmac-key";
    state.env.set("RATE_LIMIT_SECRET", secret);

    await checkRateLimit(`auth-signin:${rawIp}`, 5, 300);
    expect(state.capturedDigests).toHaveLength(1);
    expect(state.capturedDigests[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(state.capturedDigests[0]).not.toContain(rawIp);
    expect(state.capturedDigests[0]).not.toContain(secret);

    // Route integration: missing durable backend in production -> 503, signInWithPassword never called
    state.dbThrows = true;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await signInPost(
      new Request("http://localhost:3000/api/auth/sign-in", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "cf-connecting-ip": rawIp,
          origin: "http://localhost:3000",
          host: "localhost:3000",
        },
        body: JSON.stringify({ email: "member@example.com", password: "password12345" }),
      }),
    );
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(state.signInCalls).toBe(0);
  });

  it("allows bounded in-memory fallback strictly outside production for local development and tests", async () => {
    state.env.set("NODE_ENV", "development");
    state.env.delete("RATE_LIMIT_SECRET");
    state.hasDbConfig = false;

    const r1 = await checkRateLimit("dev-key:127.0.0.1", 2, 60);
    const r2 = await checkRateLimit("dev-key:127.0.0.1", 2, 60);
    const r3 = await checkRateLimit("dev-key:127.0.0.1", 2, 60);

    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.limited).toBe(true);
    expect(r3.unavailable).toBe(false);
  });
});
