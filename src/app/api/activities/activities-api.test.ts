import { beforeEach, describe, expect, it, vi } from "vitest";

type Role = "member" | "moderator" | "admin";
type AccountStatus = "active" | "suspended";

type StoredFavorite = {
  id: string;
  user_id: string;
  activity_id: string;
  created_at: string;
};

type StoredCompletion = {
  id: string;
  user_id: string;
  challenge_id: string;
  challenge_date: string;
  completed_at: string;
};

const USER_ALICE = "11111111-1111-4111-8111-111111111111";
const USER_BOB = "22222222-2222-4222-8222-222222222222";

let seq = 1;
function nextUuid() {
  const hex = (seq++).toString(16).padStart(12, "0");
  return `aaaaaaaa-aaaa-4aaa-8aaa-${hex}`;
}

const state = vi.hoisted(() => ({
  hasConfig: true,
  currentUser: null as null | { id: string; email: string; email_confirmed_at: string | null },
  accessByUser: new Map<string, { role: Role; account_status: AccountStatus }>(),
  profileByUser: new Map<string, { handle: string; onboarding_completed: boolean }>(),
  favorites: [] as StoredFavorite[],
  completions: [] as StoredCompletion[],
  rateLimitAllowed: true,
  rateLimitStatus: null as null | "allowed" | "limited" | "unavailable",
  throwDbError: false,
  clockMs: Date.parse("2026-12-14T10:00:00.000Z"),
}));

function nowIso() {
  state.clockMs += 1000;
  return new Date(state.clockMs).toISOString();
}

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
    const uid = state.currentUser?.id ?? "";

    const makeBuilder = (table: string) => {
      const filters: Array<(r: Record<string, unknown>) => boolean> = [];
      let mode: "select" | "insert" | "delete" = "select";
      let insertPayload: Record<string, unknown> | null = null;
      let orderCol: string | null = null;
      let orderAsc = true;
      let maxRows = 100;

      const exec = () => {
        if (state.throwDbError) {
          return { data: null, error: { message: "Sensitive internal SQL error" } };
        }

        if (table === "user_access") {
          const rows = Array.from(state.accessByUser.entries())
            .map(([id, a]) => ({ user_id: id, role: a.role, account_status: a.account_status }))
            .filter((r) => filters.every((f) => f(r as unknown as Record<string, unknown>)));
          return { data: rows, error: null };
        }

        if (table === "profiles") {
          const rows = Array.from(state.profileByUser.entries())
            .map(([id, p]) => ({ user_id: id, handle: p.handle, onboarding_completed: p.onboarding_completed }))
            .filter((r) => filters.every((f) => f(r as unknown as Record<string, unknown>)));
          return { data: rows, error: null };
        }

        if (table === "user_activity_favorites") {
          if (mode === "insert" && insertPayload) {
            const targetUid = String(insertPayload.user_id);
            const activityId = String(insertPayload.activity_id);
            if (targetUid !== uid) {
              return { data: null, error: { code: "42501", message: "RLS denied" } };
            }
            if (state.favorites.some((f) => f.user_id === uid && f.activity_id === activityId)) {
              return { data: null, error: { code: "23505", message: "duplicate key" } };
            }
            const row: StoredFavorite = {
              id: nextUuid(),
              user_id: uid,
              activity_id: activityId,
              created_at: nowIso(),
            };
            state.favorites.push(row);
            return { data: [row], error: null };
          }
          if (mode === "delete") {
            const toDelete = state.favorites.filter(
              (f) => f.user_id === uid && filters.every((fn) => fn(f as unknown as Record<string, unknown>)),
            );
            const deleteIds = new Set(toDelete.map((d) => d.id));
            state.favorites = state.favorites.filter((f) => !deleteIds.has(f.id));
            return { data: toDelete.map((d) => ({ id: d.id })), error: null };
          }

          let rows = state.favorites.filter(
            (f) => f.user_id === uid && filters.every((fn) => fn(f as unknown as Record<string, unknown>)),
          );
          if (orderCol) {
            rows = [...rows].sort((a, b) =>
              orderAsc
                ? String((a as Record<string, unknown>)[orderCol!]).localeCompare(String((b as Record<string, unknown>)[orderCol!]))
                : String((b as Record<string, unknown>)[orderCol!]).localeCompare(String((a as Record<string, unknown>)[orderCol!])),
            );
          }
          return { data: rows.slice(0, maxRows), error: null };
        }

        if (table === "daily_challenge_completions") {
          if (mode === "insert" && insertPayload) {
            const targetUid = String(insertPayload.user_id);
            const challengeId = String(insertPayload.challenge_id);
            const challengeDate = String(insertPayload.challenge_date);
            if (targetUid !== uid) {
              return { data: null, error: { code: "42501", message: "RLS denied" } };
            }
            if (state.completions.some((c) => c.user_id === uid && c.challenge_date === challengeDate)) {
              return { data: null, error: { code: "23505", message: "duplicate key" } };
            }
            const row: StoredCompletion = {
              id: nextUuid(),
              user_id: uid,
              challenge_id: challengeId,
              challenge_date: challengeDate,
              completed_at: nowIso(),
            };
            state.completions.push(row);
            return { data: [row], error: null };
          }

          let rows = state.completions.filter(
            (c) => c.user_id === uid && filters.every((fn) => fn(c as unknown as Record<string, unknown>)),
          );
          if (orderCol) {
            rows = [...rows].sort((a, b) =>
              orderAsc
                ? String((a as Record<string, unknown>)[orderCol!]).localeCompare(String((b as Record<string, unknown>)[orderCol!]))
                : String((b as Record<string, unknown>)[orderCol!]).localeCompare(String((a as Record<string, unknown>)[orderCol!])),
            );
          }
          return { data: rows.slice(0, maxRows), error: null };
        }

        return { data: [], error: null };
      };

      const builder = {
        select() {
          return builder;
        },
        insert(payload: Record<string, unknown>) {
          mode = "insert";
          insertPayload = payload;
          return builder;
        },
        delete() {
          mode = "delete";
          return builder;
        },
        eq(col: string, val: unknown) {
          filters.push((r) => r[col] === val);
          return builder;
        },
        order(col: string, opts?: { ascending?: boolean }) {
          orderCol = col;
          orderAsc = opts?.ascending !== false;
          return builder;
        },
        limit(n: number) {
          maxRows = n;
          return builder;
        },
        async maybeSingle() {
          const res = exec();
          if (res.error) return res;
          return { data: (res.data as unknown[])?.[0] ?? null, error: null };
        },
        async single() {
          const res = exec();
          if (res.error) return res;
          const row = (res.data as unknown[])?.[0];
          return row ? { data: row, error: null } : { data: null, error: { message: "No row" } };
        },
        then<T>(cb?: (v: { data: unknown; error: unknown }) => T | PromiseLike<T>) {
          return Promise.resolve(exec()).then(cb);
        },
      };

      return builder;
    };

    const supabase = {
      auth: {
        getUser: vi.fn(async () => ({
          data: { user: state.currentUser },
          error: state.currentUser ? null : { message: "Not signed in" },
        })),
      },
      from: vi.fn((table: string) => makeBuilder(table)),
    };

    return {
      supabase,
      applyCookies: <T,>(res: T) => res,
    };
  }),
}));

import * as favoritesRoute from "./favorites/route";
import * as challengesRoute from "../challenges/route";

function setActor(userId: string | null, opts?: { verified?: boolean }) {
  if (!userId) {
    state.currentUser = null;
    return;
  }
  state.currentUser = {
    id: userId,
    email: `${userId.slice(0, 6)}@example.com`,
    email_confirmed_at: opts?.verified === false ? null : "2026-12-01T00:00:00.000Z",
  };
}

function makeReq(url: string, method = "GET", body?: unknown, headers?: Record<string, string>) {
  return new Request(url, {
    method,
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
  });
}

function seedUsers() {
  state.accessByUser.set(USER_ALICE, { role: "member", account_status: "active" });
  state.accessByUser.set(USER_BOB, { role: "member", account_status: "active" });
  state.profileByUser.set(USER_ALICE, { handle: "alice_calm", onboarding_completed: true });
  state.profileByUser.set(USER_BOB, { handle: "bob_steady", onboarding_completed: true });
}

beforeEach(() => {
  seq = 1;
  state.hasConfig = true;
  state.currentUser = null;
  state.accessByUser.clear();
  state.profileByUser.clear();
  state.favorites = [];
  state.completions = [];
  state.rateLimitAllowed = true;
  state.rateLimitStatus = null;
  state.throwDbError = false;
  seedUsers();
});

type JsonBody = Record<string, any>;

async function readJson<T = JsonBody>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

describe("Phase 8 Favorites & Daily Challenges API Security & Behavior Suite", () => {
  it("enforces authentication, email verification, active status, onboarding, CSRF origin, and key allowlists", async () => {
    setActor(null);
    expect((await favoritesRoute.GET(makeReq("http://localhost:3000/api/activities/favorites"))).status).toBe(401);
    expect((await challengesRoute.GET(makeReq("http://localhost:3000/api/challenges"))).status).toBe(401);

    setActor(USER_ALICE, { verified: false });
    expect((await favoritesRoute.GET(makeReq("http://localhost:3000/api/activities/favorites"))).status).toBe(403);

    setActor(USER_ALICE);
    state.accessByUser.set(USER_ALICE, { role: "member", account_status: "suspended" });
    expect((await challengesRoute.GET(makeReq("http://localhost:3000/api/challenges"))).status).toBe(403);

    state.accessByUser.set(USER_ALICE, { role: "member", account_status: "active" });
    state.profileByUser.set(USER_ALICE, { handle: "alice_calm", onboarding_completed: false });
    expect((await favoritesRoute.GET(makeReq("http://localhost:3000/api/activities/favorites"))).status).toBe(403);

    seedUsers();
    const csrfFav = await favoritesRoute.POST(
      makeReq(
        "http://localhost:3000/api/activities/favorites",
        "POST",
        { activityId: "breathing-gentle-4-6" },
        { origin: "https://evil.example" },
      ),
    );
    expect(csrfFav.status).toBe(403);

    const spoofFav = await favoritesRoute.POST(
      makeReq("http://localhost:3000/api/activities/favorites", "POST", {
        activityId: "breathing-gentle-4-6",
        userId: USER_BOB,
      }),
    );
    expect(spoofFav.status).toBe(400);

    const spoofChallenge = await challengesRoute.POST(
      makeReq("http://localhost:3000/api/challenges", "POST", {
        challengeId: "challenge-slow-sip",
        timeZone: "UTC",
        userId: USER_BOB,
      }),
    );
    expect(spoofChallenge.status).toBe(400);
  });

  it("saves, lists, deduplicates, removes favorites and isolates favorites per user with private cache headers", async () => {
    setActor(USER_ALICE);
    const addRes = await favoritesRoute.POST(
      makeReq("http://localhost:3000/api/activities/favorites", "POST", {
        activityId: "breathing-gentle-4-6",
      }),
    );
    expect(addRes.status).toBe(201);
    expect(addRes.headers.get("cache-control")).toBe("private, no-store, max-age=0");

    // Duplicate favorite add is idempotent without error
    const dupRes = await favoritesRoute.POST(
      makeReq("http://localhost:3000/api/activities/favorites", "POST", {
        activityId: "breathing-gentle-4-6",
      }),
    );
    expect(dupRes.status).toBe(200);
    expect((await readJson(dupRes)).alreadySaved).toBe(true);

    // Invalid activity id rejected
    const badAct = await favoritesRoute.POST(
      makeReq("http://localhost:3000/api/activities/favorites", "POST", {
        activityId: "fake-activity",
      }),
    );
    expect(badAct.status).toBe(400);

    // Bob cannot see Alice's favorites
    setActor(USER_BOB);
    const bobList = await readJson(await favoritesRoute.GET(makeReq("http://localhost:3000/api/activities/favorites")));
    expect(bobList.favorites).toHaveLength(0);

    // Bob cannot delete Alice's favorite
    const bobDelete = await favoritesRoute.DELETE(
      makeReq("http://localhost:3000/api/activities/favorites?activityId=breathing-gentle-4-6", "DELETE"),
    );
    expect(bobDelete.status).toBe(404);

    // Alice reads & deletes her favorite
    setActor(USER_ALICE);
    const aliceList = await readJson(await favoritesRoute.GET(makeReq("http://localhost:3000/api/activities/favorites")));
    expect(aliceList.favoriteIds).toEqual(["breathing-gentle-4-6"]);

    const delOk = await favoritesRoute.DELETE(
      makeReq("http://localhost:3000/api/activities/favorites?activityId=breathing-gentle-4-6", "DELETE"),
    );
    expect(delOk.status).toBe(200);
  });

  it("loads featured challenge, validates timezones, prevents duplicate same-day completions, allows gentle swap, and masks DB errors", async () => {
    setActor(USER_ALICE);
    const badTz = await challengesRoute.GET(
      makeReq("http://localhost:3000/api/challenges?tz=Mars/Olympus"),
    );
    expect(badTz.status).toBe(400);

    const getOk = await challengesRoute.GET(
      makeReq("http://localhost:3000/api/challenges?tz=Asia/Manila"),
    );
    expect(getOk.status).toBe(200);
    const getData = await readJson(getOk);
    expect(getData.todayCompletion).toBeNull();
    expect(getData.alternatives.length).toBeGreaterThanOrEqual(5);

    // Complete an alternative gentle challenge instead of featured
    const chosen = getData.alternatives[0].id as string;
    const postOk = await challengesRoute.POST(
      makeReq("http://localhost:3000/api/challenges", "POST", {
        challengeId: chosen,
        timeZone: "Asia/Manila",
      }),
    );
    expect(postOk.status).toBe(201);

    // Second completion on same local calendar day blocked cleanly
    const dupDay = await challengesRoute.POST(
      makeReq("http://localhost:3000/api/challenges", "POST", {
        challengeId: getData.featuredChallenge.id,
        timeZone: "Asia/Manila",
      }),
    );
    expect(dupDay.status).toBe(409);

    // Bob's challenge history remains completely isolated
    setActor(USER_BOB);
    const bobChallenges = await readJson(
      await challengesRoute.GET(makeReq("http://localhost:3000/api/challenges?tz=Asia/Manila")),
    );
    expect(bobChallenges.history).toHaveLength(0);
    expect(bobChallenges.todayCompletion).toBeNull();

    // Rate limit and error masking
    state.rateLimitAllowed = false;
    const rlRes = await challengesRoute.GET(makeReq("http://localhost:3000/api/challenges?tz=UTC"));
    expect(rlRes.status).toBe(429);

    state.rateLimitStatus = "unavailable";
    const rlUnavailableRes = await favoritesRoute.POST(
      makeReq("http://localhost:3000/api/activities/favorites", "POST", { activityId: "breathing-gentle-4-6" }),
    );
    expect(rlUnavailableRes.status).toBe(503);

    state.rateLimitStatus = null;
    state.rateLimitAllowed = true;
    state.throwDbError = true;
    const errRes = await favoritesRoute.GET(makeReq("http://localhost:3000/api/activities/favorites"));
    expect(errRes.status).toBe(500);
    expect(await errRes.text()).not.toContain("Sensitive internal SQL error");
  });
});
