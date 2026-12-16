# KALMA — Phase 9 Security Audit Report

**Audit Date:** 2026-12-15  
**Scope:** Full source code audit of authentication, authorization, API endpoints, origin/CSRF handling, input validation, headers, caching, encryption, error handling, and dependencies.

---

## 1. Executive Summary

Twelve concrete security and privacy hardening findings were identified during Phase 9 source review and remediated in code (`next.config.ts`, `src/lib/supabase/origin.ts`, `src/app/auth/callback/route.ts`, `src/app/api/auth/*`, `src/app/api/mood-entries/route.ts`, `src/lib/rate-limit.ts` + all 30 rate-limited API routes, `src/app/api/account/*`, `src/app/api/health/route.ts`, `src/app/api/handles/route.ts`). Two build-toolchain moderate advisories remain upstream in `bun audit` (zero high/critical). Live multi-user Supabase staging verification (`Staging Verified: Pending`) and Git-history secret scanning (`Not run / owner action` due to absent `.git` metadata) remain external/owner actions.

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
- **Implemented Fix:** Implemented in `src/app/api/auth/sign-in/route.ts`, `reset-password/route.ts`, and sibling auth routes using fail-closed `checkRateLimit` (Phase 9.2).
- **Validation Result:** `npm run typecheck`, `npm run lint`, and `npm run test` pass (`src/lib/auth/phase3.test.ts` `5/5`, `src/lib/rate-limit.test.ts` `4/4`).
- **Remaining Risk:** Verify Hyperdrive `api_rate_limits` table availability and `RATE_LIMIT_SECRET` / server secrets in staging/prod (`Staging Verified: Pending`); routes now fail closed with HTTP `503` if Postgres or the HMAC secret is unavailable in production.

### F-04: Missing UUID Validation & Read Rate Limiting on `/api/mood-entries`
- **Severity:** Medium
- **Affected Component:** `src/app/api/mood-entries/route.ts`
- **Evidence:** `PATCH` and `DELETE` passed `id` straight to `.eq("id", id)` without verifying UUID format; `GET`, `PATCH`, `DELETE` lacked rate limiting.
- **Reproduction Method:** Sending malformed `id=not-a-uuid` to `PATCH`/`DELETE /api/mood-entries`.
- **Recommended Fix:** Reject non-UUID identifiers with HTTP `400` and apply fail-closed `checkRateLimit` across `GET`/`POST`/`PATCH`/`DELETE`.
- **Implemented Fix:** Added `isValidUuid` checks and fail-closed `checkRateLimit` (`429` limited / `503` unavailable) in `src/app/api/mood-entries/route.ts`; expanded `src/app/api/mood-entries/route.test.ts`.
- **Validation Result:** `src/app/api/mood-entries/route.test.ts` passes (`5/5`).
- **Remaining Risk:** None in route handler; live RLS enforced via Supabase `auth.uid() = user_id`.

### F-05: Fail-Closed Rate Limiting, Secret Hygiene, Header Sanitization & Cleanup (Remediated in Phase 9.2)
- **Severity:** High (Pre-Phase 9.2 Fail-Open Risk) -> **Remediated**
- **Affected Component:** `src/lib/rate-limit.ts` and all 30 rate-limited API route handlers
- **Evidence:** Phase 9 previously allowed in-memory fallback in production when Postgres/Hyperdrive errored or lacked config, and allowed a public `"kalma-rate-limit"` salt fallback; `requestAddress` was hardened and 24h cleanup added in Phase 9.
- **Implemented Fix (Phase 9.2):** Replaced `allowRateLimit` with `checkRateLimit()` returning `"allowed" | "limited" | "unavailable"`. In `NODE_ENV=production`, missing HMAC secret (never falling back to `SUPABASE_ANON_KEY` or a public literal), missing DB/Hyperdrive config, invalid DB return rows, or Postgres exceptions fail closed (`status: "unavailable"` -> HTTP `503` across all 30 routes). Bounded in-memory fallback is permitted strictly when `NODE_ENV !== "production"`.
- **Validation Result:** Verified by `src/lib/rate-limit.test.ts` (`4/4`) and `503` fail-closed route specs across auth, account, mood, journal, activities, community, and support circles.
- **Remaining Risk:** Verify `api_rate_limits` table & `HYPERDRIVE` connectivity in staging (`Staging Verified: Pending`).

### F-06: User-Initiated Data Export & Self-Service Account Deletion (Hardened to Complete-or-Fail in Phase 9.2)
- **Severity:** High (Privacy / User Control)
- **Affected Component:** `src/app/api/account/export/route.ts`, `src/app/api/account/delete/route.ts`, `src/lib/account/privacy-tools.ts`, `src/components/app/account-privacy-controls.tsx`, `src/app/(app)/more/page.tsx`
- **Evidence:** Prior to Phase 9, `/more` listed data export and account deletion under "Not available yet". Phase 9.2 review identified silent partial export risks (feed fallback, empty arrays without `SUPABASE_SERVICE_ROLE_KEY`, unchecked errors, fixed SQL/PostgREST limits/RPC caps, and `"unavailable"` journal placeholders).
- **Implemented Fix:**
  - Hardened `GET /api/account/export` to **complete-or-fail** (Phase 9.2): authenticated + email verified + onboarded + fail-closed `5/hr` rate limit; requires `SUPABASE_SERVICE_ROLE_KEY` and `JOURNAL_ENCRYPTION_KEY` (`503` if unavailable); paginates all collections deterministically (`EXPORT_PAGE_SIZE = 200` with `id` tie-breaker) directly via scoped `me.id` queries to eliminate RPC `LIMIT 25/30/40` and `1000`-row caps; checks every query/lookup error (`500` on any failure); fails with `500` if any journal entry fails decryption; strips ciphertexts/IVs/auth-tags/keys/other-user UUIDs/`issued_by`/`token_hash`; emits completion `manifest` (`complete: true`, categories, counts).
  - Implemented `POST /api/account/delete` (Same-origin CSRF check, `3/hr` fail-closed rate limit, exact phrase `DELETE MY ACCOUNT`, acknowledgement flag, fail-closed `503` if `SUPABASE_SERVICE_ROLE_KEY` unset, stateless anon password re-verification, `auth.admin.deleteUser`, session sign-out, `/sign-in?deleted=1` confirmation).
- **Validation Result:** `src/app/api/account/account.test.ts` passes (`5/5` including 20 error paths, multi-page >200-row pagination, single corrupt journal entry failure, cross-user isolation, and provider failures) and `tests/phase9-pure.node.ts` passes (`6/6`). Live end-to-end execution against staging `auth.users` & `SUPABASE_SERVICE_ROLE_KEY` remains **Staging Verified: Pending**.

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
- **Affected Component:** `wrangler.jsonc` line 22 (`"AUTH_SIGNUP_ENABLED": "false"`) and `"keep_vars": true`
- **Evidence:** Prior to Phase 9.1, `wrangler.jsonc` enabled signup (`"true"`). The owner subsequently updated line 22 to `"AUTH_SIGNUP_ENABLED": "false"`, matching `src/app/api/auth/sign-up/route.ts`'s fail-closed registration guard.
- **Recommended Action:** Keep `"AUTH_SIGNUP_ENABLED": "false"` in `wrangler.jsonc`. Because `wrangler.jsonc` specifies `keep_vars: true`, the effective Cloudflare Dashboard environment variable must be verified by the owner (`Owner action / Not verified`) until legal/DPO review, backup/restore rehearsal, `SUPABASE_SERVICE_ROLE_KEY`, and staging RLS checks pass.

### F-11: Dependency Vulnerability Check (`bun audit`)
- **Severity:** Moderate (Dev/Build Tooling Only)
- **Evidence:** `bun audit` reported 2 moderate advisories: `esbuild` (`<=0.24.2`, GHSA-67mh-4wv8-2f99 — dev server only, under `drizzle-kit`, `vitest`, `wrangler`, `@opennextjs/cloudflare`) and `terser` (`<5.51.3`, GHSA-6jpm-p5cq-9q44 — input sourcemap leakage under `vitest`/`@opennextjs/aws`). **0 High, 0 Critical vulnerabilities** (`bun audit --audit-level=high` exits `0`).
- **Remaining Risk:** Low — build/test tooling only, not shipped as runtime server dependencies; revisit via controlled lockfile update post-release.

### F-12: Git History Credential Scan
- **Severity:** Informational — **Not run / owner action**
- **Evidence:** No `.git` metadata directory exists in this container workspace (`git` history is unavailable locally), while static scan of `src/` (`grep -rnE`) found zero hardcoded credentials.
- **Recommended Action (`Not run / owner action`):** Run `gitleaks detect` or `trufflehog git` against the remote GitHub repository history prior to public release.
