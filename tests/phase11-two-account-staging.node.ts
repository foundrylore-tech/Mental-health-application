import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import { createServerClient } from "@supabase/ssr";
import {
  InMemoryCookieJar,
  redactForAssertion,
  safeFetchStaging,
  type StagingTargetConfig,
  validateStagingTargetConfig,
} from "../src/lib/testing/staging-harness";

/**
 * Phase 11 / 12 · Opt-In Two-Account Disposable Staging Isolation & Migration Harness
 *
 * Default behavior (when completely unconfigured):
 *   Visibly reports NOT RUN (skipped) with zero remote network calls.
 *
 * Opt-in usage on an isolated disposable staging project ONLY:
 *   CONFIRM_DISPOSABLE_STAGING=YES \
 *   STAGING_BASE_URL=https://<your-staging-worker>.workers.dev \
 *   STAGING_ALLOWED_HOST=<your-staging-worker>.workers.dev \
 *   STAGING_SUPABASE_URL=https://<disposable-staging-ref>.supabase.co \
 *   STAGING_ALLOWED_SUPABASE_REF=<disposable-staging-ref> \
 *   STAGING_SUPABASE_ANON_KEY=<staging-anon-key> \
 *   STAGING_USER_A_EMAIL=synthetic-a@example.com \
 *   STAGING_USER_A_PASSWORD=... \
 *   STAGING_USER_B_EMAIL=synthetic-b@example.com \
 *   STAGING_USER_B_PASSWORD=... \
 *   npx --yes tsx --test tests/phase11-two-account-staging.node.ts
 *
 * Safety boundaries:
 * - Refuses production host (`mental-health-application.kcom.workers.dev`),
 *   unallowlisted hosts/refs, non-HTTPS URLs, and redirect header forwarding.
 * - Never prints tokens, cookies, passwords, emails, UUID keys, or journal text.
 * - Cleans up only fixture journal/mood rows created during the run by verified ID;
 *   never deletes accounts or runs database restores.
 */

type AuthenticatedStagingUser = {
  userId: string;
  accessToken: string;
  jar: InMemoryCookieJar;
};

async function signInSyntheticUserViaSsr(
  cfg: StagingTargetConfig,
  email: string,
  password: string,
  sensitiveValues: string[],
): Promise<AuthenticatedStagingUser> {
  const jar = new InMemoryCookieJar();

  // Sign in through the real app route so live @supabase/ssr Set-Cookie headers
  // (including chunked base64- cookies and user_access provisioning) are verified end-to-end.
  const signInRes = await safeFetchStaging(
    "/api/auth/sign-in",
    {
      method: "POST",
      headers: {
        origin: cfg.baseOrigin,
        "content-type": "application/json",
      },
      body: JSON.stringify({ email, password }),
    },
    { expectedOrigin: cfg.baseOrigin, jar, sensitiveValues },
  );

  assert.equal(
    signInRes.status,
    200,
    `Staging sign-in failed with HTTP ${signInRes.status}`,
  );
  assert.ok(jar.getAll().length > 0, "Staging sign-in did not set @supabase/ssr cookies");

  // Parse and validate the session cookies using the exact @supabase/ssr adapter (no manual encoding).
  const ssrClient = createServerClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    cookies: jar.asSsrAdapter(),
  });
  const [{ data: userData, error: userErr }, { data: sessionData, error: sessionErr }] =
    await Promise.all([ssrClient.auth.getUser(), ssrClient.auth.getSession()]);

  assert.equal(Boolean(userErr), false, "Staging @supabase/ssr getUser() failed");
  assert.equal(Boolean(sessionErr), false, "Staging @supabase/ssr getSession() failed");
  const userId = userData.user?.id;
  const accessToken = sessionData.session?.access_token;
  assert.ok(userId && accessToken, "Staging SSR cookie session missing user ID or access token");
  sensitiveValues.push(accessToken);

  return { userId, accessToken, jar };
}

const validation = validateStagingTargetConfig(process.env);
if (validation.status === "not_run") {
  console.info(`[staging-harness] ${validation.reason}`);
}

const skipOption = validation.status === "not_run" ? validation.reason : false;

test(
  "Phase 11/12 Opt-In Two-Account Staging Isolation, Migration Permissions, and Privacy Checks",
  { skip: skipOption },
  async () => {
    if (validation.status === "rejected") {
      assert.fail(validation.error);
    }
    if (validation.status !== "ready") {
      return;
    }

    const cfg = validation.config;
    const sharedRequestKey = crypto.randomUUID();
    const unkeyedContent = `Synthetic staging legacy ${crypto.randomUUID()}`;
    const privateCanaryTitle = `Synthetic Canary ${crypto.randomUUID()}`;
    const privateCanaryBody = `Synthetic private reflection ${crypto.randomUUID()}`;
    const sensitiveValues = [
      cfg.userAEmail,
      cfg.userAPassword,
      cfg.userBEmail,
      cfg.userBPassword,
      cfg.supabaseAnonKey,
      sharedRequestKey,
      privateCanaryTitle,
      privateCanaryBody,
      unkeyedContent,
    ];

    const journalIdsA: string[] = [];
    const journalIdsB: string[] = [];
    const moodIdsA: string[] = [];
    let userA: AuthenticatedStagingUser | null = null;
    let userB: AuthenticatedStagingUser | null = null;

    const appJsonHeaders = () => ({
      origin: cfg.baseOrigin,
      "content-type": "application/json",
    });

    const postgrestHeaders = (bearer: string, extra?: Record<string, string>) => ({
      apikey: cfg.supabaseAnonKey,
      authorization: `Bearer ${bearer}`,
      "content-type": "application/json",
      ...extra,
    });

    try {
      [userA, userB] = await Promise.all([
        signInSyntheticUserViaSsr(cfg, cfg.userAEmail, cfg.userAPassword, sensitiveValues),
        signInSyntheticUserViaSsr(cfg, cfg.userBEmail, cfg.userBPassword, sensitiveValues),
      ]);
      assert.notEqual(userA.userId, userB.userId, "Two distinct synthetic staging accounts are required");

      // 0. Unauthenticated journal API denied
      const unauthRes = await safeFetchStaging(
        "/api/journal-entries",
        { method: "GET" },
        { expectedOrigin: cfg.baseOrigin, sensitiveValues },
      );
      assert.equal(unauthRes.status, 401);

      // 1. Concurrent same-key create for User A produces exactly one row (201 + 200)
      const [c1, c2] = await Promise.all([
        safeFetchStaging(
          "/api/journal-entries",
          {
            method: "POST",
            headers: appJsonHeaders(),
            body: JSON.stringify({
              title: privateCanaryTitle,
              content: privateCanaryBody,
              clientRequestId: sharedRequestKey,
            }),
          },
          { expectedOrigin: cfg.baseOrigin, jar: userA.jar, sensitiveValues },
        ),
        safeFetchStaging(
          "/api/journal-entries",
          {
            method: "POST",
            headers: appJsonHeaders(),
            body: JSON.stringify({
              title: privateCanaryTitle,
              content: privateCanaryBody,
              clientRequestId: sharedRequestKey,
            }),
          },
          { expectedOrigin: cfg.baseOrigin, jar: userA.jar, sensitiveValues },
        ),
      ]);
      assert.deepEqual([c1.status, c2.status].sort(), [200, 201]);
      const j1Text = await c1.text();
      const j2Text = await c2.text();
      assert.equal(j1Text.includes(sharedRequestKey), false, "Create response must never leak clientRequestId");
      assert.equal(j1Text.includes("client_request_id"), false);
      const j1 = JSON.parse(j1Text) as { entry: { id: string; updatedAt: string } };
      const j2 = JSON.parse(j2Text) as { entry: { id: string; updatedAt: string } };
      assert.equal(j1.entry.id, j2.entry.id, "Concurrent identical clientRequestId must converge on one entry ID");
      journalIdsA.push(j1.entry.id);

      // 2. Changed payload with same clientRequestId returns 409 CREATE_CONFLICT without exposing stored text
      const conflictRes = await safeFetchStaging(
        "/api/journal-entries",
        {
          method: "POST",
          headers: appJsonHeaders(),
          body: JSON.stringify({
            title: privateCanaryTitle,
            content: `${privateCanaryBody} modified`,
            clientRequestId: sharedRequestKey,
          }),
        },
        { expectedOrigin: cfg.baseOrigin, jar: userA.jar, sensitiveValues },
      );
      assert.equal(conflictRes.status, 409);
      const conflictBody = await conflictRes.text();
      assert.equal(conflictBody.includes(privateCanaryBody), false);
      assert.equal(conflictBody.includes(sharedRequestKey), false);

      // 3. Immutable client_request_id trigger verification via PATCH + repeated POST conflict
      const patchOkRes = await safeFetchStaging(
        "/api/journal-entries",
        {
          method: "PATCH",
          headers: appJsonHeaders(),
          body: JSON.stringify({
            id: j1.entry.id,
            title: privateCanaryTitle,
            content: `${privateCanaryBody} updated`,
            expectedUpdatedAt: j1.entry.updatedAt,
          }),
        },
        { expectedOrigin: cfg.baseOrigin, jar: userA.jar, sensitiveValues },
      );
      assert.equal(patchOkRes.status, 200);
      const replayAfterPatchRes = await safeFetchStaging(
        "/api/journal-entries",
        {
          method: "POST",
          headers: appJsonHeaders(),
          body: JSON.stringify({
            title: privateCanaryTitle,
            content: privateCanaryBody,
            clientRequestId: sharedRequestKey,
          }),
        },
        { expectedOrigin: cfg.baseOrigin, jar: userA.jar, sensitiveValues },
      );
      assert.equal(
        replayAfterPatchRes.status,
        409,
        "client_request_id must remain preserved across PATCH updates",
      );

      // 4. Backward compatibility for unkeyed legacy creates (NULL keys must never collide)
      const [legacy1, legacy2] = await Promise.all([
        safeFetchStaging(
          "/api/journal-entries",
          {
            method: "POST",
            headers: appJsonHeaders(),
            body: JSON.stringify({ content: unkeyedContent }),
          },
          { expectedOrigin: cfg.baseOrigin, jar: userA.jar, sensitiveValues },
        ),
        safeFetchStaging(
          "/api/journal-entries",
          {
            method: "POST",
            headers: appJsonHeaders(),
            body: JSON.stringify({ content: unkeyedContent }),
          },
          { expectedOrigin: cfg.baseOrigin, jar: userA.jar, sensitiveValues },
        ),
      ]);
      assert.equal(legacy1.status, 201);
      assert.equal(legacy2.status, 201);
      const legacy1Json = (await legacy1.json()) as { entry: { id: string } };
      const legacy2Json = (await legacy2.json()) as { entry: { id: string } };
      assert.notEqual(legacy1Json.entry.id, legacy2Json.entry.id);
      journalIdsA.push(legacy1Json.entry.id, legacy2Json.entry.id);

      // 5. Distinct-owner isolation: User B can reuse identical clientRequestId independently
      const userBCreate = await safeFetchStaging(
        "/api/journal-entries",
        {
          method: "POST",
          headers: appJsonHeaders(),
          body: JSON.stringify({
            title: "Synthetic B Reflection",
            content: `Owner B distinct entry ${crypto.randomUUID()}`,
            clientRequestId: sharedRequestKey,
          }),
        },
        { expectedOrigin: cfg.baseOrigin, jar: userB.jar, sensitiveValues },
      );
      assert.equal(userBCreate.status, 201);
      const userBEntry = (await userBCreate.json()) as { entry: { id: string } };
      assert.notEqual(userBEntry.entry.id, j1.entry.id);
      journalIdsB.push(userBEntry.entry.id);

      // Cross-account journal API isolation (GET / PATCH / DELETE -> 404)
      const [bReadA, bPatchA, bDeleteA] = await Promise.all([
        safeFetchStaging(
          `/api/journal-entries?id=${encodeURIComponent(j1.entry.id)}`,
          { method: "GET" },
          { expectedOrigin: cfg.baseOrigin, jar: userB.jar, sensitiveValues },
        ),
        safeFetchStaging(
          "/api/journal-entries",
          {
            method: "PATCH",
            headers: appJsonHeaders(),
            body: JSON.stringify({
              id: j1.entry.id,
              title: "Tampered",
              content: "Denied cross-account edit",
              expectedUpdatedAt: j1.entry.updatedAt,
            }),
          },
          { expectedOrigin: cfg.baseOrigin, jar: userB.jar, sensitiveValues },
        ),
        safeFetchStaging(
          `/api/journal-entries?id=${encodeURIComponent(j1.entry.id)}`,
          { method: "DELETE", headers: { origin: cfg.baseOrigin } },
          { expectedOrigin: cfg.baseOrigin, jar: userB.jar, sensitiveValues },
        ),
      ]);
      assert.equal(bReadA.status, 404);
      assert.equal(bPatchA.status, 404);
      assert.equal(bDeleteA.status, 404);

      // 6. Direct PostgREST RLS & anon privilege enforcement on journal_entries and mood_entries
      const [anonJournalRes, anonMoodRes] = await Promise.all([
        safeFetchStaging(
          "/rest/v1/journal_entries?select=id&limit=1",
          { method: "GET", headers: postgrestHeaders(cfg.supabaseAnonKey) },
          { expectedOrigin: cfg.supabaseOrigin, sensitiveValues },
        ),
        safeFetchStaging(
          "/rest/v1/mood_entries?select=id&limit=1",
          { method: "GET", headers: postgrestHeaders(cfg.supabaseAnonKey) },
          { expectedOrigin: cfg.supabaseOrigin, sensitiveValues },
        ),
      ]);
      assert.equal(anonJournalRes.ok, false, "anon role must be denied on journal_entries");
      assert.equal(anonMoodRes.ok, false, "anon role must be denied on mood_entries");

      const moodCreateRes = await safeFetchStaging(
        "/api/mood-entries",
        {
          method: "POST",
          headers: appJsonHeaders(),
          body: JSON.stringify({ mood: "good" }),
        },
        { expectedOrigin: cfg.baseOrigin, jar: userA.jar, sensitiveValues },
      );
      assert.equal(moodCreateRes.status, 201);
      const moodJson = (await moodCreateRes.json()) as { entry: { id: string } };
      moodIdsA.push(moodJson.entry.id);

      const [bPgJournalRead, bPgJournalPatch, bPgJournalDelete, bPgMoodRead, bPgMoodPatch, bPgMoodDelete] =
        await Promise.all([
          safeFetchStaging(
            `/rest/v1/journal_entries?id=eq.${encodeURIComponent(j1.entry.id)}&select=id`,
            { method: "GET", headers: postgrestHeaders(userB.accessToken) },
            { expectedOrigin: cfg.supabaseOrigin, sensitiveValues },
          ),
          safeFetchStaging(
            `/rest/v1/journal_entries?id=eq.${encodeURIComponent(j1.entry.id)}`,
            {
              method: "PATCH",
              headers: postgrestHeaders(userB.accessToken, { Prefer: "return=representation" }),
              body: JSON.stringify({ updated_at: new Date().toISOString() }),
            },
            { expectedOrigin: cfg.supabaseOrigin, sensitiveValues },
          ),
          safeFetchStaging(
            `/rest/v1/journal_entries?id=eq.${encodeURIComponent(j1.entry.id)}`,
            {
              method: "DELETE",
              headers: postgrestHeaders(userB.accessToken, { Prefer: "return=representation" }),
            },
            { expectedOrigin: cfg.supabaseOrigin, sensitiveValues },
          ),
          safeFetchStaging(
            `/rest/v1/mood_entries?id=eq.${encodeURIComponent(moodJson.entry.id)}&select=id`,
            { method: "GET", headers: postgrestHeaders(userB.accessToken) },
            { expectedOrigin: cfg.supabaseOrigin, sensitiveValues },
          ),
          safeFetchStaging(
            `/rest/v1/mood_entries?id=eq.${encodeURIComponent(moodJson.entry.id)}`,
            {
              method: "PATCH",
              headers: postgrestHeaders(userB.accessToken, { Prefer: "return=representation" }),
              body: JSON.stringify({ mood: "low" }),
            },
            { expectedOrigin: cfg.supabaseOrigin, sensitiveValues },
          ),
          safeFetchStaging(
            `/rest/v1/mood_entries?id=eq.${encodeURIComponent(moodJson.entry.id)}`,
            {
              method: "DELETE",
              headers: postgrestHeaders(userB.accessToken, { Prefer: "return=representation" }),
            },
            { expectedOrigin: cfg.supabaseOrigin, sensitiveValues },
          ),
        ]);

      for (const r of [bPgJournalRead, bPgMoodRead]) {
        assert.equal(r.ok, true);
        assert.deepEqual(await r.json(), []);
      }
      for (const r of [bPgJournalPatch, bPgJournalDelete, bPgMoodPatch, bPgMoodDelete]) {
        if (r.ok) {
          assert.deepEqual(await r.json(), []);
        }
      }

      // 7. Export user-target handle masking & omitted internal IDs/keys
      const seedReportRes = await safeFetchStaging(
        "/api/community/reports",
        {
          method: "POST",
          headers: appJsonHeaders(),
          body: JSON.stringify({
            targetType: "user",
            targetId: userB.userId,
            reason: "spam",
            description: "Synthetic staging export redaction check",
          }),
        },
        { expectedOrigin: cfg.baseOrigin, jar: userA.jar, sensitiveValues },
      );
      assert.ok(
        seedReportRes.status === 201 || seedReportRes.status === 409,
        `Unexpected report seed status ${seedReportRes.status}`,
      );

      const exportRes = await safeFetchStaging(
        "/api/account/export",
        { method: "GET" },
        { expectedOrigin: cfg.baseOrigin, jar: userA.jar, sensitiveValues },
      );
      assert.equal(exportRes.status, 200);
      assert.equal(exportRes.headers.get("cache-control"), "private, no-store, max-age=0");
      const exportText = await exportRes.text();
      assert.equal(exportText.includes(sharedRequestKey), false, "Export must omit client_request_id values");
      assert.equal(exportText.includes("client_request_id"), false);
      assert.equal(exportText.includes(userB.userId), false, "Export must redact other member UUIDs");

      const exportJson = JSON.parse(exportText) as {
        communityActivity?: {
          reportsSubmitted?: Array<{ targetType?: string; targetHandle?: string; targetId?: string }>;
        };
      };
      const userTargetReports = (exportJson.communityActivity?.reportsSubmitted ?? []).filter(
        (r) => r.targetType === "user",
      );
      assert.ok(userTargetReports.length >= 1, "Export verification requires at least one user-target report");
      for (const report of userTargetReports) {
        assert.equal(typeof report.targetHandle, "string");
        assert.ok((report.targetHandle ?? "").length > 0);
        assert.equal("targetId" in report, false, "Export must omit raw targetId on user reports");
      }

      // 8. Community feed & support circle search positive baselines & zero private canary leak
      // Never place private canary tokens in query strings; send non-private search token instead.
      const [communityRes, circlesSearchRes] = await Promise.all([
        safeFetchStaging(
          "/api/community/posts?limit=15&offset=0",
          { method: "GET" },
          { expectedOrigin: cfg.baseOrigin, jar: userB.jar, sensitiveValues },
        ),
        safeFetchStaging(
          "/api/support-circles?search=support",
          { method: "GET" },
          { expectedOrigin: cfg.baseOrigin, jar: userB.jar, sensitiveValues },
        ),
      ]);
      assert.equal(communityRes.status, 200);
      assert.equal(circlesSearchRes.status, 200);
      const communityText = await communityRes.text();
      const circlesText = await circlesSearchRes.text();
      const communityJson = JSON.parse(communityText) as { posts?: unknown };
      const circlesJson = JSON.parse(circlesText) as { directory?: unknown };
      assert.equal(Array.isArray(communityJson.posts), true);
      assert.equal(Array.isArray(circlesJson.directory), true);

      for (const payload of [communityText, circlesText]) {
        assert.equal(payload.includes(privateCanaryTitle), false);
        assert.equal(payload.includes(privateCanaryBody), false);
        assert.equal(payload.includes(unkeyedContent), false);
        assert.equal(payload.includes(sharedRequestKey), false);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      throw new Error(redactForAssertion(msg, sensitiveValues));
    } finally {
      // Safe fixture cleanup strictly by verified IDs created in this test run.
      if (userA) {
        for (const id of journalIdsA) {
          await safeFetchStaging(
            `/api/journal-entries?id=${encodeURIComponent(id)}`,
            { method: "DELETE", headers: { origin: cfg.baseOrigin } },
            { expectedOrigin: cfg.baseOrigin, jar: userA.jar, sensitiveValues },
          ).catch(() => null);
        }
        for (const id of moodIdsA) {
          await safeFetchStaging(
            `/api/mood-entries?id=${encodeURIComponent(id)}`,
            { method: "DELETE", headers: { origin: cfg.baseOrigin } },
            { expectedOrigin: cfg.baseOrigin, jar: userA.jar, sensitiveValues },
          ).catch(() => null);
        }
      }
      if (userB) {
        for (const id of journalIdsB) {
          await safeFetchStaging(
            `/api/journal-entries?id=${encodeURIComponent(id)}`,
            { method: "DELETE", headers: { origin: cfg.baseOrigin } },
            { expectedOrigin: cfg.baseOrigin, jar: userB.jar, sensitiveValues },
          ).catch(() => null);
        }
      }
    }
  },
);
