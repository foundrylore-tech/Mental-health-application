# KALMA — Phase 11 Acceptance Report & Owner Rollout Checklist

**Date:** `2026-12-17`  
**Target Repository:** `foundrylore-tech/Mental-health-application`  
**Phase Scope:** Phase 11 Prompts 1–3 (Idempotent Journal Create Retry, Mobile Unsaved-Writing Navigation Guard, Combined Acceptance & Two-Account Isolation)  

---

## 1. Release Status & Git Snapshot Disclosure

| Readiness Tier | Honest Status | Scope & Limits |
| --- | --- | --- |
| **Implemented & Locally Verified** | **YES — Ready for PR / Repository Review** | All TypeScript, ESLint, Vitest (`21` files, `110` tests), Node pure suites (`16` passed + `1` explicit staging `NOT RUN` skip), production Next.js & OpenNext Cloudflare builds, dependency audit (`0` high/critical), SQL migration checks, and asset hygiene checks pass after final edits with `AUTH_SIGNUP_ENABLED="false"`. |
| **Live Multi-User Staging & Physical Mobile** | **NOT RUN — Owner / Staging Pending** | Live two-account staging harness (`tests/phase11-two-account-staging.node.ts`) reports **`NOT RUN`** without `CONFIRM_DISPOSABLE_STAGING=YES` + isolated `STAGING_*` env vars. Live Supabase SQL execution and physical iOS/Android authenticated `/journal` checks are **not** run in this container. |
| **Public Launch Authorization** | **NO-GO (Closed Registration Only)** | Keep `AUTH_SIGNUP_ENABLED="false"` in both `wrangler.jsonc` and Cloudflare Dashboard until migration, two-account staging verification, Free-plan off-site backup + disposable restore rehearsal, and legal/DPO/moderation gates in `docs/PHASE-10-OWNER-RELEASE-CHECKLIST.md` pass. |

### Repository & PR #11 Dependency Disclosure
- **Git Metadata Check (`test -d .git`):** `NO_GIT_REPO` (non-Git snapshot workspace; no branch, commit SHA, push, deploy, or GitHub PR was created from this environment).
- **PR #11 (`257a9841057fd69af44d6901a6238b84b851d1dc` / Safe Retry & Calm HTTP Mapping) Preserved:** Confirmed `src/lib/http-error.ts` (`503` -> `"This service is temporarily paused right now. Please try again shortly."`), paused automatic retries after unconfirmed `POST` creates (`src/components/app/journal-autosave.ts`), and clean `src/lib/ux-helpers.test.ts` assertions remain intact alongside Phase 11 changes. When applying this snapshot on a branch from `origin/main`, ensure PR #11 is already merged on `main` (or rebase cleanly so duplicate edits are avoided).
- **Protected Files Verified Untouched:** `wrangler.jsonc` (`"AUTH_SIGNUP_ENABLED": "false"`, `"keep_vars": true`), `open-next.config.ts`, `src/db/index.ts`, `src/lib/runtime-env.ts`, `src/lib/auth/server.ts`, `.github/workflows/ci.yml`, `drizzle/*`, and historical `docs/supabase-*.sql` files.

---

## 2. Complete Phase 11 File Inventory

### Database & Documentation
- `docs/supabase-phase11-journal-retry.sql` *(new)* — Additive, idempotent migration adding nullable `client_request_id uuid`, partial unique index `journal_entries_user_client_request_idx`, and immutable `BEFORE UPDATE` trigger on `public.journal_entries`.
- `docs/PHASE-11-JOURNAL-RETRY.md` *(new)* — Phase 11.1 design, rollout order, and API contract.
- `docs/PHASE-11-MOBILE-JOURNAL.md` *(new)* — Phase 11.2 navigation guard, urgent help tab safety, browser Back limitation, and mobile coverage notes.
- `docs/PHASE-11-ACCEPTANCE.md` *(new — this report)*.

### Application Code
- `src/app/api/journal-entries/route.ts` *(modified)* — Strict optional UUID `clientRequestId`, authenticated owner-scoped `23505` replay (`200`) / mismatch rejection (`409 CREATE_CONFLICT`), no unkeyed fallback, zero `client_request_id` exposure.
- `src/components/app/journal-autosave.ts` *(modified)* — In-memory `clientRequestId`, original snapshot replay + follow-up `PATCH`, title-only draft detection (`needs-content`, `dirty: true`), awaited concurrent `saveNow()` (`activeSavePromise` + `queuedManual`).
- `src/lib/navigation-guard.ts` *(new)* — Pure dirty-state, link-interception, modifier/new-tab preservation, and leave-dialog copy rules.
- `src/components/layout/navigation-guard.tsx` *(new)* — `NavigationGuardProvider`, `useNavigationGuard`, and `<GuardedLink>`.
- `src/components/layout/app-shell.tsx`, `app-nav.tsx`, `logo.tsx` *(modified)* — Guarded SPA navigation inside authenticated shell.
- `src/components/layout/sign-out-button.tsx`, `src/components/app/account-privacy-controls.tsx` *(modified)* — Immediate private state cleanup on explicit sign-out and account deletion.
- `src/components/layout/urgent-help.tsx` *(modified)* — Opens `/support` & `/support/urgent` in a new tab when unsaved changes exist so writing stays intact without requiring a save.
- `src/app/(app)/journal/page.tsx` *(modified)* — User-keyed `<JournalWorkspace key={current.user.id} />`.
- `src/components/app/journal-workspace.tsx` *(modified)* — Unified accessible `Stay` / `Save and leave` / `Discard` confirmation modal, focus return, urgent-help tab safety, and sign-out disposal.

### Tests
- `src/app/api/journal-entries/route.test.ts` *(modified)* — Replay, concurrency, `409` non-disclosure, cross-owner key isolation, absent-key compatibility, malformed UUID rejection, no unkeyed fallback.
- `src/components/app/journal-autosave.test.ts` *(modified — 13 tests)* — Lost response + edits + manual retry, stale callback rejection, title-only draft protection, concurrent `saveNow()` wait, `409` conflict, subscription remount & account reset sequence.
- `src/app/api/account/account.test.ts` *(modified)* — Verifies `client_request_id` excluded from export and `targetId` masked to `targetHandle`.
- `src/lib/navigation-guard.test.ts` *(new — 3 tests)* — Exercises mobile navigation guard & dialog copy under normal `npm run test` (CI Vitest).
- `src/lib/security/static-asset-guard.test.ts` *(modified)* — Recursively verifies `public/` and built `.open-next/assets/` contain zero `.md` or internal AI Studio prompt artifacts.
- `tests/phase11-journal-retry.node.ts` *(new — 3 tests)*, `tests/phase11-mobile-journal.node.ts` *(new — 5 tests)*, `tests/phase11-two-account-staging.node.ts` *(new — opt-in two-account staging harness, defaults cleanly to `NOT RUN`)*.

---

## 3. Verification Executed (Commands, Exact Outcomes & CI Differences)

All checks ran locally in `/app/applet` after final code/test edits:

| Check | Exact Command | Outcome | Notes |
| --- | --- | --- | --- |
| Frozen Dependency Install | `bun install --frozen-lockfile` | **Passed (`0`)** | `765` installs checked across `952` packages (`0` mutations). |
| TypeScript | `npm run typecheck` | **Passed (`0`)** | `tsc --noEmit` — zero errors. |
| ESLint | `npm run lint` | **Passed (`0`)** | `eslint .` — zero errors/warnings. |
| Vitest Unit & API Suite | `npm run test` | **Passed (`0`)** | **21 test files, 110/110 tests passed** (covers retry, navigation guard, 503 mapping, two-user API/RLS mocks, export redaction, asset hygiene). |
| CI `node:test` Parity Run (Phase 9 + Phase 10) | `npx --yes tsx --test tests/phase9-pure.node.ts tests/phase10-ux-pure.node.ts` | **Passed (`0`)** | **9/9 tests passed** (`6` Phase 9 + `3` Phase 10 UX pure tests). |
| Full Node Pure + Opt-In Staging Harness | `npx --yes tsx --test tests/phase9-pure.node.ts tests/phase10-ux-pure.node.ts tests/phase11-journal-retry.node.ts tests/phase11-mobile-journal.node.ts tests/phase11-two-account-staging.node.ts` | **16 Passed, 1 `NOT RUN` Skip (`0`)** | Phase 11 live staging harness visibly skipped (`NOT RUN: set CONFIRM_DISPOSABLE_STAGING=YES...`). |
| Next.js Production Build | `NODE_ENV=production npm run build` | **Passed (`0`)** | All static/SSG/dynamic routes compiled cleanly. |
| OpenNext Cloudflare Build | `NODE_ENV=production npm run cf:build` | **Passed (`0`)** | `.open-next/worker.js` and `.open-next/assets` generated cleanly. |
| Dependency Security Audit | `bun audit --audit-level=high` | **Passed (`0`)** | `0` vulnerabilities at high/critical (`825` audited; `2` below high threshold). |
| CI SQL & Secret Hygiene + Built Assets | `test -f docs/supabase-rls-schema.sql && test -f docs/supabase-post-phase8-fixes.sql && test -f docs/supabase-phase11-journal-retry.sql && ...` + `find public .open-next/assets` + `static-asset-guard.test.ts` | **Passed (`0`)** | `public/` contains only `public/_headers`; `.open-next/assets` contains zero `.md` or internal AI Studio artifacts. |
| Headless Chromium Public Smoke | `playwright-cli` on `http://localhost:3000` (`360x844`, `390x844`, `1440x900`) | **Passed (`0`)** | Verified `/`, `/design-system` modal & UrgentHelp sheet, `/support/urgent`, and unauthenticated `/journal` -> `/sign-in` redirect (`0` console errors, `0` overflow). Authenticated `/journal` live UI was **not** run without staging login. |

### CI vs. Local Test Coverage Difference
- `.github/workflows/ci.yml` line 46 currently executes **only** `npx --yes tsx --test tests/phase9-pure.node.ts` for `node:test`, while `npm run test` executes all `src/**/*.test.ts` Vitest files. Because workflow files must remain untouched per `AGENTS.md`, critical Phase 10 and Phase 11 scenarios (`http-error` 503 mapping, `navigation-guard`, `journal-autosave` retry/conflict/remount, `route.test.ts` idempotency, `account.test.ts` export stripping, and `static-asset-guard.test.ts`) were explicitly covered inside Vitest (`src/**/*.test.ts`) so standard CI `npm run test` executes them automatically on every PR.

---

## 4. Rollout Sequence, Compatibility & Safe Rollback

1. **Pre-Migration Free-Plan Backup Prerequisites (`docs/BACKUP-AND-DISASTER-RECOVERY.md`)**:
   - Confirm `AUTH_SIGNUP_ENABLED` is `"false"` in `wrangler.jsonc` AND Cloudflare Dashboard (`keep_vars: true`).
   - Because Supabase Free plan lacks automated daily snapshots/PITR, execute a manual encrypted off-site 3-file backup (`roles.sql`, `schema.sql`, `data.sql` via `supabase db dump`, separate from `JOURNAL_ENCRYPTION_KEY`) **before** applying migrations to live data.
   - Staging restore/decryption drills must use a **separate disposable Supabase project** (`STAGING_*`) — never restore over production.
2. **Step 1 — Apply Database Migration First (`docs/supabase-phase11-journal-retry.sql`)**:
   - First check whether the column exists using the post-apply `information_schema.columns` query. On a first install, skip preflight query 3 (which references `client_request_id`) if the column is absent. Run the remaining preflight read-only queries at top of `docs/supabase-phase11-journal-retry.sql`, apply `BEGIN; ... COMMIT;` block in Supabase SQL Editor, then run the post-apply read-only verification queries (`client_request_id` nullable `uuid`, partial unique index `journal_entries_user_client_request_idx`).
   - **Backward Compatibility:** Nullable `client_request_id` + `WHERE client_request_id IS NOT NULL` leaves Phase 10 app traffic (which omits `client_request_id`) running cleanly without downtime.
3. **Step 2 — Deploy Phase 11 Application Build**:
   - Merge PR to `main` (auto-deploys Cloudflare Worker `mental-health-application`).
4. **Safe Entry-Preserving Rollback**:
   - **Roll back app deployment first** (`wrangler rollback` / Cloudflare Dashboard -> Deployments -> Rollback). Existing entries created by Phase 11 remain valid and readable because Phase 10 ignores `client_request_id` and preserves the same AES-256-GCM encryption format.
   - **Only after app rollback** (and only if schema cleanup is truly desired), run the optional rollback block inside `docs/supabase-phase11-journal-retry.sql` (`DROP TRIGGER`, `DROP FUNCTION`, `DROP INDEX`, `DROP COLUMN IF EXISTS client_request_id`) — this drops only the retry key column/index and **preserves all journal entry rows, titles, ciphertexts, and timestamps**.

---

## 5. Short Owner Acceptance Checklist

- [ ] **Git & PR Review:** Create a branch from latest `origin/main` (verify PR #11 merge status first to avoid duplicate edits), apply these Phase 11 files, open **one focused PR against `main`**, and verify all GitHub CI checks pass.
- [ ] **Pre-Apply Backup (Free Plan):** Run manual encrypted 3-file `supabase db dump` (`roles.sql`, `schema.sql`, `data.sql`) and save off-site checksummed archive separately from `JOURNAL_ENCRYPTION_KEY`.
- [ ] **Apply SQL Migration:** Manually run `docs/supabase-phase11-journal-retry.sql` in **staging** Supabase SQL Editor first (then production when approved), verifying RLS + partial unique index via the read-only queries in the SQL file.
- [ ] **Run Live Two-Account Staging Harness (Disposable Staging Only):** Export `CONFIRM_DISPOSABLE_STAGING=YES` and isolated `STAGING_*` env vars (synthetic Account A & B) and run:
  `npx --yes tsx --test tests/phase11-two-account-staging.node.ts`
- [ ] **Live Mobile Manual Pass & Sign-Out Verification:** On staging mobile browser (iOS Safari / Android Chrome), verify title-only draft protection, `Save and leave` mid-POST, `Stay` focus return, `Need help now?` new-tab launch without losing text, and immediate draft clearing on Sign Out.
- [ ] **Verify Cloudflare Dashboard & Keep Registration Closed:** Confirm `AUTH_SIGNUP_ENABLED` remains `"false"` in Cloudflare Dashboard (`keep_vars: true`) and finish remaining Gate 6–8 items in `docs/PHASE-10-OWNER-RELEASE-CHECKLIST.md` before any public registration change.
