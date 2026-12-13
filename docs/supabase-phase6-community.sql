-- KALMA Phase 6: Community, Peer Interaction & Moderation Schema + RLS
-- Additive, idempotent migration targeting the live Supabase Auth UUID schema (`auth.users`).
-- Run this in the Supabase SQL Editor (Dashboard -> SQL Editor -> New query).
-- Prerequisite: Phases 1-5 schema (`docs/supabase-rls-schema.sql`) must already be applied.
-- Does NOT modify or drop `profiles`, `user_access`, `user_consents`, `mood_entries`, `journal_entries`, or legacy tables.

-- ============================================================================
-- 1. Tables
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.community_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  topic text NOT NULL CHECK (
    topic IN (
      'anxiety-overthinking',
      'stress-burnout',
      'depression-difficult-days',
      'loneliness-connection',
      'starting-over-growth',
      'daily-check-ins',
      'small-wins',
      'general-support'
    )
  ),
  post_type text NOT NULL CHECK (
    post_type IN ('discussion', 'question', 'small-win', 'encouragement')
  ),
  content text NOT NULL,
  content_warning text CHECK (
    content_warning IS NULL OR char_length(trim(content_warning)) <= 160
  ),
  status text NOT NULL DEFAULT 'approved' CHECK (
    status IN ('approved', 'hidden', 'removed', 'deleted')
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT community_posts_content_state_check CHECK (
    (deleted_at IS NOT NULL AND status = 'deleted' AND content = '')
    OR (deleted_at IS NULL AND length(trim(content)) >= 1 AND char_length(content) <= 5000)
  )
);

CREATE INDEX IF NOT EXISTS community_posts_feed_idx
  ON public.community_posts (status, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS community_posts_topic_idx
  ON public.community_posts (topic, status, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS community_posts_author_idx
  ON public.community_posts (author_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.community_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.community_posts(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  content text NOT NULL,
  status text NOT NULL DEFAULT 'approved' CHECK (
    status IN ('approved', 'hidden', 'removed', 'deleted')
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT community_comments_content_state_check CHECK (
    (deleted_at IS NOT NULL AND status = 'deleted' AND content = '')
    OR (deleted_at IS NULL AND length(trim(content)) >= 1 AND char_length(content) <= 1500)
  )
);

CREATE INDEX IF NOT EXISTS community_comments_post_created_idx
  ON public.community_comments (post_id, status, created_at ASC, id ASC);
CREATE INDEX IF NOT EXISTS community_comments_author_idx
  ON public.community_comments (author_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.community_reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.community_posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reaction_type text NOT NULL CHECK (
    reaction_type IN ('sending-support', 'i-understand', 'thank-you', 'celebrating-you')
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT community_reactions_post_user_unique UNIQUE (post_id, user_id)
);

CREATE INDEX IF NOT EXISTS community_reactions_post_idx
  ON public.community_reactions (post_id, reaction_type);

CREATE TABLE IF NOT EXISTS public.user_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  blocker_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_blocks_no_self CHECK (blocker_id <> blocked_id),
  CONSTRAINT user_blocks_pair_unique UNIQUE (blocker_id, blocked_id)
);

CREATE INDEX IF NOT EXISTS user_blocks_blocker_idx
  ON public.user_blocks (blocker_id, created_at DESC);
CREATE INDEX IF NOT EXISTS user_blocks_blocked_idx
  ON public.user_blocks (blocked_id);

CREATE TABLE IF NOT EXISTS public.community_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_type text NOT NULL CHECK (target_type IN ('post', 'comment', 'user')),
  target_id uuid NOT NULL,
  reason text NOT NULL CHECK (
    reason IN (
      'harassment',
      'threatening',
      'harmful-advice',
      'spam-scam',
      'impersonation',
      'privacy-violation',
      'inappropriate-graphic',
      'other'
    )
  ),
  description text CHECK (description IS NULL OR char_length(description) <= 500),
  status text NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'under_review', 'actioned', 'dismissed')
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS community_reports_status_created_idx
  ON public.community_reports (status, created_at DESC);
CREATE INDEX IF NOT EXISTS community_reports_target_idx
  ON public.community_reports (target_type, target_id);
CREATE UNIQUE INDEX IF NOT EXISTS community_reports_open_unique
  ON public.community_reports (reporter_id, target_type, target_id)
  WHERE status IN ('pending', 'under_review');

CREATE TABLE IF NOT EXISTS public.moderation_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  moderator_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  action_type text NOT NULL CHECK (
    action_type IN (
      'mark_under_review',
      'dismiss_report',
      'hide_post',
      'hide_comment',
      'remove_content',
      'issue_warning',
      'suspend_account',
      'restore_content'
    )
  ),
  target_type text NOT NULL CHECK (target_type IN ('post', 'comment', 'user', 'report')),
  target_id uuid NOT NULL,
  report_id uuid REFERENCES public.community_reports(id) ON DELETE SET NULL,
  reason text NOT NULL CHECK (length(trim(reason)) >= 1 AND char_length(reason) <= 300),
  internal_note text CHECK (internal_note IS NULL OR char_length(internal_note) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS moderation_actions_created_idx
  ON public.moderation_actions (created_at DESC);
CREATE INDEX IF NOT EXISTS moderation_actions_target_idx
  ON public.moderation_actions (target_type, target_id);
CREATE INDEX IF NOT EXISTS moderation_actions_report_idx
  ON public.moderation_actions (report_id);

-- ============================================================================
-- 2. Timestamp Preservation & Immutability Triggers
-- ============================================================================

CREATE OR REPLACE FUNCTION public.preserve_community_post_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.author_id <> OLD.author_id THEN
    RAISE EXCEPTION 'Post ownership cannot be changed';
  END IF;
  NEW.created_at = OLD.created_at;
  NEW.updated_at = GREATEST(now(), OLD.updated_at + interval '1 millisecond');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_community_posts_immutable ON public.community_posts;
CREATE TRIGGER trg_community_posts_immutable
  BEFORE UPDATE ON public.community_posts
  FOR EACH ROW
  EXECUTE FUNCTION public.preserve_community_post_immutable();

CREATE OR REPLACE FUNCTION public.preserve_community_comment_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.post_id <> OLD.post_id OR NEW.author_id <> OLD.author_id THEN
    RAISE EXCEPTION 'Comment ownership or parent post cannot be changed';
  END IF;
  NEW.created_at = OLD.created_at;
  NEW.updated_at = GREATEST(now(), OLD.updated_at + interval '1 millisecond');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_community_comments_immutable ON public.community_comments;
CREATE TRIGGER trg_community_comments_immutable
  BEFORE UPDATE ON public.community_comments
  FOR EACH ROW
  EXECUTE FUNCTION public.preserve_community_comment_immutable();

CREATE OR REPLACE FUNCTION public.preserve_community_report_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.id <> OLD.id
    OR NEW.reporter_id <> OLD.reporter_id
    OR NEW.target_type <> OLD.target_type
    OR NEW.target_id <> OLD.target_id THEN
    RAISE EXCEPTION 'Report subject cannot be altered';
  END IF;
  NEW.created_at = OLD.created_at;
  NEW.updated_at = GREATEST(now(), OLD.updated_at + interval '1 millisecond');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_community_reports_immutable ON public.community_reports;
CREATE TRIGGER trg_community_reports_immutable
  BEFORE UPDATE ON public.community_reports
  FOR EACH ROW
  EXECUTE FUNCTION public.preserve_community_report_immutable();

CREATE OR REPLACE FUNCTION public.prevent_moderation_action_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Moderation audit records are append-only and cannot be modified or deleted';
END;
$$;

DROP TRIGGER IF EXISTS trg_moderation_actions_append_only ON public.moderation_actions;
CREATE TRIGGER trg_moderation_actions_append_only
  BEFORE UPDATE OR DELETE ON public.moderation_actions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_moderation_action_mutation();

-- ============================================================================
-- 3. Security Helpers & Controlled Moderation RPCs (SECURITY DEFINER)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_active_onboarded_user()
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
    );
$$;

CREATE OR REPLACE FUNCTION public.is_moderator_or_admin()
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
        AND ua.role IN ('moderator', 'admin')
    );
$$;

CREATE OR REPLACE FUNCTION public.is_blocked_between(user_a uuid, user_b uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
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

-- Exposes ONLY user_id + pseudonymous handle to active onboarded users; never exposes email or user_access.
CREATE OR REPLACE FUNCTION public.get_public_handles(target_user_ids uuid[])
RETURNS TABLE (user_id uuid, handle text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.user_id, p.handle
  FROM public.profiles p
  WHERE public.is_active_onboarded_user()
    AND p.onboarding_completed = true
    AND p.user_id = ANY(target_user_ids);
$$;

CREATE OR REPLACE FUNCTION public.resolve_user_id_by_handle(target_handle text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.user_id
  FROM public.profiles p
  WHERE public.is_active_onboarded_user()
    AND p.onboarding_completed = true
    AND p.normalized_handle = lower(trim(target_handle))
  LIMIT 1;
$$;

-- Exposes ONLY user_id + account_status to active moderators/admins; never exposes emails or private user data.
CREATE OR REPLACE FUNCTION public.get_moderation_user_statuses(target_user_ids uuid[])
RETURNS TABLE (user_id uuid, account_status text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT ua.user_id, ua.account_status
  FROM public.user_access ua
  WHERE public.is_moderator_or_admin()
    AND ua.user_id = ANY(target_user_ids);
$$;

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

  -- Execute state changes per action type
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

  RETURN jsonb_build_object(
    'action_id', v_action_id,
    'action_type', p_action_type,
    'target_type', p_target_type,
    'target_id', p_target_id,
    'report_id', p_report_id,
    'report_status', v_report_status
  );
END;
$$;

-- ============================================================================
-- 4. Row Level Security Policies
-- ============================================================================

ALTER TABLE public.community_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.moderation_actions ENABLE ROW LEVEL SECURITY;

-- community_posts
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
        AND NOT public.is_blocked_between(auth.uid(), author_id)
      )
      OR (author_id = auth.uid() AND deleted_at IS NULL)
      OR public.is_moderator_or_admin()
    )
  );

DROP POLICY IF EXISTS "community_posts_insert_own" ON public.community_posts;
CREATE POLICY "community_posts_insert_own"
  ON public.community_posts FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_active_onboarded_user()
    AND auth.uid() = author_id
    AND status = 'approved'
    AND deleted_at IS NULL
  );

DROP POLICY IF EXISTS "community_posts_update_own" ON public.community_posts;
CREATE POLICY "community_posts_update_own"
  ON public.community_posts FOR UPDATE
  TO authenticated
  USING (
    public.is_active_onboarded_user()
    AND auth.uid() = author_id
    AND deleted_at IS NULL
    AND status = 'approved'
  )
  WITH CHECK (
    public.is_active_onboarded_user()
    AND auth.uid() = author_id
    AND (
      (status = 'approved' AND deleted_at IS NULL)
      OR (status = 'deleted' AND deleted_at IS NOT NULL AND content = '')
    )
  );

-- community_comments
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
        AND NOT public.is_blocked_between(auth.uid(), author_id)
        AND EXISTS (
          SELECT 1
          FROM public.community_posts p
          WHERE p.id = post_id
            AND p.status = 'approved'
            AND p.deleted_at IS NULL
            AND NOT public.is_blocked_between(auth.uid(), p.author_id)
        )
      )
      OR (author_id = auth.uid() AND deleted_at IS NULL)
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
    AND EXISTS (
      SELECT 1
      FROM public.community_posts p
      WHERE p.id = post_id
        AND p.status = 'approved'
        AND p.deleted_at IS NULL
        AND NOT public.is_blocked_between(auth.uid(), p.author_id)
    )
  );

DROP POLICY IF EXISTS "community_comments_update_own" ON public.community_comments;
CREATE POLICY "community_comments_update_own"
  ON public.community_comments FOR UPDATE
  TO authenticated
  USING (
    public.is_active_onboarded_user()
    AND auth.uid() = author_id
    AND deleted_at IS NULL
    AND status = 'approved'
  )
  WITH CHECK (
    public.is_active_onboarded_user()
    AND auth.uid() = author_id
    AND (
      (status = 'approved' AND deleted_at IS NULL)
      OR (status = 'deleted' AND deleted_at IS NOT NULL AND content = '')
    )
  );

-- community_reactions
DROP POLICY IF EXISTS "community_reactions_select" ON public.community_reactions;
CREATE POLICY "community_reactions_select"
  ON public.community_reactions FOR SELECT
  TO authenticated
  USING (
    public.is_active_onboarded_user()
    AND NOT public.is_blocked_between(auth.uid(), user_id)
    AND EXISTS (
      SELECT 1
      FROM public.community_posts p
      WHERE p.id = post_id
        AND p.status = 'approved'
        AND p.deleted_at IS NULL
        AND NOT public.is_blocked_between(auth.uid(), p.author_id)
    )
  );

DROP POLICY IF EXISTS "community_reactions_insert_own" ON public.community_reactions;
CREATE POLICY "community_reactions_insert_own"
  ON public.community_reactions FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_active_onboarded_user()
    AND auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public.community_posts p
      WHERE p.id = post_id
        AND p.status = 'approved'
        AND p.deleted_at IS NULL
        AND NOT public.is_blocked_between(auth.uid(), p.author_id)
    )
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
    AND EXISTS (
      SELECT 1
      FROM public.community_posts p
      WHERE p.id = post_id
        AND p.status = 'approved'
        AND p.deleted_at IS NULL
        AND NOT public.is_blocked_between(auth.uid(), p.author_id)
    )
  );

DROP POLICY IF EXISTS "community_reactions_delete_own" ON public.community_reactions;
CREATE POLICY "community_reactions_delete_own"
  ON public.community_reactions FOR DELETE
  TO authenticated
  USING (
    public.is_active_onboarded_user()
    AND auth.uid() = user_id
  );

-- user_blocks (strictly private to blocker; blocked user cannot inspect block rows)
DROP POLICY IF EXISTS "user_blocks_select_own" ON public.user_blocks;
CREATE POLICY "user_blocks_select_own"
  ON public.user_blocks FOR SELECT
  TO authenticated
  USING (
    public.is_active_onboarded_user()
    AND auth.uid() = blocker_id
  );

DROP POLICY IF EXISTS "user_blocks_insert_own" ON public.user_blocks;
CREATE POLICY "user_blocks_insert_own"
  ON public.user_blocks FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_active_onboarded_user()
    AND auth.uid() = blocker_id
    AND blocker_id <> blocked_id
  );

DROP POLICY IF EXISTS "user_blocks_delete_own" ON public.user_blocks;
CREATE POLICY "user_blocks_delete_own"
  ON public.user_blocks FOR DELETE
  TO authenticated
  USING (
    public.is_active_onboarded_user()
    AND auth.uid() = blocker_id
  );

-- community_reports
DROP POLICY IF EXISTS "community_reports_select" ON public.community_reports;
CREATE POLICY "community_reports_select"
  ON public.community_reports FOR SELECT
  TO authenticated
  USING (
    public.is_active_onboarded_user()
    AND (auth.uid() = reporter_id OR public.is_moderator_or_admin())
  );

DROP POLICY IF EXISTS "community_reports_insert_own" ON public.community_reports;
CREATE POLICY "community_reports_insert_own"
  ON public.community_reports FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_active_onboarded_user()
    AND auth.uid() = reporter_id
    AND status = 'pending'
    AND reviewed_at IS NULL
    AND reviewed_by IS NULL
  );

-- moderation_actions (strictly moderator/admin read; append-only via SECURITY DEFINER RPC)
DROP POLICY IF EXISTS "moderation_actions_select_mod" ON public.moderation_actions;
CREATE POLICY "moderation_actions_select_mod"
  ON public.moderation_actions FOR SELECT
  TO authenticated
  USING (public.is_moderator_or_admin());

-- ============================================================================
-- 5. Least-Privilege Grants
-- ============================================================================

REVOKE ALL ON
  public.community_posts,
  public.community_comments,
  public.community_reactions,
  public.user_blocks,
  public.community_reports,
  public.moderation_actions
FROM anon, authenticated;

GRANT SELECT, INSERT, UPDATE ON public.community_posts TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.community_comments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.community_reactions TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.user_blocks TO authenticated;
GRANT SELECT, INSERT ON public.community_reports TO authenticated;
GRANT SELECT ON public.moderation_actions TO authenticated;

REVOKE ALL ON FUNCTION public.is_active_onboarded_user() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_moderator_or_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_blocked_between(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_public_handles(uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.resolve_user_id_by_handle(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_moderation_user_statuses(uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.perform_moderation_action(text, text, uuid, uuid, text, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.is_active_onboarded_user() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_moderator_or_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_blocked_between(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_handles(uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_user_id_by_handle(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_moderation_user_statuses(uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.perform_moderation_action(text, text, uuid, uuid, text, text) TO authenticated;
