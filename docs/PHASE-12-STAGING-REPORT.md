# KALMA — Phase 12 Prompt 1: Staging Verification & Migration Readiness Report

**Date:** `2026-12-18`  
**Target Repository:** `foundrylore-tech/Mental-health-application`  
**Baseline:** `main` (`82e2b685fe1a82301831c684215c6165baa2ef3f`) + PR #12 sign-out confirmation (`171c7199bce483616041c995726b78c7e22925c9`)  

---

## 1. Executive Summary & Release Readiness

| Gate | Status | Summary |
| --- | --- | --- |
| **Local Typecheck, Lint, Unit & Build** | **PASS** | `tsc --noEmit`, `eslint .`, Vitest (**22 files, 118 tests**), Node pure suites (**16 passed, 1 explicit `NOT RUN` skip**), `npm run build`, `npm run cf:build`, and asset hygiene all pass after final edits. |
| **Live Two-Account Disposable Staging** | **NOT RUN (Opt-In Pending)** | `tests/phase11-two-account-staging.node.ts` visibly reports `NOT RUN` with zero network calls when staging env vars are absent. Requires owner execution in Codespaces/staging against a disposable Supabase + Worker target. |
| **Live Migration Execution (`supabase-phase11-journal-retry.sql`)** | **PENDING OWNER APPLY** | SQL script audited and safe/additive/idempotent; must be applied to staging first, then production before deploying code sending `clientRequestId`. |
| **Public Registration Gate** | **CLOSED (`"false"`)** | `AUTH_SIGNUP_ENABLED` remains `"false"` in `wrangler.jsonc`. |

---

## 2. Hardening & Audit Changes (Prompt 1)

1. **Migration Audit & Corrected Preflight Instructions (`docs/PHASE-11-JOURNAL-RETRY.md`, `docs/PHASE-11-ACCEPTANCE.md`):**
   - Historical migration SQL files and `docs/supabase-phase11-journal-retry.sql` remain unmodified.
   - `public.journal_entries` retains owner-only RLS (`auth.uid() = user_id` `TO authenticated`) and `REVOKE ALL ... FROM anon`; no service role bypass is used by journal routes.
   - Preflight instructions explicitly check `information_schema.columns` for `client_request_id` **first** and **skip duplicate-key query #3 on initial install** when the column does not exist yet.
2. **Fail-Closed Missing Schema Handling (`src/app/api/journal-entries/route.ts`):**
   - Keyed `POST /api/journal-entries` detects PostgreSQL `42703` / PostgREST `PGRST204` schema-missing errors and returns `503` (`"Journal saving is temporarily paused during a database update. Please try again shortly."`) with zero unkeyed fallback inserts and zero column/schema disclosure.
   - `journal-autosave` preserves the active draft, `pendingCreateSnapshot`, and `clientRequestId` across `503` responses with auto-retry paused until manual retry after migration completes.
3. **PR #12 Sign-Out Edge-Case Hardening (`src/app/api/auth/sign-out/route.ts`, `src/lib/auth/sign-out-client.ts`, `src/components/layout/sign-out-button.tsx`):**
   - `POST /api/auth/sign-out` handles already-expired/missing provider sessions (`AuthSessionMissingError`, `session_not_found`, `refresh_token_not_found`, `user_not_found`) deliberately by calling `supabase.auth.signOut({ scope: "local" })` to clear local auth cookies and returning `200 { ok: true }` (`Cache-Control: private, no-store, max-age=0`).
   - Transport/retryable errors (`AuthRetryableFetchError`, `5xx`, thrown errors) still fail closed at `503` without clearing client drafts or returning `ok: true`.
   - `SignOutButton` calls `executeConfirmedSignOut`: failed `503` leaves private drafts & state untouched; confirmed `200` clears state via `clearPrivateStateOnSignOut()` and performs full navigation (`window.location.replace("/sign-in")`).
4. **Upgraded `@supabase/ssr`-Aligned Two-Account Staging Harness (`src/lib/testing/staging-harness.ts`, `tests/phase11-two-account-staging.node.ts`):**
   - Replaces manual cookie serialization with `InMemoryCookieJar` wired directly to real `@supabase/ssr` (`createServerClient` + live `POST /api/auth/sign-in` `Set-Cookie` headers), accurately supporting `base64-` chunked `.0`/`.1` cookies, refreshes, and `Max-Age=0` removals.
   - Enforces `CONFIRM_DISPOSABLE_STAGING=YES`, strict HTTPS origin validation, explicit `STAGING_ALLOWED_HOST` + `STAGING_ALLOWED_SUPABASE_REF` allowlists, explicit rejection of `mental-health-application.kcom.workers.dev` and forbidden production refs, redirect non-forwarding (`redirect: "manual"`), and redaction of emails/tokens/cookies/keys/canaries in failures.
   - Tests concurrent same-key creates, `409 CREATE_CONFLICT` non-disclosure, `BEFORE UPDATE` trigger immutability across `PATCH`, unkeyed compatibility, cross-owner `404` & PostgREST RLS (`anon` + User B denied on `journal_entries` and `mood_entries`), user-target export `targetHandle` masking & `client_request_id` stripping (seeding a synthetic user-target report if absent), and Community/Support Circle feed/search exclusions without private tokens in URLs — cleaning up created journal/mood fixtures by verified ID in `finally` without touching accounts or database restores.

---

## 3. Owner Staging & Migration Runbook (Android / GitHub Codespaces)

> **Never pass production URLs, production Supabase project refs, or real user accounts. Do not paste secrets into chat.**

### Step A — Verify Staging Target & Back Up First (If Non-Empty)
1. Confirm `AUTH_SIGNUP_ENABLED` is `"false"` in `wrangler.jsonc` and the target Worker's dashboard settings (`keep_vars: true`).
2. Before modifying any live database, follow `docs/BACKUP-AND-DISASTER-RECOVERY.md` for an encrypted off-site 3-file backup (`roles.sql`, `schema.sql`, `data.sql`).

### Step B — Preflight & Apply Migration in **Staging** Supabase SQL Editor
Run these read-only checks **in order**:
1. Check whether `client_request_id` already exists:
   ```sql
   SELECT column_name, data_type, is_nullable
   FROM information_schema.columns
   WHERE table_schema = 'public'
     AND table_name = 'journal_entries'
     AND column_name = 'client_request_id';
   ```
2. Run preflight checks #1 and #2 from `docs/supabase-phase11-journal-retry.sql` (`relrowsecurity` enabled and owner-only `pg_policies`).
3. **Only if step 1 returned a row** (re-apply check), run preflight query #3 (`GROUP BY user_id, client_request_id HAVING count(*) > 1`). Skip query #3 on first install.
4. Execute the `BEGIN; ... COMMIT;` migration block in `docs/supabase-phase11-journal-retry.sql`, then run both post-apply read-only queries (`information_schema.columns` + `pg_indexes`).

### Step C — Run Opt-In Two-Account Staging Harness (GitHub Codespaces Terminal)
Export isolated disposable staging settings locally inside your terminal session, then run:
```bash
export CONFIRM_DISPOSABLE_STAGING=YES
export STAGING_BASE_URL=https://<your-staging-worker>.workers.dev
export STAGING_ALLOWED_HOST=<your-staging-worker>.workers.dev
export STAGING_SUPABASE_URL=https://<disposable-staging-ref>.supabase.co
export STAGING_ALLOWED_SUPABASE_REF=<disposable-staging-ref>
export STAGING_SUPABASE_ANON_KEY=<disposable-staging-anon-key>
export STAGING_USER_A_EMAIL=<synthetic-user-a-email>
export STAGING_USER_A_PASSWORD=<synthetic-user-a-password>
export STAGING_USER_B_EMAIL=<synthetic-user-b-email>
export STAGING_USER_B_PASSWORD=<synthetic-user-b-password>
# Optional safeguard if production ref is known in env:
# export STAGING_FORBIDDEN_PROD_REF=<prod-supabase-ref>

npx --yes tsx --test tests/phase11-two-account-staging.node.ts
```

### Step D — Safe Rollback Order (If Needed After Deploy)
1. Roll back the Cloudflare Worker deployment to the prior build first (`wrangler rollback` or Cloudflare Dashboard -> Deployments). Existing encrypted entries remain readable.
2. Only after application rollback (and only if schema removal is desired), run the commented rollback block in `docs/supabase-phase11-journal-retry.sql` (`DROP TRIGGER`, `DROP FUNCTION`, `DROP INDEX`, `DROP COLUMN IF EXISTS client_request_id`). All journal rows and encrypted payloads are preserved.

---

## 4. Verification Summary & CI Parity

| Check | Exact Command | Outcome | Notes |
| --- | --- | --- | --- |
| TypeScript | `npm run typecheck` | **Passed (`0`)** | `tsc --noEmit` |
| ESLint | `npm run lint` | **Passed (`0`)** | `eslint .` |
| Vitest Unit & API Suite | `npm run test` | **Passed (`0`)** | **22 test files, 118/118 tests passed** (includes staging harness validation/SSR cookie/redaction tests, `42703`/`PGRST204` missing-schema `503` tests, PR #12 expired/retryable sign-out tests, `static-asset-guard`) |
| All `node:test` Suites | `npx --yes tsx --test tests/phase9-pure.node.ts tests/phase10-ux-pure.node.ts tests/phase11-journal-retry.node.ts tests/phase11-mobile-journal.node.ts tests/phase11-two-account-staging.node.ts` | **16 Passed, 1 `NOT RUN` Skip (`0`)** | Staging harness visibly reported `NOT RUN` with zero remote requests |
| Next.js Production Build | `NODE_ENV=production npm run build` | **Passed (`0`)** | Static/SSG/Dynamic routes built cleanly |
| Cloudflare Worker Build | `NODE_ENV=production npm run cf:build` | **Passed (`0`)** | `.open-next/worker.js` + `.open-next/assets` built cleanly |
| Asset Hygiene | `find public .open-next/assets -maxdepth 4 -type f \| sort` + `static-asset-guard.test.ts` | **Passed (`0`)** | `public/` contains only `public/_headers`; zero `.md` or temporary assets |

**CI vs. Local Coverage Note:** `.github/workflows/ci.yml` executes `npm run test` plus `npx --yes tsx --test tests/phase9-pure.node.ts`. All new Phase 12 regression tests live in `src/**/*.test.ts` so standard PR CI automatically executes them, while owners run the explicit 5-file Node list or staging opt-in harness in Codespaces when ready.
