# Phase 6 Security Pre-Flight Hardening Report

## 1. Deployment & Database Check

- Inspected environment variables in this workspace (`SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `DATABASE_URL`): **none are configured in the local sandbox environment**.
- Therefore, live execution verification against staging/production PostgreSQL could not be run from this environment.
- **Required manual step**: Execute `docs/supabase-phase6-hardening.sql` in the Supabase SQL Editor (after `docs/supabase-rls-schema.sql` and `docs/supabase-phase6-community.sql`). No existing tables or data are dropped; the script is additive and idempotent.

## 2. Community Database Privacy Hardening

Phase 6 previously granted table-level `SELECT` on `community_posts`, `community_comments`, `community_reactions`, `user_blocks`, `community_reports`, and `moderation_actions`, which allowed an authenticated PostgREST client to query raw internal user UUID columns directly (`author_id`, `user_id`, `reporter_id`, `reviewed_by`, `moderator_id`, `blocker_id`, `blocked_id`, and `moderation_actions.internal_note`).

`docs/supabase-phase6-hardening.sql` hardens this without breaking Community:

1. **Column-level privilege restrictions (`REVOKE ALL` + narrow column `GRANT SELECT`)**:
   - `public.community_posts`: omits `author_id` from client `SELECT`.
   - `public.community_comments`: omits `author_id` from client `SELECT`.
   - `public.community_reactions`: omits `user_id` from client `SELECT`.
   - `public.user_blocks`: omits `blocker_id` and `blocked_id` from client `SELECT`.
   - `public.community_reports`: omits `reporter_id` and `reviewed_by` from client `SELECT`.
   - `public.moderation_actions`: omits `moderator_id` and `internal_note` from client `SELECT`.
2. **Sanitized `SECURITY DEFINER` RPCs (`SET search_path = public`, `anon` revoked)**:
   - `get_community_posts_feed(...)`: returns pseudonym `author_handle`, `is_own`, reaction aggregates, viewer reaction, and block-filtered comment counts — zero raw `author_id` or `user_id`.
   - `get_community_comments_page(...)`: returns pseudonym `author_handle` and `is_own` — zero raw `author_id`.
   - `set_community_reaction(...)`: validates visibility and block isolation server-side, updates/deletes caller reaction, and returns updated counts without returning `user_id` lists.
   - `get_my_blocked_members()`, `block_community_member(...)`, `unblock_community_member(...)`: handle-based block management scoped to `auth.uid()`.
   - `submit_community_report(...)`, `get_my_community_reports()`: scopes report submission and status lookup without exposing reviewer UUIDs.
   - `get_moderation_reports_queue(...)`, `get_moderation_actions_log(...)`: restricted strictly via `public.is_moderator_or_admin()` inside SQL, returning pseudonymous handles (`reporter_handle`, `reviewed_by_handle`, `moderator_handle`, `target_handle`) instead of raw user UUIDs.
3. **Updated Next.js API Routes**:
   - Updated `/api/community/posts`, `/api/community/comments`, `/api/community/reactions`, `/api/community/blocks`, `/api/community/reports`, and `/api/moderation/reports` to call the hardened RPCs and never request internal user UUID columns via `.select(...)`.
   - Kept RLS `auth.uid() = author_id` ownership enforcement for direct post/comment edits and soft-deletes (removing client `.eq("author_id", me.id)` filters so revoked column `SELECT` does not fail PostgREST filters).

## 3. User-Facing Moderation Warnings (`account_warnings`)

- Added `public.account_warnings` (also mirrored in Drizzle `src/db/modules/community.ts`), protected by:
  - Row Level Security (`user_id = auth.uid() OR public.is_admin()`).
  - Column-level `SELECT` omitting `issued_by` from ordinary members and disallowing direct client `INSERT`/`DELETE`.
  - Append/acknowledge immutability trigger (`preserve_account_warning_immutable`) preventing tampering with `policy_reason`, `target_type`, `target_id`, or previously set `acknowledged_at`.
- Updated `public.perform_moderation_action` so `issue_warning` creates both:
  1. An immutable `moderation_actions` audit log entry (containing optional moderator `internal_note`), and
  2. A user-facing `public.account_warnings` notice containing **only** the supportive `policy_reason` (never `internal_note` and never creating DMs).
- Added `/api/account/warnings` (`GET`, `POST` acknowledge) and mounted `<AccountWarningsBanner />` on `/home` and `/community` (plus `/support-circles`) so affected users can review and acknowledge guidelines reminders calmly.

## 4. Verification Status

- Verified via static/SQL test suite (`src/lib/community/hardening-sql.test.ts`) and updated API integration test suite (`src/app/api/community/community.test.ts`).
- Live Supabase SQL verification remains pending execution of `docs/supabase-phase6-hardening.sql` in the target Supabase project.
