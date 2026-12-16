import { beforeEach, describe, expect, it, vi } from "vitest";
import { encryptJournalEntryPayload } from "@/lib/crypto/journal-encryption";

const TEST_KEY_HEX = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const state = vi.hoisted(() => ({
  hasConfig: true,
  hasServiceRole: true,
  user: null as null | { id: string; email?: string; email_confirmed_at: string | null },
  rateLimitAllowed: true,
  passwordMatches: true,
  deleteAdminError: null as null | { message: string },
  deletedUserIds: [] as string[],
  signedOutCount: 0,
  access: { role: "member", account_status: "active" } as null | { role: string; account_status: string },
  profile: { handle: "calm_peer", onboarding_completed: true, created_at: "2026-12-01T00:00:00Z" } as null | {
    handle: string;
    onboarding_completed: boolean;
    created_at: string;
  },
  journalRows: [] as Array<{
    id: string;
    ciphertext: string;
    iv: string;
    auth_tag: string;
    encryption_key_version: string;
    created_at: string;
    updated_at: string;
  }>,
  moodRows: [] as Array<{ id: string; mood: string; created_at: string; updated_at: string }>,
}));

vi.mock("@/lib/rate-limit", () => ({
  allowRateLimit: vi.fn(async () => state.rateLimitAllowed),
}));

vi.mock("@/lib/supabase/server", () => ({
  hasSupabaseConfig: vi.fn(() => state.hasConfig),
  hasSupabaseServiceRoleConfig: vi.fn(() => state.hasServiceRole),
  verifyAccountPasswordWithAnonClient: vi.fn(async () => state.passwordMatches),
  createSupabaseAdminClient: vi.fn(() => {
    const emptyAdminQuery = () => {
      const q = {
        select: vi.fn(() => q),
        eq: vi.fn(() => q),
        order: vi.fn(() => q),
        limit: vi.fn(async () => ({ data: [], error: null })),
      };
      return q;
    };
    return {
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
      from: vi.fn(() => emptyAdminQuery()),
    };
  }),
  createSupabaseRouteClient: vi.fn(async () => {
    const emptyQuery = () => {
      const q = {
        select: vi.fn(() => q),
        eq: vi.fn(() => q),
        order: vi.fn(() => q),
        limit: vi.fn(async () => ({ data: [], error: null })),
        maybeSingle: vi.fn(async () => ({ data: null, error: null })),
      };
      return q;
    };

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
      rpc: vi.fn(async (fn: string) => {
        if (fn === "get_my_blocked_members") {
          return { data: [{ id: "b1", handle: "muted_peer", created_at: "2026-12-05T00:00:00Z" }], error: null };
        }
        return { data: [], error: null };
      }),
      from: vi.fn((table: string) => {
        if (table === "user_access") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({ data: state.access, error: null })),
              })),
            })),
          };
        }
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({ data: state.profile, error: null })),
              })),
            })),
          };
        }
        if (table === "mood_entries") {
          const q = {
            select: vi.fn(() => q),
            eq: vi.fn(() => q),
            order: vi.fn(() => q),
            limit: vi.fn(async () => ({ data: state.moodRows, error: null })),
          };
          return q;
        }
        if (table === "journal_entries") {
          const q = {
            select: vi.fn(() => q),
            eq: vi.fn(() => q),
            order: vi.fn(() => q),
            limit: vi.fn(async () => ({ data: state.journalRows, error: null })),
          };
          return q;
        }
        return emptyQuery();
      }),
    };
    return { supabase, applyCookies: <T>(r: T) => r, origin: "http://localhost:3000" };
  }),
}));

import { POST as deleteAccount } from "@/app/api/account/delete/route";
import { GET as exportAccountData } from "@/app/api/account/export/route";

describe("Phase 9 — Account data export & account deletion routes", () => {
  beforeEach(() => {
    process.env.JOURNAL_ENCRYPTION_KEY = TEST_KEY_HEX;
    process.env.JOURNAL_ENCRYPTION_KEY_VERSION = "v1";
    state.hasConfig = true;
    state.hasServiceRole = true;
    state.user = null;
    state.rateLimitAllowed = true;
    state.passwordMatches = true;
    state.deleteAdminError = null;
    state.deletedUserIds = [];
    state.signedOutCount = 0;
    state.access = { role: "member", account_status: "active" };
    state.profile = { handle: "calm_peer", onboarding_completed: true, created_at: "2026-12-01T00:00:00Z" };
    state.journalRows = [];
    state.moodRows = [];
  });

  it("blocks unauthenticated and rate-limited /api/account/export requests with private cache headers", async () => {
    const unauth = await exportAccountData(new Request("http://localhost:3000/api/account/export"));
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get("cache-control")).toBe("private, no-store, max-age=0");

    state.user = { id: "u1", email: "calm@example.com", email_confirmed_at: "2026-12-01T00:00:00Z" };
    state.rateLimitAllowed = false;
    const limited = await exportAccountData(new Request("http://localhost:3000/api/account/export"));
    expect(limited.status).toBe(429);
  });

  it("exports decrypted journal entries without ciphertext metadata and handles corrupted entries gracefully", async () => {
    state.user = { id: "u1", email: "calm@example.com", email_confirmed_at: "2026-12-01T00:00:00Z" };
    const goodEncrypted = await encryptJournalEntryPayload({
      userId: "u1",
      entryId: "j-good",
      payload: { title: "Morning note", content: "Steadier today." },
    });

    state.moodRows = [
      { id: "m1", mood: "okay", created_at: "2026-12-10T00:00:00Z", updated_at: "2026-12-10T00:00:00Z" },
    ];
    state.journalRows = [
      {
        id: "j-good",
        ciphertext: goodEncrypted.ciphertext,
        iv: goodEncrypted.iv,
        auth_tag: goodEncrypted.authTag,
        encryption_key_version: goodEncrypted.encryptionKeyVersion,
        created_at: "2026-12-10T01:00:00Z",
        updated_at: "2026-12-10T01:00:00Z",
      },
      {
        id: "j-bad",
        ciphertext: "AAAA",
        iv: "AAAA",
        auth_tag: "AAAA",
        encryption_key_version: "v1",
        created_at: "2026-12-09T01:00:00Z",
        updated_at: "2026-12-09T01:00:00Z",
      },
    ];

    const res = await exportAccountData(new Request("http://localhost:3000/api/account/export"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="kalma-personal-data-\d{4}-\d{2}-\d{2}\.json"$/);
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");

    const text = await res.text();
    expect(text).not.toContain('"ciphertext":');
    expect(text).not.toContain('"auth_tag":');
    expect(text).not.toContain('"encryption_key_version":');

    const parsed = JSON.parse(text) as {
      schemaVersion: string;
      account: { handle: string; email: string };
      moodEntries: Array<{ mood: string }>;
      journalEntries: Array<{ id: string; title: string; content: string; decryptionStatus: string }>;
      communityActivity: { blockedMemberHandles: string[] };
    };

    expect(parsed.schemaVersion).toBe("kalma-export-v1");
    expect(parsed.account.handle).toBe("calm_peer");
    expect(parsed.moodEntries).toEqual([
      { id: "m1", mood: "okay", createdAt: "2026-12-10T00:00:00Z", updatedAt: "2026-12-10T00:00:00Z" },
    ]);
    expect(parsed.journalEntries[0]).toMatchObject({
      id: "j-good",
      title: "Morning note",
      content: "Steadier today.",
      decryptionStatus: "ok",
    });
    expect(parsed.journalEntries[1].decryptionStatus).toBe("unavailable");
    expect(parsed.communityActivity.blockedMemberHandles).toEqual(["muted_peer"]);
  });

  it("enforces origin, auth, confirmation phrase, password verification, service-role config, and cleanup on delete", async () => {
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

    state.user = { id: "u1", email: "calm@example.com", email_confirmed_at: "2026-12-01T00:00:00Z" };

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
