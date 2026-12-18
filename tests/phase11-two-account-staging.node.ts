import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";

/**
 * Phase 11 · Opt-in Two-Account Staging Isolation & Migration Harness
 *
 * Default behavior (without explicit opt-in staging variables):
 *   Visibly reports NOT RUN (skipped) without touching any remote database or live site.
 *
 * Opt-in usage on an isolated disposable staging project ONLY:
 *   CONFIRM_DISPOSABLE_STAGING=YES \
 *   STAGING_BASE_URL=https://<your-staging-worker>.workers.dev \
 *   STAGING_SUPABASE_URL=https://<disposable-staging-ref>.supabase.co \
 *   STAGING_SUPABASE_ANON_KEY=<staging-anon-key> \
 *   STAGING_USER_A_EMAIL=synthetic-a@example.com \
 *   STAGING_USER_A_PASSWORD=... \
 *   STAGING_USER_B_EMAIL=synthetic-b@example.com \
 *   STAGING_USER_B_PASSWORD=... \
 *   npx --yes tsx --test tests/phase11-two-account-staging.node.ts
 *
 * Safety boundaries:
 * - Refuses production host (`mental-health-application.kcom.workers.dev`).
 * - Never prints tokens, passwords, or decrypted journal bodies.
 * - Never triggers `/api/account/delete` or database restores automatically.
 */

type StagingConfig = {
  baseUrl: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  userAEmail: string;
  userAPassword: string;
  userBEmail: string;
  userBPassword: string;
};

function readOptInStagingConfig(): { config: StagingConfig | null; reason: string } {
  if (process.env.CONFIRM_DISPOSABLE_STAGING !== "YES") {
    return {
      config: null,
      reason: "NOT RUN: set CONFIRM_DISPOSABLE_STAGING=YES and isolated STAGING_* env vars to run against staging.",
    };
  }

  const baseUrl = (process.env.STAGING_BASE_URL ?? "").trim().replace(/\/+$/, "");
  const supabaseUrl = (process.env.STAGING_SUPABASE_URL ?? "").trim().replace(/\/+$/, "");
  const supabaseAnonKey = (process.env.STAGING_SUPABASE_ANON_KEY ?? "").trim();
  const userAEmail = (process.env.STAGING_USER_A_EMAIL ?? "").trim();
  const userAPassword = process.env.STAGING_USER_A_PASSWORD ?? "";
  const userBEmail = (process.env.STAGING_USER_B_EMAIL ?? "").trim();
  const userBPassword = process.env.STAGING_USER_B_PASSWORD ?? "";

  if (!baseUrl || !supabaseUrl || !supabaseAnonKey || !userAEmail || !userAPassword || !userBEmail || !userBPassword) {
    return {
      config: null,
      reason: "NOT RUN: incomplete STAGING_* synthetic user or Supabase staging configuration.",
    };
  }

  if (baseUrl.includes("mental-health-application.kcom.workers.dev")) {
    throw new Error("Safety abort: production host is forbidden in staging integration verification.");
  }

  return {
    config: {
      baseUrl,
      supabaseUrl,
      supabaseAnonKey,
      userAEmail,
      userAPassword,
      userBEmail,
      userBPassword,
    },
    reason: "",
  };
}

function encodeSupabaseCookieSession(supabaseUrl: string, accessToken: string, refreshToken: string): string {
  const ref = new URL(supabaseUrl).hostname.split(".")[0];
  const cookieName = `sb-${ref}-auth-token`;
  const payload = JSON.stringify({
    access_token: accessToken,
    refresh_token: refreshToken,
    token_type: "bearer",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
  });
  return `${cookieName}=${encodeURIComponent(payload)}`;
}

async function signInSyntheticUser(
  cfg: StagingConfig,
  email: string,
  password: string,
): Promise<{ userId: string; accessToken: string; cookieHeader: string }> {
  const res = await fetch(`${cfg.supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      apikey: cfg.supabaseAnonKey,
      "content-type": "application/json",
    },
    body: JSON.stringify({ email, password }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    user?: { id?: string };
  };
  assert.equal(res.ok, true, `Supabase Auth password sign-in failed with HTTP ${res.status}`);
  assert.ok(data.access_token && data.refresh_token && data.user?.id, "Missing synthetic auth token payload");

  return {
    userId: data.user.id,
    accessToken: data.access_token,
    cookieHeader: encodeSupabaseCookieSession(cfg.supabaseUrl, data.access_token, data.refresh_token),
  };
}

const { config: stagingCfg, reason: skipReason } = readOptInStagingConfig();

test("Phase 11.3 Opt-In Two-Account Staging Isolation, Migration Permissions, and Privacy Checks", { skip: stagingCfg ? false : skipReason }, async () => {
  const cfg = stagingCfg!;
  const [userA, userB] = await Promise.all([
    signInSyntheticUser(cfg, cfg.userAEmail, cfg.userAPassword),
    signInSyntheticUser(cfg, cfg.userBEmail, cfg.userBPassword),
  ]);
  assert.notEqual(userA.userId, userB.userId, "Two distinct synthetic staging users are required");

  const headersFor = (cookieHeader: string) => ({
    cookie: cookieHeader,
    origin: cfg.baseUrl,
    "content-type": "application/json",
  });

  const sharedRequestKey = crypto.randomUUID();
  const privateTokenA = `synthetic-private-${crypto.randomUUID()}`;

  // 1. Concurrent same-key creates for User A produce exactly one row (201 + 200)
  const [c1, c2] = await Promise.all([
    fetch(`${cfg.baseUrl}/api/journal-entries`, {
      method: "POST",
      headers: headersFor(userA.cookieHeader),
      body: JSON.stringify({ title: "Synthetic A", content: privateTokenA, clientRequestId: sharedRequestKey }),
    }),
    fetch(`${cfg.baseUrl}/api/journal-entries`, {
      method: "POST",
      headers: headersFor(userA.cookieHeader),
      body: JSON.stringify({ title: "Synthetic A", content: privateTokenA, clientRequestId: sharedRequestKey }),
    }),
  ]);
  assert.deepEqual([c1.status, c2.status].sort(), [200, 201]);
  const j1 = (await c1.json()) as { entry: { id: string } };
  const j2 = (await c2.json()) as { entry: { id: string } };
  assert.equal(j1.entry.id, j2.entry.id, "Concurrent identical clientRequestId must return identical entry ID");

  // 2. Changed payload with same clientRequestId returns 409 CREATE_CONFLICT without exposing stored text
  const conflictRes = await fetch(`${cfg.baseUrl}/api/journal-entries`, {
    method: "POST",
    headers: headersFor(userA.cookieHeader),
    body: JSON.stringify({ title: "Synthetic A", content: `${privateTokenA}-changed`, clientRequestId: sharedRequestKey }),
  });
  assert.equal(conflictRes.status, 409);
  const conflictBody = await conflictRes.text();
  assert.equal(conflictBody.includes(privateTokenA), false);
  assert.equal(conflictBody.includes(sharedRequestKey), false);

  // 3. Distinct-owner isolation: User B can reuse identical clientRequestId independently and cannot access User A's row
  const userBCreate = await fetch(`${cfg.baseUrl}/api/journal-entries`, {
    method: "POST",
    headers: headersFor(userB.cookieHeader),
    body: JSON.stringify({ title: "Synthetic B", content: `b-${privateTokenA}`, clientRequestId: sharedRequestKey }),
  });
  assert.equal(userBCreate.status, 201);
  const userBEntry = (await userBCreate.json()) as { entry: { id: string } };
  assert.notEqual(userBEntry.entry.id, j1.entry.id);

  // Cross-account journal API isolation
  const bReadA = await fetch(`${cfg.baseUrl}/api/journal-entries?id=${encodeURIComponent(j1.entry.id)}`, {
    headers: { cookie: userB.cookieHeader },
  });
  assert.equal(bReadA.status, 404);

  // Direct PostgREST check (verify RLS isolates User A's journal row & anon key cannot read rows)
  const anonJournalRes = await fetch(`${cfg.supabaseUrl}/rest/v1/journal_entries?select=id&limit=5`, {
    headers: { apikey: cfg.supabaseAnonKey, authorization: `Bearer ${cfg.supabaseAnonKey}` },
  });
  assert.equal(anonJournalRes.ok, false, "anon role must have zero access to journal_entries");

  const bPostgrestJournal = await fetch(
    `${cfg.supabaseUrl}/rest/v1/journal_entries?id=eq.${encodeURIComponent(j1.entry.id)}&select=id`,
    {
      headers: { apikey: cfg.supabaseAnonKey, authorization: `Bearer ${userB.accessToken}` },
    },
  );
  assert.equal(bPostgrestJournal.ok, true);
  assert.deepEqual(await bPostgrestJournal.json(), [], "RLS must prevent User B reading User A journal entry");

  // 4. Mood privacy isolation (User A creates synthetic mood, User B cannot see or mutate via PostgREST or API)
  const moodRes = await fetch(`${cfg.baseUrl}/api/mood-entries`, {
    method: "POST",
    headers: headersFor(userA.cookieHeader),
    body: JSON.stringify({ mood: "good" }),
  });
  assert.equal(moodRes.status, 201);
  const moodJson = (await moodRes.json()) as { entry: { id: string } };

  const bPostgrestMood = await fetch(
    `${cfg.supabaseUrl}/rest/v1/mood_entries?id=eq.${encodeURIComponent(moodJson.entry.id)}&select=id`,
    {
      headers: { apikey: cfg.supabaseAnonKey, authorization: `Bearer ${userB.accessToken}` },
    },
  );
  assert.equal(bPostgrestMood.ok, true);
  assert.deepEqual(await bPostgrestMood.json(), [], "RLS must prevent User B reading User A mood entry");

  // 5. Community feed & support circle search never expose private journal/mood records
  const [communityRes, circlesSearchRes] = await Promise.all([
    fetch(`${cfg.baseUrl}/api/community/posts?limit=15&offset=0`, { headers: { cookie: userB.cookieHeader } }),
    fetch(`${cfg.baseUrl}/api/support-circles?search=${encodeURIComponent(privateTokenA)}`, {
      headers: { cookie: userB.cookieHeader },
    }),
  ]);
  assert.equal(communityRes.status, 200);
  assert.equal(circlesSearchRes.status, 200);
  assert.equal((await communityRes.text()).includes(privateTokenA), false);
  assert.equal((await circlesSearchRes.text()).includes(privateTokenA), false);

  // 6. Export redaction & no client_request_id leak check
  const exportRes = await fetch(`${cfg.baseUrl}/api/account/export`, { headers: { cookie: userA.cookieHeader } });
  assert.equal(exportRes.status, 200);
  assert.equal(exportRes.headers.get("cache-control"), "private, no-store, max-age=0");
  const exportText = await exportRes.text();
  assert.equal(exportText.includes(sharedRequestKey), false, "Export must omit client_request_id");
  assert.equal(exportText.includes("client_request_id"), false);
  assert.equal(exportText.includes(userB.userId), false, "Export must redact other member UUIDs");
});
