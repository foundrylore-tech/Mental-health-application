# KALMA — Phase 6 Implementation Report: Community, Peer Interaction & Moderation System

**Date:** 2026-12-13  
**Phase Scope:** Phase 6 ONLY — Community, Peer Interaction & Moderation System  
**Runtime Authority:** Supabase Auth (`auth.users`, UUID) + Supabase PostgREST with Row Level Security (RLS) on Next.js 16 + Cloudflare Workers (`@opennextjs/cloudflare`)

---

## 1. Executive Summary

Phase 6 introduces KALMA's moderated peer-support Community (`/community`) and role-gated Moderation Dashboard (`/moderation`), designed around emotional safety, pseudonymous identity, bidirectional user blocking, confidential reporting with urgent crisis escalation reminders, and tamper-resistant moderation auditing.

All prior Phase 1–5 systems (authentication, onboarding, urgent support links, mood check-ins, and AES-256-GCM encrypted private journals) remain intact and strictly isolated.

---

## 2. Authentication & Database Architecture Reconciliation

Before designing any Phase 6 tables or routes, the codebase was audited to resolve the historical mismatch between Better Auth/Drizzle text-ID schemas and the live Supabase Auth UUID architecture:

- **Documented in:** `docs/AUTH-DATABASE-ARCHITECTURE.md`
- **Active Runtime Auth:** Supabase Auth (`auth.users(id)` `uuid`), verified via `supabase.auth.getUser()`, `email_confirmed_at`, `user_access`, and `profiles`.
- **Legacy Artifacts Retained Safely:** `src/db/modules/auth.ts`, `src/lib/auth/server.ts`, and Better Auth text-ID schema files were left untouched per `AGENTS.md` without deleting historical files or dropping tables.
- **Phase 6 Schema Alignment:** All 6 Phase 6 tables (`community_posts`, `community_comments`, `community_reactions`, `user_blocks`, `community_reports`, `moderation_actions`) use `uuid` primary keys and `uuid` foreign keys to `auth.users(id)` (documented in `docs/supabase-phase6-community.sql`, mirrored in `src/db/modules/community.ts` and referenced in Section 7 of `docs/supabase-rls-schema.sql`).

---

## 3. Database Schema, RLS, Triggers & Security Functions

**Migration File:** `docs/supabase-phase6-community.sql` (additive, idempotent, non-destructive).

### 3.1 Tables Created
1. `public.community_posts` — `id`, `author_id`, `topic` (8 non-clinical slugs), `post_type` (`discussion | question | small-win | encouragement`), `content` (plain text `1..5000` when active, `''` when soft-deleted), `content_warning` (`<= 160` chars), `status` (`approved | hidden | removed | deleted`), `created_at`, `updated_at`, `deleted_at`.
2. `public.community_comments` — flat chronological replies (`1..1500` chars when active, `''` when soft-deleted), linked to `community_posts(id)` with `ON DELETE CASCADE`.
3. `public.community_reactions` — 4 supportive reactions (`sending-support`, `i-understand`, `thank-you`, `celebrating-you`), enforced `UNIQUE (post_id, user_id)` (1 active reaction per user per post).
4. `public.user_blocks` — private user blocking with `CHECK (blocker_id <> blocked_id)` and `UNIQUE (blocker_id, blocked_id)`.
5. `public.community_reports` — confidential reports targeting `post | comment | user`, 8 categories, optional description (`<= 500` chars), status lifecycle `pending | under_review | actioned | dismissed`, plus partial unique index `community_reports_open_unique` preventing duplicate open reports for the same `(reporter_id, target_type, target_id)`.
6. `public.moderation_actions` — append-only audit log (`moderator_id`, `action_type`, `target_type`, `target_id`, `report_id`, `reason`, `internal_note`, `created_at`).

### 3.2 Triggers & Tamper Resistance
- `preserve_community_post_immutable`, `preserve_community_comment_immutable`, `preserve_community_report_immutable`: protect `id`, `author_id`/`reporter_id`, and `created_at` from alteration while bumping `updated_at`.
- `prevent_moderation_action_mutation`: blocks any `UPDATE` or `DELETE` on `public.moderation_actions`.

### 3.3 `SECURITY DEFINER` Helpers (`SET search_path = public`)
- `public.is_active_onboarded_user()`
- `public.is_moderator_or_admin()`
- `public.is_blocked_between(user_a uuid, user_b uuid)`
- `public.get_public_handles(target_user_ids uuid[])` (exposes pseudonymous `handle` only; never emails)
- `public.resolve_user_id_by_handle(target_handle text)`
- `public.get_moderation_user_statuses(target_user_ids uuid[])` (moderator/admin only; exposes `account_status` only)
- `public.perform_moderation_action(...)` (atomic state transition + audit log insertion; enforces active moderator/admin check, blocks self-suspension, blocks moderators from suspending admins)

### 3.4 Privacy & Least-Privilege Guarantees
- `anon` privileges are revoked across all 6 tables and all 7 functions.
- `moderation_actions` has `INSERT`, `UPDATE`, and `DELETE` revoked from `authenticated`; only `perform_moderation_action` writes audit rows.
- `user_blocks` `SELECT` is strictly `auth.uid() = blocker_id` so blocked users cannot inspect block records, while `is_blocked_between` enforces bidirectional hiding across posts, comments, and reactions.
- Zero joins, RPCs, or routes touch `journal_entries`, `mood_entries`, or user emails.

---

## 4. API Routes Implemented

All mutation endpoints verify same-origin (`verifySameOrigin`), enforce active/verified/onboarded Supabase Auth sessions, validate strict JSON key allowlists, enforce server-side rate limits (`allowRateLimit`), and return `Cache-Control: private, no-store, max-age=0`:

- `src/app/api/community/posts/route.ts` (`GET`, `POST`, `PATCH`, `DELETE`) — chronological feed pagination, topic/category filters, first-time Community Guidelines consent verification (`user_consents` version `community-post-confirm-2026-12-13`), author editing, soft-delete scrubbing (`content = ''`, `status = 'deleted'`).
- `src/app/api/community/comments/route.ts` (`GET`, `POST`, `PATCH`, `DELETE`) — paginated chronological replies, rejects unavailable/blocked/hidden/deleted posts, author edit & soft-delete scrubbing.
- `src/app/api/community/reactions/route.ts` (`POST`, `DELETE`) — set/switch/clear one supportive reaction per user per post.
- `src/app/api/community/blocks/route.ts` (`GET`, `POST`, `DELETE`) — list own blocked handles, block by `postId`/`commentId`/`handle`, unblock silently.
- `src/app/api/community/reports/route.ts` (`GET`, `POST`) — report posts/comments/users, reject self-reports and duplicate open reports, return `urgentNotice` + emergency resource guidance (`/support/urgent`, `911`, `1553`).
- `src/app/api/moderation/reports/route.ts` (`GET`) — moderator/admin-only queue with status filtering, safe reported snapshots, and audit history.
- `src/app/api/moderation/actions/route.ts` (`POST`) — moderator/admin-only execution of `perform_moderation_action`.

---

## 5. UI & Navigation Implementation

- `src/app/(app)/community/page.tsx` + `src/components/app/community-workspace.tsx` + `src/components/app/community-post-card.tsx` + `src/components/app/community-dialogs.tsx`:
  - Topic & category filtering, chronological feed with `"Show older posts"`, composer with optional Content Warning (`ContentWarning` component unrenders warned content until revealed), first-time pre-posting guidelines checkbox, 4 supportive reactions, flat comment drawer, inline editing, delete confirmation, report dialog with urgent help escalation, and private blocked accounts manager.
  - Zero photo/video uploads, zero follower/leaderboard metrics, zero DMs/chatbots, zero sample/mock posts.
- `src/app/(app)/moderation/page.tsx` + `src/components/app/moderation-dashboard.tsx`:
  - Role-gated server route rendering a clean access-denied state for non-moderators.
  - Status tabs (`Pending`, `Under review`, `Actioned`, `Dismissed`, `All`), detail & decision panel requiring a reason, high-impact confirmation modal for removal/suspension, and Audit History log table.
- Navigation (`src/lib/navigation.ts`, `src/components/layout/app-nav.tsx`, `src/components/layout/app-shell.tsx`, `src/app/(app)/layout.tsx`, `src/app/(app)/more/page.tsx`):
  - `/moderation` appears in the desktop sidebar and `/more` settings page **only** when the signed-in user's `user_access.role` is `'moderator'` or `'admin'`.

---

## 6. Verification Results

Executed locally in the workspace on 2026-12-13:

| Check | Command | Result |
|---|---|---|
| ESLint | `npm run lint` | Passed (0 errors, 0 warnings) |
| TypeScript | `npm run typecheck` | Passed (0 errors) |
| Automated Test Suite | `npm run test` | Passed (9 test files, 46 tests passed) |
| Next.js Production Build | `NODE_ENV=production npm run build` | Passed (all routes compiled cleanly) |
| Cloudflare Workers OpenNext Build | `NODE_ENV=production npx opennextjs-cloudflare build` | Passed (`.open-next/worker.js` generated cleanly) |

### Phase 6 Test Coverage Added
- `src/lib/community/constants.test.ts` (5 tests): enum counts, plain-text normalization, UUID validation, post & comment bounds.
- `src/lib/community/rls-sql.test.ts` (6 tests): RLS enforcement, `anon` revocations, bidirectional block isolation, append-only `moderation_actions`, `SET search_path = public` on all 7 `SECURITY DEFINER` functions, and zero references to `journal_entries` or `mood_entries`.
- `src/app/api/community/community.test.ts` (6 multi-scenario integration tests): stateful RLS-aware harness verifying unauthenticated/unverified/suspended/non-onboarded/CSRF blocks, guidelines confirmation, post/comment CRUD & soft-delete scrubbing, reaction uniqueness & switching, bidirectional user blocks, report deduplication & urgent help metadata, role-gated moderation workflow & audit trail, rate limiting, and DB error sanitization.

### Honest Limitations / Pending Manual Deployment Steps
1. **Live Supabase SQL Execution Required:** `docs/supabase-phase6-community.sql` was verified statically and via simulated RLS harness tests, **not** executed against a live production Supabase database from this sandbox. You must run `docs/supabase-phase6-community.sql` in the **Supabase SQL Editor** before deploying/using `/community` and `/moderation` in production.
2. **Moderator Role Assignment:** To test `/moderation`, update a trusted account's `public.user_access.role` to `'moderator'` or `'admin'` in Supabase (client users cannot self-promote due to `user_access` RLS).
3. **Interactive Browser Walkthrough:** Live authenticated browser testing in production requires running the Phase 6 SQL migration first, then verifying post creation, reactions, blocking, reporting, and moderation on `https://mental-health-application.kcom.workers.dev`.
