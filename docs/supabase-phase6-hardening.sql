-- KALMA Phase 6 Security Hardening: Column-Level Privacy, Sanitized RPCs & User-Facing Warnings
-- Additive, idempotent migration targeting the live Supabase Auth UUID schema (`auth.users`).
-- Prerequisite: `docs/supabase-rls-schema.sql` and `docs/supabase-phase6-community.sql` must already be applied.
-- Does NOT drop or weaken existing RLS policies, journal_entries, mood_entries, or legacy tables.

-- ============================================================================
-- 1. Administrator Role Helper
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.user_access ua
      JOIN public.profiles p ON p.user_id = ua.user_id
      WHERE ua.user_id = auth.uid()
        AND ua.account_status = 'active'
        AND p.onboarding_completed = true
        AND ua.role = 'admin'
    );
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

-- ============================================================================
-- 2. User-Facing Community Guidelines Warnings (`public.account_warnings`)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.account_warnings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  issued_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  moderation_action_id uuid REFERENCES public.moderation_actions(id) ON DELETE SET NULL,
  report_id uuid REFERENCES public.community_reports(id) ON DELETE SET NULL,
  target_type text NOT NULL CHECK (
    target_type IN ('post', 'comment', 'user', 'circle_post', 'circle_comment', 'circle_member')
  ),
  target_id uuid,
  policy_reason text NOT NULL CHECK (length(trim(policy_reason)) >= 1 AND char_length(policy_reason) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  acknowledged_at timestamptz
);

CREATE INDEX IF NOT EXISTS account_warnings_user_created_idx
  ON public.account_warnings (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS account_warnings_unack_idx
  ON public.account_warnings (user_id)
  WHERE acknowledged_at IS NULL;

CREATE OR REPLACE FUNCTION public.preserve_account_warning_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.id <> OLD.id
    OR NEW.user_id <> OLD.user_id
    OR NEW.issued_by <> OLD.issued_by
    OR NEW.moderation_action_id IS DISTINCT FROM OLD.moderation_action_id
    OR NEW.report_id IS DISTINCT FROM OLD.report_id
    OR NEW.target_type <> OLD.target_type
    OR NEW.target_id IS DISTINCT FROM OLD.target_id
    OR NEW.policy_reason <> OLD.policy_reason
    OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'Account warning records are immutable';
  END IF;

  IF OLD.acknowledged_at IS NOT NULL AND NEW.acknowledged_at IS DISTINCT FROM OLD.acknowledged_at THEN
    RAISE EXCEPTION 'Acknowledged warning timestamp cannot be altered';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_account_warnings_immutable ON public.account_warnings;
CREATE TRIGGER trg_account_warnings_immutable
  BEFORE UPDATE ON public.account_warnings
  FOR EACH ROW
  EXECUTE FUNCTION public.preserve_account_warning_immutable();

ALTER TABLE public.account_warnings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "account_warnings_select_own_or_admin" ON public.account_warnings;
CREATE POLICY "account_warnings_select_own_or_admin"
  ON public.account_warnings FOR SELECT
  TO authenticated
  USING (
    public.is_active_onboarded_user()
    AND (auth.uid() = user_id OR public.is_admin())
  );

DROP POLICY IF EXISTS "account_warnings_acknowledge_own" ON public.account_warnings;
CREATE POLICY "account_warnings_acknowledge_own"
  ON public.account_warnings FOR UPDATE
  TO authenticated
  USING (
    public.is_active_onboarded_user()
    AND auth.uid() = user_id
    AND acknowledged_at IS NULL
  )
  WITH CHECK (
    public.is_active_onboarded_user()
    AND auth.uid() = user_id
    AND acknowledged_at IS NOT NULL
  );

-- Least-privilege column grants: never expose `issued_by` UUID to ordinary members; never allow client INSERT/DELETE.
REVOKE ALL ON public.account_warnings FROM anon, authenticated;
GRANT SELECT (id, user_id, moderation_action_id, target_type, target_id, policy_reason, created_at, acknowledged_at)
  ON public.account_warnings TO authenticated;
GRANT UPDATE (acknowledged_at) ON public.account_warnings TO authenticated;

-- ============================================================================
-- 3. Update `perform_moderation_action` to Record User-Facing Warnings
-- ============================================================================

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
SET search_path = public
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

  IF p_action_type = 'mark_under_review' THEN
    UPDATE public.community_reports
    SET status = 'under_review', reviewed_at = now(), reviewed_by = v_actor
    WHERE id = COALESCE(p_report_id, p_target_id)
      AND status IN ('pending', 'under_review');
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Report not found or already closed';
    END IF;
    v_report_status := 'under_review';

  ELSIF p_action_type = 'dismiss_report' THEN
    UPDATE public.community_reports
    SET status = 'dismissed', reviewed_at = now(), reviewed_by = v_actor
    WHERE id = COALESCE(p_report_id, p_target_id);
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Report not found';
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
    WHERE id = p_report_id;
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

CREATE OR REPLACE FUNCTION public.get_my_account_warnings()
RETURNS TABLE (
  id uuid,
  target_type text,
  policy_reason text,
  created_at timestamptz,
  acknowledged_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT aw.id, aw.target_type, aw.policy_reason, aw.created_at, aw.acknowledged_at
  FROM public.account_warnings aw
  WHERE public.is_active_onboarded_user()
    AND aw.user_id = auth.uid()
  ORDER BY aw.created_at DESC
  LIMIT 25;
$$;

CREATE OR REPLACE FUNCTION public.acknowledge_account_warning(p_warning_id uuid)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_ack timestamptz;
BEGIN
  IF v_actor IS NULL OR NOT public.is_active_onboarded_user() THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  UPDATE public.account_warnings
  SET acknowledged_at = now()
  WHERE id = p_warning_id
    AND user_id = v_actor
    AND acknowledged_at IS NULL
  RETURNING acknowledged_at INTO v_ack;

  IF v_ack IS NULL THEN
    SELECT acknowledged_at INTO v_ack
    FROM public.account_warnings
    WHERE id = p_warning_id AND user_id = v_actor;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Warning not found';
    END IF;
  END IF;

  RETURN v_ack;
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_account_warnings() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.acknowledge_account_warning(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_account_warnings() TO authenticated;
GRANT EXECUTE ON FUNCTION public.acknowledge_account_warning(uuid) TO authenticated;

-- ============================================================================
-- 4. Column-Level Privacy Hardening on Phase 6 Tables
--    Revokes direct PostgREST SELECT on internal user UUID columns:
--      - community_posts.author_id
--      - community_comments.author_id
--      - community_reactions.user_id
--      - community_reports.reporter_id (and reviewed_by)
--      - moderation_actions.moderator_id (and internal_note from direct select)
--      - user_blocks.blocker_id / blocked_id
-- ============================================================================

REVOKE ALL ON
  public.community_posts,
  public.community_comments,
  public.community_reactions,
  public.user_blocks,
  public.community_reports,
  public.moderation_actions
FROM anon, authenticated;

GRANT SELECT (id, topic, post_type, content, content_warning, status, created_at, updated_at, deleted_at)
  ON public.community_posts TO authenticated;
GRANT INSERT (author_id, topic, post_type, content, content_warning, status)
  ON public.community_posts TO authenticated;
GRANT UPDATE (topic, post_type, content, content_warning, status, deleted_at)
  ON public.community_posts TO authenticated;

GRANT SELECT (id, post_id, content, status, created_at, updated_at, deleted_at)
  ON public.community_comments TO authenticated;
GRANT INSERT (post_id, author_id, content, status)
  ON public.community_comments TO authenticated;
GRANT UPDATE (content, status, deleted_at)
  ON public.community_comments TO authenticated;

-- Reactions, blocks, reports, and moderation_actions disallow direct user-UUID reads/enumeration.
GRANT SELECT (id, post_id, reaction_type, created_at) ON public.community_reactions TO authenticated;
GRANT SELECT (id, created_at) ON public.user_blocks TO authenticated;
GRANT SELECT (id, target_type, target_id, reason, description, status, created_at, updated_at, reviewed_at)
  ON public.community_reports TO authenticated;
GRANT SELECT (id, action_type, target_type, target_id, report_id, reason, created_at)
  ON public.moderation_actions TO authenticated;

-- ============================================================================
-- 5. Sanitized Community & Moderation RPCs (Zero Raw Internal UUID Exposure)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_community_posts_feed(
  p_topic text DEFAULT NULL,
  p_post_type text DEFAULT NULL,
  p_limit integer DEFAULT 15,
  p_offset integer DEFAULT 0,
  p_post_id uuid DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  author_handle text,
  is_own boolean,
  topic text,
  post_type text,
  content text,
  content_warning text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  reaction_counts jsonb,
  viewer_reaction text,
  comment_count integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH viewer AS (
    SELECT auth.uid() AS uid
  )
  SELECT
    p.id,
    COALESCE(pr.handle, 'kalma_member') AS author_handle,
    (p.author_id = v.uid) AS is_own,
    p.topic,
    p.post_type,
    p.content,
    p.content_warning,
    p.status,
    p.created_at,
    p.updated_at,
    jsonb_build_object(
      'sending-support', COALESCE((
        SELECT count(*)::int FROM public.community_reactions cr
        WHERE cr.post_id = p.id
          AND cr.reaction_type = 'sending-support'
          AND NOT public.is_blocked_between(v.uid, cr.user_id)
      ), 0),
      'i-understand', COALESCE((
        SELECT count(*)::int FROM public.community_reactions cr
        WHERE cr.post_id = p.id
          AND cr.reaction_type = 'i-understand'
          AND NOT public.is_blocked_between(v.uid, cr.user_id)
      ), 0),
      'thank-you', COALESCE((
        SELECT count(*)::int FROM public.community_reactions cr
        WHERE cr.post_id = p.id
          AND cr.reaction_type = 'thank-you'
          AND NOT public.is_blocked_between(v.uid, cr.user_id)
      ), 0),
      'celebrating-you', COALESCE((
        SELECT count(*)::int FROM public.community_reactions cr
        WHERE cr.post_id = p.id
          AND cr.reaction_type = 'celebrating-you'
          AND NOT public.is_blocked_between(v.uid, cr.user_id)
      ), 0)
    ) AS reaction_counts,
    (
      SELECT cr.reaction_type
      FROM public.community_reactions cr
      WHERE cr.post_id = p.id AND cr.user_id = v.uid
      LIMIT 1
    ) AS viewer_reaction,
    COALESCE((
      SELECT count(*)::int
      FROM public.community_comments cc
      WHERE cc.post_id = p.id
        AND cc.status = 'approved'
        AND cc.deleted_at IS NULL
        AND NOT public.is_blocked_between(v.uid, cc.author_id)
    ), 0) AS comment_count
  FROM public.community_posts p
  CROSS JOIN viewer v
  LEFT JOIN public.profiles pr ON pr.user_id = p.author_id AND pr.onboarding_completed = true
  WHERE public.is_active_onboarded_user()
    AND p.status = 'approved'
    AND p.deleted_at IS NULL
    AND NOT public.is_blocked_between(v.uid, p.author_id)
    AND (p_post_id IS NULL OR p.id = p_post_id)
    AND (p_topic IS NULL OR p.topic = p_topic)
    AND (p_post_type IS NULL OR p.post_type = p_post_type)
  ORDER BY p.created_at DESC, p.id DESC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 15), 31))
  OFFSET GREATEST(0, COALESCE(p_offset, 0));
$$;

CREATE OR REPLACE FUNCTION public.get_community_comments_page(
  p_post_id uuid,
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  post_id uuid,
  author_handle text,
  is_own boolean,
  content text,
  status text,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH viewer AS (
    SELECT auth.uid() AS uid
  )
  SELECT
    c.id,
    c.post_id,
    COALESCE(pr.handle, 'kalma_member') AS author_handle,
    (c.author_id = v.uid) AS is_own,
    c.content,
    c.status,
    c.created_at,
    c.updated_at
  FROM public.community_comments c
  CROSS JOIN viewer v
  JOIN public.community_posts p ON p.id = c.post_id
  LEFT JOIN public.profiles pr ON pr.user_id = c.author_id AND pr.onboarding_completed = true
  WHERE public.is_active_onboarded_user()
    AND c.post_id = p_post_id
    AND c.status = 'approved'
    AND c.deleted_at IS NULL
    AND p.status = 'approved'
    AND p.deleted_at IS NULL
    AND NOT public.is_blocked_between(v.uid, p.author_id)
    AND NOT public.is_blocked_between(v.uid, c.author_id)
  ORDER BY c.created_at ASC, c.id ASC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 20), 51))
  OFFSET GREATEST(0, COALESCE(p_offset, 0));
$$;

CREATE OR REPLACE FUNCTION public.set_community_reaction(
  p_post_id uuid,
  p_reaction_type text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_author_id uuid;
  v_counts jsonb;
  v_viewer_reaction text;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_onboarded_user() THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  IF p_reaction_type IS NOT NULL AND p_reaction_type NOT IN (
    'sending-support', 'i-understand', 'thank-you', 'celebrating-you'
  ) THEN
    RAISE EXCEPTION 'Invalid reaction type';
  END IF;

  SELECT p.author_id INTO v_author_id
  FROM public.community_posts p
  WHERE p.id = p_post_id
    AND p.status = 'approved'
    AND p.deleted_at IS NULL;

  IF v_author_id IS NULL OR public.is_blocked_between(v_uid, v_author_id) THEN
    RAISE EXCEPTION 'Post unavailable';
  END IF;

  IF p_reaction_type IS NULL THEN
    DELETE FROM public.community_reactions
    WHERE post_id = p_post_id AND user_id = v_uid;
  ELSE
    INSERT INTO public.community_reactions (post_id, user_id, reaction_type)
    VALUES (p_post_id, v_uid, p_reaction_type)
    ON CONFLICT (post_id, user_id)
    DO UPDATE SET reaction_type = EXCLUDED.reaction_type;
  END IF;

  SELECT
    jsonb_build_object(
      'sending-support', count(*) FILTER (WHERE reaction_type = 'sending-support')::int,
      'i-understand', count(*) FILTER (WHERE reaction_type = 'i-understand')::int,
      'thank-you', count(*) FILTER (WHERE reaction_type = 'thank-you')::int,
      'celebrating-you', count(*) FILTER (WHERE reaction_type = 'celebrating-you')::int
    ),
    MAX(reaction_type) FILTER (WHERE user_id = v_uid)
  INTO v_counts, v_viewer_reaction
  FROM public.community_reactions cr
  WHERE cr.post_id = p_post_id
    AND NOT public.is_blocked_between(v_uid, cr.user_id);

  RETURN jsonb_build_object(
    'post_id', p_post_id,
    'reaction_counts', COALESCE(v_counts, '{"sending-support":0,"i-understand":0,"thank-you":0,"celebrating-you":0}'::jsonb),
    'viewer_reaction', v_viewer_reaction
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_blocked_members()
RETURNS TABLE (id uuid, handle text, created_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT ub.id, COALESCE(pr.handle, 'kalma_member') AS handle, ub.created_at
  FROM public.user_blocks ub
  LEFT JOIN public.profiles pr ON pr.user_id = ub.blocked_id AND pr.onboarding_completed = true
  WHERE public.is_active_onboarded_user()
    AND ub.blocker_id = auth.uid()
  ORDER BY ub.created_at DESC;
$$;

CREATE OR REPLACE FUNCTION public.block_community_member(
  p_post_id uuid DEFAULT NULL,
  p_comment_id uuid DEFAULT NULL,
  p_handle text DEFAULT NULL
)
RETURNS TABLE (id uuid, handle text, created_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_target_user_id uuid;
  v_target_handle text;
  v_block_id uuid;
  v_created timestamptz;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_onboarded_user() THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  IF p_post_id IS NOT NULL THEN
    SELECT p.author_id INTO v_target_user_id
    FROM public.community_posts p
    WHERE p.id = p_post_id;
  ELSIF p_comment_id IS NOT NULL THEN
    SELECT c.author_id INTO v_target_user_id
    FROM public.community_comments c
    WHERE c.id = p_comment_id;
  ELSIF p_handle IS NOT NULL THEN
    SELECT pr.user_id INTO v_target_user_id
    FROM public.profiles pr
    WHERE pr.onboarding_completed = true
      AND pr.normalized_handle = lower(trim(p_handle))
    LIMIT 1;
  END IF;

  IF v_target_user_id IS NULL THEN
    RAISE EXCEPTION 'Member not found';
  END IF;

  IF v_target_user_id = v_uid THEN
    RAISE EXCEPTION 'Cannot block yourself';
  END IF;

  INSERT INTO public.user_blocks (blocker_id, blocked_id)
  VALUES (v_uid, v_target_user_id)
  RETURNING user_blocks.id, user_blocks.created_at INTO v_block_id, v_created;

  SELECT pr.handle INTO v_target_handle
  FROM public.profiles pr
  WHERE pr.user_id = v_target_user_id;

  RETURN QUERY SELECT v_block_id, COALESCE(v_target_handle, 'kalma_member'), v_created;
END;
$$;

CREATE OR REPLACE FUNCTION public.unblock_community_member(
  p_block_id uuid DEFAULT NULL,
  p_handle text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_target_id uuid;
  v_deleted integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_onboarded_user() THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  IF p_block_id IS NOT NULL THEN
    DELETE FROM public.user_blocks
    WHERE id = p_block_id AND blocker_id = v_uid;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    RETURN v_deleted > 0;
  END IF;

  IF p_handle IS NOT NULL THEN
    SELECT pr.user_id INTO v_target_id
    FROM public.profiles pr
    WHERE pr.normalized_handle = lower(trim(p_handle))
    LIMIT 1;
    IF v_target_id IS NULL THEN
      RETURN false;
    END IF;
    DELETE FROM public.user_blocks
    WHERE blocker_id = v_uid AND blocked_id = v_target_id;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    RETURN v_deleted > 0;
  END IF;

  RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_community_report(
  p_target_type text,
  p_target_id uuid DEFAULT NULL,
  p_handle text DEFAULT NULL,
  p_reason text DEFAULT '',
  p_description text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  target_type text,
  reason text,
  status text,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_resolved_target uuid;
  v_target_author uuid;
  v_desc text := NULLIF(trim(coalesce(p_description, '')), '');
  v_id uuid;
  v_status text;
  v_created timestamptz;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_onboarded_user() THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  IF p_target_type NOT IN ('post', 'comment', 'user') THEN
    RAISE EXCEPTION 'Invalid report target type';
  END IF;

  IF p_target_type = 'post' THEN
    SELECT p.id, p.author_id INTO v_resolved_target, v_target_author
    FROM public.community_posts p
    WHERE p.id = p_target_id AND p.deleted_at IS NULL;
    IF v_resolved_target IS NULL THEN
      RAISE EXCEPTION 'Target not found';
    END IF;
    IF v_target_author = v_uid THEN
      RAISE EXCEPTION 'Cannot report your own content';
    END IF;
  ELSIF p_target_type = 'comment' THEN
    SELECT c.id, c.author_id INTO v_resolved_target, v_target_author
    FROM public.community_comments c
    WHERE c.id = p_target_id AND c.deleted_at IS NULL;
    IF v_resolved_target IS NULL THEN
      RAISE EXCEPTION 'Target not found';
    END IF;
    IF v_target_author = v_uid THEN
      RAISE EXCEPTION 'Cannot report your own content';
    END IF;
  ELSE
    IF p_handle IS NOT NULL THEN
      SELECT pr.user_id INTO v_resolved_target
      FROM public.profiles pr
      WHERE pr.onboarding_completed = true
        AND pr.normalized_handle = lower(trim(p_handle))
      LIMIT 1;
    ELSE
      v_resolved_target := p_target_id;
    END IF;
    IF v_resolved_target IS NULL THEN
      RAISE EXCEPTION 'Member not found';
    END IF;
    IF v_resolved_target = v_uid THEN
      RAISE EXCEPTION 'Cannot report your own account';
    END IF;
  END IF;

  INSERT INTO public.community_reports (reporter_id, target_type, target_id, reason, description, status)
  VALUES (v_uid, p_target_type, v_resolved_target, p_reason, v_desc, 'pending')
  RETURNING community_reports.id, community_reports.status, community_reports.created_at
  INTO v_id, v_status, v_created;

  RETURN QUERY SELECT v_id, p_target_type, p_reason, v_status, v_created;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_community_reports()
RETURNS TABLE (
  id uuid,
  target_type text,
  target_id uuid,
  reason text,
  status text,
  created_at timestamptz,
  reviewed_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT cr.id, cr.target_type, cr.target_id, cr.reason, cr.status, cr.created_at, cr.reviewed_at
  FROM public.community_reports cr
  WHERE public.is_active_onboarded_user()
    AND cr.reporter_id = auth.uid()
  ORDER BY cr.created_at DESC
  LIMIT 30;
$$;

CREATE OR REPLACE FUNCTION public.get_moderation_reports_queue(
  p_status text DEFAULT 'pending',
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  target_type text,
  target_id uuid,
  reason text,
  description text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  reviewed_at timestamptz,
  reporter_handle text,
  reviewed_by_handle text,
  target_preview jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_moderator_or_admin() THEN
    RAISE EXCEPTION 'Forbidden: active moderator or admin role required';
  END IF;

  RETURN QUERY
  SELECT
    r.id,
    r.target_type,
    r.target_id,
    r.reason,
    r.description,
    r.status,
    r.created_at,
    r.updated_at,
    r.reviewed_at,
    COALESCE(rp.handle, 'kalma_member') AS reporter_handle,
    CASE WHEN r.reviewed_by IS NOT NULL THEN COALESCE(rvp.handle, 'kalma_moderator') ELSE NULL END AS reviewed_by_handle,
    CASE
      WHEN r.target_type = 'post' AND cp.id IS NOT NULL THEN jsonb_build_object(
        'kind', 'post',
        'authorHandle', COALESCE(pa.handle, 'kalma_member'),
        'accountStatus', pua.account_status,
        'content', CASE WHEN cp.deleted_at IS NOT NULL THEN '[Deleted by author]' ELSE cp.content END,
        'contentWarning', cp.content_warning,
        'status', cp.status,
        'topic', cp.topic,
        'postType', cp.post_type,
        'createdAt', cp.created_at
      )
      WHEN r.target_type = 'comment' AND cc.id IS NOT NULL THEN jsonb_build_object(
        'kind', 'comment',
        'authorHandle', COALESCE(ca.handle, 'kalma_member'),
        'accountStatus', cua.account_status,
        'content', CASE WHEN cc.deleted_at IS NOT NULL THEN '[Deleted by author]' ELSE cc.content END,
        'status', cc.status,
        'postId', cc.post_id,
        'createdAt', cc.created_at
      )
      WHEN r.target_type = 'user' THEN jsonb_build_object(
        'kind', 'user',
        'authorHandle', COALESCE(up.handle, 'kalma_member'),
        'accountStatus', uua.account_status
      )
      ELSE NULL
    END AS target_preview
  FROM public.community_reports r
  LEFT JOIN public.profiles rp ON rp.user_id = r.reporter_id
  LEFT JOIN public.profiles rvp ON rvp.user_id = r.reviewed_by
  LEFT JOIN public.community_posts cp ON r.target_type = 'post' AND cp.id = r.target_id
  LEFT JOIN public.profiles pa ON pa.user_id = cp.author_id
  LEFT JOIN public.user_access pua ON pua.user_id = cp.author_id
  LEFT JOIN public.community_comments cc ON r.target_type = 'comment' AND cc.id = r.target_id
  LEFT JOIN public.profiles ca ON ca.user_id = cc.author_id
  LEFT JOIN public.user_access cua ON cua.user_id = cc.author_id
  LEFT JOIN public.profiles up ON r.target_type = 'user' AND up.user_id = r.target_id
  LEFT JOIN public.user_access uua ON r.target_type = 'user' AND uua.user_id = r.target_id
  WHERE (p_status IS NULL OR p_status = 'all' OR r.status = p_status)
  ORDER BY r.created_at DESC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 20), 51))
  OFFSET GREATEST(0, COALESCE(p_offset, 0));
END;
$$;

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
SET search_path = public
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
    CASE WHEN ma.target_type = 'user' THEN COALESCE(tp.handle, 'kalma_member') ELSE NULL END AS target_handle,
    ma.report_id,
    ma.reason,
    ma.internal_note,
    ma.created_at
  FROM public.moderation_actions ma
  LEFT JOIN public.profiles mp ON mp.user_id = ma.moderator_id
  LEFT JOIN public.profiles tp ON ma.target_type = 'user' AND tp.user_id = ma.target_id
  ORDER BY ma.created_at DESC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 40), 100));
END;
$$;

REVOKE ALL ON FUNCTION public.get_community_posts_feed(text, text, integer, integer, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_community_comments_page(uuid, integer, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_community_reaction(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_my_blocked_members() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.block_community_member(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.unblock_community_member(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_community_report(text, uuid, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_my_community_reports() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_moderation_reports_queue(text, integer, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_moderation_actions_log(integer) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_community_posts_feed(text, text, integer, integer, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_community_comments_page(uuid, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_community_reaction(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_blocked_members() TO authenticated;
GRANT EXECUTE ON FUNCTION public.block_community_member(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.unblock_community_member(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_community_report(text, uuid, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_community_reports() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_moderation_reports_queue(text, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_moderation_actions_log(integer) TO authenticated;
