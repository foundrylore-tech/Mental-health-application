# KALMA — Phase 12 Prompt 2: Peer-Support & Moderation Safety Report

**Date:** `2026-12-18`  
**Target Repository:** `foundrylore-tech/Mental-health-application`  
**Scope:** Public Community moderation, Support Circle safety/member management, urgent-support visibility, privacy isolation, and Phase 12 hardening (`docs/supabase-phase12-moderation-hardening.sql`).

---

## 1. Executive Summary

| Gate | Status | Summary |
| --- | --- | --- |
| **RBAC, RLS & RPC Hardening** | **PASS (Audited + Mocked Integration)** | Verified strict isolation across Community and Support Circles; fixed cross-circle `circle_member` UUID substitution, added upfront `FOR UPDATE` row locking against concurrent closed-report overwrites, enforced server-side action-target pairing, and added `409 Conflict` RPC error mapping. |
| **Moderation & Circle UI Safety** | **PASS (Code + Pure Tests)** | Added confirmation modals before high-impact/destructive moderation & member actions (`remove_content`, `archive_circle`, ownership transfer, `ban`, `remove`, role promotion/demotion), non-submittable closed-report notices, tab loading/retry states, stale form resets, and clickable `tel:911` / `tel:1553` crisis links inside `CircleReportDialog`. |
| **Verification Suite & Builds** | **PASS** | `npm run typecheck`, `npm run lint`, Vitest (`23` files, `125` tests), Node pure suites (`19` passed, `1` opt-in staging `NOT RUN` skip), `npm run build`, `npm run cf:build`, `compile_applet`, and `lint_applet` all pass. |
| **Mobile Headless Browser Inspection** | **PASS (Public + Design System)** | Headless Playwright at `360x800` and `390x844` verified `0px` horizontal overflow, visible `911` / `1553` urgent `tel:` links (`48px` height), signed-out redirect of `/moderation` and `/support-circles` to `/sign-in`, keyboard `ArrowRight` `Tabs`, `ContentWarning` reveal, `Dialog` `Escape` focus restoration, and zero browser console errors/warnings. |
| **SQL Migration & Authenticated Staging** | **PENDING OWNER APPLY / RUN** | Owner must apply `docs/supabase-phase12-moderation-hardening.sql` to staging/production Supabase via SQL Editor and run an authenticated two-account + moderator walkthrough on staging and a physical mobile device. |

---

## 2. Verified Role & Access Matrix

Verified across `src/lib/auth/*`, `src/app/api/community/*`, `src/app/api/support-circles/*`, `src/app/api/moderation/*`, and SQL policies/RPCs in `docs/supabase-phase6-community.sql`, `docs/supabase-phase7-support-circles.sql`, `docs/supabase-phase7-access-correction.sql`, `docs/supabase-post-phase8-fixes.sql`, and `docs/supabase-phase12-moderation-hardening.sql`:

| Role / Caller State | Public Legal & Urgent Help | Community Feed, Posts, Comments, Reports | Support Circles (`circle_id`-scoped) | Global Moderation Queue & Actions | Private `journal_entries`, `mood_entries`, `email`, Reporter IDs |
| --- | --- | --- | --- | --- | --- |
| **`anon` (Signed out)** | Allowed (`/support/urgent`, `/legal/*`) | Denied (`401` / RLS revoked) | Denied (`401` / RLS revoked) | Denied (`401` / `/moderation` redirects to `/sign-in`) | Denied (`401` / RLS revoked) |
| **Authenticated, unverified / un-onboarded / `suspended`** | Allowed | Read/write gated (`403` onboarding or suspension gate) | Read/write gated (`403` onboarding or suspension gate) | Denied (`403`) | Private tables remain owner-only (`auth.uid() = user_id`), except `suspended` users cannot mutate wellness/community records |
| **Ordinary Active Member** | Allowed | Read visible posts/comments (blocked pairs hidden via `is_blocked_with_viewer`); create own posts/comments; edit/delete own; report & block | Create/join non-full active circles; manage own membership; report within own circle; **cannot** manage other circles or non-members | Denied (`403` — `requireGlobalModerator` rejects non-moderator/admin) | Own `journal_entries`/`mood_entries` only; **never** sees another user's entries, emails, or reporter `reporter_id` |
| **Circle `moderator` / Circle `owner`** | Allowed | Same as ordinary member | Scoped strictly via `is_circle_manager(circle_id)` (no cross-circle access); hide/remove/restore posts & comments, dismiss/review/escalate circle reports, ban/remove members; `owner` only may archive or transfer ownership | Denied (`403` for global `/api/moderation/*`) | **Zero access** to member `journal_entries`, `mood_entries`, or `auth.users.email`; circle queue strips `reporter_id` |
| **Global `moderator` / `admin` (`active`)** | Allowed | Full ordinary participation + moderation triage | Read escalated circle reports & intervene via `perform_global_circle_moderation_action` (`dismiss_report`, `remove_content`, `archive_circle`) | Read triage queue, hide/remove/restore content, issue immutable `account_warnings`, `suspend_account`, view sanitized `moderation_actions` audit log | **Zero access** to `journal_entries`, `mood_entries`, `auth.users.email`, or raw `reporter_id` in moderation queues |

---

## 3. Concrete Defects Fixed in Phase 12 Prompt 2

### A. Server Validation & RPC Status Mapping
- **Shared Validation & Action Helpers (`src/lib/community/moderation-helpers.ts`):**
  - Enforced strict action-target pairing in `validateCommunityModerationPayload` (`hide_post` -> `post`, `hide_comment` -> `comment`, `issue_warning` / `suspend_account` -> `user`, report status transitions -> `report`), `validateGlobalCircleModerationPayload` (`archive_circle` requires `targetType === "circle"` and `targetId === circleId`), and `validateLocalCircleModerationPayload` (`remove_content` -> `circle_post` / `circle_comment`, `archive_circle` / ownership/member targeting).
  - Centralized `mapModerationRpcErrorStatus` so concurrent closed-report or capacity/state errors (`already closed`, `already archived`, `already responded`, `already deleted`, `already removed`, `full`) return `409 Conflict` instead of generic `400`/`500` responses, while preserving `403` and `404` status mapping without leaking raw database internals.
  - Wired into `src/app/api/moderation/actions/route.ts` and `src/app/api/support-circles/[circleId]/moderation/route.ts`.

### B. Additive SQL Hardening (`docs/supabase-phase12-moderation-hardening.sql`)
- **`public.submit_circle_report` Cross-Circle Member Fix:** Validates that `p_target_id` actually belongs to `support_circle_memberships` for `p_circle_id` whenever `p_target_type = 'circle_member'`, preventing cross-circle member UUID substitution even when `p_target_handle` is omitted.
- **Upfront Row Locking (`FOR UPDATE`) Against Concurrent Overwrites:** Hardens `public.perform_moderation_action`, `public.perform_circle_moderation_action`, and `public.perform_global_circle_moderation_action` to lock referenced report rows (`FOR UPDATE`) before validation, verify `status IN ('pending', 'under_review')`, and raise `'... already closed'` on stale concurrent reviews so two moderators cannot overwrite an `actioned` or `dismissed` decision.
- **Target-Type Enforcement & Privilege Hygiene:** Verifies `p_target_type` on `hide_post` / `hide_comment`, pins `SECURITY DEFINER SET search_path = public, pg_temp`, revokes `PUBLIC`/`anon`, and grants `EXECUTE` strictly to `authenticated`.

### C. Moderation & Support Circle UI Hardening
- **`src/components/app/moderation-dashboard.tsx`:**
  - Removed duplicate local action type definitions and wired `getCommunityReportActions` / `getGlobalCircleReportActions` plus `isHighImpactCommunityAction` / `isHighImpactGlobalCircleAction`.
  - Added `ConfirmActionDialog` before Escalated Circle `remove_content` and `archive_circle` (in addition to Community `suspend_account`, `issue_warning`, and `remove_content`).
  - Added loading `Skeleton` / `SkeletonText` states and inline `"Try again"` error recovery alerts on the `circles` and `audit` tabs (not just Community reports).
  - Replaced misleading action `<select>` controls on `actioned`/`dismissed` reports with a clear `"Report closed"` non-submittable notice; reset `reason` and `internalNote` cleanly across report selection/filter changes; fixed empty-state filter reset via `handleStatusFilterChange("pending")`.
- **`src/components/app/support-circle-moderation-panel.tsx`:**
  - Added loading skeleton and error retry button for the Circle safety queue, `"Report closed"` guard on closed reports, form reset on selection/filter change, `h-11` (`44px`) `<select>` height for mobile touch targets, and `ConfirmActionDialog` before `remove_content`, `Archive circle`, and `Transfer ownership`.
- **`src/components/app/support-circle-members-panel.tsx`:**
  - Added `ConfirmActionDialog` before `remove`, `ban`, `promote_moderator`, and `demote_moderator` actions so no irreversible or high-impact member change fires on a single accidental tap.
- **`src/components/app/support-circle-dialogs.tsx`:**
  - Split `CircleReportDialog` into a keyed inner form (`key={targetKey}`) so target/reason/details reset cleanly when switching report targets.
  - Added direct `tel:911` and `tel:1553` crisis call links alongside `/support/urgent` (with `onClick={onClose}`) inside the urgent notice rendered when submitting crisis/threatening reports.

---

## 4. Urgent Help, Clinical Boundary & Operational Honesty Audit

- **Philippines Crisis Routing Preserved (`911`, `1553`):** Verified clickable `tel:911` / `tel:1553` links on `/support/urgent`, `/support`, header/footer urgent exits, and `CircleReportDialog` urgent notices, alongside `NCMH` regional numbers (`1800-1888-1553`, `0919-057-1553`, `0917-899-8727`, `0966-351-4518`).
- **Non-Clinical, Non-Judgmental Boundaries:** Audited legal and safety surfaces (`/legal/community-guidelines`, `/legal/disclaimer`, `docs/COMMUNITY-OPERATIONS-AND-MODERATION-POLICY.md`). Kalma does not present diagnosis/treatment claims or live crisis-monitoring promises.
- **Account Warnings & Reconsideration Honesty:** `issue_warning` creates immutable `account_warnings` acknowledged via `/api/community/warnings/[warningId]/acknowledge`; `moderation_actions` and `support_circle_actions` are append-only (`prevent_*_mutation` triggers). `docs/COMMUNITY-OPERATIONS-AND-MODERATION-POLICY.md` explicitly notes that 24/7 human moderation is **not** promised and that staffed moderator rotation and an appeal/reconsideration inbox must be established before enabling public sign-up (`AUTH_SIGNUP_ENABLED`).

---

## 5. Verification Matrix (Locally Verified vs. Pending Staging/Owner Checks)

### Locally Executed & Passed After Final Code Edits
| Check | Command / Tool | Outcome |
| --- | --- | --- |
| TypeScript | `npm run typecheck` | **Passed (`0`)** |
| ESLint | `npm run lint` | **Passed (`0`)** |
| Vitest Unit & Mocked API/RLS Suite | `npm run test` | **Passed (`23` files, `125` tests)** — includes `src/lib/community/moderation-helpers.test.ts` and updated regression suites in `src/app/api/community/community.test.ts` & `src/app/api/support-circles/support-circles.test.ts` |
| Node Pure Logic Suites | `npx --yes tsx --test tests/*.node.ts` | **19 passed, 1 explicit `NOT RUN` skip** (`tests/phase12-moderation-pure.node.ts` + Phases 9–11 pure suites; staging test skipped without `CONFIRM_DISPOSABLE_STAGING`) |
| Next.js Production Build | `NODE_ENV=production npm run build` | **Passed (`0`)** |
| Cloudflare Worker Build | `NODE_ENV=production npm run cf:build` | **Passed (`0`)** |
| Static Asset Hygiene | `ls -la public` & `static-asset-guard.test.ts` | **Passed** (`public/` contains only `public/_headers`) |
| Applet Compile & Lint | `compile_applet` + `lint_applet` | **Passed** |
| Mobile Browser Verification (`playwright-cli`) | `http://localhost:3000` (`360x800` & `390x844`) | **Passed** (`/support/urgent`, `/support`, `/legal/community-guidelines`, `/design-system`, signed-out redirects on `/moderation` & `/support-circles`, `0px` horizontal overflow, `48px` urgent `tel:` links, `Tabs` `ArrowRight`, `ContentWarning` toggle, `Dialog` `Escape` focus return, `0` console errors/warnings) |

### Not Run Locally (Requires Owner Execution on Staging / Real Devices)
1. **Apply `docs/supabase-phase12-moderation-hardening.sql`:** Run in **Staging** Supabase SQL Editor first (then Production) before relying on database-side `FOR UPDATE` locking and `circle_member` membership validation. No database migration was executed remotely by this agent.
2. **Authenticated Two-Account & Moderator Staging Walkthrough:** Local Playwright ran unauthenticated (`SUPABASE_SERVICE_ROLE_KEY` / live project credentials are intentionally absent locally). After applying the Phase 12 SQL migration on staging, verify live moderator, circle-owner, and ordinary-member flows in a browser + physical Android device (`360px`–`390px` viewport): submitting a crisis/threatening report, testing concurrent report closure (`409` feedback), confirming `ConfirmActionDialog` before `ban`/`archive_circle`/`suspend_account`, and verifying non-moderators receive `403` on `/api/moderation/*`.
3. **Operational Pre-Launch Readiness:** Confirm human moderator shift expectations, escalation contacts, and the off-platform appeal/reconsideration inbox before setting `AUTH_SIGNUP_ENABLED="true"` (currently kept `"false"` in `wrangler.jsonc`).
