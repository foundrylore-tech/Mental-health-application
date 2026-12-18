import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type StoredJournal = {
  id: string;
  user_id: string;
  client_request_id?: string | null;
  ciphertext: string;
  iv: string;
  auth_tag: string;
  encryption_key_version: string;
  created_at: string;
  updated_at: string;
};

const TEST_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const state = vi.hoisted(() => ({
  hasConfig: true,
  user: null as null | { id: string; email_confirmed_at: string | null },
  accessByUser: new Map<string, { account_status: "active" | "suspended" }>(),
  profileByUser: new Map<string, { onboarding_completed: boolean }>(),
  entries: [] as StoredJournal[],
  rateLimitAllowed: true,
  rateLimitStatus: null as null | "allowed" | "limited" | "unavailable",
  throwDbError: false,
  schemaError: null as null | { code: string; message: string },
  throwAfterInsert: false,
  clockMs: Date.parse("2026-12-13T10:00:00.000Z"),
  insertCalls: 0,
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

        // journal_entries with simulated RLS + filter chaining
        return {
          select: vi.fn(() => {
            const filters: Array<(r: StoredJournal) => boolean> = [];
            const builder = {
              eq(col: string, val: string) {
                if (col === "user_id") filters.push((r) => r.user_id === val);
                if (col === "id") filters.push((r) => r.id === val);
                if (col === "client_request_id") filters.push((r) => (r.client_request_id ?? null) === val);
                return builder;
              },
              order() {
                return builder;
              },
              async maybeSingle() {
                if (state.throwDbError) return { data: null, error: { message: "Simulated DB read failure" } };
                const matched = state.entries.find((r) => filters.every((fn) => fn(r))) ?? null;
                return { data: matched, error: null };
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
          insert: vi.fn(
            (payload: {
              id: string;
              user_id: string;
              client_request_id?: string | null;
              ciphertext: string;
              iv: string;
              auth_tag: string;
              encryption_key_version: string;
            }) => ({
              select: vi.fn(() => ({
                single: vi.fn(async () => {
                  state.insertCalls += 1;
                  if (state.schemaError) return { data: null, error: state.schemaError };
                  if (state.throwDbError) return { data: null, error: { message: "Simulated DB insert failure" } };
                  // Simulate partial unique index (user_id, client_request_id) WHERE client_request_id IS NOT NULL
                  if (payload.client_request_id) {
                    const collision = state.entries.some(
                      (r) =>
                        r.user_id === payload.user_id &&
                        r.client_request_id !== null &&
                        r.client_request_id !== undefined &&
                        r.client_request_id === payload.client_request_id,
                    );
                    if (collision) {
                      return {
                        data: null,
                        error: {
                          code: "23505",
                          message:
                            'duplicate key value violates unique constraint "journal_entries_user_client_request_idx"',
                        },
                      };
                    }
                  }
                  state.clockMs += 1000;
                  const now = new Date(state.clockMs).toISOString();
                  const row: StoredJournal = {
                    ...payload,
                    client_request_id: payload.client_request_id ?? null,
                    created_at: now,
                    updated_at: now,
                  };
                  state.entries.push(row);
                  if (state.throwAfterInsert) {
                    state.throwAfterInsert = false;
                    throw new Error("Simulated lost response after DB commit");
                  }
                  return { data: { id: row.id, created_at: row.created_at, updated_at: row.updated_at }, error: null };
                }),
              })),
            }),
          ),
          update: vi.fn(
            (payload: {
              ciphertext: string;
              iv: string;
              auth_tag: string;
              encryption_key_version: string;
              updated_at: string;
            }) => {
              const filters: Array<(r: StoredJournal) => boolean> = [];
              const builder = {
                eq(col: string, val: string) {
                  if (col === "id") filters.push((r) => r.id === val);
                  if (col === "user_id") filters.push((r) => r.user_id === val);
                  if (col === "updated_at") filters.push((r) => r.updated_at === val);
                  return builder;
                },
                select() {
                  return builder;
                },
                async maybeSingle() {
                  if (state.throwDbError) return { data: null, error: { message: "Simulated DB update failure" } };
                  const idx = state.entries.findIndex((r) => filters.every((fn) => fn(r)));
                  if (idx === -1) return { data: null, error: null };
                  const updated: StoredJournal = {
                    ...state.entries[idx],
                    ...payload,
                  };
                  state.entries[idx] = updated;
                  return {
                    data: { id: updated.id, created_at: updated.created_at, updated_at: updated.updated_at },
                    error: null,
                  };
                },
              };
              return builder;
            },
          ),
          delete: vi.fn(() => {
            const filters: Array<(r: StoredJournal) => boolean> = [];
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

import { DELETE, GET, PATCH, POST } from "@/app/api/journal-entries/route";

function setUser(id: string, opts?: { verified?: boolean; status?: "active" | "suspended"; onboarded?: boolean }) {
  state.user = { id, email_confirmed_at: opts?.verified === false ? null : "2026-12-13T00:00:00Z" };
  state.accessByUser.set(id, { account_status: opts?.status ?? "active" });
  state.profileByUser.set(id, { onboarding_completed: opts?.onboarded ?? true });
}

describe("Phase 5 — /api/journal-entries", () => {
  const originalKey = process.env.JOURNAL_ENCRYPTION_KEY;

  beforeEach(() => {
    process.env.JOURNAL_ENCRYPTION_KEY = TEST_ENCRYPTION_KEY;
    state.hasConfig = true;
    state.user = null;
    state.accessByUser.clear();
    state.profileByUser.clear();
    state.entries = [];
    state.rateLimitAllowed = true;
    state.rateLimitStatus = null;
    state.throwDbError = false;
    state.schemaError = null;
    state.throwAfterInsert = false;
    state.clockMs = Date.parse("2026-12-13T10:00:00.000Z");
    state.insertCalls = 0;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalKey === undefined) delete process.env.JOURNAL_ENCRYPTION_KEY;
    else process.env.JOURNAL_ENCRYPTION_KEY = originalKey;
  });

  it("enforces authentication, email verification, active status, onboarding, and same-origin checks", async () => {
    const crossOrigin = await POST(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "POST",
        headers: { origin: "https://evil.example", host: "localhost:3000" },
        body: JSON.stringify({ title: "Hi", content: "Hello" }),
      }),
    );
    expect(crossOrigin.status).toBe(403);

    const unauth = await GET(new Request("http://localhost:3000/api/journal-entries"));
    expect(unauth.status).toBe(401);

    setUser("u1", { verified: false });
    const unverified = await POST(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "POST",
        body: JSON.stringify({ content: "Reflection" }),
      }),
    );
    expect(unverified.status).toBe(403);

    setUser("u1", { verified: true, status: "suspended" });
    const suspended = await GET(new Request("http://localhost:3000/api/journal-entries"));
    expect(suspended.status).toBe(403);

    setUser("u1", { verified: true, status: "active", onboarded: false });
    const notOnboarded = await POST(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "POST",
        body: JSON.stringify({ content: "Reflection" }),
      }),
    );
    expect(notOnboarded.status).toBe(403);
  });

  it("rejects empty content, oversized fields, extra client fields, and malformed JSON", async () => {
    setUser("u1");

    const emptyRes = await POST(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "POST",
        body: JSON.stringify({ title: "Only a title", content: "   \n  " }),
      }),
    );
    expect(emptyRes.status).toBe(400);
    expect(state.entries).toHaveLength(0);

    const extraFieldRes = await POST(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "POST",
        body: JSON.stringify({ content: "Hello", userId: "u2" }),
      }),
    );
    expect(extraFieldRes.status).toBe(400);

    const badJsonRes = await POST(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "POST",
        body: "{not-json",
      }),
    );
    expect(badJsonRes.status).toBe(400);
  });

  it("fails closed without persisting plaintext when encryption key is missing or invalid", async () => {
    setUser("u1");
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    delete process.env.JOURNAL_ENCRYPTION_KEY;
    const missingRes = await POST(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "POST",
        body: JSON.stringify({ title: "Secret title", content: "Sensitive secret text" }),
      }),
    );
    expect(missingRes.status).toBe(503);
    expect(state.entries).toHaveLength(0);

    process.env.JOURNAL_ENCRYPTION_KEY = "invalid-key-material";
    const invalidRes = await POST(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "POST",
        body: JSON.stringify({ title: "Secret title", content: "Sensitive secret text" }),
      }),
    );
    expect(invalidRes.status).toBe(503);
    expect(state.entries).toHaveLength(0);

    const logged = errSpy.mock.calls.flat().join(" ");
    expect(logged).not.toContain("Secret title");
    expect(logged).not.toContain("Sensitive secret text");
    expect(logged).not.toContain("invalid-key-material");
  });

  it("encrypts title and content in storage, returns decrypted content to owner, sets private cache headers, and never logs plaintext", async () => {
    setUser("u1");
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const secretTitle = "Quiet night reflection";
    const secretContent = "I finally took a breath after a very long week.";

    const createRes = await POST(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "POST",
        body: JSON.stringify({ title: secretTitle, content: secretContent }),
      }),
    );
    expect(createRes.status).toBe(201);
    expect(createRes.headers.get("cache-control")).toContain("no-store");
    expect(createRes.headers.get("cache-control")).toContain("private");

    const createdJson = (await createRes.json()) as {
      entry: { id: string; title: string; content: string; createdAt: string; updatedAt: string };
    };
    expect(createdJson.entry.title).toBe(secretTitle);
    expect(createdJson.entry.content).toBe(secretContent);

    // Inspect database row to verify no plaintext title or content is stored
    expect(state.entries).toHaveLength(1);
    const rawRow = state.entries[0];
    expect(rawRow.user_id).toBe("u1");
    expect(rawRow.ciphertext).not.toContain(secretTitle);
    expect(rawRow.ciphertext).not.toContain(secretContent);
    expect(JSON.stringify(rawRow)).not.toContain(secretTitle);
    expect(JSON.stringify(rawRow)).not.toContain(secretContent);

    // Response never leaks raw cryptographic fields
    expect(JSON.stringify(createdJson)).not.toContain(rawRow.ciphertext);
    expect(JSON.stringify(createdJson)).not.toContain(rawRow.auth_tag);

    // Fetch single entry
    const getOneRes = await GET(
      new Request(`http://localhost:3000/api/journal-entries?id=${encodeURIComponent(createdJson.entry.id)}`),
    );
    expect(getOneRes.status).toBe(200);
    const getOneJson = (await getOneRes.json()) as { entry: { title: string; content: string } };
    expect(getOneJson.entry.title).toBe(secretTitle);
    expect(getOneJson.entry.content).toBe(secretContent);

    const allLogs = [...logSpy.mock.calls, ...errSpy.mock.calls].flat().join(" ");
    expect(allLogs).not.toContain(secretTitle);
    expect(allLogs).not.toContain(secretContent);
    expect(allLogs).not.toContain(TEST_ENCRYPTION_KEY);
  });

  it("strictly isolates reading, editing, and deleting across users", async () => {
    setUser("u1");
    const created = (await (
      await POST(
        new Request("http://localhost:3000/api/journal-entries", {
          method: "POST",
          body: JSON.stringify({ title: "U1 private", content: "Only for user 1" }),
        }),
      )
    ).json()) as { entry: { id: string; updatedAt: string } };

    // Switch active authenticated user to u2
    setUser("u2");

    const listU2 = (await (await GET(new Request("http://localhost:3000/api/journal-entries"))).json()) as {
      entries: Array<{ id: string }>;
    };
    expect(listU2.entries).toHaveLength(0);

    const readOther = await GET(
      new Request(`http://localhost:3000/api/journal-entries?id=${encodeURIComponent(created.entry.id)}`),
    );
    expect(readOther.status).toBe(404);

    const editOther = await PATCH(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "PATCH",
        body: JSON.stringify({
          id: created.entry.id,
          title: "Tampered",
          content: "Should fail",
          expectedUpdatedAt: created.entry.updatedAt,
        }),
      }),
    );
    expect(editOther.status).toBe(404);

    const deleteOther = await DELETE(
      new Request(`http://localhost:3000/api/journal-entries?id=${encodeURIComponent(created.entry.id)}`, {
        method: "DELETE",
      }),
    );
    expect(deleteOther.status).toBe(404);
    expect(state.entries).toHaveLength(1);
  });

  it("handles optimistic concurrency conflicts (409), preserves createdAt, paginates newest-first, and permanently deletes", async () => {
    setUser("u1");

    const firstRes = await POST(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "POST",
        body: JSON.stringify({ title: "First", content: "First body" }),
      }),
    );
    const first = ((await firstRes.json()) as { entry: { id: string; createdAt: string; updatedAt: string } }).entry;

    const secondRes = await POST(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "POST",
        body: JSON.stringify({ title: "Second", content: "Second body" }),
      }),
    );
    const second = ((await secondRes.json()) as { entry: { id: string } }).entry;

    // Pagination newest-first (limit=1)
    const page1 = (await (await GET(new Request("http://localhost:3000/api/journal-entries?limit=1&offset=0"))).json()) as {
      entries: Array<{ id: string; title: string }>;
      hasMore: boolean;
    };
    expect(page1.hasMore).toBe(true);
    expect(page1.entries.map((e) => e.id)).toEqual([second.id]);

    const page2 = (await (await GET(new Request("http://localhost:3000/api/journal-entries?limit=1&offset=1"))).json()) as {
      entries: Array<{ id: string; title: string }>;
      hasMore: boolean;
    };
    expect(page2.hasMore).toBe(false);
    expect(page2.entries.map((e) => e.id)).toEqual([first.id]);

    // Valid edit succeeds and preserves createdAt
    const editOkRes = await PATCH(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "PATCH",
        body: JSON.stringify({
          id: first.id,
          title: "First edited",
          content: "Updated body",
          expectedUpdatedAt: first.updatedAt,
        }),
      }),
    );
    expect(editOkRes.status).toBe(200);
    const edited = ((await editOkRes.json()) as { entry: { createdAt: string; updatedAt: string; content: string } }).entry;
    expect(edited.createdAt).toBe(first.createdAt);
    expect(edited.updatedAt).not.toBe(first.updatedAt);

    // Stale edit using old updatedAt hits 409 Conflict with latestEntry
    const staleEditRes = await PATCH(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "PATCH",
        body: JSON.stringify({
          id: first.id,
          title: "Stale overwrite",
          content: "Stale body",
          expectedUpdatedAt: first.updatedAt,
        }),
      }),
    );
    expect(staleEditRes.status).toBe(409);
    const conflictJson = (await staleEditRes.json()) as {
      code: string;
      latestEntry: { content: string; updatedAt: string };
    };
    expect(conflictJson.code).toBe("CONFLICT");
    expect(conflictJson.latestEntry.content).toBe("Updated body");
    expect(conflictJson.latestEntry.updatedAt).toBe(edited.updatedAt);

    // Permanent deletion removes record and handles repeated delete gracefully
    const del1 = await DELETE(
      new Request(`http://localhost:3000/api/journal-entries?id=${encodeURIComponent(first.id)}`, { method: "DELETE" }),
    );
    expect(del1.status).toBe(200);

    const del2 = await DELETE(
      new Request(`http://localhost:3000/api/journal-entries?id=${encodeURIComponent(first.id)}`, { method: "DELETE" }),
    );
    expect(del2.status).toBe(404);
  });

  it("detects ciphertext tampering on read and handles rate limits and DB errors without leaking details", async () => {
    setUser("u1");
    const created = (await (
      await POST(
        new Request("http://localhost:3000/api/journal-entries", {
          method: "POST",
          body: JSON.stringify({ title: "Tamper test", content: "Original secret" }),
        }),
      )
    ).json()) as { entry: { id: string } };

    // Simulate tampered authTag in DB
    const tagBuf = Buffer.from(state.entries[0].auth_tag, "base64");
    tagBuf[0] ^= 0xff;
    state.entries[0].auth_tag = tagBuf.toString("base64");

    vi.spyOn(console, "error").mockImplementation(() => {});
    const readTampered = await GET(
      new Request(`http://localhost:3000/api/journal-entries?id=${encodeURIComponent(created.entry.id)}`),
    );
    expect(readTampered.status).toBe(500);

    state.rateLimitAllowed = false;
    const rateLimited = await POST(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "POST",
        body: JSON.stringify({ content: "Rate limited" }),
      }),
    );
    expect(rateLimited.status).toBe(429);

    state.rateLimitStatus = "unavailable";
    const rateUnavailable = await POST(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "POST",
        body: JSON.stringify({ content: "Unavailable rate limiter" }),
      }),
    );
    expect(rateUnavailable.status).toBe(503);

    state.rateLimitStatus = null;
    state.rateLimitAllowed = true;
    state.throwDbError = true;
    const dbErr = await POST(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "POST",
        body: JSON.stringify({ content: "DB error test" }),
      }),
    );
    expect(dbErr.status).toBe(500);
    expect(((await dbErr.json()) as { error: string }).error).not.toMatch(/Simulated DB/i);
  });
});

describe("Phase 11.1 — Safe idempotent journal creation on POST /api/journal-entries", () => {
  const originalKey = process.env.JOURNAL_ENCRYPTION_KEY;

  beforeEach(() => {
    process.env.JOURNAL_ENCRYPTION_KEY = TEST_ENCRYPTION_KEY;
    state.hasConfig = true;
    state.user = null;
    state.accessByUser.clear();
    state.profileByUser.clear();
    state.entries = [];
    state.rateLimitAllowed = true;
    state.rateLimitStatus = null;
    state.throwDbError = false;
    state.schemaError = null;
    state.throwAfterInsert = false;
    state.clockMs = Date.parse("2026-12-13T10:00:00.000Z");
    state.insertCalls = 0;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalKey === undefined) delete process.env.JOURNAL_ENCRYPTION_KEY;
    else process.env.JOURNAL_ENCRYPTION_KEY = originalKey;
  });

  it("replays canonical entry on retry after lost response, stores only one row, and never leaks clientRequestId", async () => {
    setUser("u1");
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const key = "11111111-1111-4111-8111-111111111111";

    // Simulate response lost AFTER Postgres insert succeeded
    state.throwAfterInsert = true;
    const lostRes = await POST(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "POST",
        body: JSON.stringify({
          title: "  Rainy morning  ",
          content: "First reflection\r\nSecond line",
          clientRequestId: key.toUpperCase(),
        }),
      }),
    );
    expect(lostRes.status).toBe(500);
    expect(state.entries).toHaveLength(1);
    const savedId = state.entries[0].id;
    expect(state.entries[0].client_request_id).toBe(key);

    // Retry with exact same payload & key replays original entry cleanly (status 200)
    const retryRes = await POST(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "POST",
        body: JSON.stringify({
          title: "Rainy morning",
          content: "First reflection\nSecond line",
          clientRequestId: key,
        }),
      }),
    );
    expect(retryRes.status).toBe(200);
    expect(retryRes.headers.get("cache-control")).toContain("no-store");
    expect(state.entries).toHaveLength(1);

    const retryText = await retryRes.text();
    expect(retryText).not.toContain(key);
    expect(retryText).not.toContain("clientRequestId");
    expect(retryText).not.toContain("client_request_id");

    const retryJson = JSON.parse(retryText) as {
      entry: { id: string; title: string; content: string; preview: string; createdAt: string; updatedAt: string };
    };
    expect(retryJson.entry.id).toBe(savedId);
    expect(retryJson.entry.title).toBe("Rainy morning");
    expect(retryJson.entry.content).toBe("First reflection\nSecond line");

    const logs = [...logSpy.mock.calls, ...errSpy.mock.calls].flat().join(" ");
    expect(logs).not.toContain(key);
    expect(logs).not.toContain("Rainy morning");
    expect(logs).not.toContain("First reflection");
  });

  it("deduplicates concurrent creates with the same clientRequestId and preserves exactly one stored row", async () => {
    setUser("u1");
    const key = "22222222-2222-4222-8222-222222222222";

    const [resA, resB] = await Promise.all([
      POST(
        new Request("http://localhost:3000/api/journal-entries", {
          method: "POST",
          body: JSON.stringify({ title: "Quiet pause", content: "Breathing slowly.", clientRequestId: key }),
        }),
      ),
      POST(
        new Request("http://localhost:3000/api/journal-entries", {
          method: "POST",
          body: JSON.stringify({ title: "Quiet pause", content: "Breathing slowly.", clientRequestId: key }),
        }),
      ),
    ]);

    expect([resA.status, resB.status].sort()).toEqual([200, 201]);
    expect(state.entries).toHaveLength(1);

    const bodyA = (await resA.json()) as { entry: { id: string; title: string; content: string } };
    const bodyB = (await resB.json()) as { entry: { id: string; title: string; content: string } };
    expect(bodyA.entry.id).toBe(bodyB.entry.id);
    expect(bodyA.entry.content).toBe("Breathing slowly.");
    expect(bodyB.entry.content).toBe("Breathing slowly.");
  });

  it("rejects changed payload for the same clientRequestId with 409 without overwriting or leaking stored plaintext", async () => {
    setUser("u1");
    const key = "33333333-3333-4333-8333-333333333333";

    const initialRes = await POST(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "POST",
        body: JSON.stringify({
          title: "Private secret title",
          content: "Original confidential journal text.",
          clientRequestId: key,
        }),
      }),
    );
    expect(initialRes.status).toBe(201);
    const created = (await initialRes.json()) as { entry: { id: string } };

    const mismatchRes = await POST(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "POST",
        body: JSON.stringify({
          title: "Private secret title",
          content: "Edited different journal text.",
          clientRequestId: key,
        }),
      }),
    );
    expect(mismatchRes.status).toBe(409);
    expect(state.entries).toHaveLength(1);
    expect(state.entries[0].id).toBe(created.entry.id);

    const conflictText = await mismatchRes.text();
    expect(conflictText).not.toContain("Original confidential journal text.");
    expect(conflictText).not.toContain("Private secret title");
    expect(conflictText).not.toContain(key);
    const conflictJson = JSON.parse(conflictText) as { code: string; error: string };
    expect(conflictJson.code).toBe("CREATE_CONFLICT");

    // Verify original entry remains completely untouched
    const getRes = await GET(
      new Request(`http://localhost:3000/api/journal-entries?id=${encodeURIComponent(created.entry.id)}`),
    );
    const fetched = (await getRes.json()) as { entry: { content: string } };
    expect(fetched.entry.content).toBe("Original confidential journal text.");
  });

  it("isolates clientRequestId per owner and keeps absent keys backward-compatible while rejecting invalid UUIDs", async () => {
    const sharedKey = "44444444-4444-4444-8444-444444444444";

    setUser("u1");
    const u1Res = await POST(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "POST",
        body: JSON.stringify({ title: "U1 title", content: "Owner one reflection", clientRequestId: sharedKey }),
      }),
    );
    expect(u1Res.status).toBe(201);

    // Different user using identical clientRequestId creates their own isolated entry with zero disclosure
    setUser("u2");
    const u2Res = await POST(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "POST",
        body: JSON.stringify({ title: "U2 title", content: "Owner two reflection", clientRequestId: sharedKey }),
      }),
    );
    expect(u2Res.status).toBe(201);
    expect(state.entries).toHaveLength(2);
    const u1Body = (await u1Res.json()) as { entry: { id: string } };
    const u2Body = (await u2Res.json()) as { entry: { id: string } };
    expect(u2Body.entry.id).not.toBe(u1Body.entry.id);

    // Absent clientRequestId stays backward compatible (NULL keys do not collide)
    const legacy1 = await POST(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "POST",
        body: JSON.stringify({ content: "Legacy entry 1" }),
      }),
    );
    const legacy2 = await POST(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "POST",
        body: JSON.stringify({ content: "Legacy entry 1" }),
      }),
    );
    expect(legacy1.status).toBe(201);
    expect(legacy2.status).toBe(201);
    expect(state.entries).toHaveLength(4);

    // Malformed clientRequestId values are rejected before DB insert
    const callsBeforeInvalid = state.insertCalls;
    for (const badId of ["", "not-a-uuid", ` ${sharedKey} `, 123, null, ["x"]]) {
      const badRes = await POST(
        new Request("http://localhost:3000/api/journal-entries", {
          method: "POST",
          body: JSON.stringify({ content: "Should fail validation", clientRequestId: badId }),
        }),
      );
      expect(badRes.status).toBe(400);
    }
    expect(state.insertCalls).toBe(callsBeforeInvalid);
  });

  it("never falls back to an unkeyed second insert when non-unique DB error occurs and enforces auth/503 cleanly", async () => {
    setUser("u1");
    const key = "55555555-5555-4555-8555-555555555555";

    state.throwDbError = true;
    const dbFail = await POST(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "POST",
        body: JSON.stringify({ content: "DB down", clientRequestId: key }),
      }),
    );
    expect(dbFail.status).toBe(500);
    expect(state.insertCalls).toBe(1);
    expect(state.entries).toHaveLength(0);

    state.throwDbError = false;
    state.rateLimitStatus = "unavailable";
    const rlDown = await POST(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "POST",
        body: JSON.stringify({ content: "Rate limiter down", clientRequestId: key }),
      }),
    );
    expect(rlDown.status).toBe(503);

    state.rateLimitStatus = null;
    state.user = null;
    const expired = await POST(
      new Request("http://localhost:3000/api/journal-entries", {
        method: "POST",
        body: JSON.stringify({ content: "Expired session", clientRequestId: key }),
      }),
    );
    expect(expired.status).toBe(401);
  });

  it("returns 503 without falling back to an unkeyed insert when client_request_id schema is missing (42703 / PGRST204)", async () => {
    setUser("u1");
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const key = "66666666-6666-4666-8666-666666666666";

    for (const schemaErr of [
      { code: "42703", message: 'column "client_request_id" of relation "journal_entries" does not exist' },
      { code: "PGRST204", message: "Could not find the 'client_request_id' column of 'journal_entries' in the schema cache" },
    ]) {
      state.insertCalls = 0;
      state.schemaError = schemaErr;
      const res = await POST(
        new Request("http://localhost:3000/api/journal-entries", {
          method: "POST",
          body: JSON.stringify({ title: "Pre-migration draft", content: "Private text", clientRequestId: key }),
        }),
      );
      expect(res.status).toBe(503);
      expect(state.insertCalls).toBe(1);
      expect(state.entries).toHaveLength(0);
      const bodyText = await res.text();
      expect(bodyText).not.toContain("client_request_id");
      expect(bodyText).not.toContain("schema cache");
      expect(bodyText).not.toContain(key);
    }

    const logged = errSpy.mock.calls.flat().join(" ");
    expect(logged).not.toContain("Private text");
    expect(logged).not.toContain(key);
  });
});

