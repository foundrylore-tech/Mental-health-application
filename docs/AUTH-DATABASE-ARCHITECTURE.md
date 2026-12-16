# KALMA — Authentication & Database Architecture Reconciliation

> Prepared during Phase 6 inspection before creating Community and Moderation schemas.

## 1. Active Runtime Authentication Provider

Inspecting the actual source code confirms **Supabase Auth** (`@supabase/ssr` + `@supabase/supabase-js`) is the active runtime authentication and session provider:

- **Server & Route Clients**: `src/lib/supabase/server.ts` (`createSupabaseServerClient`, `createSupabaseRouteClient`) reads `SUPABASE_URL` and `SUPABASE_ANON_KEY` via `getRuntimeEnv()` and manages HttpOnly session cookies (`httpOnly: true`, `sameSite: "none"` + `secure` + `partitioned` over HTTPS; `sameSite: "lax"` over HTTP).
- **Auth Endpoints**:
  - `src/app/api/auth/sign-up/route.ts` -> `supabase.auth.signUp(...)`
  - `src/app/api/auth/sign-in/route.ts` -> `supabase.auth.signInWithPassword(...)`
  - `src/app/api/auth/sign-out/route.ts` -> `supabase.auth.signOut()`
  - `src/app/api/auth/forgot-password/route.ts` -> `supabase.auth.resetPasswordForEmail(...)`
  - `src/app/api/auth/reset-password/route.ts` -> `supabase.auth.updateUser(...)` / `verifyOtp(...)`
  - `src/app/api/auth/resend-verification/route.ts` -> `supabase.auth.resend(...)`
  - `src/app/auth/callback/route.ts` -> `exchangeCodeForSession(...)` / `verifyOtp(...)`
- **Authorization & Protected App Routes**:
  - `src/lib/auth/access.ts` (`getCurrentUser`, `requireUser`, `requireRole`, `requireActiveAccount`) calls `supabase.auth.getUser()`, verifies `email_confirmed_at`, queries `public.user_access` (`role`, `account_status`), and checks `public.profiles` (`handle`, `onboarding_completed`).
  - `src/app/(app)/layout.tsx`, `src/app/(app)/home/page.tsx`, `src/app/(app)/journal/page.tsx`, `src/app/api/onboarding/route.ts`, `src/app/api/handles/route.ts`, `src/app/api/mood-entries/route.ts`, and `src/app/api/journal-entries/route.ts` all authenticate through Supabase Auth.

**Decision**: Retain **Supabase Auth** as the single authoritative runtime identity and session provider. No second session system is introduced.

---

## 2. User ID Type and Live Database Ownership

- **User ID Type**: PostgreSQL **`uuid`** referencing `auth.users(id)` (`ON DELETE CASCADE`), enforced in `docs/supabase-rls-schema.sql`.
- **Active Application Tables** (all protected by PostgreSQL Row Level Security with `anon` access revoked):
  1. `public.profiles` (`id uuid`, `user_id uuid UNIQUE -> auth.users(id)`, `handle`, `normalized_handle`, `onboarding_completed`)
  2. `public.user_access` (`id uuid`, `user_id uuid UNIQUE -> auth.users(id)`, `role`, `account_status`)
  3. `public.user_consents` (`id uuid`, `user_id uuid -> auth.users(id)`, `policy_type`, `policy_version`, `accepted_at`)
  4. `public.mood_entries` (`id uuid`, `user_id uuid -> auth.users(id)`, `mood`, `created_at`, `updated_at`)
  5. `public.journal_entries` (`id uuid`, `user_id uuid -> auth.users(id)`, `ciphertext`, `iv`, `auth_tag`, `encryption_key_version`, `created_at`, `updated_at`)

**Handle lookup isolation**: `public.profiles` restricts direct `SELECT` to `auth.uid() = user_id` (`profiles_select_own`). Public handle availability uses the `SECURITY DEFINER` function `public.is_handle_available(candidate text)` with `SET search_path = public`.

---

## 3. Inactive / Legacy Components (Better Auth & Drizzle Text Schemas)

The repository retains earlier Phase 3/4 Better Auth and Drizzle files that are **not** used for user sessions:

| File / Artifact | Current Role / Status | Notes |
| --- | --- | --- |
| `src/lib/auth/server.ts` | Inactive / unreferenced at runtime | Configures `betterAuth` with `drizzleAdapter(getDb(), ...)` and reads `BETTER_AUTH_SECRET` / `BETTER_AUTH_URL`. Protected by `AGENTS.md` rule 2; left untouched. |
| `src/app/api/auth/[...all]/` | Empty directory | Contains no `route.ts`; Better Auth catch-all handler is not mounted. |
| `src/db/modules/auth.ts` | Legacy schema definition (`text` PKs) | Defines `user`, `session`, `account`, `verification`, `rateLimit`. |
| `src/db/modules/{profiles,user-access,consents,mood-entries,journal-entries}.ts` | Legacy Drizzle schema mirrors (`text` user IDs) | Reference `user.id` (`text`), matching early `drizzle/0000`–`0004` migrations rather than `auth.users(id)` (`uuid`). |
| `src/db/modules/api-rate-limits.ts` & `src/lib/rate-limit.ts` | Active PostgreSQL rate-limit store (`getDb()` callsite) | Connects via Cloudflare `HYPERDRIVE` / `DATABASE_URL` to `public.api_rate_limits`. Callsite tracing confirms `src/lib/rate-limit.ts` is the only active runtime caller of `getDb()` (alongside inactive `src/lib/auth/server.ts`). In production (`NODE_ENV=production`), missing DB config, missing HMAC secret (`RATE_LIMIT_SECRET` / server secrets), or Postgres errors fail closed (`status: "unavailable"` -> HTTP `503`); bounded in-memory limiting applies only in local dev/test (`NODE_ENV !== "production"`). |
| `docs/supabase-rls-schema.sql` (Section 6) | Lockdown guard | Enables RLS and revokes `anon` and `authenticated` grants on legacy Better Auth tables (`user`, `session`, `account`, `verification`, `rate_limit`, `api_rate_limits`) if present, without deleting rows or dropping tables. |

**Why conflicting Drizzle migrations are NOT generated for Phase 6**:
- Running `drizzle-kit generate` against `src/db/modules/auth.ts` (`public.user` with `text` IDs) would emit foreign keys to `public.user(id)` (`text`) that conflict with the live Supabase `auth.users(id)` (`uuid`) schema and break RLS policies relying on `auth.uid()`.
- Per `AGENTS.md` and Phase 6 instructions, no legacy tables or records are dropped or converted.

---

## 4. Phase 6 Migration & Schema Strategy

1. **Authoritative Database Migrations**:
   - Create an **additive, idempotent SQL migration** in `docs/supabase-phase6-community.sql` (and keep `docs/supabase-rls-schema.sql` aligned for fresh installs).
   - Every community/moderation user reference uses **`uuid REFERENCES auth.users(id)`** (`ON DELETE CASCADE`, or `ON DELETE RESTRICT` / `ON DELETE SET NULL` where appropriate for audit integrity).
   - Enable RLS on every new table, revoke `anon` access completely, and restrict `moderation_actions` inserts to a DB-verified `SECURITY DEFINER` function (`public.perform_moderation_action`) so ordinary users cannot forge or edit moderation audit history.
2. **Application Schema & Constants**:
   - Add modular TypeScript definitions and constants in `src/db/modules/community.ts` and `src/lib/community/constants.ts` matching the UUID Supabase PostgreSQL schema.
   - Keep `journal_entries` and `mood_entries` completely isolated: zero foreign keys, views, or moderation queries touch private journals or mood history.
