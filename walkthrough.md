# KALMA — Phase 9 Verification Walkthrough

# Security Summary

- **Attack Surface Analyzed:** Public marketing & crisis pages (`/` `/about`, `/support`, `/support/urgent`, `/legal/*`), authentication & password recovery (`/api/auth/*`, `/auth/callback`), private encrypted journal & mood tracking (`/api/journal-entries`, `/api/mood-entries`), RA 10173 personal data export & self-service account deletion (`/api/account/export`, `/api/account/delete`), Community & Support Circles (`/api/community/*`, `/api/support-circles/*`, `/api/moderation/*`), Hyperdrive Postgres rate limiting (`src/lib/rate-limit.ts`), and Cloudflare Workers deployment (`next.config.ts`, `wrangler.jsonc`).
- **Critical & High-Priority Hardening Applied:**
  - Enforced browser security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-DNS-Prefetch-Control`, `X-Permitted-Cross-Domain-Policies`) in `next.config.ts` and strict `Cache-Control: private, no-store, max-age=0` + `Pragma: no-cache` on all `/api/*`, auth, mood, journal, and account endpoints.
  - Hardened `safeRedirectPath` (`src/lib/supabase/origin.ts`) and `/auth/callback` (`src/app/auth/callback/route.ts`) against ASCII control characters, backslashes, open redirects, and spoofed proxy host headers.
  - Added per-account SHA-256 rate limiting (`10 / 900s`) to `/api/auth/sign-in`, IP rate limiting (`10 / 900s`) to `/api/auth/reset-password`, input length bounds (`email <= 254`, `password <= 512`), UUID checks & rate limits on `/api/mood-entries`, and sanitized salted rate-limiter keys with 24h cleanup (`src/lib/rate-limit.ts`).
  - Implemented RA 10173 self-service export (`GET /api/account/export`, `5/hr`, server-side AES-256-GCM journal decryption, zero ciphertexts/keys/other-user UUIDs, exact SQL column mapping with service-role admin scoping on column-restricted social tables + feed fallback) and self-service deletion (`POST /api/account/delete`, same-origin CSRF check, `3/hr`, password reauthentication, `"DELETE MY ACCOUNT"` + checkbox confirmation, fail-closed `503` when `SUPABASE_SERVICE_ROLE_KEY` unset, `auth.admin.deleteUser`, session sign-out, `/sign-in?deleted=1`).
  - Replaced all 6 user-facing dead links pointing to dev-only `/preview/home`, upgraded interactive button touch targets to `>= 44px`, fixed `PatternPuzzleGame` semantic role/tile labels, improved `DigitalColoring` keyboard focus stroke, and re-verified Philippine `911` & NCMH `1553` hotlines (`2026-12-15`).
  - Added non-deploying CI security & quality workflow (`.github/workflows/ci.yml`), `tests/phase9-pure.node.ts`, and `src/app/api/account/account.test.ts`.
- **Remaining Launch Gates:**
  - Keep `"AUTH_SIGNUP_ENABLED": "false"` in `wrangler.jsonc` (now updated by the owner) and confirm Cloudflare Dashboard settings match until launch gates clear.
  - Provisioning `SUPABASE_SERVICE_ROLE_KEY`, confirming off-site vault custody for `JOURNAL_ENCRYPTION_KEY`, creating & verifying an encrypted off-site manual `supabase db dump` backup + passing the 8-step staging restore & decryption rehearsal (Supabase-managed daily backups/PITR are `Not available on current Free plan — accepted plan limitation`), executing live two-user staging PostgREST/RLS + `TEST 1–8` SQL checks, scanning Git repository history for secrets (`.git` absent locally), and obtaining external PH legal/DPO sign-off remain mandatory before public launch.

## PoC Verification

- **Static & Unit / Integration Verification:**
  - `npm run typecheck` -> `0` TypeScript errors.
  - `npm run lint` -> `0` ESLint errors, `0` warnings.
  - `npm run test` -> `17/17` test files passed (`83/83` tests, covering auth, journal AES-256-GCM encryption, mood CRUD/UUID validation, account export/delete, community/circles/activities SQL & API contracts, moderation labels).
  - `npx --yes tsx --test tests/phase9-pure.node.ts` -> `6/6` pure logic & security tests passed.
  - `bun audit` -> `0` High/Critical vulnerabilities (`2` moderate dev/build-tooling advisories in `esbuild` & `terser`; `bun audit --audit-level=high` exits `0`).
- **Build & Bundle Verification:**
  - `NODE_ENV=production npm run build` -> Exited `0`; prerendered 28 static routes + dynamic/API routes.
  - `NODE_ENV=production npm run cf:build` -> Exited `0`; OpenNext Cloudflare Worker bundle generated cleanly at `.open-next/worker.js`.
- **Live Server & Headless Chromium Verification (`http://localhost:3000`):**
  - `curl` header & origin/auth verification:
    - `GET /` -> `200 OK` with `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-DNS-Prefetch-Control: off`, `X-Permitted-Cross-Domain-Policies: none`.
    - `GET /api/health` -> `200 OK {"ok":true}` with `Cache-Control: private, no-store, max-age=0` & `Pragma: no-cache`.
    - `GET /api/account/export` (unauthenticated) -> `401 Unauthorized` with private no-store cache headers.
    - `POST /api/account/delete` (`Origin: https://evil.example`) -> `403 Forbidden {"error":"Invalid request origin."}`.
    - `POST /api/account/delete` (same-origin unauthenticated) -> `401 Unauthorized`.
    - `GET /home` (unauthenticated) -> `307 Temporary Redirect` to `/sign-in`.
  - Headless Chromium (`playwright-cli`) verification:
    - Desktop (`1440x900`) and Mobile (`360x844`, `390x844`, `430x932`) checks across `/`, `/about`, `/support`, `/support/urgent`, `/sign-in?deleted=1`, `/get-started`, `/forgot-password`, `/legal/{privacy,terms,community-guidelines,disclaimer}`: `0` console errors, `0` warnings, `0` `/preview/` broken links, `0` horizontal overflow (`scrollWidth === innerWidth`), Light & Dark theme toggle verified, mobile menu drawer verified, `prefers-reduced-motion: reduce` verified, account deletion confirmation banner verified.
