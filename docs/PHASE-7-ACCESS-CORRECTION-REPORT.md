# Phase 7 Security Pre-Flight: Support Circle Access Correction Report

**Date**: 2026-12-14  
**Status**: Implemented in code & SQL migration; **live Supabase execution pending SQL Editor run** (sandbox has no live Supabase credentials).

## 1. Issue Identified
In `docs/supabase-phase7-support-circles.sql`:
1. `get_support_circle_detail(p_circle_id uuid)` included `OR (sc.visibility IN ('listed', 'unlisted') AND sc.archived_at IS NULL)`, which allowed any authenticated, active, onboarded user who knew or guessed an `unlisted` circle UUID to fetch its details (`name`, `description`, `guidelines`, `member_count`, `member_limit`, etc.) without an active/pending membership, valid invitation, or moderator/admin role.
2. `join_support_circle(p_circle_id uuid, p_accept_guidelines boolean)` only rejected `visibility = 'private' OR join_policy = 'invite_only'`, allowing an `unlisted` circle created with `open` or `approval` policy to accept direct join attempts by UUID without an explicit invitation.
3. Table constraints, triggers, RPCs (`create_support_circle`, `update_support_circle_settings`), and circle creation/settings validation only locked `private` circles to `invite_only`, leaving `unlisted` open to `open` / `approval` join policies.

## 2. Changes Applied (Additive & Non-Destructive)
- **Additive SQL migration**: Created `docs/supabase-phase7-access-correction.sql`:
  - Preserves all existing circles, active/pending memberships, and invitations; updates any pre-existing `unlisted` circles to `join_policy = 'invite_only'` instead of deleting or dropping data.
  - Updates `support_circles_private_invite_only` `CHECK` constraint and `validate_support_circle_write()` trigger so both `private` and `unlisted` circles enforce `join_policy = 'invite_only'`.
  - Updates `get_support_circle_detail(p_circle_id uuid)` (`SECURITY DEFINER SET search_path = public`) so `unlisted` circles are only returned to active/pending members (excluding banned), recipients of a valid non-expired `pending` invitation, or global moderators/admins (`OR (sc.visibility = 'listed' AND sc.archived_at IS NULL)`).
  - Updates `join_support_circle(p_circle_id uuid, p_accept_guidelines boolean)` (`SECURITY DEFINER SET search_path = public`) to reject direct joins for both `private` and `unlisted` circles (`IF v_circle.visibility IN ('private', 'unlisted') OR v_circle.join_policy = 'invite_only'`).
  - Updates `create_support_circle` and `update_support_circle_settings` to enforce `invite_only` for `unlisted`.
  - Re-pins `REVOKE ALL ... FROM PUBLIC, anon` and `GRANT EXECUTE ... TO authenticated`.
- **Canonical SQL mirror**: Updated `docs/supabase-phase7-support-circles.sql` in sync for clean fresh installs.
- **Application & UI alignment**:
  - `src/lib/support-circles/constants.ts`: `validateCircleInput` rejects non-`invite_only` join policies for `unlisted` as well as `private` circles.
  - `src/components/app/support-circle-create-form.tsx` & `src/components/app/support-circle-moderation-panel.tsx`: Locks the Join Policy control to `Invite Only` when `unlisted` or `private` visibility is selected.

## 3. Verification Status
- **Static & Mock API/RPC Regression Tests**: Updated `src/lib/support-circles/rls-sql.test.ts` and `src/app/api/support-circles/support-circles.test.ts` to verify `unlisted` non-enumerability (404 detail for uninvited non-members), direct join rejection (403), invalid `unlisted + open` rejection (400), moderator visibility (200), and invited peer access (200).
- **Live Database Verification**: Not executed against live Supabase from this sandbox because no Supabase URL or credentials exist in the local environment. Run `docs/supabase-phase7-access-correction.sql` in Supabase SQL Editor and verify unlisted circle access before relying on it in production.
