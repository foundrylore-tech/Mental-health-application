# AGENTS.md: Kalma (mental health web app)

Read this fully before changing anything. These rules apply to every task.

## Stack and deployment (already working in production)

- Next.js 16 + TypeScript (`App Router`, React 19).
- Active Auth & User Data Path: **Supabase Auth** (`@supabase/ssr` + `@supabase/supabase-js`) and **Supabase PostgREST** using the authenticated user session/JWT, governed by database Row Level Security (RLS) and column/table grants (`docs/supabase-*.sql`). Server-only `SUPABASE_SERVICE_ROLE_KEY` is restricted to `POST /api/account/delete` (`auth.admin.deleteUser`) and `GET /api/account/export` (strictly scoped to `me.id`).
- Active Hyperdrive / Drizzle Postgres Usage: `src/lib/rate-limit.ts` uses `getDb()` from `@/db` (via Cloudflare `HYPERDRIVE` / `DATABASE_URL`) for `public.api_rate_limits`.
- Legacy / Inactive Files: `src/lib/auth/server.ts` (Better Auth + Drizzle `pg`) is unused at runtime and protected under Rule 2 (`src/app/api/auth/[...all]/` has no route handler).
- Database: Supabase Postgres (user-scoped PostgREST/RLS + Hyperdrive binding `HYPERDRIVE` for rate limits).
- Hosting: Cloudflare Workers via the OpenNext adapter (`@opennextjs/cloudflare`). Worker name: `mental-health-application`.
- Live URL: https://mental-health-application.kcom.workers.dev
- Lockfile / CI install: `bun.lock` (`bun install --frozen-lockfile` in `.github/workflows/ci.yml`; no `package-lock.json` exists).
- Deploys: Cloudflare Workers Builds deploys automatically on every push to `main`.
  - Build command: `npx opennextjs-cloudflare build`
  - Deploy command: `npx opennextjs-cloudflare deploy`
- The repository and Supabase are connected. You have no access to the Cloudflare dashboard or to Supabase secrets.

## Rules you must follow

1. Always start from the latest `origin/main` (`git fetch`, then branch from `origin/main`). Open PRs against `main`. Never push directly to `main`.
2. Do NOT modify, remove, or "clean up" these without asking me first:
   - `wrangler.jsonc` (especially `keep_vars`, `vars`, and the hyperdrive / r2 / services bindings)
   - `open-next.config.ts`
   - `src/db/index.ts`
   - `src/lib/runtime-env.ts`
   - `src/lib/auth/server.ts`
   - the Better Auth route (`src/app/api/auth/[...all]/route.ts`)
3. Database access on Cloudflare Workers:
   - User-scoped app queries must use the authenticated Supabase SSR/route client (`src/lib/supabase/server.ts`) so Postgres RLS and column grants apply.
   - Any direct Postgres query via Drizzle/Hyperdrive must use `getDb()` / `db` from `@/db` (used actively by `src/lib/rate-limit.ts`). Never create a global or module-level Pool or connection; connections are created per request in `src/db/index.ts`.
   - Read environment values through `getRuntimeEnv()` from `src/lib/runtime-env.ts`, not raw `process.env`, for anything needed at runtime.
4. Secrets: never commit, print, or hardcode secrets or connection strings. Never create `.env` files with real values.
   - Server secrets (e.g., `SUPABASE_SERVICE_ROLE_KEY`, `JOURNAL_ENCRYPTION_KEY`, `RATE_LIMIT_SECRET`, `BETTER_AUTH_SECRET`, `RESEND_API_KEY`) live as Cloudflare secrets (`wrangler secret put`).
   - Non-secret settings (`BETTER_AUTH_URL`, `NEXT_PUBLIC_SITE_URL`, `AUTH_SIGNUP_ENABLED`, `EMAIL_FROM`) live in `wrangler.jsonc` under `vars`. Note: `wrangler.jsonc` sets `keep_vars: true`, so effective dashboard overrides must be checked in the Cloudflare Dashboard by the owner.
   - If a new env var is needed, tell me its name, whether it is secret, and where it should go. Do not invent values.
5. Keep `AUTH_SIGNUP_ENABLED` as `"false"` in `wrangler.jsonc` unless I explicitly ask to change it.
6. Database changes:
   - Active Supabase UUID tables (`auth.users`) are managed via additive, idempotent SQL migrations under `docs/supabase-*.sql`. Only create Drizzle migrations with `npm run db:generate` if modifying active Drizzle Postgres tables (`api_rate_limits`), and never run migrations against production (owner runs migrations manually).
   - For every new table, list it in the PR description and remind me to enable Row Level Security on it in Supabase (along with explicit `anon`/`authenticated`/RLS policies for any user-scoped table).
   - Never edit or delete existing migration files.
7. Before opening a PR, run and report the result of: `npm run typecheck`, `npm run lint`, `npm run build`, and `npx opennextjs-cloudflare build`. If one fails, fix it or tell me why. Do not open a PR with failing checks you did not mention.
8. Keep PRs small and focused, with a short summary of what changed, which files were touched, and what I must do manually (migration, env vars, Supabase steps).
9. Do not change Cloudflare or GitHub settings, workflows, or build commands. Preview builds are intentionally disabled.

## Product constraints (mental health app)

- Keep the urgent-support links/page easy to reach from every main screen.
- Do not add clinical, diagnostic, or treatment claims. Use supportive, non-judgmental wording.
- User data (mood entries, journal, profile) is private: every query must be scoped to the authenticated user. Never expose one user's data to another, and never log sensitive content.
- Legal pages and consent flows are under legal review. Do not weaken or bypass consent/disclaimer recording.
