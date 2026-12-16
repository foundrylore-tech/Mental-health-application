# KALMA — Phase 9 / 9.2 Verification Walkthrough

# Security Summary

- **Attack Surface Analyzed:** Public marketing & crisis pages (`/`, `/about`, `/support`, `/support/urgent`, `/legal/*`), authentication & password recovery (`/api/auth/*`, `/auth/callback`), private encrypted journal & mood tracking (`/api/journal-entries`, `/api/mood-entries`), RA 10173 personal data export & self-service account deletion (`/api/account/export`, `/api/account/delete`), Community & Support Circles (`/api/community/*`, `/api/support-circles/*`, `/api/moderation/*`), Hyperdrive Postgres rate limiting (`src/lib/rate-limit.ts`), and Cloudflare Workers deployment (`next.config.ts`, `wrangler.jsonc`).
- **Critical & High-Priority Hardening Applied:**
  - Enforced browser security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-DNS-Prefetch-Control`, `X-Permitted-Cross-Domain-Policies`) in `next.config.ts` and strict `Cache-Control: private, no-store, max-age=0` + `Pragma: no-cache` on all `/api/*`, auth, mood, journal, and account endpoints.
  - Hardened `safeRedirectPath` (`src/lib/supabase/origin.ts`) and `/auth/callback` (`src/app/auth/callback/route.ts`) against ASCII control characters, backslashes, open redirects, and spoofed proxy host headers.
  - Replaced `allowRateLimit` with fail-closed `checkRateLimit` (`"allowed" | "limited" | "unavailable"`) across all 30 rate-limited API routes: in `NODE_ENV=production`, missing Postgres/Hyperdrive config, missing server HMAC secret (`RATE_LIMIT_SECRET` / server secrets — never `SUPABASE_ANON_KEY` or a public string literal), invalid DB rows, or Postgres exceptions fail closed with HTTP `503`; bounded in-memory fallback is limited strictly to non-production (`NODE_ENV !== "production"`).
  - Hardened RA 10173 self-service export (`GET /api/account/export`, `5/hr`) to **complete-or-fail**: requires `SUPABASE_SERVICE_ROLE_KEY` & `JOURNAL_ENCRYPTION_KEY` (`503` if missing), checks every Supabase query error explicitly, paginates deterministically (`EXPORT_PAGE_SIZE = 200` + `id` tie-breaker) without SQL/PostgREST caps, fails with `500` on any single journal decryption error (zero placeholders), scopes all queries to `me.id`, strips ciphertexts/keys/other-user UUIDs/`issued_by`/`token_hash`, and emits `manifest` (`complete: true`, categories, exact item counts).
  - Preserved & tested self-service account deletion (`POST /api/account/delete`: same-origin CSRF check, `3/hr` fail-closed rate limit, password reauthentication, `"DELETE MY ACCOUNT"` + checkbox confirmation, fail-closed `503` when `SUPABASE_SERVICE_ROLE_KEY` unset, `auth.admin.deleteUser`, session sign-out, `/sign-in?deleted=1`).
  - Reconciled `AGENTS.md` and `docs/*` with the actual runtime stack (Supabase Auth + PostgREST/RLS + `getDb()` Hyperdrive used only by active `src/lib/rate-limit.ts` and legacy/inactive `src/lib/auth/server.ts`), `bun.lock` (`bun install --frozen-lockfile`), and verified `--remote=<database-url>` + pre-restore privilege documentation in `BACKUP-AND-DISASTER-RECOVERY.md`.
- **Remaining Launch Gates (`Owner/External Action Pending` & `Staging Verified: Pending`):**
  - Keep `"AUTH_SIGNUP_ENABLED": "false"` in `wrangler.jsonc` and verify Cloudflare Dashboard variable (`Owner action / Not verified` due to `keep_vars: true`) until launch gates clear.
  - Provision `SUPABASE_SERVICE_ROLE_KEY`, `JOURNAL_ENCRYPTION_KEY`, and `RATE_LIMIT_SECRET` (or verify server HMAC secret) in Cloudflare secrets + off-site key vault custody; create & verify an encrypted off-site manual `supabase db dump` backup + complete the 9-step staging restore & decryption rehearsal (`Not verified`; automated backups/PITR are `Not available on current Free plan — accepted plan limitation`); execute live two-user staging PostgREST/RLS + `TEST 1–8` SQL checks; run Git history secret scan (`Not run / owner action`, `.git` absent locally); obtain external PH legal/DPO sign-off.

## Locally/CI Verified Checks

- `bun install --frozen-lockfile` -> Verified against `bun.lock`.
- `npm run typecheck` -> `0` TypeScript errors.
- `npm run lint` -> `0` ESLint errors, `0` warnings.
- `npm run test` -> `18/18` test files passed (`89/89` tests, including `src/lib/rate-limit.test.ts`, expanded `src/app/api/account/account.test.ts`, and fail-closed `503` checks across route suites).
- `npx --yes tsx --test tests/phase9-pure.node.ts` -> `6/6` pure logic & security tests passed.
- `NODE_ENV=production npm run build` & `NODE_ENV=production npm run cf:build` -> Exited `0`; OpenNext Cloudflare Worker bundle generated at `.open-next/worker.js`.
- `bun audit --audit-level=high` -> `0` High/Critical vulnerabilities (`2` moderate dev/build-tooling advisories in `esbuild` & `terser`).
