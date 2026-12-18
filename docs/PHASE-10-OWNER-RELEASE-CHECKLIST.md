# KALMA — Phase 10 Owner Release & Recovery Checklist

**Status:** **NO-GO for Public Launch** (`AUTH_SIGNUP_ENABLED` must stay `"false"`).  
**How to Use:** Work through Gates 1–8 in order using placeholders (`<DEPLOYED_URL>`, `<STAGING_URL>`, `<STAGING_DB_URL>`). Never run staging/destructive checks against production, and never paste real secrets or user data into terminals saved to history, screenshots, or PRs.

---

## Step 0 — Upload Snapshot to Git & Verify CI (If Reviewing From Snapshot)
- [ ] Apply these changes to a new branch from latest `origin/main` (do **not** push directly to `main`; Cloudflare Workers Builds auto-deploys `main`).
- [ ] Confirm protected files remain untouched (`wrangler.jsonc`, `open-next.config.ts`, `src/db/index.ts`, `src/lib/runtime-env.ts`, `src/lib/auth/server.ts`, `.github/workflows/ci.yml`, `docs/supabase-*.sql`, `drizzle/*`).
- [ ] Open a PR against `main` and verify all GitHub CI checks pass (`typecheck`, `lint`, Vitest, `node:test`, Next build, OpenNext build, `bun audit`).

---

## Gate 1 — Confirm Closed Registration in Cloudflare Dashboard (`keep_vars: true`)
- [ ] Open **Cloudflare Dashboard -> Workers & Pages -> `mental-health-application` -> Settings -> Variables and Secrets** (check Production and any Preview/Staging env).
- [ ] Verify `AUTH_SIGNUP_ENABLED` is **`"false"`** (because `wrangler.jsonc` sets `keep_vars: true`, dashboard values override repository `vars`).
- [ ] Verify `POST <DEPLOYED_URL>/api/auth/sign-up` returns HTTP `403` (`"Registration is currently closed."`) without modifying code.
- **Keep `"false"` until every gate below is verified.**

---

## Gate 2 — Staging Isolation, SQL `TEST 1–8` (`ROLLBACK`) & Two-User Matrix
- [ ] Use a **separate isolated staging Supabase project** (`<STAGING_PROJECT_REF>`) and staging Worker (`<STAGING_URL>`) — **never** test on production.
- [ ] Verify Supabase Auth **Site URL** and **Redirect URLs** point strictly to `<STAGING_URL>/auth/callback` (and production points strictly to `<DEPLOYED_URL>/auth/callback`).
- [ ] Run migrations in exact order and run read-only introspection queries per `docs/PRODUCTION-DATABASE-MIGRATION-PLAN.md` (confirm RLS on all public tables, zero `anon` grants on user tables, `is_blocked_between` revoked, zero `ON DELETE RESTRICT` referencing `auth.users`).
- [ ] Run transactional `TEST 1` through `TEST 8` wrapped in `BEGIN; ... ROLLBACK;` in staging SQL Editor.
- [ ] Create two disposable synthetic accounts (**User A** and **User B**) and complete the full matrix in `docs/PHASE-10-STAGING-VERIFICATION.md`:
  - [ ] Private mood & encrypted journal isolation (User B gets `403`/empty via API and direct PostgREST).
  - [ ] Community search, block hiding, support circle privacy (`unlisted` / `invite_only`), and role checks (`member` vs `moderator`/`admin`).
  - [ ] `GET /api/account/export`: complete bundle (`manifest.complete === true`), decrypted journal notes, `targetHandle` masking on user reports (no `targetId` / member UUIDs), `Cache-Control: private, no-store, max-age=0`.
  - [ ] `POST /api/account/delete` on a disposable synthetic account: cascade delete + owned circle transfer/archiving + redirect to `/sign-in?deleted=1`.
  - [ ] Durable rate limiter: verify `public.api_rate_limits` fills via Hyperdrive and fails closed (`503`) if Hyperdrive is misconfigured in staging.

---

## Gate 3 — Secrets Inventory & Separate Journal Key Custody
- [ ] Confirm distinct per-environment secrets are set via `wrangler secret put` (refer to `docs/CI-CD-DEPLOYMENT-GUIDE.md` §3 — **secret names only, never paste values**):
  - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` *(server-only; used only for `/api/account/export` and `/api/account/delete`)*
  - `JOURNAL_ENCRYPTION_KEY` *(32-byte key)*, `JOURNAL_ENCRYPTION_KEY_VERSION`, `JOURNAL_ENCRYPTION_KEYS_JSON` *(retired keys if rotated)*
  - `RATE_LIMIT_SECRET`, `RESEND_API_KEY`
- [ ] Store active and retired journal keys (`JOURNAL_ENCRYPTION_KEY` + version + `JOURNAL_ENCRYPTION_KEYS_JSON`) in your separate organization password manager / hardware-backed vault (**Cloudflare secrets are write-only** and cannot be recovered from the dashboard).
- [ ] Confirm Hyperdrive binding (`HYPERDRIVE`) connects reliably to staging Postgres (`public.api_rate_limits`).

---

## Gate 4 — Supabase Free-Plan Backup, Restore Drill & Rollback (**Currently `NOT VERIFIED`**)
> **Important Free-Plan Reality:** The current Supabase **Free** plan does **not** include automated daily backups or Point-in-Time Recovery (PITR). Treat this limitation honestly as documented in `docs/BACKUP-AND-DISASTER-RECOVERY.md` — **not** as a substitute for recoverability. Status remains **`NOT VERIFIED`** until you supply real restore evidence.

### A. Manual 3-File Encrypted Backup (Owner Workstation)
Follow `docs/BACKUP-AND-DISASTER-RECOVERY.md` (§2–§4) verbatim:
- [ ] Check prerequisites (`supabase --version`, `docker info`) and confirm `.gitignore` ignores `/backups/`, `*.sql`, `*.tar.gz.{age,gpg}`.
- [ ] In a restricted terminal (`umask 077`, reading `<DB_URI>` interactively with `read -rsp` so nothing enters shell history, repo, or screenshots), dump:
  1. `roles.sql` (`--role-only`)
  2. `schema.sql`
  3. `data.sql` (`--use-copy --data-only`)
- [ ] `unset` the DB URI immediately, archive + encrypt locally (`age` or `gpg --symmetric --cipher-algo AES256`), compute `sha256sum`, upload off-site (outside Supabase and GitHub), store archive passphrase separately from both off-site storage and `JOURNAL_ENCRYPTION_KEY`, and delete unencrypted local `.sql` files.
- [ ] Record what is **excluded** by SQL dumps and backed up separately: `auth` schema / Supabase Auth URL & template config, Storage (currently `0` usages in `src/`), Cloudflare secrets, and `JOURNAL_ENCRYPTION_KEY` versions.

### B. Disposable Staging Restore & Decryption Rehearsal
- [ ] **Constraint Check:** If your current Supabase Free-plan tier limits you to a single project and you **cannot** create a separate disposable `<STAGING_PROJECT_REF>`, **keep this Launch Gate OPEN (`NOT VERIFIED`)**. Do **not** restore over production or run destructive SQL against live users.
- [ ] When a distinct disposable `<STAGING_PROJECT_REF>` is available:
  1. Inspect `roles.sql` and target `\ddp` default privileges (`docs/BACKUP-AND-DISASTER-RECOVERY.md` §5) before restoring.
  2. Restore `roles.sql` -> `schema.sql` -> `data.sql` via `psql --single-transaction --variable ON_ERROR_STOP=1 --dbname "$STAGING_DB_URL"` (read interactively, then `unset`).
  3. Verify `pg_tables.rowsecurity = true`, column grants, `is_blocked_between` revocation, and synthetic records across mood/journal/circles.
  4. Point `<STAGING_URL>` Worker with matching test `JOURNAL_ENCRYPTION_KEY` and confirm `/journal` and `GET /api/account/export` decrypt coherently without logging plaintext.
  5. Only after all steps pass, update the ledger in `docs/BACKUP-AND-DISASTER-RECOVERY.md` and mark Gate 4 verified.

### C. Incident & Deployment Rollback Checklist
- [ ] **App Rollback:** Roll back to last known-good Cloudflare Worker deployment via `wrangler rollback` (or Cloudflare Dashboard -> Deployments -> Rollback). Verify `AUTH_SIGNUP_ENABLED="false"`, `GET <DEPLOYED_URL>/api/health` -> `200`, and `/support/urgent` loads.
- [ ] **Database Rollback Policy:** Never run destructive down-migrations or `drizzle` pushes on production. Apply only pre-reviewed additive corrective SQL (`BEGIN; ... COMMIT;`) or restore from a verified encrypted dump per `docs/PRODUCTION-DATABASE-MIGRATION-PLAN.md`.

---

## Gate 5 — Git-History Secret Scan & Post-Release URL/Cache Check
- [ ] Run a full repository history secret scan (`gitleaks detect` or `trufflehog`) locally or in owner CI on the complete `.git` clone. If any historical secret is ever detected, follow `docs/PRODUCTION-MONITORING-AND-INCIDENT-RESPONSE.md` SEV-1 rotation immediately (do not rewrite public history blindly without rotating).
- [ ] After authorized deploy, verify `curl -I <DEPLOYED_URL>/assets/aistudio/11_58_941b0992.md` and other old internal filenames return `404`, and verify `<DEPLOYED_URL>/` cache headers do not serve stale HTML.

---

## Gate 6 — Legal/DPO Sign-Off, Human Moderation & Crisis Operations
- [ ] Obtain formal sign-off from Philippine legal counsel and an appointed **Data Protection Officer (DPO)** on `/legal/{terms,privacy,community-guidelines,disclaimer}`, Data Retention Policy, User Rights SOP, DPO contact details, and sufficiency of the `18+` checkbox (`docs/PHILIPPINES-PRIVACY-READINESS.md`).
- [ ] Assign named human moderators, publish realistic non-24/7 response expectations (never claim 24/7 monitoring unless genuinely staffed), and activate the off-platform moderation appeal email (`docs/COMMUNITY-OPERATIONS-AND-MODERATION-POLICY.md`).
- [ ] Re-verify `911` and NCMH Crisis Hotline numbers (`1553` and mobile numbers in `docs/CRISIS-AND-SAFETY-READINESS.md`) within 7 days prior to public registration opening.

---

## Gate 7 — Physical Mobile, TalkBack & Cross-Browser Verification
- [ ] Walk through authenticated routes (`/home`, `/mood`, `/journal`, `/community`, `/support-circles`, `/relax`, `/play`, `/challenges`, `/moderation`, `/more`) on a physical **Android device with TalkBack** and on **iOS Safari, Firefox, and Edge**.
- [ ] Verify loading, empty, error, and permission-denied states cleanly recover without console/UI corruption, and confirm public `/` + `/support/urgent` remain accessible even when database requests fail (without claiming full offline app support).

---

## Gate 8 — Health Monitoring & Privacy-Safe Operations
- [ ] Configure Cloudflare Workers log monitoring (`wrangler tail`) and external uptime alerting on `GET <DEPLOYED_URL>/api/health` (`docs/PRODUCTION-MONITORING-AND-INCIDENT-RESPONSE.md`).
- [ ] Remember: `/api/health` verifies app liveness and the public `is_handle_available` RPC only — it does **not** verify RLS policies, `JOURNAL_ENCRYPTION_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, or backups.
- [ ] Keep telemetry privacy-safe (no third-party ad/session-replay SDKs, no request body dumps, no journal text, no raw IPs in logs).
