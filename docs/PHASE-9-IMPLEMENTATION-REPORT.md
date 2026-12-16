# KALMA — Phase 9 Implementation Report

**Date:** `2026-12-15`  
**Assignment:** Phase 9 ONLY — Security Hardening, Privacy Audit, Quality Assurance, Accessibility/Performance Polish & Production Readiness. Zero new product modules added; Warm Lantern design system and Supabase Auth UUID identity preserved.

---

## 1. Completed & Verified Work

### A. Security & Privacy Hardening
- **`next.config.ts`:** Added security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `X-DNS-Prefetch-Control: off`, `X-Permitted-Cross-Domain-Policies: none`) and `Cache-Control: private, no-store, max-age=0` + `Pragma: no-cache` on `/api/(.*)`.
- **`src/lib/supabase/origin.ts` & `src/app/auth/callback/route.ts`:** Blocked control bytes, backslashes, and non-localhost URL outputs in `safeRedirectPath`; enforced `getRequestOrigin(request)` on callback fallbacks.
- **`src/app/api/auth/*`:** Added explicit `no-store` cache headers, input length limits (`email <= 254`, `password <= 512`), SHA-256 per-account sign-in rate limit (`10 / 900s`), and IP reset-password rate limit (`10 / 900s`).
- **`src/app/api/mood-entries/route.ts`:** Added `isValidUuid` checks in `PATCH`/`DELETE` and `checkRateLimit` across `GET`/`PATCH`/`DELETE`.
- **`src/lib/rate-limit.ts` & all 30 API routes:** Replaced `allowRateLimit` with `checkRateLimit()` returning `"allowed" | "limited" | "unavailable"`. In `NODE_ENV=production`, missing Postgres/Hyperdrive config, missing HMAC secret (`RATE_LIMIT_SECRET` / server-only secrets — never `SUPABASE_ANON_KEY` or a public fallback), invalid DB rows, or DB errors fail closed with HTTP `503`; bounded isolate memory fallback is restricted strictly to non-production (`NODE_ENV !== "production"`).
- **`src/app/api/{health,handles}/route.ts`:** Enforced explicit `no-store` cache headers.
- **`src/lib/community/constants.ts`, `src/components/app/moderation-dashboard.tsx`, `src/db/modules/{community,support-circles}.ts`:** Aligned audit labels (`archive_circle`) and Drizzle non-runtime mirrors with `docs/supabase-post-phase8-fixes.sql`.

### B. RA 10173 User Data Export & Account Deletion
- **`src/lib/account/privacy-tools.ts`, `src/app/api/account/export/route.ts`, `src/app/api/account/delete/route.ts`, `src/lib/supabase/server.ts`, `.env.example`:**
  - `GET /api/account/export`: Complete-or-fail personal JSON export (`5/hr` rate limit; fail-closed `503` when rate limiter, `SUPABASE_SERVICE_ROLE_KEY`, or `JOURNAL_ENCRYPTION_KEY` is unavailable). Checks every Supabase query error explicitly, paginates all collections deterministically (`EXPORT_PAGE_SIZE = 200`, `id` tie-breaker) to avoid SQL/PostgREST truncation, fails with `500` on any journal decryption error (zero placeholders), scopes all admin queries to `me.id`, strips ciphertexts/keys/other-user UUIDs/`issued_by`/`token_hash`, and emits `manifest` (`complete: true`, `categories`, `counts`).
  - `POST /api/account/delete`: Same-origin CSRF check, `3/hr` fail-closed rate limit (`503` if unavailable), password reauthentication, `"DELETE MY ACCOUNT"` + checkbox confirmation, fail-closed `503` when `SUPABASE_SERVICE_ROLE_KEY` unset, `auth.admin.deleteUser` cascade, session sign-out, `/sign-in?deleted=1` confirmation banner (`src/components/marketing/auth-form.tsx`).
- **`src/components/app/account-privacy-controls.tsx` & `src/app/(app)/more/page.tsx`:** Surfaced interactive Export & Delete controls on `/more`.

### C. Accessibility, Broken Links & Verified Crisis Data
- Replaced all 6 links pointing to dev-only `/preview/home` across `support/page.tsx`, `hero.tsx`, `final-cta.tsx`, `auth-placeholder.tsx`, and `coming-soon.tsx`.
- Enlarged sub-44px interactive controls (`>= 44x44px`) across Relax, Play, Mood, Community, and Support Circles; replaced `role="img"` with `role="group"` + tile labels in `PatternPuzzleGame`; strengthened keyboard focus styling in `DigitalColoring`.
- Re-verified Philippine emergency `911` and DOH/NCMH `1553` crisis hotlines against `e911.gov.ph`, `ncmh.gov.ph`, and `pia.gov.ph` (`lastVerified: "2026-12-15"`).

### D. Automated Tests, CI/CD & Documentation
- Added `.github/workflows/ci.yml` (`bun install --frozen-lockfile`, `typecheck`, `lint`, Vitest, `node:test`, `NODE_ENV=production` `build` & `cf:build`, `bun audit --audit-level=high`, secret & SQL guard).
- Added `src/lib/rate-limit.test.ts` (`4` tests), `tests/phase9-pure.node.ts` (`6` tests), and expanded `src/app/api/account/account.test.ts` (`5` tests, covering all 20 table/lookup error paths, >1-page pagination, single corrupted journal fail-closed, cross-user isolation, and provider errors) plus `503` rate-limiter-unavailable checks across route test suites.
- Authored/reconciled `AGENTS.md` and Phase 9/9.1/9.2 architecture, security, readiness, and Free-plan backup/restore documentation in `docs/` (`BACKUP-AND-DISASTER-RECOVERY.md`, including `--remote=<database-url>` CLI reference and pre-restore default-privilege review/post-restore RLS verification).

---

## 2. Verification Status Taxonomy (`Implemented` vs. `Locally/CI Verified` vs. `Staging Verified` vs. `Owner/External Action Pending`)

| Category | Exact Status |
| --- | --- |
| **Implemented & Locally/CI Verified** | TypeScript (`0` errors), ESLint (`0` errors, `0` warnings), Vitest (`18/18` files, `89/89` tests including Phase 9.2 fail-closed rate limit, pagination, and export/delete failure-path tests), `node:test` (`6/6` tests), `NODE_ENV=production npm run build` & `NODE_ENV=production npm run cf:build` (`.open-next/worker.js`), `bun audit --audit-level=high` (`0` high/critical), official Philippine hotline source verification (`2026-12-15`), `wrangler.jsonc` `"AUTH_SIGNUP_ENABLED": "false"` closed registration guard. |
| **Implemented, Not Live Staging Verified (`Staging Verified`: Pending)** | Multi-user two-account PostgREST/RLS staging isolation tests, transactional `TEST 1–8` (`ROLLBACK`) re-run in SQL Editor, live `POST /api/account/delete` & complete-or-fail `GET /api/account/export` against staging `SUPABASE_SERVICE_ROLE_KEY`, live Hyperdrive `api_rate_limits` staging check, encrypted off-site manual `supabase db dump` verification & 9-step staging restore/decryption rehearsal, authenticated Chromium walkthrough, physical screen-reader AT walkthroughs (NVDA/VoiceOver/TalkBack), production Core Web Vitals telemetry. |
| **Owner / External Action Pending** | Confirm effective Cloudflare Dashboard `AUTH_SIGNUP_ENABLED` variable (`wrangler.jsonc` sets `keep_vars: true` — **Owner action / Not verified**); provision `SUPABASE_SERVICE_ROLE_KEY`, `JOURNAL_ENCRYPTION_KEY`, and `RATE_LIMIT_SECRET` (optional dedicated secret) in Cloudflare secrets + separate off-site key vault custody; run Git-history secret scan (`Not run / owner action` — `.git` absent locally); create & verify encrypted off-site manual `supabase db dump` + staging restore/decryption rehearsal (automated backups/PITR are `Not available on current Free plan — accepted plan limitation`); obtain DPO/legal counsel sign-off & Trust/Safety moderator staffing. |
