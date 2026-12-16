# KALMA — Production Database Migration Plan (Phase 9)

**Target Engine:** Supabase PostgreSQL 17 (`auth.users` UUID identity)  
**Rule:** Do **NOT** re-run or edit prior SQL files or legacy `drizzle/0000`–`0004` migrations. Apply missing SQL migrations strictly in dependency order in a dedicated **staging** Supabase project first, then validate with introspection queries before any production change.

---

## 1. Migration Inventory & Authoritative Execution Order

| Order | File | Purpose & Scope | Required for Prod? | Dependencies | Local Code/SQL Status | Live Remote DB Status |
| --- | --- | --- | --- | --- | --- | --- |
| Legacy | `drizzle/0000`–`0004` & `docs/supabase-phase3.sql` | Early Phase 3/4 Better Auth text-ID DDL & `api_rate_limits` | Only `api_rate_limits` (if Hyperdrive rate limiting is enabled) | None | Historical reference | Do not run as new setup if Supabase schema already applied |
| 1 | `docs/supabase-rls-schema.sql` | Core tables (`profiles`, `user_access`, `user_consents`, `mood_entries`, `journal_entries`), UUID FK conversion, `is_handle_available`, legacy table lockdown | **Yes** | `auth.users` | Reviewed & complete | User-reported applied in earlier phases |
| 2 | `docs/supabase-phase6-community.sql` | Community tables (`community_posts`, `community_comments`, `community_reactions`, `user_blocks`, `community_reports`, `moderation_actions`), RLS, audit triggers, moderation RPCs | **Yes** | Order 1 | Reviewed & complete | User-reported applied in earlier phases |
| 3 | `docs/supabase-phase6-hardening.sql` | `account_warnings`, UUID-hiding column grants, sanitized RPCs (`get_community_posts_feed`, `get_my_blocked_members`, `get_my_community_reports`, etc.) | **Yes** | Order 2 | Reviewed & complete | User-reported applied in earlier phases |
| 4 | `docs/supabase-phase7-support-circles.sql` | Support Circles (`support_circles`, `support_circle_memberships`, `support_circle_invitations`, `support_circle_posts`, `support_circle_comments`, `support_circle_reports`, `support_circle_actions`, `support_circle_notifications`) & circle RPCs | **Yes** | Order 3 | Reviewed & complete | User-reported applied in earlier phases |
| 5 | `docs/supabase-phase7-access-correction.sql` | Locks `unlisted` circles to `invite_only`, hides uninvited `unlisted` circles from `get_support_circle_detail` & `join_support_circle` | **Yes** | Order 4 | Reviewed & complete | User-reported applied in earlier phases |
| 6 | `docs/supabase-phase8-activities.sql` | Private `user_activity_favorites` & append-only `daily_challenge_completions` | **Yes** | Order 1 (`is_active_onboarded_user()` from Order 2/3) | Reviewed & complete | User-reported applied in earlier phases |
| 7 | `docs/supabase-post-phase8-fixes.sql` | Creates `private` RLS schema (`is_blocked_with_viewer`, `can_access_community_post`, `has_pending_circle_invitation`, `can_access_circle_post`, `can_access_circle_post_for_write`), revokes `public.is_blocked_between` from `PUBLIC/anon/authenticated`, fixes account deletion (`ON DELETE SET NULL` FKs, audit/challenge immutability triggers, owner succession/archiving), fixes ambiguous RPCs (`create_circle_post`, `get_my_circle_invitations`, `get_support_circle_detail`), fixes `perform_global_circle_moderation_action` audit accuracy, grants `SELECT (user_id)` on Phase 8 tables | **Yes (Mandatory)** | Orders 1–6 | Reviewed & verified idempotent | Structural checks 1–6 verified PASS in user screenshot (`2026-12-15`); transactional `TEST 1–8` (`ROLLBACK`) requires full re-run in SQL Editor after test-script fix |

> **Important Hyperdrive Rate-Limit Table Note:** `src/lib/rate-limit.ts` queries `public.api_rate_limits (key text PRIMARY KEY, hit_count integer NOT NULL, window_started timestamptz NOT NULL)`. Ensure `CREATE TABLE IF NOT EXISTS public.api_rate_limits` exists in Postgres (originally in `docs/supabase-phase3.sql`) with RLS enabled and `REVOKE ALL FROM anon, authenticated` (`docs/supabase-rls-schema.sql` Section 6) so Hyperdrive server connections use durable shared windows while PostgREST clients have zero access.

---

## 2. Critical Review of `docs/supabase-post-phase8-fixes.sql`

Static SQL audit confirmed:
- **Wrapped in `BEGIN; ... COMMIT;`** and idempotent (`CREATE SCHEMA IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`, dynamic `pg_constraint` cleanup, `DROP POLICY IF EXISTS`).
- **Account Deletion Unblocked Safely:**
  - `moderation_actions.moderator_id`, `account_warnings.issued_by`, `support_circles.owner_id`, and `support_circle_actions.actor_id` are altered to nullable with `ON DELETE SET NULL` (no `ON DELETE RESTRICT` remains blocking `auth.users` deletion).
  - `support_circles` enforces `CHECK (owner_id IS NOT NULL OR archived_at IS NOT NULL)`.
  - `validate_support_circle_write()` promotes an active non-suspended (`ua.account_status = 'active'`) moderator first, then oldest active non-suspended member (`ownership_transferred` notification + `transfer_ownership` audit row), or archives the circle (`archived_at := now()`) if no eligible active successor remains.
  - `prevent_moderation_action_mutation()`, `preserve_account_warning_immutable()`, `prevent_circle_action_mutation()`, and `prevent_daily_challenge_mutation()` continue blocking arbitrary `UPDATE`/`DELETE` while allowing only FK cascades/nullifications verified against absent parent rows.
- **`SECURITY DEFINER` & Grants:**
  - All 5 `private.*` helpers (`SET search_path = public, pg_temp`) revoke from `PUBLIC, anon` and grant `EXECUTE` only to `authenticated`.
  - `public.is_blocked_between(uuid, uuid)` is revoked from `PUBLIC, anon, authenticated`.
  - Updated RPCs (`create_circle_post`, `get_my_circle_invitations`, `get_support_circle_detail`, `perform_global_circle_moderation_action`, `get_moderation_actions_log`) use `SET search_path = public, pg_temp`, revoke from `PUBLIC, anon`, and grant `EXECUTE` only to `authenticated`.
  - `GRANT SELECT (user_id)` on `user_activity_favorites` and `daily_challenge_completions` aligns direct RLS filtering with `user_id = auth.uid()`.

---

## 3. Staging Validation & Post-Migration Verification Queries

Run this read-only verification query after applying Orders 1–7 in staging (and confirm against production after approved maintenance window):

```sql
-- 1. Confirm RLS is enabled on every public table
SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;

-- 2. Confirm no anonymous grants exist on sensitive/user tables
SELECT table_name, privilege_type
FROM information_schema.table_privileges
WHERE grantee = 'anon' AND table_schema = 'public';

-- 3. Confirm is_blocked_between is not callable by anon/authenticated
SELECT grantee, privilege_type
FROM information_schema.routine_privileges
WHERE routine_schema = 'public'
  AND routine_name = 'is_blocked_between';

-- 4. Confirm ON DELETE RESTRICT no longer references auth.users
SELECT conrelid::regclass AS table_name, conname, confdeltype
FROM pg_constraint
WHERE contype = 'f'
  AND confrelid = 'auth.users'::regclass
  AND confdeltype = 'r';
```

**Sandbox Limitation Disclosure:** No staging database credentials with write/admin access were available in this container (`npm run db:migrate` is not used for the live Supabase schema). Automated execution of Orders 1–7 in a clean staging Supabase instance and live two-user transactional rollback tests remain **Pending Staging Execution**.
