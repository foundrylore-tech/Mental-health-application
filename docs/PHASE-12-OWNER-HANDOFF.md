# KALMA — Phase 12 Owner Handoff Checklist (Phone-Friendly)

**Status:** Closed-registration candidate only. Keep `AUTH_SIGNUP_ENABLED="false"` until you authorize launch with evidence below. Zero paid services required for pre-launch checks.

---

## Part A — Actions Possible Now (No New Spend Required)

1. **Create Focused PR from Snapshot (GitHub / Codespaces)**
   - **Action:** Fetch latest `origin/main` (confirm PR #12 sign-out fix is on `main`), create a working branch, copy/review these Phase 11–12 changes, run `npm run typecheck && npm run lint && npm run test && NODE_ENV=production npm run cf:build`, and open one PR against `main`. **Wait to merge** until Step 4 SQL prep is ready (since `main` auto-deploys).
   - **Protects:** Clean CI parity, preserves `wrangler.jsonc` / DB / auth rules, prevents accidental production break on merge.

2. **Verify Effective Cloudflare Flag (`keep_vars: true`)**
   - **Action:** In Cloudflare Dashboard -> Workers & Pages -> `mental-health-application` -> Settings -> Variables and Secrets, confirm `AUTH_SIGNUP_ENABLED` is `"false"` (dashboard overrides `wrangler.jsonc` when `keep_vars: true`). Confirm `curl -X POST https://<worker-url>/api/auth/sign-up` returns HTTP `403`.
   - **Protects:** Prevents unstaffed/unapproved public signups.

3. **Run Repo History Secret Scan (`gitleaks` / `trufflehog`)**
   - **Action:** Run a history scan on your `.git` clone in Codespaces/workstation (snapshot container lacks `.git`).
   - **Protects:** Catches any accidentally committed historical credentials before public access.

4. **Take Free-Plan Manual Encrypted Backup & Verify Key Vault**
   - **Action:** On a workstation with `supabase` CLI + Docker (see `docs/BACKUP-AND-DISASTER-RECOVERY.md`), read DB URI privately (`read -rsp`) and dump `roles.sql`, `schema.sql`, `data.sql`, encrypt with `age` or `gpg`, save off-site outside Supabase/GitHub, and confirm `JOURNAL_ENCRYPTION_KEY` (+ any retired keys) is safely stored in your password manager (Cloudflare secrets cannot be read back).
   - **Protects:** Prevents permanent data/journal loss (Supabase Free plan has no daily snapshots or PITR).

---

## Part B — Requires Live Supabase / Staging / Device Access

5. **Apply Pending SQL Migrations in Exact Order (Migration-First)**
   - **Action (Isolated Staging First, Never Production Before Backup):**
     1. Check if retry column exists: query `information_schema.columns` for `public.journal_entries.client_request_id`.
     2. Apply `docs/supabase-phase11-journal-retry.sql` (**skip preflight query #3 on first install** if the column is absent; run preflight #1–#2 -> `BEGIN; ... COMMIT;` -> post-apply checks).
     3. Apply `docs/supabase-phase12-moderation-hardening.sql`.
     4. *If production `main` ever deploys before step 2:* Expect new journal saves to pause safely at `503` (drafts stay safe locally); apply step 2 in Supabase SQL Editor rather than disabling keys or running destructive SQL.
   - **Protects:** Prevents `503` journal save pauses, cross-circle member report substitution, and concurrent closed-report overwrites.

6. **Run Automated Two-Account Staging Harness (Disposable Staging Only)**
   - **Action:** Set `CONFIRM_DISPOSABLE_STAGING=YES`, `STAGING_*` host/ref allowlists, and two synthetic non-real test accounts (`tests/phase11-two-account-staging.node.ts`), then run:
     `npx --yes tsx --test tests/phase11-two-account-staging.node.ts`
   - **Protects:** Proves live PostgREST/API isolation, journal create replay, and export masking between real auth sessions.

7. **Run Disposable Staging Restore + Export/Delete Check**
   - **Action:** Using a separate disposable Supabase staging project (`docs/BACKUP-AND-DISASTER-RECOVERY.md` §5), restore the 3-file dump, verify RLS (`TEST 1–8` `ROLLBACK`), confirm `/journal` decrypts, test `GET /api/account/export` and `POST /api/account/delete` on a synthetic test user, and re-verify Hyperdrive `api_rate_limits`. *(If Supabase Free-plan 1-project limit blocks a second staging project right now, keep public launch closed until tested.)*
   - **Protects:** Proves encrypted backup is genuinely restorable and RA 10173 export/delete work live.

8. **Physical Android Mobile & TalkBack Walkthrough**
   - **Action:** Sign in on an Android phone (Chrome + TalkBack) and walk `/journal` (unsaved leave dialog, retry, `Need help now?`), `/community`, `/support-circles`, `/moderation` (confirm dialogs), and `/more` (export/delete/sign-out).
   - **Protects:** Catches mobile touch-target, keyboard/focus, and screen-reader defects invisible to desktop emulation.

---

## Part C — Public Launch Blockers (Keep `AUTH_SIGNUP_ENABLED="false"` Until Cleared)

9. **Philippine Privacy, Legal & DPO Sign-Off**
   - **Action:** Appoint a DPO, complete counsel review of `/legal/{terms,privacy,community-guidelines,disclaimer}`, retention schedule, `18+` checkbox sufficiency, and PIA/NPC threshold (`docs/PHILIPPINES-PRIVACY-READINESS.md`).
   - **Protects:** Legal compliance under RA 10173 (mental wellness data is Sensitive Personal Information).

10. **Human Moderation & Monitoring Readiness**
    - **Action:** Assign named human moderators, publish honest non-24/7 response expectations + appeal inbox (`docs/COMMUNITY-OPERATIONS-AND-MODERATION-POLICY.md`), configure external `/api/health` uptime alerting, and re-verify `911` / `1553` within 7 days of opening signups (`docs/CRISIS-AND-SAFETY-READINESS.md`).
    - **Protects:** Community harm response, user crisis safety, and honest operational expectations.

---

*Engineering validation batch complete — awaiting owner review before PR merge or staging execution.*
