# KALMA — Phase 9 Implementation Report

**Date:** `2026-12-15`  
**Assignment:** Phase 9 ONLY — Security Hardening, Privacy Audit, Quality Assurance, Accessibility/Performance Polish & Production Readiness. Zero new product modules added; Warm Lantern design system and Supabase Auth UUID identity preserved.

---

## 1. Completed & Verified Work

### A. Security & Privacy Hardening
- **`next.config.ts`:** Added security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `X-DNS-Prefetch-Control: off`, `X-Permitted-Cross-Domain-Policies: none`) and `Cache-Control: private, no-store, max-age=0` + `Pragma: no-cache` on `/api/(.*)`.
- **`src/lib/supabase/origin.ts` & `src/app/auth/callback/route.ts`:** Blocked control bytes, backslashes, and non-localhost URL outputs in `safeRedirectPath`; enforced `getRequestOrigin(request)` on callback fallbacks.
- **`src/app/api/auth/*`:** Added explicit `no-store` cache headers, input length limits (`email <= 254`, `password <= 512`), SHA-256 per-account sign-in rate limit (`10 / 900s`), and IP reset-password rate limit (`10 / 900s`).
- **`src/app/api/mood-entries/route.ts`:** Added `isValidUuid` checks in `PATCH`/`DELETE` and `allowRateLimit` across `GET`/`PATCH`/`DELETE`.
- **`src/lib/rate-limit.ts`:** Ordered `JOURNAL_ENCRYPTION_KEY` in salt resolution, bounded/sanitized `requestAddress`, added 2%-sampled stale window cleanup (`> 24h`).
- **`src/app/api/{health,handles}/route.ts`:** Enforced explicit `no-store` cache headers.
- **`src/lib/community/constants.ts`, `src/components/app/moderation-dashboard.tsx`, `src/db/modules/{community,support-circles}.ts`:** Aligned audit labels (`archive_circle`) and Drizzle non-runtime mirrors with `docs/supabase-post-phase8-fixes.sql`.

### B. RA 10173 User Data Export & Account Deletion
- **`src/lib/account/privacy-tools.ts`, `src/app/api/account/export/route.ts`, `src/app/api/account/delete/route.ts`, `src/lib/supabase/server.ts`, `.env.example`:**
  - `GET /api/account/export`: Authenticated, email-verified, onboarded, rate-limited (`5/hr`) personal JSON export with server-decrypted journal plaintext, zero ciphertexts/keys/other-user UUIDs, aligned with actual SQL column names (`challenge_date`, `completed_at`, `get_my_blocked_members.handle`, `get_my_community_reports()`, `get_my_support_circles.id`) and scoped admin client lookup for column-restricted social tables (with safe feed fallback).
  - `POST /api/account/delete`: Same-origin CSRF check, `3/hr` rate limit, password reauthentication, `"DELETE MY ACCOUNT"` + checkbox confirmation, fail-closed `503` when `SUPABASE_SERVICE_ROLE_KEY` unset, `auth.admin.deleteUser` cascade, session sign-out, `/sign-in?deleted=1` confirmation banner (`src/components/marketing/auth-form.tsx`).
- **`src/components/app/account-privacy-controls.tsx` & `src/app/(app)/more/page.tsx`:** Surfaced interactive Export & Delete controls on `/more`.

### C. Accessibility, Broken Links & Verified Crisis Data
- Replaced all 6 links pointing to dev-only `/preview/home` across `support/page.tsx`, `hero.tsx`, `final-cta.tsx`, `auth-placeholder.tsx`, and `coming-soon.tsx`.
- Enlarged sub-44px interactive controls (`>= 44x44px`) across Relax, Play, Mood, Community, and Support Circles; replaced `role="img"` with `role="group"` + tile labels in `PatternPuzzleGame`; strengthened keyboard focus styling in `DigitalColoring`.
- Re-verified Philippine emergency `911` and DOH/NCMH `1553` crisis hotlines against `e911.gov.ph`, `ncmh.gov.ph`, and `pia.gov.ph` (`lastVerified: "2026-12-15"`).

### D. Automated Tests, CI/CD & Documentation
- Added `.github/workflows/ci.yml` (`bun install --frozen-lockfile`, `typecheck`, `lint`, Vitest, `node:test`, `NODE_ENV=production` `build` & `cf:build`, `bun audit --audit-level=high`, secret & SQL guard).
- Added `tests/phase9-pure.node.ts` (`6` suites) and `src/app/api/account/account.test.ts` (`3` suites), plus expanded `mood-entries` and `community/constants` tests.
- Authored all 15 Phase 9 production-readiness documents in `docs/` (including Phase 9.1 Free-plan manual CLI backup, exclusions, separate `JOURNAL_ENCRYPTION_KEY` custody, and safe 8-step staging restore plan in `BACKUP-AND-DISASTER-RECOVERY.md`) and updated `.gitignore` to exclude `/backups/` and dump archives without ignoring migration SQL files.

---

## 2. Implemented vs. Live-Verified vs. Remaining Blockers

| Category | Exact Status |
| --- | --- |
| **Completed & Locally Verified** | TypeScript (`0` errors), ESLint (`0` errors, `0` warnings), Vitest (`17/17` files, `83/83` tests), `node:test` (`6/6` suites), `NODE_ENV=production npm run build` (`28` static pages + dynamic/API routes), `NODE_ENV=production npm run cf:build` (`.open-next/worker.js`), `GET /api/health` (`200 {"ok":true}`), live `curl` HTTP security headers & origin/auth checks (`401`/`403`), headless Chromium visual/DOM/theme/reduced-motion audit (`360px`, `390px`, `430px`, `1440px`, `0` console errors, `0` overflow), official Philippine hotline source verification (`2026-12-15`), `wrangler.jsonc` `"AUTH_SIGNUP_ENABLED": "false"` closed registration guard. |
| **Implemented, Not Live-Verified in Staging** | Multi-user two-account PostgREST/RLS staging isolation tests, transactional `TEST 1–8` (`ROLLBACK`) re-run in SQL Editor, live `POST /api/account/delete` & full social `GET /api/account/export` against staging `SUPABASE_SERVICE_ROLE_KEY`, encrypted off-site manual `supabase db dump` verification & staging restore/decryption rehearsal, authenticated Chromium walkthrough, physical screen-reader AT walkthroughs (NVDA/VoiceOver/TalkBack), production Core Web Vitals telemetry, Git history secret scan (`.git` absent locally). |
| **Pending External Approval** | DPO appointment, legal counsel review & finalization of Terms/Privacy/Guidelines/Disclaimer/Retention/User-Rights docs, formal Privacy Impact Assessment (RA 10173), legal validation of provisional `18+` checkbox, Trust & Safety moderator staffing & appeal process. |
| **Remaining Launch Gates** | 1) Keep `AUTH_SIGNUP_ENABLED="false"` (now set in `wrangler.jsonc`) until launch gates clear; 2) Provision `SUPABASE_SERVICE_ROLE_KEY` & verify separate off-site vault custody for production `JOURNAL_ENCRYPTION_KEY`; 3) Create & verify an encrypted off-site `supabase db dump` copy + complete the 8-step staging restore & decryption rehearsal (automated backups/PITR are `Not available on current Free plan — accepted plan limitation`). |
