-- ============================================================================
-- Kalma Phase 12 · Additive Peer-Support & Moderation Hardening Migration
-- ============================================================================
-- Purpose:
--   1. Prevent cross-circle UUID substitution in `submit_circle_report` when
--      `p_target_type = 'circle_member'` and `p_target_id` is passed without
--      `p_target_handle`.
--   2. Prevent concurrent moderator overwrite races on already-closed reports
--      (`actioned` / `dismissed`) across:
--        - `public.perform_moderation_action`
--        - `public.perform_circle_moderation_action`
--        - `public.perform_global_circle_moderation_action`
--      by locking open report rows with `FOR UPDATE` before state mutations and
--      raising `'... already closed'` (mapped to HTTP 409 Conflict).
--   3. Enforce target-type consistency in `perform_circle_moderation_action`
--      for `hide_post` and `hide_comment` and pin `search_path = public, pg_temp`.
--
-- Execution:
--   Idempotent additive migration (CREATE OR REPLACE FUNCTION + GRANT/REVOKE).
--   Do not run automatically against production; apply manually in Supabase SQL Editor.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.submit_circle_report(
  p_circle_id uuid,
  p_target_type text,
  p_target_id uuid DEFAULT NULL,
  p_target_handle text DEFAULT NULL,
  p_reason text DEFAULT '',
  p_description text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  circle_id uuid,
  target_type text,
  reason text,
  status text,
  escalated_to_global boolean,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_resolved_target uuid;
  v_target_author uuid;
  v_desc text := NULLIF(trim(coalesce(p_description, '')), '');
  v_escalate boolean := p_reason IN ('threatening', 'harmful-advice', 'inappropriate-graphic');
  v_rep_id uuid;
  v_created timestamptz;
BEGIN
  IF v_uid IS NULL OR NOT public.is_circle_active_member(p_circle_id) THEN
    RAISE EXCEPTION 'Forbidden: active circle membership required';
  END IF;

  IF p_target_type NOT IN ('circle', 'circle_post', 'circle_comment', 'circle_member') THEN
    RAISE EXCEPTION 'Invalid circle report target type';
  END IF;

  IF p_target_type = 'circle' THEN
    SELECT sc.id, sc.owner_id INTO v_resolved_target, v_target_author
    FROM public.support_circles sc WHERE sc.id = p_circle_id;
    IF v_resolved_target IS NULL THEN RAISE EXCEPTION 'Circle not found'; END IF;
    v_escalate := true;
  ELSIF p_target_type = 'circle_post' THEN
    SELECT p.id, p.author_id INTO v_resolved_target, v_target_author
    FROM public.support_circle_posts p
    WHERE p.id = p_target_id AND p.circle_id = p_circle_id AND p.deleted_at IS NULL;
    IF v_resolved_target IS NULL THEN RAISE EXCEPTION 'Circle post not found'; END IF;
    IF v_target_author = v_uid THEN RAISE EXCEPTION 'Cannot report your own post'; END IF;
  ELSIF p_target_type = 'circle_comment' THEN
    SELECT c.id, c.author_id INTO v_resolved_target, v_target_author
    FROM public.support_circle_comments c
    WHERE c.id = p_target_id AND c.circle_id = p_circle_id AND c.deleted_at IS NULL;
    IF v_resolved_target IS NULL THEN RAISE EXCEPTION 'Circle reply not found'; END IF;
    IF v_target_author = v_uid THEN RAISE EXCEPTION 'Cannot report your own reply'; END IF;
  ELSE
    IF p_target_handle IS NOT NULL THEN
      SELECT pr.user_id INTO v_resolved_target
      FROM public.profiles pr
      JOIN public.support_circle_memberships m
        ON m.user_id = pr.user_id AND m.circle_id = p_circle_id
      WHERE pr.onboarding_completed = true
        AND pr.normalized_handle = lower(trim(p_target_handle))
      LIMIT 1;
    ELSIF p_target_id IS NOT NULL THEN
      SELECT m.user_id INTO v_resolved_target
      FROM public.support_circle_memberships m
      WHERE m.circle_id = p_circle_id
        AND m.user_id = p_target_id
      LIMIT 1;
    END IF;
    IF v_resolved_target IS NULL THEN RAISE EXCEPTION 'Circle member not found'; END IF;
    IF v_resolved_target = v_uid THEN RAISE EXCEPTION 'Cannot report your own account'; END IF;
  END IF;

  INSERT INTO public.support_circle_reports (
    circle_id, reporter_id, target_type, target_id, reason, description, status, escalated_to_global
  )
  VALUES (
    p_circle_id, v_uid, p_target_type, v_resolved_target, p_reason, v_desc, 'pending', v_escalate
  )
  RETURNING support_circle_reports.id, support_circle_reports.created_at INTO v_rep_id, v_created;

  RETURN QUERY SELECT v_rep_id, p_circle_id, p_target_type, p_reason, 'pending'::text, v_escalate, v_created;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_circle_report(uuid, text, uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_circle_report(uuid, text, uuid, text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.perform_moderation_action(
  p_action_type text,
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
  v_actor uuid := auth.uid();
  v_actor_role text;
  v_reason text := trim(coalesce(p_reason, ''));
  v_note text := NULLIF(trim(coalesce(p_internal_note, '')), '');
  v_target_user_id uuid;
  v_target_user_role text;
  v_action_id uuid;
  v_warning_id uuid;
  v_report_status text;
  v_lookup_report_id uuid;
  v_existing_report_status text;
BEGIN
  IF v_actor IS NULL OR NOT public.is_moderator_or_admin() THEN
    RAISE EXCEPTION 'Forbidden: active moderator or admin role required';
  END IF;

  SELECT role INTO v_actor_role
  FROM public.user_access
  WHERE user_id = v_actor;

  IF length(v_reason) < 1 OR char_length(v_reason) > 300 THEN
    RAISE EXCEPTION 'A concise moderation reason (1-300 characters) is required';
  END IF;

  IF v_note IS NOT NULL AND char_length(v_note) > 1000 THEN
    RAISE EXCEPTION 'Internal note must be 1000 characters or fewer';
  END IF;

  IF p_action_type NOT IN (
    'mark_under_review',
    'dismiss_report',
    'hide_post',
    'hide_comment',
    'remove_content',
    'issue_warning',
    'suspend_account',
    'restore_content'
  ) THEN
    RAISE EXCEPTION 'Invalid moderation action type';
  END IF;

  IF p_target_type NOT IN ('post', 'comment', 'user', 'report') THEN
    RAISE EXCEPTION 'Invalid moderation target type';
  END IF;

  -- Lock any referenced report upfront so concurrent moderators cannot overwrite closed reports.
  IF p_action_type IN ('mark_under_review', 'dismiss_report') THEN
    v_lookup_report_id := COALESCE(p_report_id, p_target_id);
  ELSIF p_report_id IS NOT NULL AND p_action_type <> 'restore_content' THEN
    v_lookup_report_id := p_report_id;
  END IF;

  IF v_lookup_report_id IS NOT NULL THEN
    SELECT status INTO v_existing_report_status
    FROM public.community_reports
    WHERE id = v_lookup_report_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Report not found';
    END IF;
    IF v_existing_report_status NOT IN ('pending', 'under_review') THEN
      RAISE EXCEPTION 'Report already closed';
    END IF;
  END IF;

  IF p_action_type = 'mark_under_review' THEN
    UPDATE public.community_reports
    SET status = 'under_review', reviewed_at = now(), reviewed_by = v_actor
    WHERE id = v_lookup_report_id
      AND status IN ('pending', 'under_review');
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Report already closed';
    END IF;
    v_report_status := 'under_review';

  ELSIF p_action_type = 'dismiss_report' THEN
    UPDATE public.community_reports
    SET status = 'dismissed', reviewed_at = now(), reviewed_by = v_actor
    WHERE id = v_lookup_report_id
      AND status IN ('pending', 'under_review');
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Report already closed';
    END IF;
    v_report_status := 'dismissed';

  ELSIF p_action_type = 'hide_post' THEN
    IF p_target_type <> 'post' THEN
      RAISE EXCEPTION 'hide_post requires target_type post';
    END IF;
    UPDATE public.community_posts
    SET status = 'hidden'
    WHERE id = p_target_id AND deleted_at IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Post not found or already deleted by author';
    END IF;
    v_report_status := 'actioned';

  ELSIF p_action_type = 'hide_comment' THEN
    IF p_target_type <> 'comment' THEN
      RAISE EXCEPTION 'hide_comment requires target_type comment';
    END IF;
    UPDATE public.community_comments
    SET status = 'hidden'
    WHERE id = p_target_id AND deleted_at IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Comment not found or already deleted by author';
    END IF;
    v_report_status := 'actioned';

  ELSIF p_action_type = 'remove_content' THEN
    IF p_target_type = 'post' THEN
      UPDATE public.community_posts
      SET status = 'removed'
      WHERE id = p_target_id AND deleted_at IS NULL;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Post not found or already deleted by author';
      END IF;
    ELSIF p_target_type = 'comment' THEN
      UPDATE public.community_comments
      SET status = 'removed'
      WHERE id = p_target_id AND deleted_at IS NULL;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Comment not found or already deleted by author';
      END IF;
    ELSE
      RAISE EXCEPTION 'remove_content requires target_type post or comment';
    END IF;
    v_report_status := 'actioned';

  ELSIF p_action_type = 'restore_content' THEN
    IF p_target_type = 'post' THEN
      UPDATE public.community_posts
      SET status = 'approved'
      WHERE id = p_target_id AND status = 'hidden' AND deleted_at IS NULL;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Hidden post not found';
      END IF;
    ELSIF p_target_type = 'comment' THEN
      UPDATE public.community_comments
      SET status = 'approved'
      WHERE id = p_target_id AND status = 'hidden' AND deleted_at IS NULL;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Hidden comment not found';
      END IF;
    ELSE
      RAISE EXCEPTION 'restore_content requires target_type post or comment';
    END IF;
    v_report_status := NULL;

  ELSIF p_action_type IN ('issue_warning', 'suspend_account') THEN
    IF p_target_type = 'user' THEN
      v_target_user_id := p_target_id;
    ELSIF p_target_type = 'post' THEN
      SELECT author_id INTO v_target_user_id FROM public.community_posts WHERE id = p_target_id;
    ELSIF p_target_type = 'comment' THEN
      SELECT author_id INTO v_target_user_id FROM public.community_comments WHERE id = p_target_id;
    ELSE
      RAISE EXCEPTION 'Cannot resolve user from target_type report';
    END IF;

    IF v_target_user_id IS NULL THEN
      RAISE EXCEPTION 'Target user not found';
    END IF;

    IF p_action_type = 'suspend_account' THEN
      IF v_target_user_id = v_actor THEN
        RAISE EXCEPTION 'Cannot suspend your own account';
      END IF;
      SELECT role INTO v_target_user_role FROM public.user_access WHERE user_id = v_target_user_id;
      IF v_target_user_role IS NULL THEN
        RAISE EXCEPTION 'Target user access record not found';
      END IF;
      IF v_actor_role = 'moderator' AND v_target_user_role = 'admin' THEN
        RAISE EXCEPTION 'Moderators cannot suspend administrator accounts';
      END IF;
      UPDATE public.user_access
      SET account_status = 'suspended', updated_at = now()
      WHERE user_id = v_target_user_id;
    END IF;
    v_report_status := 'actioned';
  END IF;

  IF p_report_id IS NOT NULL AND v_report_status IS NOT NULL AND p_action_type NOT IN ('mark_under_review', 'dismiss_report') THEN
    UPDATE public.community_reports
    SET status = v_report_status, reviewed_at = now(), reviewed_by = v_actor
    WHERE id = p_report_id
      AND status IN ('pending', 'under_review');
  END IF;

  INSERT INTO public.moderation_actions (
    moderator_id,
    action_type,
    target_type,
    target_id,
    report_id,
    reason,
    internal_note
  )
  VALUES (
    v_actor,
    p_action_type,
    p_target_type,
    p_target_id,
    p_report_id,
    v_reason,
    v_note
  )
  RETURNING id INTO v_action_id;

  IF p_action_type = 'issue_warning' THEN
    INSERT INTO public.account_warnings (
      user_id,
      issued_by,
      moderation_action_id,
      report_id,
      target_type,
      target_id,
      policy_reason
    )
    VALUES (
      v_target_user_id,
      v_actor,
      v_action_id,
      p_report_id,
      p_target_type,
      p_target_id,
      v_reason
    )
    RETURNING id INTO v_warning_id;
  END IF;

  RETURN jsonb_build_object(
    'action_id', v_action_id,
    'warning_id', v_warning_id,
    'action_type', p_action_type,
    'target_type', p_target_type,
    'target_id', p_target_id,
    'report_id', p_report_id,
    'report_status', v_report_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.perform_moderation_action(text, text, uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.perform_moderation_action(text, text, uuid, uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.perform_circle_moderation_action(
  p_circle_id uuid,
  p_action_type text,
  p_target_type text,
  p_target_id uuid,
  p_report_id uuid DEFAULT NULL,
  p_reason text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_reason text := trim(coalesce(p_reason, ''));
  v_report_status text;
  v_action_id uuid;
  v_lookup_report_id uuid;
  v_existing_report_status text;
BEGIN
  IF v_uid IS NULL OR NOT public.is_circle_manager(p_circle_id) THEN
    RAISE EXCEPTION 'Forbidden: circle moderator or owner role required';
  END IF;

  IF length(v_reason) < 1 OR char_length(v_reason) > 300 THEN
    RAISE EXCEPTION 'A moderation reason (1-300 characters) is required';
  END IF;

  IF p_action_type NOT IN (
    'hide_post', 'hide_comment', 'remove_content', 'restore_content',
    'dismiss_report', 'mark_under_review', 'escalate_report'
  ) THEN
    RAISE EXCEPTION 'Invalid circle moderation action';
  END IF;

  IF p_target_type NOT IN ('circle', 'circle_post', 'circle_comment', 'circle_member', 'circle_report') THEN
    RAISE EXCEPTION 'Invalid circle target type';
  END IF;

  IF p_action_type IN ('mark_under_review', 'dismiss_report', 'escalate_report') THEN
    v_lookup_report_id := COALESCE(p_report_id, p_target_id);
  ELSIF p_report_id IS NOT NULL AND p_action_type <> 'restore_content' THEN
    v_lookup_report_id := p_report_id;
  END IF;

  IF v_lookup_report_id IS NOT NULL THEN
    SELECT status INTO v_existing_report_status
    FROM public.support_circle_reports
    WHERE id = v_lookup_report_id
      AND circle_id = p_circle_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Circle report not found';
    END IF;
    IF v_existing_report_status NOT IN ('pending', 'under_review') THEN
      RAISE EXCEPTION 'Circle report already closed';
    END IF;
  END IF;

  IF p_action_type = 'mark_under_review' THEN
    UPDATE public.support_circle_reports
    SET status = 'under_review', reviewed_by = v_uid, reviewed_at = now()
    WHERE id = v_lookup_report_id AND circle_id = p_circle_id AND status IN ('pending', 'under_review');
    IF NOT FOUND THEN RAISE EXCEPTION 'Circle report already closed'; END IF;
    v_report_status := 'under_review';
  ELSIF p_action_type = 'dismiss_report' THEN
    UPDATE public.support_circle_reports
    SET status = 'dismissed', reviewed_by = v_uid, reviewed_at = now()
    WHERE id = v_lookup_report_id AND circle_id = p_circle_id AND status IN ('pending', 'under_review');
    IF NOT FOUND THEN RAISE EXCEPTION 'Circle report already closed'; END IF;
    v_report_status := 'dismissed';
  ELSIF p_action_type = 'escalate_report' THEN
    UPDATE public.support_circle_reports
    SET escalated_to_global = true, status = 'under_review', reviewed_by = v_uid, reviewed_at = now()
    WHERE id = v_lookup_report_id AND circle_id = p_circle_id AND status IN ('pending', 'under_review');
    IF NOT FOUND THEN RAISE EXCEPTION 'Circle report already closed'; END IF;
    v_report_status := 'under_review';
  ELSIF p_action_type = 'hide_post' THEN
    IF p_target_type <> 'circle_post' THEN
      RAISE EXCEPTION 'hide_post requires target_type circle_post';
    END IF;
    UPDATE public.support_circle_posts
    SET status = 'hidden'
    WHERE id = p_target_id AND circle_id = p_circle_id AND deleted_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Circle post not found'; END IF;
    v_report_status := 'actioned';
  ELSIF p_action_type = 'hide_comment' THEN
    IF p_target_type <> 'circle_comment' THEN
      RAISE EXCEPTION 'hide_comment requires target_type circle_comment';
    END IF;
    UPDATE public.support_circle_comments
    SET status = 'hidden'
    WHERE id = p_target_id AND circle_id = p_circle_id AND deleted_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Circle comment not found'; END IF;
    v_report_status := 'actioned';
  ELSIF p_action_type = 'remove_content' THEN
    IF p_target_type = 'circle_post' THEN
      UPDATE public.support_circle_posts SET status = 'removed' WHERE id = p_target_id AND circle_id = p_circle_id AND deleted_at IS NULL;
    ELSIF p_target_type = 'circle_comment' THEN
      UPDATE public.support_circle_comments SET status = 'removed' WHERE id = p_target_id AND circle_id = p_circle_id AND deleted_at IS NULL;
    ELSE
      RAISE EXCEPTION 'remove_content requires circle_post or circle_comment';
    END IF;
    IF NOT FOUND THEN RAISE EXCEPTION 'Target content not found'; END IF;
    v_report_status := 'actioned';
  ELSIF p_action_type = 'restore_content' THEN
    IF p_target_type = 'circle_post' THEN
      UPDATE public.support_circle_posts SET status = 'approved' WHERE id = p_target_id AND circle_id = p_circle_id AND status = 'hidden' AND deleted_at IS NULL;
    ELSIF p_target_type = 'circle_comment' THEN
      UPDATE public.support_circle_comments SET status = 'approved' WHERE id = p_target_id AND circle_id = p_circle_id AND status = 'hidden' AND deleted_at IS NULL;
    ELSE
      RAISE EXCEPTION 'restore_content requires circle_post or circle_comment';
    END IF;
    IF NOT FOUND THEN RAISE EXCEPTION 'Hidden content not found'; END IF;
    v_report_status := NULL;
  END IF;

  IF p_report_id IS NOT NULL AND v_report_status IS NOT NULL AND p_action_type NOT IN ('mark_under_review', 'dismiss_report', 'escalate_report') THEN
    UPDATE public.support_circle_reports
    SET status = v_report_status, reviewed_by = v_uid, reviewed_at = now()
    WHERE id = p_report_id AND circle_id = p_circle_id AND status IN ('pending', 'under_review');
  END IF;

  INSERT INTO public.support_circle_actions (
    circle_id, actor_id, action_type, target_type, target_id, report_id, reason
  )
  VALUES (
    p_circle_id, v_uid, p_action_type, p_target_type, p_target_id, p_report_id, v_reason
  )
  RETURNING id INTO v_action_id;

  RETURN jsonb_build_object(
    'actionId', v_action_id,
    'actionType', p_action_type,
    'reportStatus', v_report_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.perform_circle_moderation_action(uuid, text, text, uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.perform_circle_moderation_action(uuid, text, text, uuid, uuid, text) TO authenticated;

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
  v_lookup_report_id uuid;
  v_existing_report_status text;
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

  IF p_action_type IN ('dismiss_report', 'mark_under_review') THEN
    v_lookup_report_id := COALESCE(p_report_id, p_target_id);
  ELSIF p_report_id IS NOT NULL THEN
    v_lookup_report_id := p_report_id;
  END IF;

  IF v_lookup_report_id IS NOT NULL THEN
    SELECT status INTO v_existing_report_status
    FROM public.support_circle_reports
    WHERE id = v_lookup_report_id
      AND circle_id = p_circle_id
      AND escalated_to_global = true
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Escalated circle report not found';
    END IF;
    IF v_existing_report_status NOT IN ('pending', 'under_review') THEN
      RAISE EXCEPTION 'Escalated circle report already closed';
    END IF;
  END IF;

  IF p_action_type = 'dismiss_report' THEN
    UPDATE public.support_circle_reports
    SET status = 'dismissed', reviewed_by = v_uid, reviewed_at = now()
    WHERE id = v_lookup_report_id
      AND circle_id = p_circle_id
      AND escalated_to_global = true
      AND status IN ('pending', 'under_review');
    IF NOT FOUND THEN RAISE EXCEPTION 'Escalated circle report already closed'; END IF;
    v_report_status := 'dismissed';

  ELSIF p_action_type = 'mark_under_review' THEN
    UPDATE public.support_circle_reports
    SET status = 'under_review', reviewed_by = v_uid, reviewed_at = now()
    WHERE id = v_lookup_report_id
      AND circle_id = p_circle_id
      AND escalated_to_global = true
      AND status IN ('pending', 'under_review');
    IF NOT FOUND THEN RAISE EXCEPTION 'Escalated circle report already closed'; END IF;
    v_report_status := 'under_review';

  ELSIF p_action_type = 'remove_content' THEN
    IF p_target_type = 'circle_post' THEN
      UPDATE public.support_circle_posts
      SET status = 'removed'
      WHERE id = p_target_id AND circle_id = p_circle_id AND deleted_at IS NULL;
    ELSIF p_target_type = 'circle_comment' THEN
      UPDATE public.support_circle_comments
      SET status = 'removed'
      WHERE id = p_target_id AND circle_id = p_circle_id AND deleted_at IS NULL;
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
      SELECT m.user_id INTO v_target_user
      FROM public.support_circle_memberships m
      WHERE m.circle_id = p_circle_id AND m.user_id = p_target_id
      LIMIT 1;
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
    WHERE id = p_report_id AND circle_id = p_circle_id AND status IN ('pending', 'under_review');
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

REVOKE ALL ON FUNCTION public.perform_global_circle_moderation_action(text, uuid, text, uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.perform_global_circle_moderation_action(text, uuid, text, uuid, uuid, text, text) TO authenticated;

COMMIT;
