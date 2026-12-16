# KALMA — Phase 9 Security Audit Report

**Audit Date:** 2026-12-15  
**Scope:** Full source code audit of authentication, authorization, API endpoints, origin/CSRF handling, input validation, headers, caching, encryption, error handling, and dependencies.

---

## 1. Executive Summary

Twelve concrete security and privacy hardening findings were identified during Phase 9 source review and remediated in code (`next.config.ts`, `src/lib/supabase/origin.ts`, `src/app/auth/callback/route.ts`, `src/app/api/auth/*`, `src/app/api/mood-entries/route.ts`, `src/lib/rate-limit.ts`, `src/app/api/account/*`, `src/app/api/health/route.ts`, `src/app/api/handles/route.ts`). Two build-toolchain moderate advisories remain upstream in `bun audit` (zero high/critical). Live multi-user Supabase staging verification and Git-history secret scanning remain unverified in this environment due to lack of staging service-role credentials and `.git` metadata.

---

## 2. Detailed Findings & Remediations

### F-01: Missing Baseline Security Headers & Weak Default Cache Policy on Dynamic `/api/*` Routes
- **Severity:** Medium
- **Affected Component:** `next.config.ts`, `src/app/api/auth/*`, `src/app/api/mood-entries/route.ts`, `src/app/api/health/route.ts`, `src/app/api/handles/route.ts`, `src/app/auth/callback/route.ts`
- **Evidence:** Before Phase 9, `next.config.ts` defined no `headers()` rules, and `/api/auth/*` and `/api/mood-entries` did not consistently emit `Cache-Control: private, no-store, max-age=0` + `Pragma: no-cache`.
- **Reproduction Method:** `curl -I http://localhost:3000/` and `curl -I http://localhost:3000/api/health` showed missing `X-Content-Type-Options`, `Permissions-Policy`, `Referrer-Policy`, and `Cache-Control`.
- **Recommended Fix:** Emit baseline browser hardening headers on `/(.*)` (preserving iframe embedding compatibility for preview hosts) and strict `private, no-store, max-age=0` + `Pragma: no-cache` on `/api/(.*)` and route responses.
- **Implemented Fix:** Added `async headers()` in `next.config.ts` (`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()`, `X-DNS-Prefetch-Control: off`, `X-Permitted-Cross-Domain-Policies: none`) plus explicit no-store wrappers across auth, mood, health, handles, and account routes.
- **Validation Result:** Verified live via `curl -sS -D - http://localhost:3000/`, `/api/health`, `/api/account/export`, and `/api/account/delete` on `2026-12-15` (all headers present).
- **Remaining Risk:** Content-Security-Policy (CSP) is not yet enforced globally due to Next.js inline script/style chunk nonces requiring edge middleware alignment; track as post-launch defense-in-depth item.

### F-02: Host-Spoofing / Redirect Normalization Edge Cases in `safeRedirectPath` & `/auth/callback`
- **Severity:** Medium
- **Affected Component:** `src/lib/supabase/origin.ts`, `src/app/auth/callback/route.ts`
- **Evidence:** `safeRedirectPath` did not explicitly reject ASCII control characters (`\r`, `\n`, `\t`, NUL) or Windows backslashes (`/\evil`), and `/auth/callback` constructed fallback redirects from `new URL(request.url)` instead of `getRequestOrigin(request)`.
- **Reproduction Method:** Passing `/\evil.example` or control characters into `safeRedirectPath`, or invoking `/auth/callback` behind a reverse proxy.
- **Recommended Fix:** Reject all ASCII control bytes, backslashes, and non-localhost parsed hosts in `safeRedirectPath`, and resolve callback origin strictly via `getRequestOrigin(request)` + `safeRedirectPath`.
- **Implemented Fix:** Hardened `safeRedirectPath` in `src/lib/supabase/origin.ts` and updated `src/app/auth/callback/route.ts` to use `getRequestOrigin(request)`.
- **Validation Result:** Verified in `tests/phase9-pure.node.ts` (all 6 pure-logic tests pass, including control-char, backslash, `//evil.example`, and `@`/path host spoofing cases).
- **Remaining Risk:** None identified on redirect parsing; ensure Supabase Dashboard Auth `Redirect URLs` allowlist matches exact staging/production origins.

### F-03: Missing Per-Account Rate Limit on `sign-in` & Input Upper Bounds on Auth Endpoints
- **Severity:** Medium
- **Affected Component:** `src/app/api/auth/sign-in/route.ts`, `src/app/api/auth/reset-password/route.ts`, `src/app/api/auth/{sign-up,forgot-password,resend-verification}/route.ts`
- **Evidence:** `sign-in` rate-limited only by client IP (`15 / 900s`), allowing distributed credential stuffing against a single email; `reset-password` lacked rate limiting; email/password inputs lacked explicit upper length caps before calling Supabase.
- **Reproduction Method:** Inspecting route handlers under `src/app/api/auth/`.
- **Recommended Fix:** Add SHA-256 keyed per-account rate limiting (`10 / 900s`) on `sign-in`, IP rate limiting (`10 / 900s`) on `reset-password`, and enforce upper length checks (`email <= 254`, `password <= 512`).
- **Implemented Fix:** Implemented in `src/app/api/auth/sign-in/route.ts`, `reset-password/route.ts`, and sibling auth routes.
- **Validation Result:** `npm run typecheck`, `npm run lint`, and `npm run test` pass; `/api/auth/phase3.test.ts` passes (`5/5`).
- **Remaining Risk:** Without Postgres `api_rate_limits` reachable via Hyperdrive, rate limits fall back to per-isolate memory; verify Hyperdrive `api_rate_limits` table availability in staging.

### F-04: Missing UUID Validation & Read Rate Limiting on `/api/mood-entries`
- **Severity:** Medium
- **Affected Component:** `src/app/api/mood-entries/route.ts`
- **Evidence:** `PATCH` and `DELETE` passed `id` straight to `.eq("id", id)` without verifying UUID format; `GET`, `PATCH`, `DELETE` lacked rate limiting.
- **Reproduction Method:** Sending malformed `id=not-a-uuid` to `PATCH`/`DELETE /api/mood-entries`.
- **Recommended Fix:** Reject non-UUID identifiers with HTTP `400` and apply `allowRateLimit` across `GET`/`POST`/`PATCH`/`DELETE`.
- **Implemented Fix:** Added `isValidUuid` checks and per-user rate limits in `src/app/api/mood-entries/route.ts`; expanded `src/app/api/mood-entries/route.test.ts`.
- **Validation Result:** `src/app/api/mood-entries/route.test.ts` passes (`5/5`).
- **Remaining Risk:** None in route handler; live RLS enforced via Supabase `auth.uid() = user_id`.

### F-05: Rate-Limiter Salt Ordering, Header Sanitization & Unbounded Table Growth
- **Severity:** Low
- **Affected Component:** `src/lib/rate-limit.ts`
- **Evidence:** Salt resolution checked `BETTER_AUTH_SECRET` before `JOURNAL_ENCRYPTION_KEY`, `requestAddress` did not validate IP characters/length strictly, and `api_rate_limits` had no periodic cleanup.
- **Implemented Fix:** Included `JOURNAL_ENCRYPTION_KEY`, capped and regex-sanitized `requestAddress` (`[a-zA-Z0-9.:-]+`, max 64 chars), and added 2%-sampled cleanup of rows older than 24 hours.
- **Validation Result:** `typecheck` & tests pass.
- **Remaining Risk:** Low — memory fallback remains single-isolate only when DB config is absent.

### F-06: Missing User-Initiated Data Export & Self-Service Account Deletion
- **Severity:** High (Privacy / User Control)
- **Affected Component:** `src/app/api/account/export/route.ts`, `src/app/api/account/delete/route.ts`, `src/lib/account/privacy-tools.ts`, `src/components/app/account-privacy-controls.tsx`, `src/app/(app)/more/page.tsx`
- **Evidence:** Prior to Phase 9, `/more` listed data export and account deletion under "Not available yet". Furthermore, initial audit of the SQL schema revealed column-level `SELECT` revocations on `author_id`/`user_id`/`reporter_id` across 6 community/circle tables, `challenge_date`/`completed_at` naming on `daily_challenge_completions`, and exact RPC signatures (`get_my_blocked_members`, `get_my_community_reports`, `get_my_support_circles`).
- **Implemented Fix:**
  - Implemented `GET /api/account/export` (authenticated + email verified + onboarded + `5/hr` rate limit, server-side journal decryption without ciphertext/IV/auth-tag leakage, exact SQL column mapping, scoped `createSupabaseAdminClient` queries when `SUPABASE_SERVICE_ROLE_KEY` is configured with `get_community_posts_feed` fallback).
  - Implemented `POST /api/account/delete` (Same-origin CSRF check, `3/hr` rate limit, exact phrase `DELETE MY ACCOUNT`, acknowledgement flag, fail-closed `503` if `SUPABASE_SERVICE_ROLE_KEY` unset, stateless anon password re-verification, `auth.admin.deleteUser`, session sign-out, `/sign-in?deleted=1` confirmation).
- **Validation Result:** `src/app/api/account/account.test.ts` passes (`3/3`), `tests/phase9-pure.node.ts` passes, `curl` confirmed unauthenticated `401` and cross-origin `403`. Live end-to-end deletion against `auth.users` requires staging `SUPABASE_SERVICE_ROLE_KEY` + `docs/supabase-post-phase8-fixes.sql` (**Pending Staging Execution**).

### F-07: Dead/Dev-Only Links Exposed in Production UI
- **Severity:** Medium (Availability / Broken Journey)
- **Affected Component:** `src/app/(public)/support/page.tsx`, `src/components/marketing/{hero,final-cta,auth-placeholder}.tsx`, `src/components/app/coming-soon.tsx`
- **Evidence:** Links pointed to `/preview/home`, which intentionally calls `notFound()` in production (`src/app/(app)/preview/home/page.tsx`).
- **Implemented Fix:** Replaced all user-facing links to `/preview/home` with valid production routes (`/about`, `/community`, `/support-circles`, `/home`, `/`).
- **Validation Result:** Verified live in headless Chromium (`brokenLinks: 0` across `/`, `/about`, `/support`).

### F-08: Global Circle Moderation Audit Label Drift
- **Severity:** Low
- **Affected Component:** `src/lib/community/constants.ts`, `src/components/app/moderation-dashboard.tsx`
- **Evidence:** `docs/supabase-post-phase8-fixes.sql` fixed `perform_global_circle_moderation_action` to emit `archive_circle` and `issue_warning`, while UI lookup could miss `archive_circle`.
- **Implemented Fix:** Added `ALL_AUDIT_ACTION_TYPES` and `getModerationActionLabel()` supporting `archive_circle` (`"Archive circle"`).
- **Validation Result:** Tested in `src/lib/community/constants.test.ts` (`5/5`) and `tests/phase9-pure.node.ts`.

### F-09: Database Security Fixes Reconciliation (`docs/supabase-post-phase8-fixes.sql`)
- **Severity:** High (Database Security)
- **Evidence & Fix:** Verified that `public.is_blocked_between` oracle is revoked from `PUBLIC/anon/authenticated`, internal RLS helpers live in `private.*`, soft-delete `RETURNING` policies work, and `auth.users` deletion cascades cleanly without blocking audit immutability.
- **Validation Result:** Structural checks 1–6 verified `PASS` in Supabase dashboard screenshot (`2026-12-15`); transactional rollback suite requires staging re-verification (**Pending Staging Execution**).

### F-10: Production Registration Gate (`AUTH_SIGNUP_ENABLED`)
- **Severity:** Informational / Verified Closed (Pre-Launch Hold)
- **Affected Component:** `wrangler.jsonc` line 22 (`"AUTH_SIGNUP_ENABLED": "false"`)
- **Evidence:** Prior to Phase 9.1, `wrangler.jsonc` enabled signup (`"true"`). The owner subsequently updated line 22 to `"AUTH_SIGNUP_ENABLED": "false"`, matching `src/app/api/auth/sign-up/route.ts`'s fail-closed registration guard.
- **Recommended Action:** Keep `"AUTH_SIGNUP_ENABLED": "false"` in `wrangler.jsonc` and confirm Cloudflare Dashboard environment variables match `"false"` until legal/DPO review, backup/restore rehearsal, `SUPABASE_SERVICE_ROLE_KEY`, and staging RLS checks pass.

### F-11: Dependency Vulnerability Check (`bun audit`)
- **Severity:** Moderate (Dev/Build Tooling Only)
- **Evidence:** `bun audit` on `2026-12-15` reported 2 moderate advisories: `esbuild` (`<=0.24.2`, GHSA-67mh-4wv8-2f99 — dev server only, under `drizzle-kit`, `vitest`, `wrangler`, `@opennextjs/cloudflare`) and `terser` (`<5.51.3`, GHSA-6jpm-p5cq-9q44 — input sourcemap leakage under `vitest`/`@opennextjs/aws`). **0 High, 0 Critical vulnerabilities** (`bun audit --audit-level=high` exits `0`).
- **Remaining Risk:** Low — build/test tooling only, not shipped as runtime server dependencies; revisit via controlled lockfile update post-release.

### F-12: Git History Credential Scan
- **Severity:** Informational / Unverified Locally
- **Evidence:** No `.git` metadata directory exists in this container workspace (`git` history is unavailable locally), while static scan of `src/` (`grep -rnE`) found zero hardcoded credentials.
- **Recommended Action:** Run `gitleaks detect` or `trufflehog git` against the remote GitHub repository history prior to public release.
