# KALMA — Final Row Level Security (RLS) Matrix

**Verified Against:** `docs/supabase-rls-schema.sql`, `docs/supabase-phase6-community.sql`, `docs/supabase-phase6-hardening.sql`, `docs/supabase-phase7-support-circles.sql`, `docs/supabase-phase7-access-correction.sql`, `docs/supabase-phase8-activities.sql`, `docs/supabase-post-phase8-fixes.sql`.

---

## 1. Security Model Summary

- **RLS Enforcement:** Enabled on all 22 application tables plus all legacy Phase 3/4 Better Auth/rate-limit tables (`user`, `session`, `account`, `verification`, `rate_limit`, `api_rate_limits`).
- **Anonymous (`anon`) Access:** Completely revoked on all 22 application tables. Only `public.is_handle_available(candidate text)` is callable by `anon` (returns `boolean` only; exposes zero rows or UUIDs).
- **Anti-Enumeration Controls:**
  - `user_id`, `author_id`, `blocker_id`, `blocked_id`, `reporter_id`, `inviter_id`, `invitee_id`, `moderator_id`, and `actor_id` are omitted from `GRANT SELECT (...)` on community/circle tables so PostgREST clients cannot enumerate raw account UUIDs.
  - `public.is_blocked_between(uuid, uuid)` is revoked from `PUBLIC, anon, authenticated`; RLS uses `private.is_blocked_with_viewer(uuid)` bound to `auth.uid()`.
  - Unlisted circles enforce `join_policy = 'invite_only'` and are hidden from `get_support_circle_detail` and `support_circles_select` unless the caller is an active/pending member, holds a valid non-expired invitation, or is a moderator/admin.

---

## 2. Complete Table-by-Table Matrix

| # | Table | Owner Column (`uuid`) | RLS Enabled | `anon` Grants | `authenticated` Privileges & Policy Scope | Mod / Admin Override | Notes / Hardening |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `public.profiles` | `user_id` (`CASCADE`) | Yes | None | `SELECT, INSERT, UPDATE` own (`auth.uid() = user_id`) | None directly | Public handles resolved server-side via sanitized RPCs only |
| 2 | `public.user_access` | `user_id` (`CASCADE`) | Yes | None | `SELECT` own; `INSERT` own ONLY with `role='member'` & `account_status='active'` | Via `service_role` / `perform_moderation_action` | Prevents client self-promotion to mod/admin |
| 3 | `public.user_consents` | `user_id` (`CASCADE`) | Yes | None | `SELECT, INSERT` own (`auth.uid() = user_id`) | None | Append-only policy acceptance audit |
| 4 | `public.mood_entries` | `user_id` (`CASCADE`) | Yes | None | `SELECT, INSERT, UPDATE, DELETE` own (`auth.uid() = user_id`) | **None** | Strictly isolated from community/moderation |
| 5 | `public.journal_entries` | `user_id` (`CASCADE`) | Yes | None | `SELECT, INSERT, UPDATE, DELETE` own (`auth.uid() = user_id`) | **None** | Stores AES-256-GCM ciphertext only; isolated from community/moderation |
| 6 | `public.community_posts` | `author_id` (`CASCADE`) | Yes | None | Column-granted `SELECT` (no `author_id`), `INSERT`, `UPDATE`; active onboarded users see approved unblocked posts or own rows (incl. soft-delete `RETURNING`) | Mod/admin select & moderation via RPCs | Zero direct `DELETE`; soft-delete preserves audit/comments |
| 7 | `public.community_comments` | `author_id` (`CASCADE`) | Yes | None | Column-granted `SELECT` (no `author_id`), `INSERT`, `UPDATE`; gated by `private.can_access_community_post(post_id)` & block check | Mod/admin select & moderation via RPCs | Soft-delete `RETURNING` fixed in post-Phase 8 SQL |
| 8 | `public.community_reactions` | `user_id` (`CASCADE`) | Yes | None | Column-granted `SELECT` (no `user_id`); `SELECT/INSERT/UPDATE` gated by `private.can_access_community_post(post_id)` | None | App toggles via `set_community_reaction` RPC |
| 9 | `public.user_blocks` | `blocker_id`, `blocked_id` (`CASCADE`) | Yes | None | `SELECT (id, created_at)` own; managed via `block_community_member` / `unblock_community_member` / `get_my_blocked_members` RPCs | None | Never leaks target UUIDs |
| 10 | `public.community_reports` | `reporter_id` (`CASCADE`) | Yes | None | Column-granted `SELECT` (no `reporter_id`); own reports or mod/admin | Mod/admin triage via `get_moderation_reports_queue` | Submitted via `submit_community_report` RPC |
| 11 | `public.moderation_actions` | `moderator_id` (`SET NULL`) | Yes | None | Column-granted `SELECT` (no `moderator_id`); `is_moderator_or_admin()` only | Mod/admin read via `get_moderation_actions_log` | Append-only trigger blocks mutation except verified FK nullification |
| 12 | `public.account_warnings` | `user_id` (`CASCADE`), `issued_by` (`SET NULL`) | Yes | None | `SELECT` own + `UPDATE (acknowledged_at)` own | Issued via `perform_moderation_action` / `perform_global_circle_moderation_action` | Immutable trigger preserves policy_reason & ack timestamp |
| 13 | `public.support_circles` | `owner_id` (`SET NULL` + trigger transfer/archive) | Yes | None | Column-granted `SELECT` (no `owner_id`): listed+active OR active member OR `private.has_pending_circle_invitation(id)` OR global mod/admin | Global mod/admin read & archive | `private`/`unlisted` locked to `invite_only` |
| 14 | `public.support_circle_memberships` | `user_id` (`CASCADE`) | Yes | None | Column-granted `SELECT` (no `user_id`): own rows or circle manager | Circle managers & global mod/admin | Managed via `join_support_circle`, `manage_circle_member`, `review_circle_membership_request` |
| 15 | `public.support_circle_invitations` | `inviter_id`, `invitee_id` (`CASCADE`) | Yes | None | Column-granted `SELECT` (no UUID cols / no `token_hash`): own invite or circle manager | Circle managers | Invite creation/acceptance via hashed token / RPCs |
| 16 | `public.support_circle_posts` | `author_id` (`CASCADE`) | Yes | None | Column-granted `SELECT` (no `author_id`), `UPDATE`; active circle member (`is_circle_active_member`) | Circle manager (`is_circle_manager`) | Soft-delete `RETURNING` fixed in post-Phase 8 SQL |
| 17 | `public.support_circle_comments` | `author_id` (`CASCADE`) | Yes | None | Column-granted `SELECT` (no `author_id`), `INSERT`, `UPDATE`; gated by `is_circle_active_member` + `private.can_access_circle_post*` | Circle manager (`is_circle_manager`) | Soft-delete `RETURNING` fixed in post-Phase 8 SQL |
| 18 | `public.support_circle_reports` | `reporter_id` (`CASCADE`) | Yes | None | Column-granted `SELECT` (no `reporter_id`): own reports, circle manager, or global mod if `escalated_to_global` | Global mod if escalated | Submitted via `submit_circle_report` RPC |
| 19 | `public.support_circle_actions` | `actor_id` (`SET NULL`) | Yes | None | Column-granted `SELECT` (no `actor_id`): circle managers or global mod/admin | Global mod/admin | Append-only trigger (cascade allowed only if parent circle deleted) |
| 20 | `public.support_circle_notifications` | `user_id` (`CASCADE`) | Yes | None | Column-granted `SELECT` (no `user_id`) own rows | None | Read/mark-read via `get_my_circle_notifications` & `mark_circle_notifications_read` |
| 21 | `public.user_activity_favorites` | `user_id` (`CASCADE`) | Yes | None | `SELECT (id, user_id, activity_id, created_at)`, `INSERT`, `DELETE` own (`user_id = auth.uid() AND is_active_onboarded_user()`) | **None** | `user_id` select grant added in post-Phase 8 SQL |
| 22 | `public.daily_challenge_completions` | `user_id` (`CASCADE`) | Yes | None | `SELECT (id, user_id, challenge_id, challenge_date, completed_at)`, `INSERT` own | **None** | Immutable except verified `auth.users` account deletion |

*Legacy locked tables:* `public."user"`, `public.session`, `public.account`, `public.verification`, `public.rate_limit`, `public.api_rate_limits` have RLS enabled and `REVOKE ALL` from `anon, authenticated`.

---

## 3. Verification Status

- **Verified by Code & SQL Review + Static Tests:** `rls-sql.test.ts` (community, circles, activities), `hardening-sql.test.ts`, and Supabase SQL Editor structural check queries 1–6 (`PASS` screenshot `2026-12-15`).
- **Pending Staging Multi-User PostgREST E2E:** Direct PostgREST two-user JWT isolation tests (verifying cross-user read denial, unlisted circle concealment, block privacy, and non-callable `is_blocked_between` with real HTTP calls against staging) remain **Not Verified Live** until two test accounts + staging URL/keys are provisioned.
