-- KALMA Post-Phase 8 Bug Fixes & Security Hardening Migration
-- Additive, idempotent migration targeting Supabase PostgreSQL 17 (`auth.users`).
-- Do NOT re-run or modify prior phase SQL files; apply this once on top of Phases 1-8.

BEGIN;

-- ============================================================================
-- 1. Private Schema for Internal RLS Helpers (Inaccessible via PostgREST API)
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated;

-- Keep public.is_blocked_between for SECURITY DEFINER RPCs and private helpers,
-- but revoke direct API/SQL execution from PUBLIC, anon, and authenticated.
CREATE OR REPLACE FUNCTION public.is_blocked_between(user_a uuid, user_b uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN user_a IS NULL OR user_b IS NULL THEN false
    ELSE EXISTS (
      SELECT 1
      FROM public.user_blocks ub
      WHERE (ub.blocker_id = user_a AND ub.blocked_id = user_b)
         OR (ub.blocker_id = user_b AND ub.blocked_id = user_a)
    )
  END;
$$;

REVOKE ALL ON FUNCTION public.is_blocked_between(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- RLS helper: checks mutual block between auth.uid() and one peer without exposing a two-party oracle.
CREATE OR REPLACE FUNCTION private.is_blocked_with_viewer(p_other_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL OR p_other_user_id IS NULL THEN false
    ELSE EXISTS (
      SELECT 1
      FROM public.user_blocks ub
      WHERE (ub.blocker_id = auth.uid() AND ub.blocked_id = p_other_user_id)
         OR (ub.blocker_id = p_other_user_id AND ub.blocked_id = auth.uid())
    )
  END;
$$;

-- RLS helper: avoids cross-table SELECT on community_posts.author_id
CREATE OR REPLACE FUNCTION private.can_access_community_post(p_post_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.community_posts p
      WHERE p.id = p_post_id
        AND p.status = 'approved'
        AND p.deleted_at IS NULL
        AND NOT public.is_blocked_between(auth.uid(), p.author_id)
    );
$$;

-- RLS helper: avoids cross-table SELECT on support_circle_invitations.invitee_id
CREATE OR REPLACE FUNCTION private.has_pending_circle_invitation(p_circle_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.support_circle_invitations sci
      WHERE sci.circle_id = p_circle_id
        AND sci.invitee_id = auth.uid()
        AND sci.status = 'pending'
        AND sci.expires_at > now()
    );
$$;

-- RLS helper: avoids cross-table SELECT on support_circle_posts.author_id
CREATE OR REPLACE FUNCTION private.can_access_circle_post(p_circle_id uuid, p_post_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.support_circle_posts p
      WHERE p.id = p_post_id
        AND p.circle_id = p_circle_id
        AND p.status = 'approved'
        AND p.deleted_at IS NULL
        AND NOT public.is_blocked_between(auth.uid(), p.author_id)
    );
$$;

-- RLS helper: ensures target circle is unarchived and post is approved/unblocked before comment insert
CREATE OR REPLACE FUNCTION private.can_access_circle_post_for_write(p_circle_id uuid, p_post_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.support_circle_posts p
      JOIN public.support_circles c ON c.id = p.circle_id
      WHERE p.id = p_post_id
        AND p.circle_id = p_circle_id
        AND c.archived_at IS NULL
        AND p.status = 'approved'
        AND p.deleted_at IS NULL
        AND NOT public.is_blocked_between(auth.uid(), p.author_id)
    );
$$;

REVOKE ALL ON FUNCTION private.is_blocked_with_viewer(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.can_access_community_post(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.has_pending_circle_invitation(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.can_access_circle_post(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.can_access_circle_post_for_write(uuid, uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION private.is_blocked_with_viewer(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.can_access_community_post(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.has_pending_circle_invitation(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.can_access_circle_post(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.can_access_circle_post_for_write(uuid, uuid) TO authenticated;

-- ============================================================================
-- 2. Foreign Keys & Audit Check Constraints (Bugs 3, 4, 6)
-- ============================================================================

-- 2a. moderation_actions: allow nullable moderator_id (ON DELETE SET NULL) + full circle audit enums
DO $$
DECLARE
  v_con text;
BEGIN
  ALTER TABLE public.moderation_actions ALTER COLUMN moderator_id DROP NOT NULL;

  FOR v_con IN
    SELECT DISTINCT c.conname
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
    WHERE c.conrelid = 'public.moderation_actions'::regclass
      AND c.contype = 'f'
      AND a.attname = 'moderator_id'
  LOOP
    EXECUTE format('ALTER TABLE public.moderation_actions DROP CONSTRAINT %I', v_con);
  END LOOP;

  ALTER TABLE public.moderation_actions
    ADD CONSTRAINT moderation_actions_moderator_id_fkey
    FOREIGN KEY (moderator_id) REFERENCES auth.users(id) ON DELETE SET NULL;

  FOR v_con IN
    SELECT DISTINCT c.conname
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
    WHERE c.conrelid = 'public.moderation_actions'::regclass
      AND c.contype = 'c'
      AND a.attname IN ('action_type', 'target_type')
  LOOP
    EXECUTE format('ALTER TABLE public.moderation_actions DROP CONSTRAINT %I', v_con);
  END LOOP;

  ALTER TABLE public.moderation_actions
    ADD CONSTRAINT moderation_actions_action_type_check
    CHECK (
      action_type IN (
        'mark_under_review',
        'dismiss_report',
        'hide_post',
        'hide_comment',
        'remove_content',
        'issue_warning',
        'suspend_account',
        'restore_content',
        'archive_circle'
      )
    );

  ALTER TABLE public.moderation_actions
    ADD CONSTRAINT moderation_actions_target_type_check
    CHECK (
      target_type IN (
        'post',
        'comment',
        'user',
        'report',
        'circle',
        'circle_post',
        'circle_comment',
        'circle_member',
        'circle_report'
      )
    );
END $$;

-- 2b. account_warnings: allow nullable issued_by (ON DELETE SET NULL) + allow 'circle' target_type
DO $$
DECLARE
  v_con text;
BEGIN
  ALTER TABLE public.account_warnings ALTER COLUMN issued_by DROP NOT NULL;

  FOR v_con IN
    SELECT DISTINCT c.conname
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
    WHERE c.conrelid = 'public.account_warnings'::regclass
      AND c.contype = 'f'
      AND a.attname = 'issued_by'
  LOOP
    EXECUTE format('ALTER TABLE public.account_warnings DROP CONSTRAINT %I', v_con);
  END LOOP;

  ALTER TABLE public.account_warnings
    ADD CONSTRAINT account_warnings_issued_by_fkey
    FOREIGN KEY (issued_by) REFERENCES auth.users(id) ON DELETE SET NULL;

  FOR v_con IN
    SELECT DISTINCT c.conname
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
    WHERE c.conrelid = 'public.account_warnings'::regclass
      AND c.contype = 'c'
      AND a.attname = 'target_type'
  LOOP
    EXECUTE format('ALTER TABLE public.account_warnings DROP CONSTRAINT %I', v_con);
  END LOOP;

  ALTER TABLE public.account_warnings
    ADD CONSTRAINT account_warnings_target_type_check
    CHECK (
      target_type IN ('post', 'comment', 'user', 'circle', 'circle_post', 'circle_comment', 'circle_member')
    );
END $$;

-- 2c. support_circles: allow nullable owner_id (ON DELETE SET NULL, handled in trigger)
DO $$
DECLARE
  v_con text;
BEGIN
  ALTER TABLE public.support_circles ALTER COLUMN owner_id DROP NOT NULL;

  FOR v_con IN
    SELECT DISTINCT c.conname
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
    WHERE c.conrelid = 'public.support_circles'::regclass
      AND c.contype = 'f'
      AND a.attname = 'owner_id'
  LOOP
    EXECUTE format('ALTER TABLE public.support_circles DROP CONSTRAINT %I', v_con);
  END LOOP;

  ALTER TABLE public.support_circles
    ADD CONSTRAINT support_circles_owner_id_fkey
    FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE SET NULL;

  ALTER TABLE public.support_circles
    DROP CONSTRAINT IF EXISTS support_circles_owner_or_archived;

  ALTER TABLE public.support_circles
    ADD CONSTRAINT support_circles_owner_or_archived
    CHECK (owner_id IS NOT NULL OR archived_at IS NOT NULL);
END $$;

-- 2d. support_circle_actions: allow nullable actor_id (ON DELETE SET NULL) + 'issue_warning'
DO $$
DECLARE
  v_con text;
BEGIN
  ALTER TABLE public.support_circle_actions ALTER COLUMN actor_id DROP NOT NULL;

  FOR v_con IN
    SELECT DISTINCT c.conname
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
    WHERE c.conrelid = 'public.support_circle_actions'::regclass
      AND c.contype = 'f'
      AND a.attname = 'actor_id'
  LOOP
    EXECUTE format('ALTER TABLE public.support_circle_actions DROP CONSTRAINT %I', v_con);
  END LOOP;

  ALTER TABLE public.support_circle_actions
    ADD CONSTRAINT support_circle_actions_actor_id_fkey
    FOREIGN KEY (actor_id) REFERENCES auth.users(id) ON DELETE SET NULL;

  FOR v_con IN
    SELECT DISTINCT c.conname
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
    WHERE c.conrelid = 'public.support_circle_actions'::regclass
      AND c.contype = 'c'
      AND a.attname = 'action_type'
  LOOP
    EXECUTE format('ALTER TABLE public.support_circle_actions DROP CONSTRAINT %I', v_con);
  END LOOP;

  ALTER TABLE public.support_circle_actions
    ADD CONSTRAINT support_circle_actions_action_type_check
    CHECK (
      action_type IN (
        'hide_post',
        'hide_comment',
        'remove_content',
        'restore_content',
        'dismiss_report',
        'mark_under_review',
        'escalate_report',
        'issue_warning',
        'approve_member',
        'decline_member',
        'remove_member',
        'ban_member',
        'promote_moderator',
        'demote_moderator',
        'transfer_ownership',
        'update_circle',
        'archive_circle'
      )
    );
END $$;

-- ============================================================================
-- 3. Trigger Updates for Account Deletion & FK Cascades (Bugs 3 & 4)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.prevent_moderation_action_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Moderation audit records are append-only and cannot be modified or deleted';
  END IF;

  -- Allow ONLY referential ON DELETE SET NULL updates when parent user/report no longer exists.
  IF NEW.id IS NOT DISTINCT FROM OLD.id
    AND NEW.action_type IS NOT DISTINCT FROM OLD.action_type
    AND NEW.target_type IS NOT DISTINCT FROM OLD.target_type
    AND NEW.target_id IS NOT DISTINCT FROM OLD.target_id
    AND NEW.reason IS NOT DISTINCT FROM OLD.reason
    AND NEW.internal_note IS NOT DISTINCT FROM OLD.internal_note
    AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at
    AND (
      NEW.moderator_id IS DISTINCT FROM OLD.moderator_id
      OR NEW.report_id IS DISTINCT FROM OLD.report_id
    )
    AND (
      NEW.moderator_id IS NOT DISTINCT FROM OLD.moderator_id
      OR (
        OLD.moderator_id IS NOT NULL
        AND NEW.moderator_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = OLD.moderator_id)
      )
    )
    AND (
      NEW.report_id IS NOT DISTINCT FROM OLD.report_id
      OR (
        OLD.report_id IS NOT NULL
        AND NEW.report_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM public.community_reports cr WHERE cr.id = OLD.report_id)
      )
    )
  THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Moderation audit records are append-only and cannot be modified or deleted';
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_moderation_action_mutation() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.preserve_account_warning_immutable()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
    OR NEW.user_id IS DISTINCT FROM OLD.user_id
    OR NEW.target_type IS DISTINCT FROM OLD.target_type
    OR NEW.target_id IS DISTINCT FROM OLD.target_id
    OR NEW.policy_reason IS DISTINCT FROM OLD.policy_reason
    OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Account warning records are immutable';
  END IF;

  IF NEW.issued_by IS DISTINCT FROM OLD.issued_by THEN
    IF NOT (
      OLD.issued_by IS NOT NULL
      AND NEW.issued_by IS NULL
      AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = OLD.issued_by)
    ) THEN
      RAISE EXCEPTION 'Account warning records are immutable';
    END IF;
  END IF;

  IF NEW.moderation_action_id IS DISTINCT FROM OLD.moderation_action_id THEN
    IF NOT (
      OLD.moderation_action_id IS NOT NULL
      AND NEW.moderation_action_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.moderation_actions ma WHERE ma.id = OLD.moderation_action_id)
    ) THEN
      RAISE EXCEPTION 'Account warning records are immutable';
    END IF;
  END IF;

  IF NEW.report_id IS DISTINCT FROM OLD.report_id THEN
    IF NOT (
      OLD.report_id IS NOT NULL
      AND NEW.report_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.community_reports cr WHERE cr.id = OLD.report_id)
    ) THEN
      RAISE EXCEPTION 'Account warning records are immutable';
    END IF;
  END IF;

  IF OLD.acknowledged_at IS NOT NULL AND NEW.acknowledged_at IS DISTINCT FROM OLD.acknowledged_at THEN
    RAISE EXCEPTION 'Acknowledged warning timestamp cannot be altered';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.preserve_account_warning_immutable() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.validate_support_circle_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_successor_id uuid;
BEGIN
  NEW.name := regexp_replace(trim(coalesce(NEW.name, '')), '\s+', ' ', 'g');
  NEW.description := trim(coalesce(NEW.description, ''));
  NEW.guidelines := trim(coalesce(NEW.guidelines, ''));

  IF NEW.name ~* '\m(kalma\s*(official|staff|admin|team|mod|moderator|support|care)|official\s*kalma|therapist|psychiatrist|psychologist|counselor|counsellor|psychotherapy|clinician|clinical\s*(team|care|support|group)|medical\s*(advice|team|care)|doctor|dr\.?|crisis\s*(line|hotline|center|centre)|emergency\s*(dispatch|line|support)|suicide\s*hotline)\M' THEN
    RAISE EXCEPTION 'Circle names cannot claim official Kalma staff status or clinical, medical, or emergency care roles';
  END IF;

  IF NEW.visibility IN ('private', 'unlisted') THEN
    NEW.join_policy := 'invite_only';
  END IF;

  IF TG_OP = 'INSERT' AND NEW.owner_id IS NULL THEN
    RAISE EXCEPTION 'Circle owner is required';
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.owner_id IS NOT NULL AND NEW.owner_id IS NULL THEN
    IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = OLD.owner_id) THEN
      IF OLD.archived_at IS NULL THEN
        SELECT m.user_id INTO v_successor_id
        FROM public.support_circle_memberships m
        JOIN auth.users u ON u.id = m.user_id
        JOIN public.user_access ua ON ua.user_id = m.user_id
        WHERE m.circle_id = OLD.id
          AND m.user_id <> OLD.owner_id
          AND m.status = 'active'
          AND ua.account_status = 'active'
        ORDER BY
          CASE WHEN m.role = 'moderator' THEN 0 ELSE 1 END,
          m.joined_at ASC NULLS LAST,
          m.created_at ASC,
          m.id ASC
        LIMIT 1;

        IF v_successor_id IS NOT NULL THEN
          NEW.owner_id := v_successor_id;

          UPDATE public.support_circle_memberships
          SET role = 'owner'
          WHERE circle_id = OLD.id
            AND user_id = v_successor_id
            AND status = 'active';

          INSERT INTO public.support_circle_actions (
            circle_id, actor_id, action_type, target_type, target_id, reason
          )
          VALUES (
            OLD.id,
            NULL,
            'transfer_ownership',
            'circle_member',
            v_successor_id,
            'Ownership automatically transferred when the previous owner deleted their account'
          );

          INSERT INTO public.support_circle_notifications (
            user_id, circle_id, event_type, title, body
          )
          VALUES (
            v_successor_id,
            OLD.id,
            'ownership_transferred',
            'Circle ownership transferred',
            'You are now the owner of ' || NEW.name || '.'
          );
        ELSE
          NEW.owner_id := NULL;
          NEW.archived_at := now();

          INSERT INTO public.support_circle_actions (
            circle_id, actor_id, action_type, target_type, target_id, reason
          )
          VALUES (
            OLD.id,
            NULL,
            'archive_circle',
            'circle',
            OLD.id,
            'Circle automatically archived when the owner deleted their account with no active members remaining'
          );
        END IF;
      END IF;
    ELSE
      RAISE EXCEPTION 'Circle ownership cannot be cleared while the owner account exists';
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_support_circle_write() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.prevent_circle_action_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Allow ONLY cascaded deletes when the parent circle has been deleted.
    IF NOT EXISTS (SELECT 1 FROM public.support_circles sc WHERE sc.id = OLD.circle_id) THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'Circle moderation audit logs are append-only';
  END IF;

  -- Allow ONLY referential ON DELETE SET NULL updates when parent user/report no longer exists.
  IF NEW.id IS NOT DISTINCT FROM OLD.id
    AND NEW.circle_id IS NOT DISTINCT FROM OLD.circle_id
    AND NEW.action_type IS NOT DISTINCT FROM OLD.action_type
    AND NEW.target_type IS NOT DISTINCT FROM OLD.target_type
    AND NEW.target_id IS NOT DISTINCT FROM OLD.target_id
    AND NEW.reason IS NOT DISTINCT FROM OLD.reason
    AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at
    AND (
      NEW.actor_id IS DISTINCT FROM OLD.actor_id
      OR NEW.report_id IS DISTINCT FROM OLD.report_id
    )
    AND (
      NEW.actor_id IS NOT DISTINCT FROM OLD.actor_id
      OR (
        OLD.actor_id IS NOT NULL
        AND NEW.actor_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = OLD.actor_id)
      )
    )
    AND (
      NEW.report_id IS NOT DISTINCT FROM OLD.report_id
      OR (
        OLD.report_id IS NOT NULL
        AND NEW.report_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM public.support_circle_reports r WHERE r.id = OLD.report_id)
      )
    )
  THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Circle moderation audit logs are append-only';
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_circle_action_mutation() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.prevent_daily_challenge_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Allow ONLY cascaded deletes when the owning auth.users account has been deleted.
    IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = OLD.user_id) THEN
      RETURN OLD;
    END IF;
  END IF;

  RAISE EXCEPTION 'Daily challenge completions cannot be modified once recorded';
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_daily_challenge_mutation() FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 4. RLS Policy Fixes & Phase 8 Column Grants (Bugs 5, 7, 8 + Audit Finding)
-- ============================================================================

-- Community posts: use private block helper + allow author soft-delete RETURNING
DROP POLICY IF EXISTS "community_posts_select" ON public.community_posts;
CREATE POLICY "community_posts_select"
  ON public.community_posts FOR SELECT
  TO authenticated
  USING (
    public.is_active_onboarded_user()
    AND (
      (
        status = 'approved'
        AND deleted_at IS NULL
        AND NOT private.is_blocked_with_viewer(author_id)
      )
      OR (author_id = auth.uid() AND (deleted_at IS NULL OR status = 'deleted'))
      OR public.is_moderator_or_admin()
    )
  );

-- Community comments: fix cross-table SELECT on community_posts.author_id + soft-delete RETURNING
DROP POLICY IF EXISTS "community_comments_select" ON public.community_comments;
CREATE POLICY "community_comments_select"
  ON public.community_comments FOR SELECT
  TO authenticated
  USING (
    public.is_active_onboarded_user()
    AND (
      (
        status = 'approved'
        AND deleted_at IS NULL
        AND NOT private.is_blocked_with_viewer(author_id)
        AND private.can_access_community_post(post_id)
      )
      OR (author_id = auth.uid() AND (deleted_at IS NULL OR status = 'deleted'))
      OR public.is_moderator_or_admin()
    )
  );

DROP POLICY IF EXISTS "community_comments_insert_own" ON public.community_comments;
CREATE POLICY "community_comments_insert_own"
  ON public.community_comments FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_active_onboarded_user()
    AND auth.uid() = author_id
    AND status = 'approved'
    AND deleted_at IS NULL
    AND private.can_access_community_post(post_id)
  );

-- Community reactions: fix cross-table SELECT on community_posts.author_id
DROP POLICY IF EXISTS "community_reactions_select" ON public.community_reactions;
CREATE POLICY "community_reactions_select"
  ON public.community_reactions FOR SELECT
  TO authenticated
  USING (
    public.is_active_onboarded_user()
    AND NOT private.is_blocked_with_viewer(user_id)
    AND private.can_access_community_post(post_id)
  );

DROP POLICY IF EXISTS "community_reactions_insert_own" ON public.community_reactions;
CREATE POLICY "community_reactions_insert_own"
  ON public.community_reactions FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_active_onboarded_user()
    AND auth.uid() = user_id
    AND private.can_access_community_post(post_id)
  );

DROP POLICY IF EXISTS "community_reactions_update_own" ON public.community_reactions;
CREATE POLICY "community_reactions_update_own"
  ON public.community_reactions FOR UPDATE
  TO authenticated
  USING (
    public.is_active_onboarded_user()
    AND auth.uid() = user_id
  )
  WITH CHECK (
    public.is_active_onboarded_user()
    AND auth.uid() = user_id
    AND private.can_access_community_post(post_id)
  );

-- Support circles: fix cross-table SELECT on support_circle_invitations.invitee_id
DROP POLICY IF EXISTS "support_circles_select" ON public.support_circles;
CREATE POLICY "support_circles_select"
  ON public.support_circles FOR SELECT
  TO authenticated
  USING (
    public.is_active_onboarded_user()
    AND (
      (visibility = 'listed' AND archived_at IS NULL)
      OR public.is_circle_active_member(id)
      OR public.is_moderator_or_admin()
      OR private.has_pending_circle_invitation(id)
    )
  );

-- Support circle posts: use private block helper + allow author soft-delete RETURNING + tighten WITH CHECK
DROP POLICY IF EXISTS "support_circle_posts_select" ON public.support_circle_posts;
CREATE POLICY "support_circle_posts_select"
  ON public.support_circle_posts FOR SELECT
  TO authenticated
  USING (
    public.is_circle_active_member(circle_id)
    AND (
      (status = 'approved' AND deleted_at IS NULL AND NOT private.is_blocked_with_viewer(author_id))
      OR (author_id = auth.uid() AND (deleted_at IS NULL OR status = 'deleted'))
      OR public.is_circle_manager(circle_id)
    )
  );

DROP POLICY IF EXISTS "support_circle_posts_update_own" ON public.support_circle_posts;
CREATE POLICY "support_circle_posts_update_own"
  ON public.support_circle_posts FOR UPDATE
  TO authenticated
  USING (
    public.is_circle_active_member(circle_id)
    AND auth.uid() = author_id
    AND deleted_at IS NULL
    AND status = 'approved'
    AND EXISTS (
      SELECT 1 FROM public.support_circles c WHERE c.id = circle_id AND c.archived_at IS NULL
    )
  )
  WITH CHECK (
    public.is_circle_active_member(circle_id)
    AND auth.uid() = author_id
    AND (
      (status = 'approved' AND deleted_at IS NULL)
      OR (status = 'deleted' AND deleted_at IS NOT NULL)
    )
  );

-- Support circle comments: fix cross-table SELECT on support_circle_posts.author_id,
-- allow author soft-delete RETURNING, and scope parent-post visibility to non-author/non-manager branch
DROP POLICY IF EXISTS "support_circle_comments_select" ON public.support_circle_comments;
CREATE POLICY "support_circle_comments_select"
  ON public.support_circle_comments FOR SELECT
  TO authenticated
  USING (
    public.is_circle_active_member(circle_id)
    AND (
      (
        status = 'approved'
        AND deleted_at IS NULL
        AND NOT private.is_blocked_with_viewer(author_id)
        AND private.can_access_circle_post(circle_id, post_id)
      )
      OR (author_id = auth.uid() AND (deleted_at IS NULL OR status = 'deleted'))
      OR public.is_circle_manager(circle_id)
    )
  );

DROP POLICY IF EXISTS "support_circle_comments_insert_own" ON public.support_circle_comments;
CREATE POLICY "support_circle_comments_insert_own"
  ON public.support_circle_comments FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_circle_active_member(circle_id)
    AND auth.uid() = author_id
    AND status = 'approved'
    AND deleted_at IS NULL
    AND private.can_access_circle_post_for_write(circle_id, post_id)
  );

DROP POLICY IF EXISTS "support_circle_comments_update_own" ON public.support_circle_comments;
CREATE POLICY "support_circle_comments_update_own"
  ON public.support_circle_comments FOR UPDATE
  TO authenticated
  USING (
    public.is_circle_active_member(circle_id)
    AND auth.uid() = author_id
    AND deleted_at IS NULL
    AND status = 'approved'
    AND EXISTS (
      SELECT 1 FROM public.support_circles c WHERE c.id = circle_id AND c.archived_at IS NULL
    )
  )
  WITH CHECK (
    public.is_circle_active_member(circle_id)
    AND auth.uid() = author_id
    AND (
      (status = 'approved' AND deleted_at IS NULL)
      OR (status = 'deleted' AND deleted_at IS NOT NULL)
    )
  );

-- Phase 8 audit fix: allow filtering own private rows by user_id (strictly protected by user_id = auth.uid() RLS)
GRANT SELECT (user_id) ON public.user_activity_favorites TO authenticated;
GRANT SELECT (user_id) ON public.daily_challenge_completions TO authenticated;

-- ============================================================================
-- 5. RPC Fixes (Bugs 1, 2, 6 + Audit Hardening)
-- ============================================================================

-- Bug 1: qualify all table columns in create_circle_post
CREATE OR REPLACE FUNCTION public.create_circle_post(
  p_circle_id uuid,
  p_post_type text,
  p_content text,
  p_content_warning text DEFAULT NULL,
  p_accept_guidelines boolean DEFAULT false
)
RETURNS TABLE (
  id uuid,
  circle_id uuid,
  author_handle text,
  author_circle_role text,
  is_own boolean,
  post_type text,
  content text,
  content_warning text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  comment_count integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_circle public.support_circles%ROWTYPE;
  v_mem public.support_circle_memberships%ROWTYPE;
  v_post_id uuid;
  v_handle text;
  v_created timestamptz;
  v_updated timestamptz;
BEGIN
  IF v_uid IS NULL OR NOT public.is_circle_active_member(p_circle_id) THEN
    RAISE EXCEPTION 'Forbidden: active circle membership required';
  END IF;

  SELECT sc.* INTO v_circle
  FROM public.support_circles sc
  WHERE sc.id = p_circle_id;

  IF NOT FOUND OR v_circle.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'Archived circles are read-only';
  END IF;

  SELECT m.* INTO v_mem
  FROM public.support_circle_memberships m
  WHERE m.circle_id = p_circle_id
    AND m.user_id = v_uid
    AND m.status = 'active'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Forbidden: active circle membership required';
  END IF;

  IF v_mem.guidelines_accepted_at IS NULL OR COALESCE(v_mem.guidelines_accepted_version, 0) < v_circle.guidelines_version THEN
    IF p_accept_guidelines IS NOT TRUE THEN
      RAISE EXCEPTION 'Please accept the updated circle guidelines before posting.';
    END IF;
    UPDATE public.support_circle_memberships m
    SET guidelines_accepted_at = now(),
        guidelines_accepted_version = v_circle.guidelines_version
    WHERE m.id = v_mem.id;
  END IF;

  INSERT INTO public.support_circle_posts AS scp (
    circle_id, author_id, post_type, content, content_warning, status
  )
  VALUES (
    p_circle_id, v_uid, p_post_type, p_content, p_content_warning, 'approved'
  )
  RETURNING scp.id, scp.created_at, scp.updated_at
  INTO v_post_id, v_created, v_updated;

  SELECT pr.handle INTO v_handle
  FROM public.profiles pr
  WHERE pr.user_id = v_uid;

  RETURN QUERY SELECT
    v_post_id,
    p_circle_id,
    COALESCE(v_handle, 'kalma_member'),
    v_mem.role,
    true,
    p_post_type,
    p_content,
    p_content_warning,
    'approved'::text,
    v_created,
    v_updated,
    0;
END;
$$;

-- Bug 2: qualify invitation columns in get_my_circle_invitations
CREATE OR REPLACE FUNCTION public.get_my_circle_invitations()
RETURNS TABLE (
  id uuid,
  circle_id uuid,
  circle_name text,
  circle_topic text,
  circle_visibility text,
  inviter_handle text,
  status text,
  expires_at timestamptz,
  created_at timestamptz,
  is_full boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_onboarded_user() THEN
    RETURN;
  END IF;

  UPDATE public.support_circle_invitations AS sci
  SET status = 'expired',
      responded_at = COALESCE(sci.responded_at, now())
  WHERE sci.invitee_id = v_uid
    AND sci.status = 'pending'
    AND sci.expires_at <= now();

  RETURN QUERY
  SELECT
    i.id,
    i.circle_id,
    sc.name AS circle_name,
    sc.topic AS circle_topic,
    sc.visibility AS circle_visibility,
    COALESCE(ipr.handle, 'kalma_member') AS inviter_handle,
    i.status,
    i.expires_at,
    i.created_at,
    COALESCE((
      SELECT count(*)::int FROM public.support_circle_memberships m
      WHERE m.circle_id = sc.id AND m.status = 'active'
    ), 0) >= sc.member_limit AS is_full
  FROM public.support_circle_invitations i
  JOIN public.support_circles sc ON sc.id = i.circle_id
  LEFT JOIN public.profiles ipr ON ipr.user_id = i.inviter_id
  WHERE i.invitee_id = v_uid
    AND sc.archived_at IS NULL
  ORDER BY (i.status = 'pending') DESC, i.created_at DESC
  LIMIT 30;
END;
$$;

-- Audit defensive fix: qualify UPDATE in get_support_circle_detail as well
CREATE OR REPLACE FUNCTION public.get_support_circle_detail(p_circle_id uuid)
RETURNS TABLE (
  id uuid,
  name text,
  description text,
  guidelines text,
  guidelines_version integer,
  topic text,
  visibility text,
  join_policy text,
  theme_tone text,
  member_count integer,
  member_limit integer,
  is_full boolean,
  viewer_status text,
  viewer_role text,
  viewer_guidelines_accepted boolean,
  viewer_has_pending_invite boolean,
  archived_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_onboarded_user() THEN
    RETURN;
  END IF;

  UPDATE public.support_circle_invitations AS sci
  SET status = 'expired',
      responded_at = COALESCE(sci.responded_at, now())
  WHERE sci.circle_id = p_circle_id
    AND sci.invitee_id = v_uid
    AND sci.status = 'pending'
    AND sci.expires_at <= now();

  RETURN QUERY
  SELECT
    sc.id,
    sc.name,
    sc.description,
    sc.guidelines,
    sc.guidelines_version,
    sc.topic,
    sc.visibility,
    sc.join_policy,
    sc.theme_tone,
    COALESCE((
      SELECT count(*)::int FROM public.support_circle_memberships m2
      WHERE m2.circle_id = sc.id AND m2.status = 'active'
    ), 0) AS member_count,
    sc.member_limit,
    COALESCE((
      SELECT count(*)::int FROM public.support_circle_memberships m2
      WHERE m2.circle_id = sc.id AND m2.status = 'active'
    ), 0) >= sc.member_limit AS is_full,
    vm.status AS viewer_status,
    vm.role AS viewer_role,
    (vm.guidelines_accepted_at IS NOT NULL AND COALESCE(vm.guidelines_accepted_version, 0) >= sc.guidelines_version) AS viewer_guidelines_accepted,
    EXISTS (
      SELECT 1 FROM public.support_circle_invitations inv
      WHERE inv.circle_id = sc.id AND inv.invitee_id = v_uid AND inv.status = 'pending' AND inv.expires_at > now()
    ) AS viewer_has_pending_invite,
    sc.archived_at,
    sc.created_at,
    sc.updated_at
  FROM public.support_circles sc
  LEFT JOIN public.support_circle_memberships vm
    ON vm.circle_id = sc.id AND vm.user_id = v_uid
  WHERE sc.id = p_circle_id
    AND COALESCE(vm.status, '') <> 'banned'
    AND (
      vm.status = 'active'
      OR vm.status = 'pending'
      OR (sc.visibility = 'listed' AND sc.archived_at IS NULL)
      OR EXISTS (
        SELECT 1 FROM public.support_circle_invitations inv
        WHERE inv.circle_id = sc.id AND inv.invitee_id = v_uid AND inv.status = 'pending' AND inv.expires_at > now()
      )
      OR public.is_moderator_or_admin()
    );
END;
$$;

-- Bug 6: accurate audit logging in perform_global_circle_moderation_action
CREATE OR REPLACE FUNCTION public.perform_global_circle_moderation_action(
  p_action_type text,
  p_circle_id uuid,
  p_target_type text,
  p_target_id uuid,
  p_report_id uuid DEFAULT NULL,
  p_reason text DEFAULT '',
  p_internal_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_reason text := trim(coalesce(p_reason, ''));
  v_note text := NULLIF(trim(coalesce(p_internal_note, '')), '');
  v_report_status text;
  v_target_user uuid;
  v_action_id uuid;
  v_mod_action_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.is_moderator_or_admin() THEN
    RAISE EXCEPTION 'Forbidden: active moderator or admin role required';
  END IF;

  IF length(v_reason) < 1 OR char_length(v_reason) > 300 THEN
    RAISE EXCEPTION 'A moderation reason (1-300 characters) is required';
  END IF;

  IF v_note IS NOT NULL AND char_length(v_note) > 1000 THEN
    RAISE EXCEPTION 'Internal note must be 1000 characters or fewer';
  END IF;

  IF p_target_type NOT IN ('circle', 'circle_post', 'circle_comment', 'circle_member', 'circle_report') THEN
    RAISE EXCEPTION 'Invalid moderation target type';
  END IF;

  IF p_action_type = 'dismiss_report' THEN
    UPDATE public.support_circle_reports
    SET status = 'dismissed', reviewed_by = v_uid, reviewed_at = now()
    WHERE id = COALESCE(p_report_id, p_target_id)
      AND circle_id = p_circle_id
      AND escalated_to_global = true;
    IF NOT FOUND THEN RAISE EXCEPTION 'Escalated circle report not found'; END IF;
    v_report_status := 'dismissed';

  ELSIF p_action_type = 'mark_under_review' THEN
    UPDATE public.support_circle_reports
    SET status = 'under_review', reviewed_by = v_uid, reviewed_at = now()
    WHERE id = COALESCE(p_report_id, p_target_id)
      AND circle_id = p_circle_id
      AND escalated_to_global = true;
    IF NOT FOUND THEN RAISE EXCEPTION 'Escalated circle report not found'; END IF;
    v_report_status := 'under_review';

  ELSIF p_action_type = 'remove_content' THEN
    IF p_target_type = 'circle_post' THEN
      UPDATE public.support_circle_posts
      SET status = 'removed'
      WHERE id = p_target_id AND circle_id = p_circle_id;
    ELSIF p_target_type = 'circle_comment' THEN
      UPDATE public.support_circle_comments
      SET status = 'removed'
      WHERE id = p_target_id AND circle_id = p_circle_id;
    ELSE
      RAISE EXCEPTION 'Invalid target type for remove_content';
    END IF;
    IF NOT FOUND THEN RAISE EXCEPTION 'Circle content not found'; END IF;
    v_report_status := 'actioned';

  ELSIF p_action_type = 'archive_circle' THEN
    UPDATE public.support_circles
    SET archived_at = COALESCE(archived_at, now())
    WHERE id = p_circle_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Circle not found'; END IF;
    v_report_status := 'actioned';

  ELSIF p_action_type = 'issue_warning' THEN
    IF p_target_type = 'circle_member' THEN
      v_target_user := p_target_id;
    ELSIF p_target_type = 'circle_post' THEN
      SELECT author_id INTO v_target_user
      FROM public.support_circle_posts
      WHERE id = p_target_id AND circle_id = p_circle_id;
    ELSIF p_target_type = 'circle_comment' THEN
      SELECT author_id INTO v_target_user
      FROM public.support_circle_comments
      WHERE id = p_target_id AND circle_id = p_circle_id;
    ELSIF p_target_type = 'circle' THEN
      SELECT owner_id INTO v_target_user
      FROM public.support_circles
      WHERE id = p_circle_id;
    END IF;
    IF v_target_user IS NULL THEN RAISE EXCEPTION 'Target user not found'; END IF;
    v_report_status := 'actioned';

  ELSE
    RAISE EXCEPTION 'Invalid global circle moderation action';
  END IF;

  IF p_report_id IS NOT NULL AND v_report_status IS NOT NULL AND p_action_type NOT IN ('dismiss_report', 'mark_under_review') THEN
    UPDATE public.support_circle_reports
    SET status = v_report_status, reviewed_by = v_uid, reviewed_at = now()
    WHERE id = p_report_id AND circle_id = p_circle_id;
  END IF;

  INSERT INTO public.support_circle_actions (
    circle_id, actor_id, action_type, target_type, target_id, report_id, reason
  )
  VALUES (
    p_circle_id,
    v_uid,
    p_action_type,
    p_target_type,
    p_target_id,
    p_report_id,
    v_reason
  )
  RETURNING id INTO v_action_id;

  INSERT INTO public.moderation_actions (
    moderator_id, action_type, target_type, target_id, reason, internal_note
  )
  VALUES (
    v_uid,
    p_action_type,
    p_target_type,
    p_target_id,
    '[Support Circle] ' || left(v_reason, 270),
    v_note
  )
  RETURNING id INTO v_mod_action_id;

  IF p_action_type = 'issue_warning' THEN
    INSERT INTO public.account_warnings (
      user_id, issued_by, moderation_action_id, target_type, target_id, policy_reason
    )
    VALUES (
      v_target_user,
      v_uid,
      v_mod_action_id,
      CASE WHEN p_target_type IN ('circle', 'circle_post', 'circle_comment', 'circle_member') THEN p_target_type ELSE 'user' END,
      p_target_id,
      v_reason
    );
  END IF;

  RETURN jsonb_build_object('actionId', v_action_id, 'reportStatus', v_report_status);
END;
$$;

-- Keep global audit log handle resolution accurate for non-user circle targets
CREATE OR REPLACE FUNCTION public.get_moderation_actions_log(p_limit integer DEFAULT 40)
RETURNS TABLE (
  id uuid,
  moderator_handle text,
  action_type text,
  target_type text,
  target_id uuid,
  target_handle text,
  report_id uuid,
  reason text,
  internal_note text,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_moderator_or_admin() THEN
    RAISE EXCEPTION 'Forbidden: active moderator or admin role required';
  END IF;

  RETURN QUERY
  SELECT
    ma.id,
    COALESCE(mp.handle, 'kalma_moderator') AS moderator_handle,
    ma.action_type,
    ma.target_type,
    ma.target_id,
    CASE
      WHEN ma.target_type IN ('user', 'circle_member') THEN COALESCE(tp.handle, 'kalma_member')
      WHEN ma.target_type = 'circle' THEN sc.name
      ELSE NULL
    END AS target_handle,
    ma.report_id,
    ma.reason,
    ma.internal_note,
    ma.created_at
  FROM public.moderation_actions ma
  LEFT JOIN public.profiles mp ON mp.user_id = ma.moderator_id
  LEFT JOIN public.profiles tp ON ma.target_type IN ('user', 'circle_member') AND tp.user_id = ma.target_id
  LEFT JOIN public.support_circles sc ON ma.target_type = 'circle' AND sc.id = ma.target_id
  ORDER BY ma.created_at DESC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 40), 100));
END;
$$;

REVOKE ALL ON FUNCTION public.create_circle_post(uuid, text, text, text, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_my_circle_invitations() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_support_circle_detail(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.perform_global_circle_moderation_action(text, uuid, text, uuid, uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_moderation_actions_log(integer) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_circle_post(uuid, text, text, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_circle_invitations() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_support_circle_detail(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.perform_global_circle_moderation_action(text, uuid, text, uuid, uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_moderation_actions_log(integer) TO authenticated;

COMMIT;
