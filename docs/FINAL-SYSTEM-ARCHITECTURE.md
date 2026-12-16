# KALMA — Final System Architecture (Phase 9)

**Date:** 2026-12-15  
**Scope:** Authoritative runtime, identity, database, encryption, and edge deployment architecture verified against repository source code.

---

## 1. Authoritative Runtime Stack

Source inspection confirms that KALMA runs a **single authoritative authentication and data stack** across development and production:

- **Framework & UI:** Next.js `16.4.6` App Router, React `19.2.6`, TypeScript `5.9.3`, Tailwind CSS v4 (`@fontsource-variable/fraunces` & `@fontsource-variable/inter` self-hosted).
- **Authentication & Identity:** **Supabase Auth** (`@supabase/ssr` + `@supabase/supabase-js`) using **`auth.users(id)` (`uuid`)** as the sole canonical user identifier.
- **Database & API Isolation:** Supabase PostgreSQL 17 with PostgREST, strict **Row Level Security (RLS)**, column-level `SELECT`/`INSERT`/`UPDATE` grants, `private.*` security helper schema (`docs/supabase-post-phase8-fixes.sql`), and hardened `SECURITY DEFINER` RPCs (`SET search_path = public, pg_temp`).
- **Server-Only Crypto & Admin Operations:**
  - Private Journal application-layer AES-256-GCM encryption (`src/lib/crypto/journal-encryption.ts`) using `JOURNAL_ENCRYPTION_KEY`.
  - Self-service account deletion & complete-or-fail personal data export (`src/lib/supabase/server.ts`, `src/app/api/account/export/route.ts`, `src/app/api/account/delete/route.ts`) using `SUPABASE_SERVICE_ROLE_KEY` strictly server-side (never exposed to client bundles). Missing `SUPABASE_SERVICE_ROLE_KEY` fails closed with HTTP `503`.
- **Durable Fail-Closed Rate Limiting:** `src/lib/rate-limit.ts` is the sole active runtime consumer of `getDb()` / Hyperdrive (`HYPERDRIVE` binding) / `DATABASE_URL`, writing HMAC-SHA256 digests (`RATE_LIMIT_SECRET` or server-only fallback secrets — never `SUPABASE_ANON_KEY` or raw IPs) to `api_rate_limits`. In production (`NODE_ENV=production`), missing DB config, missing secret, or DB errors fail closed (`status: "unavailable"` -> HTTP `503` across all API routes); bounded isolate memory is restricted strictly to non-production (`NODE_ENV !== "production"`).
- **Edge Deployment:** Cloudflare Workers (`worker` name `mental-health-application`) packaged with `@opennextjs/cloudflare` (`1.21.0`) and `wrangler.jsonc` (`R2` incremental cache bucket, `IMAGES`, `HYPERDRIVE`, `WORKER_SELF_REFERENCE`).

---

## 2. Architecture & Data Flow Diagram

```text
+-------------------------------------------------------------------------+
| Client Browser (React 19 / Warm Lantern Design System)                  |
| - HttpOnly, SameSite=None/Lax auth cookies only                         |
| - Zero encryption keys, zero service-role keys, zero third-party ads    |
+-----------------------------------+-------------------------------------+
                                    | HTTPS (Same-origin checks on mutations)
                                    v
+-------------------------------------------------------------------------+
| Cloudflare Workers / OpenNext Runtime (.open-next/worker.js)            |
| - Security headers & Cache-Control: private, no-store on /api/*         |
| - Auth Routes (/api/auth/*, /auth/callback) -> Supabase Auth            |
| - Private Mood & Journal API (/api/mood-entries, /api/journal-entries)  |
|   -> AES-256-GCM Encrypt/Decrypt (AAD = [userId, entryId, keyVersion])  |
| - Account Privacy API (/api/account/export, /api/account/delete)        |
| - Community, Circles, Moderation, Challenges APIs                       |
| - Fail-Closed Hyperdrive Rate Limiter (HMAC-SHA256 digests; 503 if down) |
+-------------------+-------------------------------+---------------------+
                    |                               |
     Server-only    |                               | Anon/User-scoped JWT
     Service Role   |                               | PostgREST + RLS
     (Delete/Export)|                               v
                    |               +-------------------------------------+
                    +-------------> | Supabase PostgreSQL 17 & Auth       |
                                    | - auth.users (uuid PK)              |
                                    | - Private tables (mood, journal,    |
                                    |   consents, favorites, challenges)  |
                                    | - Social tables (community, circles)|
                                    | - Audit tables (moderation_actions, |
                                    |   support_circle_actions, warnings) |
                                    | - private.* internal RLS helpers    |
                                    +-------------------------------------+
```

---

## 3. Identity & Legacy Code Reconciliation

1. **No Duplicate Session Systems:** All user routes (`src/app/(app)/*`), middleware/access guards (`src/lib/auth/access.ts`), and API handlers read sessions exclusively via `createSupabaseServerClient()` / `createSupabaseRouteClient()`. User-facing data queries execute over Supabase PostgREST with the authenticated user's session/JWT and rely on PostgreSQL RLS policies and column-level grants. `src/app/api/auth/[...all]/` contains no route handler.
2. **Legacy Better Auth / Drizzle Text-ID Artifacts (Inactive at Runtime):**
   - `src/lib/auth/server.ts` (protected by `AGENTS.md` Rule 2 — unused at runtime; the only other caller of `getDb()` besides active `src/lib/rate-limit.ts`).
   - `drizzle/0000_pale_speedball.sql` through `drizzle/0004_flowery_weapon_omega.sql` (historical Phase 3/4 text-ID DDL).
   - Legacy tables `public."user"`, `session`, `account`, `verification`, `rate_limit` are locked down with RLS enabled and `REVOKE ALL ON ... FROM anon, authenticated` inside `docs/supabase-rls-schema.sql` without destructive drops.
3. **Authoritative Migration Workflow:** Additive, idempotent SQL migrations in `docs/supabase-*.sql` applied sequentially in Supabase (see `docs/PRODUCTION-DATABASE-MIGRATION-PLAN.md`). `drizzle-kit generate` must **not** be used to overwrite Supabase UUID tables.
4. **Drizzle Schema Alignment (`src/db/modules/*`):** Non-runtime schema mirrors for `community.ts` and `support-circles.ts` were reconciled in Phase 9 (`moderatorId`, `issuedBy`, `ownerId`, `actorId` nullable to match `docs/supabase-post-phase8-fixes.sql`).

---

## 4. Complete Application Inventory

- **Public Routes:** `/`, `/about`, `/design-system`, `/forgot-password`, `/get-started`, `/legal/{terms,privacy,community-guidelines,disclaimer}`, `/onboarding`, `/reset-password`, `/sign-in`, `/support`, `/support/urgent`, `/verify-email`.
- **Authenticated App Routes (gated by `getCurrentUser` + email verification + active status + onboarding):** `/home`, `/mood`, `/journal`, `/relax`, `/relax/{breathing,grounding,mindfulness,sounds}`, `/play`, `/challenges`, `/community`, `/support-circles`, `/support-circles/create`, `/support-circles/[circleId]`, `/moderation`, `/more`. (Dev-only `/preview/home` explicitly returns `notFound()` when `NODE_ENV === "production"`.)
- **API Routes:** `/api/health`, `/api/handles`, `/api/onboarding`, `/api/mood-entries`, `/api/journal-entries`, `/api/activities/favorites`, `/api/challenges`, `/api/account/{warnings,export,delete}`, `/api/auth/{sign-in,sign-up,sign-out,forgot-password,reset-password,resend-verification}`, `/api/community/{posts,comments,reactions,blocks,reports}`, `/api/moderation/{reports,actions}`, `/api/support-circles`, `/api/support-circles/invitations`, `/api/support-circles/[circleId]/{route,posts,comments,membership,invitations,reports,moderation}`, plus `/auth/callback`.
