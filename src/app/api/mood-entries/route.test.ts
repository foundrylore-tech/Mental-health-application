import { beforeEach, describe, expect, it, vi } from "vitest";

type StoredMood = {
  id: string;
  user_id: string;
  mood: "really-hard" | "low" | "okay" | "good" | "great";
  created_at: string;
  updated_at: string;
};

const state = vi.hoisted(() => ({
  hasConfig: true,
  user: null as null | { id: string; email_confirmed_at: string | null },
  accessByUser: new Map<string, { account_status: "active" | "suspended" }>(),
  profileByUser: new Map<string, { onboarding_completed: boolean }>(),
  entries: [] as StoredMood[],
  rateLimitAllowed: true,
  rateLimitStatus: null as null | "allowed" | "limited" | "unavailable",
  throwDbError: false,
  idSeq: 1,
}));

vi.mock("@/lib/rate-limit", () => ({
  RATE_LIMIT_UNAVAILABLE_MESSAGE: "Service protection check is temporarily unavailable. Please try again shortly.",
  checkRateLimit: vi.fn(async () => {
    const status = state.rateLimitStatus ?? (state.rateLimitAllowed ? "allowed" : "limited");
    return {
      status,
      allowed: status === "allowed",
      limited: status === "limited",
      unavailable: status === "unavailable",
    };
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  hasSupabaseConfig: vi.fn(() => state.hasConfig),
  createSupabaseRouteClient: vi.fn(async () => {
    const supabase = {
      auth: {
        getUser: vi.fn(async () => ({
          data: { user: state.user },
          error: state.user ? null : { message: "Not authenticated" },
        })),
      },
      from: vi.fn((table: string) => {
        if (table === "user_access") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn((_col: string, val: string) => ({
                maybeSingle: vi.fn(async () => ({ data: state.accessByUser.get(val) ?? null, error: null })),
              })),
            })),
          };
        }
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn((_col: string, val: string) => ({
                maybeSingle: vi.fn(async () => ({ data: state.profileByUser.get(val) ?? null, error: null })),
              })),
            })),
          };
        }

        // mood_entries with simulated RLS + filter chaining
        return {
          select: vi.fn(() => {
            const filters: Array<(r: StoredMood) => boolean> = [];
            const builder = {
              eq(col: string, val: string) {
                if (col === "user_id") filters.push((r) => r.user_id === val);
                if (col === "id") filters.push((r) => r.id === val);
                return builder;
              },
              gte(col: string, val: string) {
                if (col === "created_at") {
                  const sinceMs = new Date(val).getTime();
                  filters.push((r) => new Date(r.created_at).getTime() >= sinceMs);
                }
                return builder;
              },
              order() {
                return builder;
              },
              async range(fromIdx: number, toIdx: number) {
                if (state.throwDbError) return { data: null, error: { message: "Simulated DB read failure" } };
                const matched = state.entries
                  .filter((r) => filters.every((fn) => fn(r)))
                  .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
                  .slice(fromIdx, toIdx + 1);
                return { data: matched, error: null };
              },
            };
            return builder;
          }),
          insert: vi.fn((payload: { user_id: string; mood: StoredMood["mood"] }) => ({
            select: vi.fn(() => ({
              single: vi.fn(async () => {
                if (state.throwDbError) return { data: null, error: { message: "Simulated DB insert failure" } };
                const now = new Date().toISOString();
                const row: StoredMood = {
                  id: `mood-${state.idSeq++}`,
                  user_id: payload.user_id,
                  mood: payload.mood,
                  created_at: now,
                  updated_at: now,
                };
                state.entries.push(row);
                return { data: row, error: null };
              }),
            })),
          })),
          update: vi.fn((payload: { mood: StoredMood["mood"]; updated_at: string }) => {
            const filters: Array<(r: StoredMood) => boolean> = [];
            const builder = {
              eq(col: string, val: string) {
                if (col === "id") filters.push((r) => r.id === val);
                if (col === "user_id") filters.push((r) => r.user_id === val);
                return builder;
              },
              select() {
                return builder;
              },
              async maybeSingle() {
                if (state.throwDbError) return { data: null, error: { message: "Simulated DB update failure" } };
                const idx = state.entries.findIndex((r) => filters.every((fn) => fn(r)));
                if (idx === -1) return { data: null, error: null };
                const updated = { ...state.entries[idx], mood: payload.mood, updated_at: payload.updated_at };
                state.entries[idx] = updated;
                return { data: updated, error: null };
              },
            };
            return builder;
          }),
          delete: vi.fn(() => {
            const filters: Array<(r: StoredMood) => boolean> = [];
            const builder = {
              eq(col: string, val: string) {
                if (col === "id") filters.push((r) => r.id === val);
                if (col === "user_id") filters.push((r) => r.user_id === val);
                return builder;
              },
              async select() {
                if (state.throwDbError) return { data: null, error: { message: "Simulated DB delete failure" } };
                const idx = state.entries.findIndex((r) => filters.every((fn) => fn(r)));
                if (idx === -1) return { data: [], error: null };
                const [removed] = state.entries.splice(idx, 1);
                return { data: [{ id: removed.id }], error: null };
              },
            };
            return builder;
          }),
        };
      }),
    };
    return { supabase, applyCookies: <T>(r: T) => r, origin: "http://localhost:3000" };
  }),
}));

import { DELETE, GET, PATCH, POST } from "@/app/api/mood-entries/route";

function setUser(id: string, opts?: { verified?: boolean; status?: "active" | "suspended"; onboarded?: boolean }) {
  state.user = { id, email_confirmed_at: opts?.verified === false ? null : "2026-12-13T00:00:00Z" };
  state.accessByUser.set(id, { account_status: opts?.status ?? "active" });
  state.profileByUser.set(id, { onboarding_completed: opts?.onboarded ?? true });
}

type ClientMood = { id: string; userId: string; mood: string; createdAt: string; updatedAt: string };

describe("Phase 4 (Supabase RLS) — /api/mood-entries", () => {
  beforeEach(() => {
    state.hasConfig = true;
    state.user = null;
    state.accessByUser.clear();
    state.profileByUser.clear();
    state.entries = [];
    state.rateLimitAllowed = true;
    state.rateLimitStatus = null;
    state.throwDbError = false;
    state.idSeq = 1;
  });

  it("rejects unauthenticated, unverified, suspended, non-onboarded, and cross-origin requests", async () => {
    const crossOrigin = await POST(
      new Request("http://localhost:3000/api/mood-entries", {
        method: "POST",
        headers: { origin: "https://evil.example", host: "localhost:3000" },
        body: JSON.stringify({ mood: "good" }),
      }),
    );
    expect(crossOrigin.status).toBe(403);

    const unauth = await POST(new Request("http://localhost:3000/api/mood-entries", { method: "POST", body: JSON.stringify({ mood: "good" }) }));
    expect(unauth.status).toBe(401);

    setUser("u1", { verified: false });
    const unverified = await POST(new Request("http://localhost:3000/api/mood-entries", { method: "POST", body: JSON.stringify({ mood: "good" }) }));
    expect(unverified.status).toBe(403);

    setUser("u1", { verified: true, status: "suspended" });
    const suspended = await GET(new Request("http://localhost:3000/api/mood-entries?days=7"));
    expect(suspended.status).toBe(403);

    setUser("u1", { verified: true, status: "active", onboarded: false });
    const notOnboarded = await POST(new Request("http://localhost:3000/api/mood-entries", { method: "POST", body: JSON.stringify({ mood: "good" }) }));
    expect(notOnboarded.status).toBe(403);
  });

  it("creates mood entries and allows multiple same-day check-ins", async () => {
    setUser("u1");
    const r1 = await POST(new Request("http://localhost:3000/api/mood-entries", { method: "POST", body: JSON.stringify({ mood: "low" }) }));
    const r2 = await POST(new Request("http://localhost:3000/api/mood-entries", { method: "POST", body: JSON.stringify({ mood: "okay" }) }));
    expect(r1.status).toBe(201);
    expect(r2.status).toBe(201);
    const d1 = (await r1.json()) as { entry: ClientMood };
    const d2 = (await r2.json()) as { entry: ClientMood };
    expect(d1.entry.id).not.toBe(d2.entry.id);
    expect(d1.entry.userId).toBe("u1");
  });

  it("rejects invalid mood values, extra fields, and malformed JSON", async () => {
    setUser("u1");
    expect((await POST(new Request("http://localhost:3000/api/mood-entries", { method: "POST", body: JSON.stringify({ mood: "anxious" }) }))).status).toBe(400);
    expect((await POST(new Request("http://localhost:3000/api/mood-entries", { method: "POST", body: JSON.stringify({ mood: "good", userId: "u2" }) }))).status).toBe(400);
    expect((await POST(new Request("http://localhost:3000/api/mood-entries", { method: "POST", body: "{bad" }))).status).toBe(400);
  });

  it("isolates mood history, updates, and deletions strictly to owning user and preserves createdAt", async () => {
    const oldTime = new Date(Date.now() - 2 * 86400000).toISOString();
    const u1EntryId = "11111111-1111-4111-8111-111111111111";
    const u2EntryId = "22222222-2222-4222-8222-222222222222";
    state.entries.push(
      { id: u1EntryId, user_id: "u1", mood: "low", created_at: oldTime, updated_at: oldTime },
      { id: u2EntryId, user_id: "u2", mood: "great", created_at: oldTime, updated_at: oldTime },
    );

    setUser("u1");
    const listRes = await GET(new Request("http://localhost:3000/api/mood-entries?days=7"));
    expect(listRes.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    const listData = (await listRes.json()) as { entries: ClientMood[] };
    expect(listData.entries.map((e) => e.id)).toEqual([u1EntryId]);

    expect((await PATCH(new Request("http://localhost:3000/api/mood-entries", { method: "PATCH", body: JSON.stringify({ id: "bad-id", mood: "okay" }) }))).status).toBe(400);
    expect((await PATCH(new Request("http://localhost:3000/api/mood-entries", { method: "PATCH", body: JSON.stringify({ id: u2EntryId, mood: "okay" }) }))).status).toBe(404);

    const patchOwn = await PATCH(new Request("http://localhost:3000/api/mood-entries", { method: "PATCH", body: JSON.stringify({ id: u1EntryId, mood: "good" }) }));
    expect(patchOwn.status).toBe(200);
    const patched = (await patchOwn.json()) as { entry: ClientMood };
    expect(patched.entry.mood).toBe("good");
    expect(patched.entry.createdAt).toBe(oldTime);

    expect((await DELETE(new Request("http://localhost:3000/api/mood-entries?id=not-uuid", { method: "DELETE" }))).status).toBe(400);
    expect((await DELETE(new Request(`http://localhost:3000/api/mood-entries?id=${u2EntryId}`, { method: "DELETE" }))).status).toBe(404);
    expect((await DELETE(new Request(`http://localhost:3000/api/mood-entries?id=${u1EntryId}`, { method: "DELETE" }))).status).toBe(200);
    expect((await DELETE(new Request(`http://localhost:3000/api/mood-entries?id=${u1EntryId}`, { method: "DELETE" }))).status).toBe(404);
  });

  it("validates days filter, pagination, rate limits, and DB errors safely", async () => {
    setUser("u1");
    const now = Date.now();
    state.entries.push(
      { id: "recent", user_id: "u1", mood: "good", created_at: new Date(now - 1000).toISOString(), updated_at: new Date(now - 1000).toISOString() },
      { id: "older", user_id: "u1", mood: "okay", created_at: new Date(now - 20 * 86400000).toISOString(), updated_at: new Date(now - 20 * 86400000).toISOString() },
      { id: "oldest", user_id: "u1", mood: "low", created_at: new Date(now - 60 * 86400000).toISOString(), updated_at: new Date(now - 60 * 86400000).toISOString() },
    );

    expect((await GET(new Request("http://localhost:3000/api/mood-entries?days=14"))).status).toBe(400);
    const seven = (await (await GET(new Request("http://localhost:3000/api/mood-entries?days=7"))).json()) as { entries: ClientMood[] };
    expect(seven.entries.map((e) => e.id)).toEqual(["recent"]);
    const paged = (await (await GET(new Request("http://localhost:3000/api/mood-entries?days=90&limit=1&offset=1"))).json()) as { entries: ClientMood[] };
    expect(paged.entries.map((e) => e.id)).toEqual(["older"]);

    state.rateLimitAllowed = false;
    expect((await POST(new Request("http://localhost:3000/api/mood-entries", { method: "POST", body: JSON.stringify({ mood: "good" }) }))).status).toBe(429);

    state.rateLimitStatus = "unavailable";
    expect((await POST(new Request("http://localhost:3000/api/mood-entries", { method: "POST", body: JSON.stringify({ mood: "good" }) }))).status).toBe(503);

    state.rateLimitStatus = null;
    state.rateLimitAllowed = true;
    state.throwDbError = true;
    const dbErr = await POST(new Request("http://localhost:3000/api/mood-entries", { method: "POST", body: JSON.stringify({ mood: "good" }) }));
    expect(dbErr.status).toBe(500);
    expect(((await dbErr.json()) as { error: string }).error).not.toMatch(/Simulated DB/i);
  });
});
