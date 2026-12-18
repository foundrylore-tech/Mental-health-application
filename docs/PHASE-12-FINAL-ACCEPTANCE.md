# KALMA — Phase 12 Final Acceptance Report (Closed-Registration Release Candidate)

**Date:** `2026-12-18`  
**Target Repository:** `foundrylore-tech/Mental-health-application`  
**Baseline Referenced:** Phase 11 `main` (`82e2b685fe1a82301831c684215c6165baa2ef3f`) + PR #12 sign-out confirmation fix (`171c7199bce483616041c995726b78c7e22925c9`)  
**Release Recommendation:** **Closed-Registration Release Candidate (`NO-GO` for Public Launch; keep `AUTH_SIGNUP_ENABLED="false"`)**

---

## 1. Repository, Snapshot & Diff Inventory

- **Workspace Git State (`test -d .git`):** **`NO_GIT_REPO`** — this workspace is a non-Git snapshot without local `.git` metadata. No Git commit, branch, push, merge, pull request, Cloudflare deploy, or remote Supabase migration was executed from this environment.
- **PR #12 Sign-Out Fix Preserved:** `src/app/api/auth/sign-out/route.ts`, `src/lib/auth/sign-out-client.ts`, `src/components/layout/sign-out-button.tsx`, and `src/lib/auth/phase3.test.ts` are intact and verified passing (expired/missing provider sessions clear local cookies cleanly; transport errors fail closed at `503` without clearing unsaved drafts).
- **Protected Core Files Untouched (`AGENTS.md` Rules 2 & 5):** `wrangler.jsonc` (`"AUTH_SIGNUP_ENABLED": "false"`, `"keep_vars": true`), `open-next.config.ts`, `src/db/index.ts`, `src/lib/runtime-env.ts`, `src/lib/auth/server.ts`, `.github/workflows/ci.yml`, `drizzle/*`, historical `docs/supabase-*.sql` files, and zero `[...all]` Better Auth API handler.

### Files Added or Modified Across Phase 12 (Prompts 1–3)
| Prompt | Path | Change Summary |
| --- | --- | --- |
| **1** | `docs/PHASE-11-JOURNAL-RETRY.md`, `docs/PHASE-11-ACCEPTANCE.md` | First-install preflight clarification (skip query #3 until `client_request_id` exists) |
| **1** | `docs/PHASE-12-STAGING-REPORT.md` | Staging verification & migration readiness report |
| **1** | `src/app/api/journal-entries/route.ts`, `route.test.ts` | Fail-closed `503` on missing retry column (`42703`/`PGRST204`) with zero unkeyed fallback |
| **1** | `src/components/app/journal-autosave.ts`, `journal-autosave.test.ts` | Preserves draft & `clientRequestId` cleanly across `503` schema pauses |
| **1** | `src/lib/testing/staging-harness.ts`, `src/lib/testing/staging-harness.test.ts`, `tests/phase11-two-account-staging.node.ts` | `@supabase/ssr` cookie jar, strict disposable staging host/ref guards, redaction, two-account isolation coverage |
| **2** | `docs/supabase-phase12-moderation-hardening.sql` | Additive idempotent SQL hardening: cross-circle `circle_member` validation + `FOR UPDATE` closed-report locking + `SECURITY DEFINER SET search_path` |
| **2** | `src/lib/community/moderation-helpers.ts`, `moderation-helpers.test.ts`, `tests/phase12-moderation-pure.node.ts` | Shared action-target validators, closed-report action builders, `409 Conflict` RPC error mapper |
| **2** | `src/app/api/moderation/actions/route.ts`, `src/app/api/support-circles/[circleId]/moderation/route.ts`, `community.test.ts`, `support-circles.test.ts` | Enforced action-target pairing, `409` concurrency mapping, and cross-circle UUID regression tests |
| **2** | `src/components/app/moderation-dashboard.tsx`, `support-circle-moderation-panel.tsx`, `support-circle-members-panel.tsx`, `support-circle-dialogs.tsx` | High-impact `ConfirmActionDialog` gates, closed-report guards, tab loading/retry alerts, `h-11` selects, `CircleReportDialog` target reset + `tel:911`/`tel:1553` crisis links |
| **2** | `docs/PHASE-12-MODERATION-REPORT.md` | Peer-support, moderation RBAC/RLS & mobile safety report |
| **3** | `docs/PHASE-12-FINAL-ACCEPTANCE.md`, `docs/PHASE-12-OWNER-HANDOFF.md` | Final closed-beta release-candidate acceptance and concise phone-friendly owner handoff |

---

## 2. CI-Equivalent Verification Results (Exact Commands & Counts)

All checks ran locally in `/app/applet` after removing temporary prompt markdown files from `public/` (`public/` contains only `public/_headers`):

| Gate | Exact Command | Outcome | Exact Count / Detail |
| --- | --- | --- | --- |
| **Frozen Install** | `bun install --frozen-lockfile` | **PASS (`0`)** | Lockfile verified cleanly against `bun.lock` |
| **TypeScript** | `npm run typecheck` | **PASS (`0`)** | `tsc --noEmit` — `0` errors |
| **ESLint** | `npm run lint` | **PASS (`0`)** | `eslint .` — `0` errors / warnings |
| **Vitest Suite** | `npm run test` | **PASS (`0`)** | **`23` test files, `125/125` tests passed** |
| **CI Node Suite** | `npx --yes tsx --test tests/phase9-pure.node.ts` | **PASS (`0`)** | **`6/6` tests passed** |
| **All Node Suites** | `npx --yes tsx --test tests/*.node.ts` | **PASS (`0`)** | **`19` passed, `0` failed, `1` explicit `NOT RUN` skip** (`tests/phase11-two-account-staging.node.ts` skipped cleanly when `CONFIRM_DISPOSABLE_STAGING` unset) |
| **Next.js Prod Build** | `NODE_ENV=production npm run build` | **PASS (`0`)** | All static, SSG (`/legal/*`), and dynamic routes built |
| **Cloudflare Worker Build** | `NODE_ENV=production npm run cf:build` | **PASS (`0`)** | `.open-next/worker.js` and `.open-next/assets` generated |
| **Static Asset Guard** | `npx vitest run src/lib/security/static-asset-guard.test.ts` + `find public .open-next/assets -type f \| sort` | **PASS (`0`)** | `public/` contains only `public/_headers`; `.open-next/assets/` contains zero `.md` or internal prompt artifacts |
| **Dependency Audit** | `bun audit --audit-level=high` | **PASS (`0`)** | `825` packages checked, `0` high/critical vulnerabilities (`2` below high threshold) |
| **SQL & Secret Checks** | `test -f docs/supabase-*.sql` + `! grep -rnE 'SUPABASE_SERVICE_ROLE_KEY\s*=\s*["'\''][a-zA-Z0-9._-]{20,}' src` | **PASS (`0`)** | Core + Phase 11 + Phase 12 SQL scripts present; zero hardcoded service keys in `src/` |
| **Local Browser Smoke** | `playwright-cli` on `http://localhost:3000` (`360x800`, `390x844`) | **PASS (Public / Redirects)** | `/`, `/get-started`, `/sign-in`, `/support`, `/support/urgent`, `/legal/{privacy,terms,community-guidelines,disclaimer}`, `/design-system`: `0px` horizontal overflow, visible `"Need help now?"`, `48px` `tel:911`/`1553` links, draft legal banners, signed-out redirects (`/journal`, `/more`, `/moderation`, `/support-circles` -> `/sign-in`), `Tabs` `ArrowRight`, `ContentWarning` reveal, `Dialog` `Escape` focus return, `0` console errors/warnings |

### Security Control Regression Confirmation
- **Sign-out (PR #12):** Confirmed `200` cleanup on expired sessions and `503` fail-closed draft preservation on transport error.
- **Journal Duplicate Protection:** Confirmed `clientRequestId` UUID `23505` replay (`200`), payload mismatch rejection (`409 CREATE_CONFLICT`), and fail-closed `503` on missing `client_request_id` column (`42703`/`PGRST204`).
- **Export Redaction:** Confirmed `GET /api/account/export` strips `client_request_id`, excludes raw `ciphertext`/`iv`/`auth_tag`, masks `user` community report `targetId` to `targetHandle`, and fails closed (`503`/`500`) if keys are absent or decryption fails.
- **Consent Recording:** Confirmed `/api/onboarding` enforces `age18`, `terms`, `privacy`, `guidelines` and inserts versioned `user_consents` records (`draft-2026-12-12`); `/legal/*` pages retain draft notices.
- **Rate-Limiter Failure:** Confirmed `checkRateLimit` fails closed (`status: "unavailable"` -> HTTP `503`) in production when Postgres/Hyperdrive or HMAC secret is missing or fails.
- **Moderation & Urgent Help:** Confirmed Phase 12 action-target validation, `409` concurrency status mapping, high-impact confirmations, and clickable `911`/`1553` crisis routing across `/support/urgent`, `/support`, header/footer exits, and `CircleReportDialog`.

---

## 3. SQL Migration Status, Auto-Deploy Risk & Execution Order

### Current Live Database Status
- **Phase 11 SQL (`docs/supabase-phase11-journal-retry.sql`):** **`UNKNOWN` on live Supabase** (must be treated as **not applied** until confirmed via Supabase SQL Editor read-only check).
- **Phase 12 SQL (`docs/supabase-phase12-moderation-hardening.sql`):** **`NOT APPLIED`** (introduced in Prompt 2; not executed remotely).

### Exact Authoritative Migration Order (Manual Owner Execution — Never Run Destructive SQL)
If provisioning a fresh isolated **staging** project, execute Historical Orders 1–7 from `docs/PRODUCTION-DATABASE-MIGRATION-PLAN.md` (`supabase-rls-schema.sql` -> `supabase-phase6-community.sql` -> `supabase-phase6-hardening.sql` -> `supabase-phase7-support-circles.sql` -> `supabase-phase7-access-correction.sql` -> `supabase-phase8-activities.sql` -> `supabase-post-phase8-fixes.sql`, plus `public.api_rate_limits` if not present). For an existing environment already at Post-Phase 8:
1. **Order 8 — `docs/supabase-phase11-journal-retry.sql` (First-Install Preflight Caveat):**
   - Run `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'journal_entries' AND column_name = 'client_request_id';` **first**.
   - If no row is returned (initial install), **skip preflight query #3** (which selects `client_request_id`), run preflight queries #1–#2 (`relrowsecurity` and `pg_policies`), run `BEGIN; ... COMMIT;`, then run the two post-apply verification queries.
2. **Order 9 — `docs/supabase-phase12-moderation-hardening.sql`:**
   - Run in staging Supabase SQL Editor after Order 8, then verify `submit_circle_report` and `perform_*moderation_action` execute grants.

### Prioritized Action Because `main` Auto-Deploys to Cloudflare Workers
Merging to `main` triggers automatic Cloudflare Workers deployment (`npx opennextjs-cloudflare deploy`). If Phase 11/12 code deploys while `docs/supabase-phase11-journal-retry.sql` is **missing** on production:
1. **Expected Safe Failure Mode:** New `POST /api/journal-entries` requests carrying `clientRequestId` fail closed with HTTP `503` (`"Journal saving is temporarily paused during a database update. Please try again shortly."`), keeping existing entries readable/editable and preserving unsaved client drafts cleanly without creating duplicates or weakening encryption/keys.
2. **Prioritized Owner Sequence:**
   1. Keep `AUTH_SIGNUP_ENABLED="false"` in Cloudflare Dashboard (`keep_vars: true`) and in `wrangler.jsonc`.
   2. Verify actual live schema in Supabase SQL Editor (`information_schema.columns` read-only check) and confirm an encrypted off-site manual 3-file backup (`docs/BACKUP-AND-DISASTER-RECOVERY.md`) exists before any DDL change.
   3. Apply Orders 8 and 9 to **isolated staging** first and validate with `tests/phase11-two-account-staging.node.ts` (if two synthetic staging accounts exist).
   4. Apply Orders 8 and 9 to **production** *before* merging the release-candidate PR to `main` (or, if auto-deployed during a brief maintenance window, notify closed-beta testers that new journal saves may briefly show `503` pause notices until the SQL migration finishes — **never** disable `clientRequestId` checks, encryption keys, or RLS, and **never** run destructive SQL).

---

## 4. Consolidated Evidence Matrix Across Critical Readiness Domains

| Readiness Area | Verified Locally / In Code | Pending Live Owner / Staging / External Evidence (**Not Claimed Passed**) |
| --- | --- | --- |
| **1. Effective Registration Gate** | `wrangler.jsonc` sets `AUTH_SIGNUP_ENABLED: "false"`; `POST /api/auth/sign-up` fails closed at `403` when not `"true"` (`vitest`). | Owner check of Cloudflare Dashboard Variables (`keep_vars: true`) + live `POST <URL>/api/auth/sign-up` -> `403`. *(Note: `/get-started` still renders the static client form shell and blocks submission via the `403` API response.)* |
| **2. Supabase Migrations & 2-Account RLS** | SQL migrations audited static + Vitest SQL guards + Phase 11 SSR staging harness (`src/lib/testing/staging-harness.test.ts`). | **Not run live:** Apply `supabase-phase11-journal-retry.sql` + `supabase-phase12-moderation-hardening.sql` on staging, run `TEST 1–8` (`ROLLBACK`), and run `tests/phase11-two-account-staging.node.ts`. |
| **3. Journal Create Replay** | Server `23505` replay / `409` conflict / `503` schema pause & client draft survival proven in unit & route tests. | **Not run live:** End-to-end replay test against live Postgres (`staging-harness` covers this once env vars are provided). |
| **4. Physical Android Accessibility** | Headless Chromium verified `0px` horizontal overflow (`360x800`, `390x844`), `>= 44px` urgent `tel:` links, `Tabs` `ArrowRight`, `Dialog` `Escape` focus return. | **Not run:** Physical Android device + TalkBack screen-reader walkthrough across authenticated `/journal`, `/mood`, `/community`, `/support-circles`, `/moderation`, `/more`. |
| **5. Free-Plan Backups & Key Custody** | Manual 3-file `supabase db dump --remote=...` + `age`/`gpg` encryption & exclusion inventory documented (`BACKUP-AND-DISASTER-RECOVERY.md`). Zero daily backups / PITR claimed (`Not available on Free plan`). | **Not verified:** Owner execution of manual encrypted off-site 3-file backup, independent password-manager custody verification for `JOURNAL_ENCRYPTION_KEY`, and disposable staging restore + decryption rehearsal. |
| **6. Authenticated Export & Deletion** | Complete-or-fail pagination, `targetHandle` masking, `client_request_id` omission, `ON DELETE SET NULL` triggers, circle ownership transfer tested in Vitest/SQL tests. | **Not run live:** Live `/api/account/export` and `/api/account/delete` on a disposable synthetic staging account with `SUPABASE_SERVICE_ROLE_KEY`. |
| **7. Privacy, Legal & Consent** | Draft banners live on `/legal/*`; versioned `user_consents` insert enforced at onboarding; zero telemetry/ad SDKs. | **Launch Blocker:** Qualified Philippine counsel & appointed DPO review of 6 legal/retention docs, PIA/NPC evaluation, and `18+` gate adequacy (`PHILIPPINES-PRIVACY-READINESS.md`). |
| **8. Human Moderation & Crisis Links** | RBAC/RLS boundaries, `FOR UPDATE` locks, `ConfirmActionDialog`, clickable `911`/`1553` links, non-24/7 operational policy verified. | **Launch Blocker:** Named moderator roster, realistic SLA schedule, off-platform appeal inbox, and <7-day hotline re-verification (`COMMUNITY-OPERATIONS-AND-MODERATION-POLICY.md`). |
| **9. Incident Response & Monitoring** | `GET /api/health` (`Cache-Control: no-store`), Cloudflare Observability config, sanitized logging rules, SEV-1..3 playbooks documented. | **Owner pending:** Configure external uptime alert on `/api/health` and Cloudflare log tail/retention review (`PRODUCTION-MONITORING-AND-INCIDENT-RESPONSE.md`). |

---

## 5. Unresolved Scope & Closed-Beta Readiness Decision

- **Unresolved Technical / Operational Items (No New Features Needed):**
  1. Static snapshot workspace lacks `.git` history (`gitleaks` / `trufflehog` git-history secret scan and PR creation must run in the owner's Git clone / Codespaces).
  2. Supabase Free plan single-project limitation may prevent maintaining a second live staging database concurrently without pausing/creating a separate free project; while staging restore rehearsal or `TEST 1–8` remains unrun, **do not open public registration**.
  3. `/get-started` displays the client registration form UI while closed (enforced securely server-side by `403` on `/api/auth/sign-up`); acceptable for closed registration (`AUTH_SIGNUP_ENABLED="false"`).
- **Recommended Readiness Decision:**
  - **Codebase & Build:** **Ready for Focused PR Review -> Closed-Registration Staging / Controlled Owner Testing** (once Phase 11 + Phase 12 SQL scripts are applied migration-first).
  - **Public Beta / Open Registration:** **HOLD (`NO-GO`)** — keep `AUTH_SIGNUP_ENABLED="false"` until every item in Section B & C of `docs/PHASE-12-OWNER-HANDOFF.md` is verified with real owner evidence.
