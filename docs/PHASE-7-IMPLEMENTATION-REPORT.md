# KALMA — Phase 7 Implementation Report: Support Circles & Small Group Peer Support

**Date:** 2026-12-14  
**Phase Scope:** Phase 6 Security Pre-Flight Hardening + Phase 7 Support Circles & Small Group Peer Support  
**Runtime Authority:** Supabase Auth (`auth.users`, UUID) + Supabase PostgREST with Row Level Security (RLS) and hardened `SECURITY DEFINER` RPCs on Next.js 16 + Cloudflare Workers (`@opennextjs/cloudflare`)

---

## 1. Executive Summary

Phase 7 introduces **Support Circles** (`/support-circles`, `/support-circles/create`, `/support-circles/[circleId]`): small, topic-based, calm peer-support groups (maximum 12 active members per circle) with private group discussions, safe membership controls, privacy-preserving hashed invitations, circle-level moderation, and anonymous safety reporting with escalation to KALMA's global `/moderation` queue.

Before implementing Support Circles, the **Phase 6 Security Pre-Flight Hardening** (`docs/supabase-phase6-hardening.sql`, `docs/PHASE-6-HARDENING-REPORT.md`) closed raw PostgREST UUID exposure across all Phase 6 Community & Moderation tables and introduced user-facing `account_warnings` notices (`<AccountWarningsBanner />` via `/api/account/warnings`).

All prior Phase 1–6 protections remain intact: no DMs, no 1:1 private messaging, no real-time presence/typing indicators, no voice/video calls, no AI features or auto-matching from mood/journal entries, no public circle discussions, no follower counts or leaderboards, and no modification to `wrangler.jsonc`, `open-next.config.ts`, `src/db/index.ts`, `src/lib/runtime-env.ts`, or `src/lib/auth/server.ts`.

---

## 2. Phase 6 Security Pre-Flight Summary

Full details are documented in `docs/PHASE-6-HARDENING-REPORT.md`. In summary:

- **Column-Level PostgREST Hardening (`docs/supabase-phase6-hardening.sql`):** Revoked direct table-level `SELECT` on `community_posts`, `community_comments`, `community_reactions`, `user_blocks`, `community_reports`, and `moderation_actions`, replacing them with narrow column-level `SELECT` grants that omit raw internal UUID columns (`author_id`, `user_id`, `reporter_id`, `reviewed_by`, `moderator_id`, `blocker_id`, `blocked_id`) and `moderation_actions.internal_note`.
- **Sanitized RPC Layer:** Community and moderation API routes now read through `SECURITY DEFINER SET search_path = public` RPCs (`get_community_posts_feed`, `get_community_comments_page`, `set_community_reaction`, `get_my_blocked_members`, `block_community_member`, `unblock_community_member`, `submit_community_report`, `get_my_community_reports`, `get_moderation_reports_queue`, `get_moderation_actions_log`) returning pseudonymous handles (`author_handle`, `reporter_handle`, etc.) and `is_own` booleans instead of raw user UUIDs.
- **User-Facing Policy Warnings (`public.account_warnings`):** Issuing a warning via `perform_moderation_action` now creates both an immutable audit record and a calm, supportive user-facing notice showing only the non-clinical `policy_reason` (never moderator `internal_note`).

---

## 3. Support Circles Database Architecture & Security

**Migration File:** `docs/supabase-phase7-support-circles.sql` (additive, idempotent, non-destructive)  
**Drizzle Schema Mirror:** `src/db/modules/support-circles.ts` (re-exported in `src/db/schema.ts`)

### 3.1 Tables Created (8 Tables, All `auth.users(id)` UUID Foreign Keys)
1. `public.support_circles` — Circle metadata (`id`, `owner_id`, `name`, `description`, `topic`, `visibility` `'open' | 'request_to_join' | 'unlisted'`, `max_members` `<= 12`, `guidelines`, `status` `'active' | 'archived' | 'suspended'`, `is_official`, `created_at`, `updated_at`, `archived_at`).
2. `public.support_circle_memberships` — Membership state (`'active' | 'pending' | 'declined' | 'removed' | 'left' | 'banned'`), roles (`'owner' | 'moderator' | 'member'`), unique partial index ensuring 1 active/pending row per `(circle_id, user_id)`.
3. `public.support_circle_invitations` — Invitations storing only SHA-256 `token_hash` (never plaintext tokens), optional `invitee_id` (`invitee_handle` resolved server-side), 7-day expiry (`expires_at`), and status (`'pending' | 'accepted' | 'declined' | 'revoked' | 'expired'`).
4. `public.support_circle_posts` — Private group posts (only `approved | hidden | removed | deleted`), optional `content_warning`, pinned flag (max 3 pinned posts enforced server-side), and soft-delete scrubbing (`content = ''`, `status = 'deleted'`).
5. `public.support_circle_comments` — Flat chronological discussion replies with soft-delete scrubbing.
6. `public.support_circle_reports` — Confidential circle reports supporting the canonical `REPORT_REASONS` (`harassment`, `threatening`, `harmful-advice`, `spam-scam`, `impersonation`, `privacy-violation`, `inappropriate-graphic`, `other`), optional `escalation_reason`, `escalated_to_global` flag, and duplicate open-report prevention.
7. `public.support_circle_actions` — Append-only circle moderation & governance log (immutable via trigger).
8. `public.support_circle_notifications` — Lightweight in-app event alerts for circle updates without DMs or real-time sockets.

### 3.2 Privacy, Atomicity & Least-Privilege Guarantees
- **`anon` Revocations & Column-Level `SELECT`:** `anon` has zero table or function privileges. `authenticated` column-level `SELECT` grants omit all internal user UUIDs (`owner_id`, `user_id`, `author_id`, `inviter_id`, `invitee_id`, `reporter_id`, `reviewed_by`, `actor_id`) and `token_hash`.
- **28 `SECURITY DEFINER SET search_path = public` RPCs:** All directory lookups, workspace loads, membership transitions, atomic capacity checks (`max_members <= 12` under row lock `FOR UPDATE`), ordinary member 1-active-owned-circle limits, ownership transfers, invitation creation/redemption, post/comment feeds (with bidirectional `user_blocks` filtering), anonymous reporting, circle moderation, and global escalation execute through validated RPCs.
- **Strict Isolation:** Zero queries, joins, or RPCs access `journal_entries`, `mood_entries`, emails, or real-world identities.

---

## 4. Backend API Routes & Constants

- **Constants & Validation (`src/lib/support-circles/constants.ts`, `src/lib/support-circles/server.ts`):** Topic catalog (`CIRCLE_TOPICS`), visibility/status enums, safe plain-text normalization, SHA-256 invitation token generation/hashing, and standardized HTTP error mapping.
- **API Endpoints (`Cache-Control: private, no-store, max-age=0`, `verifySameOrigin`, active/verified/onboarded auth guards, strict JSON allowlists, server-side rate limiting):**
  - `src/app/api/support-circles/route.ts` (`GET`, `POST`) — Directory tabs (`discover`, `my-circles`), topic/search filtering, and creating circles.
  - `src/app/api/support-circles/[circleId]/route.ts` (`GET`, `PATCH`) — Circle detail fetch, settings updates, ownership transfer (`transfer_ownership`), and archiving (`archive`).
  - `src/app/api/support-circles/[circleId]/membership/route.ts` (`GET`, `POST`, `PATCH`, `DELETE`) — Join / request to join, approve/decline requests, promote/demote circle moderators, remove/ban members, and leave circle cleanly.
  - `src/app/api/support-circles/[circleId]/invitations/route.ts` (`POST`, `DELETE`) — Create handle-targeted or single-use invite links (returns raw token once to creator; only hash stored) and revoke pending invites.
  - `src/app/api/support-circles/invitations/route.ts` (`GET`, `POST`) — View pending invitations and accept/decline by invitation ID or token.
  - `src/app/api/support-circles/[circleId]/posts/route.ts` (`GET`, `POST`, `PATCH`, `DELETE`) — Paginated chronological posts, first-time guidelines confirmation, author edit/delete, and moderator pin/hide/remove.
  - `src/app/api/support-circles/[circleId]/comments/route.ts` (`GET`, `POST`, `PATCH`, `DELETE`) — Paginated replies with author edit and soft-delete scrubbing.
  - `src/app/api/support-circles/[circleId]/reports/route.ts` (`POST`) — Anonymous reporting with urgent safety resource guidance (`/support/urgent`, `911`, `1553`) and automatic global escalation for high-severity categories (`threatening`, `harmful-advice`, `inappropriate-graphic`).
  - `src/app/api/support-circles/[circleId]/moderation/route.ts` (`GET`, `POST`) — Circle moderator/owner report queue, decision execution, and sanitized action log (omitting member UUIDs).
  - Updated `src/app/api/moderation/reports/route.ts` and `src/app/api/moderation/actions/route.ts` — Global moderators can review escalated circle reports (`circleReports`) and issue global actions (`perform_global_circle_moderation_action`) without accessing private non-escalated discussions.

---

## 5. UI & Navigation Implementation

- **Navigation (`src/lib/navigation.ts`, `src/components/layout/app-nav.tsx`, `src/app/(app)/more/page.tsx`):** Added **Circles** (`/support-circles`) alongside Home, Community, Relax, Journal, and Urgent Help, keeping emergency support accessible everywhere.
- **Directory & Invitations (`src/app/(app)/support-circles/page.tsx`, `src/components/app/support-circles-directory.tsx`):**
  - Discoverable circles, My Circles tab, topic filters, search, pending invitation cards, token redemption form, non-clinical guidelines banner, and link to `/support/urgent`.
- **Circle Creation (`src/app/(app)/support-circles/create/page.tsx`, `src/components/app/support-circle-create-form.tsx`):**
  - Calm guided form enforcing name, topic, visibility (`open`, `request_to_join`, `unlisted`), member limit (2–12), supportive guidelines, and non-clinical scope acknowledgment.
- **Circle Workspace & Moderation (`src/app/(app)/support-circles/[circleId]/page.tsx`, `src/components/app/support-circle-workspace.tsx`, `src/components/app/support-circle-post-card.tsx`, `src/components/app/support-circle-members-panel.tsx`, `src/components/app/support-circle-moderation-panel.tsx`, `src/components/app/support-circle-dialogs.tsx`):**
  - Join/request gate before revealing private discussions to non-members; tabs for **Discussion**, **Members & Invites**, and role-gated **Circle Safety & Settings** (pending requests, anonymous circle reports, escalation to global moderation, circle archive, and ownership transfer).
  - Supports `<ContentWarning>` disclosure toggles, inline editing, soft-delete confirmation, confidential reporting, and urgent-support links.
- **Global Moderation Extension (`src/components/app/moderation-dashboard.tsx`):**
  - Added the **Escalated circles** tab for KALMA global moderators/admins to review escalated circle reports and act on offending circles or posts.

---

## 6. Verification Results

Executed cleanly in the workspace after all final edits:

| Check | Command | Result |
|---|---|---|
| ESLint | `npm run lint` | Passed (0 errors, 0 warnings) |
| TypeScript | `npm run typecheck` | Passed (0 errors) |
| Automated Test Suite | `npm run test` | Passed (**13 test files, 68 tests passed**) |
| Next.js Production Build | `NODE_ENV=production npm run build` | Passed (all routes compiled cleanly) |
| Cloudflare Workers OpenNext Build | `NODE_ENV=production npx opennextjs-cloudflare build` | Passed (`.open-next/worker.js` bundled cleanly) |

### Phase 6 Hardening & Phase 7 Test Coverage Added
- `src/lib/community/hardening-sql.test.ts` (4 tests): Column-level `SELECT` restrictions, RPC security (`SET search_path = public`), `account_warnings` immutability, and absence of raw UUID leaks.
- `src/lib/support-circles/constants.test.ts` (5 tests): Topic slugs, non-clinical copy validation, plain-text normalization, and circle/post/comment size bounds.
- `src/lib/support-circles/rls-sql.test.ts` (5 tests): RLS enforcement across all 8 tables, `anon` revocations, column-level `SELECT` omissions, append-only `support_circle_actions`, `SET search_path = public` across all 28 `SECURITY DEFINER` RPCs, `token_hash` enforcement, and zero references to `journal_entries` or `mood_entries`.
- `src/app/api/support-circles/support-circles.test.ts` (7 test groups covering 50 end-to-end scenarios via stateful Supabase RLS/RPC harness): Unauthenticated/unverified/suspended/CSRF enforcement, directory discovery & unlisted privacy, 1-active-owned-circle limit & capacity cap (`<= 12`), open/request-to-join/ban/leave/ownership-transfer workflows, hashed single-use & handle-targeted invitations with 7-day expiry, private discussion isolation + pin cap (`<= 3`) + bidirectional user block hiding + soft-delete scrubbing, anonymous reporting + duplicate prevention + urgent notice + escalation to `/api/moderation/reports` without raw user UUID leakage.

### Honest Limitations & Pending Manual Deployment Steps
1. **Live Supabase SQL Execution Required:** Local sandbox environment variables (`SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `DATABASE_URL`) are not configured here, so SQL migrations were verified statically and through stateful mock/harness tests rather than against a live PostgreSQL instance.
2. **Required Run Order in Supabase SQL Editor (Before Production Deploy/Testing):**
   1. Run `docs/supabase-phase6-hardening.sql`
   2. Run `docs/supabase-phase7-support-circles.sql`
3. **Production Verification After Deployment:** Push changes to GitHub so Cloudflare Workers Builds deploys, then verify `/community`, `/home` warnings banner, `/support-circles`, `/support-circles/create`, `/support-circles/[circleId]`, and `/moderation` against live Supabase Auth and Postgres.
