import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encryptJournalEntryPayload } from "@/lib/crypto/journal-encryption";

const TEST_KEY_HEX = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

type AnyRow = Record<string, unknown>;

const state = vi.hoisted(() => ({
  hasConfig: true,
  hasServiceRole: true,
  user: null as null | { id: string; email?: string; email_confirmed_at: string | null },
  rateLimitStatus: "allowed" as "allowed" | "limited" | "unavailable",
  passwordMatches: true,
  passwordCheckThrows: false,
  deleteAdminError: null as null | { message: string },
  deletedUserIds: [] as string[],
  signedOutCount: 0,
  accessByUser: new Map<string, { role: string; account_status: string }>(),
  failingTable: null as string | null,
  tables: {
    profiles: [] as AnyRow[],
    user_consents: [] as AnyRow[],
    mood_entries: [] as AnyRow[],
    journal_entries: [] as AnyRow[],
    user_activity_favorites: [] as AnyRow[],
    daily_challenge_completions: [] as AnyRow[],
    community_posts: [] as AnyRow[],
    community_comments: [] as AnyRow[],
    community_reactions: [] as AnyRow[],
    user_blocks: [] as AnyRow[],
    community_reports: [] as AnyRow[],
    account_warnings: [] as AnyRow[],
    support_circles: [] as AnyRow[],
    support_circle_memberships: [] as AnyRow[],
    support_circle_invitations: [] as AnyRow[],
    support_circle_notifications: [] as AnyRow[],
    support_circle_posts: [] as AnyRow[],
    support_circle_comments: [] as AnyRow[],
    support_circle_reports: [] as AnyRow[],
  },
}));

vi.mock("@/lib/rate-limit", () => ({
  RATE_LIMIT_UNAVAILABLE_MESSAGE: "Service protection check is temporarily unavailable. Please try again shortly.",
  checkRateLimit: vi.fn(async () => ({
    status: state.rateLimitStatus,
    allowed: state.rateLimitStatus === "allowed",
    limited: state.rateLimitStatus === "limited",
    unavailable: state.rateLimitStatus === "unavailable",
  })),
}));

function makeTableQuery(tableName: string, isAdminLookup = false) {
  const filters: Array<(row: AnyRow) => boolean> = [];
  const orders: Array<{ col: string; ascending: boolean }> = [];
  let rangeVal: [number, number] | null = null;
  let limitVal: number | null = null;

  const exec = () => {
    const failureKey = isAdminLookup ? `${tableName}_lookup` : tableName;
    if (state.failingTable === failureKey || state.failingTable === tableName) {
      return { data: null, error: { message: `Simulated ${tableName} DB error` } };
    }

    const source = (state.tables[tableName as keyof typeof state.tables] ?? []) as AnyRow[];
    let rows = source.filter((r) => filters.every((fn) => fn(r)));

    if (orders.length > 0) {
      rows = [...rows].sort((a, b) => {
        for (const o of orders) {
          const va = String(a[o.col] ?? "");
          const vb = String(b[o.col] ?? "");
          if (va !== vb) return o.ascending ? va.localeCompare(vb) : vb.localeCompare(va);
        }
        return 0;
      });
    }

    if (rangeVal) {
      rows = rows.slice(rangeVal[0], rangeVal[1] + 1);
    } else if (limitVal !== null) {
      rows = rows.slice(0, limitVal);
    }

    return { data: rows, error: null };
  };

  const builder = {
    select() {
      return builder;
    },
    eq(col: string, val: unknown) {
      filters.push((r) => r[col] === val);
      return builder;
    },
    in(col: string, vals: unknown[]) {
      filters.push((r) => vals.includes(r[col]));
      return builder;
    },
    order(col: string, opts?: { ascending?: boolean }) {
      orders.push({ col, ascending: opts?.ascending !== false });
      return builder;
    },
    range(from: number, to: number) {
      rangeVal = [from, to];
      return builder;
    },
    limit(n: number) {
      limitVal = n;
      return builder;
    },
    async maybeSingle() {
      const res = exec();
      if (res.error) return res;
      return { data: res.data?.[0] ?? null, error: null };
    },
    then<TResult1 = { data: AnyRow[] | null; error: { message: string } | null }>(
      onfulfilled?: ((value: { data: AnyRow[] | null; error: { message: string } | null }) => TResult1 | PromiseLike<TResult1>) | null,
    ) {
      return Promise.resolve(exec()).then(onfulfilled ?? undefined);
    },
  };

  return builder;
}

vi.mock("@/lib/supabase/server", () => ({
  hasSupabaseConfig: vi.fn(() => state.hasConfig),
  hasSupabaseServiceRoleConfig: vi.fn(() => state.hasServiceRole),
  verifyAccountPasswordWithAnonClient: vi.fn(async () => {
    if (state.passwordCheckThrows) {
      throw new Error("Simulated auth provider timeout");
    }
    return state.passwordMatches;
  }),
  createSupabaseAdminClient: vi.fn(() => ({
    auth: {
      admin: {
        deleteUser: vi.fn(async (userId: string) => {
          if (state.deleteAdminError) {
            return { data: null, error: state.deleteAdminError };
          }
          state.deletedUserIds.push(userId);
          return { data: { user: { id: userId } }, error: null };
        }),
      },
    },
    from: vi.fn((table: string) => makeTableQuery(table, table === "profiles" || table === "support_circles")),
  })),
  createSupabaseRouteClient: vi.fn(async () => {
    const supabase = {
      auth: {
        getUser: vi.fn(async () => ({
          data: { user: state.user },
          error: state.user ? null : { message: "Not authenticated" },
        })),
        signOut: vi.fn(async () => {
          state.signedOutCount += 1;
          return { error: null };
        }),
      },
      from: vi.fn((table: string) => {
        if (table === "user_access") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn((_col: string, uid: string) => ({
                maybeSingle: vi.fn(async () => ({
                  data: state.accessByUser.get(uid) ?? null,
                  error: null,
                })),
              })),
            })),
          };
        }
        return makeTableQuery(table, false);
      }),
    };
    return { supabase, applyCookies: <T>(r: T) => r, origin: "http://localhost:3000" };
  }),
}));

import { POST as deleteAccount } from "@/app/api/account/delete/route";
import { GET as exportAccountData } from "@/app/api/account/export/route";

function seedUser(id: string, email = "calm@example.com") {
  state.user = { id, email, email_confirmed_at: "2026-12-01T00:00:00Z" };
  state.accessByUser.set(id, { role: "member", account_status: "active" });
  state.tables.profiles.push({
    user_id: id,
    handle: id === "u1" ? "calm_peer" : "other_peer",
    onboarding_completed: true,
    created_at: "2026-12-01T00:00:00Z",
  });
}

describe("Phase 9.2 — Complete-or-fail personal data export & safe account deletion", () => {
  beforeEach(() => {
    process.env.JOURNAL_ENCRYPTION_KEY = TEST_KEY_HEX;
    process.env.JOURNAL_ENCRYPTION_KEY_VERSION = "v1";
    state.hasConfig = true;
    state.hasServiceRole = true;
    state.user = null;
    state.rateLimitStatus = "allowed";
    state.passwordMatches = true;
    state.passwordCheckThrows = false;
    state.deleteAdminError = null;
    state.deletedUserIds = [];
    state.signedOutCount = 0;
    state.accessByUser.clear();
    state.failingTable = null;
    for (const key of Object.keys(state.tables) as Array<keyof typeof state.tables>) {
      state.tables[key] = [];
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("blocks unauthenticated, rate-limited, rate-limiter-unavailable, and missing service-role/journal-key export requests", async () => {
    const unauth = await exportAccountData(new Request("http://localhost:3000/api/account/export"));
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get("cache-control")).toBe("private, no-store, max-age=0");

    seedUser("u1");
    state.rateLimitStatus = "limited";
    const limited = await exportAccountData(new Request("http://localhost:3000/api/account/export"));
    expect(limited.status).toBe(429);

    state.rateLimitStatus = "unavailable";
    const rlUnavailable = await exportAccountData(new Request("http://localhost:3000/api/account/export"));
    expect(rlUnavailable.status).toBe(503);

    state.rateLimitStatus = "allowed";
    state.hasServiceRole = false;
    const noServiceRole = await exportAccountData(new Request("http://localhost:3000/api/account/export"));
    expect(noServiceRole.status).toBe(503);

    state.hasServiceRole = true;
    delete process.env.JOURNAL_ENCRYPTION_KEY;
    const noJournalKey = await exportAccountData(new Request("http://localhost:3000/api/account/export"));
    expect(noJournalKey.status).toBe(503);
  });

  it("fails closed if ANY single journal entry fails decryption without leaking plaintext, ciphertext, or keys", async () => {
    seedUser("u1");
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    const goodSecretTitle = "Private good journal title";
    const goodSecretBody = "Very personal decrypted note that must never appear in logs.";
    const goodEncrypted = await encryptJournalEntryPayload({
      userId: "u1",
      entryId: "j-good",
      payload: { title: goodSecretTitle, content: goodSecretBody },
    });

    state.tables.journal_entries.push(
      {
        id: "j-good",
        user_id: "u1",
        ciphertext: goodEncrypted.ciphertext,
        iv: goodEncrypted.iv,
        auth_tag: goodEncrypted.authTag,
        encryption_key_version: goodEncrypted.encryptionKeyVersion,
        created_at: "2026-12-10T01:00:00Z",
        updated_at: "2026-12-10T01:00:00Z",
      },
      {
        id: "j-corrupt",
        user_id: "u1",
        ciphertext: "AAAA",
        iv: "AAAA",
        auth_tag: "AAAA",
        encryption_key_version: "v1",
        created_at: "2026-12-09T01:00:00Z",
        updated_at: "2026-12-09T01:00:00Z",
      },
    );

    const res = await exportAccountData(new Request("http://localhost:3000/api/account/export"));
    expect(res.status).toBe(500);
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");

    const responseText = await res.text();
    const allLogs = [...errSpy.mock.calls, ...logSpy.mock.calls].flat().join(" ");
    for (const output of [responseText, allLogs]) {
      expect(output).not.toContain(goodSecretTitle);
      expect(output).not.toContain(goodSecretBody);
      expect(output).not.toContain(TEST_KEY_HEX);
      expect(output).not.toContain(goodEncrypted.ciphertext);
      expect(output).not.toContain("Unable to decrypt private journal entry");
    }
  });

  it("fails closed with 500 when any required table query or lookup errors", async () => {
    seedUser("u1");
    seedUser("u2", "other@example.com");
    state.user = { id: "u1", email: "calm@example.com", email_confirmed_at: "2026-12-01T00:00:00Z" };
    state.tables.user_blocks.push({ id: "blk-1", blocker_id: "u1", blocked_id: "u2", created_at: "2026-12-05T00:00:00Z" });
    state.tables.support_circles.push({ id: "circle-1", name: "Quiet Circle", topic: "general-support" });
    state.tables.support_circle_memberships.push({
      id: "mem-1",
      circle_id: "circle-1",
      user_id: "u1",
      role: "member",
      status: "active",
      joined_at: "2026-12-02T00:00:00Z",
      created_at: "2026-12-02T00:00:00Z",
    });

    vi.spyOn(console, "error").mockImplementation(() => {});

    const requiredTables = [
      "profiles",
      "user_consents",
      "mood_entries",
      "journal_entries",
      "user_activity_favorites",
      "daily_challenge_completions",
      "community_posts",
      "community_comments",
      "community_reactions",
      "user_blocks",
      "community_reports",
      "account_warnings",
      "support_circle_memberships",
      "support_circle_invitations",
      "support_circle_notifications",
      "support_circle_posts",
      "support_circle_comments",
      "support_circle_reports",
      "profiles_lookup",
      "support_circles_lookup",
    ];

    for (const table of requiredTables) {
      state.failingTable = table;
      const res = await exportAccountData(new Request("http://localhost:3000/api/account/export"));
      expect(res.status, `expected 500 when ${table} fails`).toBe(500);
      const body = await res.text();
      expect(body).not.toContain(`Simulated ${table}`);
    }
  });

  it("paginates collections beyond one page deterministically, isolates across users, strips secrets/UUIDs, and emits accurate manifest", async () => {
    seedUser("u1");
    seedUser("u99", "other@example.com");
    state.user = { id: "u1", email: "calm@example.com", email_confirmed_at: "2026-12-01T00:00:00Z" };

    const encrypted = await encryptJournalEntryPayload({
      userId: "u1",
      entryId: "j-1",
      payload: { title: "Morning note", content: "Steadier today." },
    });
    const otherEncrypted = await encryptJournalEntryPayload({
      userId: "u99",
      entryId: "j-u99",
      payload: { title: "Other user secret", content: "Must never leak to u1" },
    });

    state.tables.journal_entries.push(
      {
        id: "j-1",
        user_id: "u1",
        client_request_id: "11111111-1111-4111-8111-111111111111",
        ciphertext: encrypted.ciphertext,
        iv: encrypted.iv,
        auth_tag: encrypted.authTag,
        encryption_key_version: encrypted.encryptionKeyVersion,
        created_at: "2026-12-10T01:00:00Z",
        updated_at: "2026-12-10T01:00:00Z",
      },
      {
        id: "j-u99",
        user_id: "u99",
        client_request_id: "22222222-2222-4222-8222-222222222222",
        ciphertext: otherEncrypted.ciphertext,
        iv: otherEncrypted.iv,
        auth_tag: otherEncrypted.authTag,
        encryption_key_version: otherEncrypted.encryptionKeyVersion,
        created_at: "2026-12-10T01:00:00Z",
        updated_at: "2026-12-10T01:00:00Z",
      },
    );

    // Insert 245 mood entries for u1 with tied timestamps to exercise multi-page range pagination + id tie-breaker
    for (let i = 0; i < 245; i += 1) {
      state.tables.mood_entries.push({
        id: `m-${String(i).padStart(4, "0")}`,
        user_id: "u1",
        mood: "okay",
        created_at: i < 210 ? "2026-12-10T00:00:00Z" : `2026-12-09T00:${String(i - 210).padStart(2, "0")}:00Z`,
        updated_at: "2026-12-10T00:00:00Z",
      });
    }
    // Other user's data across multiple tables — must remain strictly excluded
    state.tables.mood_entries.push({
      id: "m-u99-secret",
      user_id: "u99",
      mood: "great",
      created_at: "2026-12-11T00:00:00Z",
      updated_at: "2026-12-11T00:00:00Z",
    });
    state.tables.community_posts.push({
      id: "cp-u99",
      author_id: "u99",
      topic: "general-support",
      post_type: "discussion",
      content: "Other user private post",
      content_warning: null,
      status: "approved",
      created_at: "2026-12-11T00:00:00Z",
      updated_at: "2026-12-11T00:00:00Z",
      deleted_at: null,
    });

    state.tables.user_blocks.push({ id: "b1", blocker_id: "u1", blocked_id: "u99", created_at: "2026-12-05T00:00:00Z" });
    state.tables.community_reports.push(
      {
        id: "rep-user",
        reporter_id: "u1",
        target_type: "user",
        target_id: "u99",
        reason: "harassment",
        status: "pending",
        created_at: "2026-12-06T01:00:00Z",
        reviewed_at: null,
      },
      {
        id: "rep-post",
        reporter_id: "u1",
        target_type: "post",
        target_id: "cp-u99-target",
        reason: "spam",
        status: "pending",
        created_at: "2026-12-06T02:00:00Z",
        reviewed_at: null,
      },
    );
    state.tables.account_warnings.push({
      id: "w1",
      user_id: "u1",
      issued_by: "mod-secret-uuid-999",
      target_type: "post",
      policy_reason: "Gentle reminder",
      created_at: "2026-12-06T00:00:00Z",
      acknowledged_at: null,
    });
    state.tables.support_circles.push({ id: "c1", name: "Quiet Circle", topic: "general-support" });
    state.tables.support_circle_memberships.push({
      id: "cm1",
      circle_id: "c1",
      user_id: "u1",
      role: "member",
      status: "active",
      joined_at: "2026-12-04T00:00:00Z",
      created_at: "2026-12-04T00:00:00Z",
    });
    state.tables.support_circle_invitations.push({
      id: "inv1",
      circle_id: "c1",
      inviter_id: "inviter-secret-uuid-888",
      invitee_id: "u1",
      token_hash: "secret-invite-token-hash",
      status: "pending",
      expires_at: "2026-12-20T00:00:00Z",
      created_at: "2026-12-05T00:00:00Z",
    });

    const res = await exportAccountData(new Request("http://localhost:3000/api/account/export"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="kalma-personal-data-\d{4}-\d{2}-\d{2}\.json"$/);
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");

    const text = await res.text();
    expect(text).not.toContain('"ciphertext":');
    expect(text).not.toContain('"auth_tag":');
    expect(text).not.toContain('"encryption_key_version":');
    expect(text).not.toContain("client_request_id");
    expect(text).not.toContain("clientRequestId");
    expect(text).not.toContain("11111111-1111-4111-8111-111111111111");
    expect(text).not.toContain("22222222-2222-4222-8222-222222222222");
    expect(text).not.toContain("mod-secret-uuid-999");
    expect(text).not.toContain("inviter-secret-uuid-888");
    expect(text).not.toContain("secret-invite-token-hash");
    expect(text).not.toContain("Other user secret");
    expect(text).not.toContain("m-u2-secret");
    expect(text).not.toContain("Other user private post");

    const parsed = JSON.parse(text) as {
      schemaVersion: string;
      manifest: {
        complete: boolean;
        counts: Record<string, number>;
        totalItems: number;
      };
      account: { handle: string; email: string };
      moodEntries: Array<{ id: string }>;
      journalEntries: Array<{ id: string; title: string; content: string; decryptionStatus: string }>;
      communityActivity: {
        blockedMemberHandles: string[];
        reportsSubmitted: Array<{
          id: string;
          targetType: string;
          targetId?: string;
          targetHandle?: string | null;
          reason: string;
          status: string;
          createdAt: string;
          reviewedAt: string | null;
        }>;
        accountWarnings: Array<{ id: string }>;
      };
      supportCirclesActivity: {
        memberships: Array<{ name: string }>;
        invitationsReceived: Array<{ circleName: string }>;
      };
    };

    expect(parsed.schemaVersion).toBe("kalma-export-v1");
    expect(parsed.manifest.complete).toBe(true);
    expect(parsed.manifest.counts.moodEntries).toBe(245);
    expect(parsed.manifest.counts.journalEntries).toBe(1);
    expect(parsed.manifest.counts.blockedMemberHandles).toBe(1);
    expect(parsed.manifest.counts.accountWarnings).toBe(1);
    expect(parsed.manifest.counts.supportCircleMemberships).toBe(1);
    expect(parsed.manifest.counts.supportCircleInvitationsReceived).toBe(1);
    expect(new Set(parsed.moodEntries.map((m) => m.id)).size).toBe(245);
    expect(parsed.journalEntries).toEqual([
      {
        id: "j-1",
        title: "Morning note",
        content: "Steadier today.",
        createdAt: "2026-12-10T01:00:00Z",
        updatedAt: "2026-12-10T01:00:00Z",
        decryptionStatus: "ok",
      },
    ]);
    expect(parsed.communityActivity.blockedMemberHandles).toEqual(["other_peer"]);
    expect(parsed.communityActivity.reportsSubmitted).toEqual([
      {
        id: "rep-post",
        targetType: "post",
        targetId: "cp-u99-target",
        reason: "spam",
        status: "pending",
        createdAt: "2026-12-06T02:00:00Z",
        reviewedAt: null,
      },
      {
        id: "rep-user",
        targetType: "user",
        targetHandle: "other_peer",
        reason: "harassment",
        status: "pending",
        createdAt: "2026-12-06T01:00:00Z",
        reviewedAt: null,
      },
    ]);
    expect(text).not.toContain('"u99"');
    expect(parsed.communityActivity.reportsSubmitted[1]).not.toHaveProperty("targetId");
    expect(parsed.communityActivity.reportsSubmitted[1]?.targetHandle).toBe("other_peer");
    expect(parsed.supportCirclesActivity.memberships[0]?.name).toBe("Quiet Circle");
    expect(parsed.supportCirclesActivity.invitationsReceived[0]?.circleName).toBe("Quiet Circle");
  });

  it("enforces origin, auth, rate limit fail-closed, confirmation phrase, password verification, service-role config, provider errors, and cleanup on delete", async () => {
    const crossOrigin = await deleteAccount(
      new Request("http://localhost:3000/api/account/delete", {
        method: "POST",
        headers: { origin: "https://evil.example", host: "localhost:3000" },
        body: JSON.stringify({}),
      }),
    );
    expect(crossOrigin.status).toBe(403);

    const unauth = await deleteAccount(
      new Request("http://localhost:3000/api/account/delete", {
        method: "POST",
        body: JSON.stringify({
          password: "secret-password",
          confirmPhrase: "DELETE MY ACCOUNT",
          acknowledgeIrreversible: true,
        }),
      }),
    );
    expect(unauth.status).toBe(401);

    seedUser("u1");

    state.rateLimitStatus = "unavailable";
    const rlUnavailable = await deleteAccount(
      new Request("http://localhost:3000/api/account/delete", {
        method: "POST",
        body: JSON.stringify({
          password: "secret-password",
          confirmPhrase: "DELETE MY ACCOUNT",
          acknowledgeIrreversible: true,
        }),
      }),
    );
    expect(rlUnavailable.status).toBe(503);
    expect(state.deletedUserIds).toEqual([]);
    state.rateLimitStatus = "allowed";

    const badPhrase = await deleteAccount(
      new Request("http://localhost:3000/api/account/delete", {
        method: "POST",
        body: JSON.stringify({
          password: "secret-password",
          confirmPhrase: "wrong",
          acknowledgeIrreversible: true,
        }),
      }),
    );
    expect(badPhrase.status).toBe(400);

    state.hasServiceRole = false;
    const noAdminKey = await deleteAccount(
      new Request("http://localhost:3000/api/account/delete", {
        method: "POST",
        body: JSON.stringify({
          password: "secret-password",
          confirmPhrase: "DELETE MY ACCOUNT",
          acknowledgeIrreversible: true,
        }),
      }),
    );
    expect(noAdminKey.status).toBe(503);
    expect(state.deletedUserIds).toEqual([]);

    state.hasServiceRole = true;
    state.passwordMatches = false;
    const wrongPass = await deleteAccount(
      new Request("http://localhost:3000/api/account/delete", {
        method: "POST",
        body: JSON.stringify({
          password: "wrong-password",
          confirmPhrase: "DELETE MY ACCOUNT",
          acknowledgeIrreversible: true,
        }),
      }),
    );
    expect(wrongPass.status).toBe(401);
    expect(state.deletedUserIds).toEqual([]);

    state.passwordMatches = true;
    state.passwordCheckThrows = true;
    const pwErr = await deleteAccount(
      new Request("http://localhost:3000/api/account/delete", {
        method: "POST",
        body: JSON.stringify({
          password: "secret-password",
          confirmPhrase: "DELETE MY ACCOUNT",
          acknowledgeIrreversible: true,
        }),
      }),
    );
    expect(pwErr.status).toBe(500);
    expect(await pwErr.text()).not.toContain("Simulated auth provider timeout");
    state.passwordCheckThrows = false;

    state.deleteAdminError = { message: "Supabase internal constraint detail" };
    vi.spyOn(console, "error").mockImplementation(() => {});
    const adminFail = await deleteAccount(
      new Request("http://localhost:3000/api/account/delete", {
        method: "POST",
        body: JSON.stringify({
          password: "secret-password",
          confirmPhrase: "DELETE MY ACCOUNT",
          acknowledgeIrreversible: true,
        }),
      }),
    );
    expect(adminFail.status).toBe(500);
    expect(await adminFail.text()).not.toContain("Supabase internal constraint detail");
    expect(state.deletedUserIds).toEqual([]);
    state.deleteAdminError = null;

    const deleted = await deleteAccount(
      new Request("http://localhost:3000/api/account/delete", {
        method: "POST",
        body: JSON.stringify({
          password: "secret-password",
          confirmPhrase: "DELETE MY ACCOUNT",
          acknowledgeIrreversible: true,
        }),
      }),
    );
    expect(deleted.status).toBe(200);
    expect(deleted.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(state.deletedUserIds).toEqual(["u1"]);
    expect(state.signedOutCount).toBe(1);
  });
});
