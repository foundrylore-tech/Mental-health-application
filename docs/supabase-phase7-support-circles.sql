-- KALMA Phase 7: Support Circles & Small Group Peer Support
-- Additive, idempotent migration targeting the live Supabase Auth UUID schema (`auth.users`).
-- Prerequisite: `docs/supabase-rls-schema.sql`, `docs/supabase-phase6-community.sql`,
-- and `docs/supabase-phase6-hardening.sql` should be applied first.
-- Does NOT modify or weaken `journal_entries`, `mood_entries`, or Community RLS.

-- ============================================================================
-- 1. Core Tables (8 tables, all UUID user references to auth.users)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.support_circles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 3 AND 60),
  description text NOT NULL CHECK (char_length(trim(description)) BETWEEN 20 AND 500),
  guidelines text NOT NULL CHECK (char_length(trim(guidelines)) BETWEEN 20 AND 2000),
  guidelines_version integer NOT NULL DEFAULT 1 CHECK (guidelines_version >= 1),
  topic text NOT NULL CHECK (
    topic IN (
      'anxiety-overthinking',
      'stress-burnout',
      'loneliness-connection',
      'depression-difficult-days',
      'starting-over-growth',
      'daily-life-small-wins',
      'general-peer-support',
      'healthy-habits-self-care'
    )
  ),
  visibility text NOT NULL DEFAULT 'listed' CHECK (visibility IN ('listed', 'unlisted', 'private')),
  join_policy text NOT NULL DEFAULT 'open' CHECK (join_policy IN ('open', 'approval', 'invite_only')),
  theme_tone text NOT NULL DEFAULT 'lavender' CHECK (theme_tone IN ('lavender', 'primary', 'sky', 'moss', 'apricot')),
  member_limit integer NOT NULL DEFAULT 12 CHECK (member_limit >= 3 AND member_limit <= 12),
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT support_circles_private_invite_only CHECK (visibility NOT IN ('private', 'unlisted') OR join_policy = 'invite_only')
);

CREATE INDEX IF NOT EXISTS support_circles_directory_idx
  ON public.support_circles (visibility, topic, created_at DESC)
  WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS support_circles_owner_idx
  ON public.support_circles (owner_id, archived_at);

CREATE TABLE IF NOT EXISTS public.support_circle_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  circle_id uuid NOT NULL REFERENCES public.support_circles(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'moderator', 'member')),
  status text NOT NULL DEFAULT 'active' CHECK (
    status IN ('pending', 'active', 'declined', 'left', 'removed', 'banned')
  ),
  guidelines_accepted_at timestamptz,
  guidelines_accepted_version integer,
  joined_at timestamptz,
  left_at timestamptz,
  removed_at timestamptz,
  banned_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (circle_id, user_id)
);

CREATE INDEX IF NOT EXISTS support_circle_memberships_user_status_idx
  ON public.support_circle_memberships (user_id, status);
CREATE INDEX IF NOT EXISTS support_circle_memberships_circle_status_idx
  ON public.support_circle_memberships (circle_id, status, role);

CREATE TABLE IF NOT EXISTS public.support_circle_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  circle_id uuid NOT NULL REFERENCES public.support_circles(id) ON DELETE CASCADE,
  inviter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  invitee_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE CHECK (char_length(token_hash) = 64),
  status text NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'accepted', 'declined', 'revoked', 'expired')
  ),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  responded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (inviter_id <> invitee_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS support_circle_invitations_pending_uidx
  ON public.support_circle_invitations (circle_id, invitee_id)
  WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS support_circle_invitations_invitee_idx
  ON public.support_circle_invitations (invitee_id, status, expires_at DESC);

CREATE TABLE IF NOT EXISTS public.support_circle_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  circle_id uuid NOT NULL REFERENCES public.support_circles(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  post_type text NOT NULL DEFAULT 'discussion' CHECK (
    post_type IN ('discussion', 'question', 'small-win', 'encouragement')
  ),
  content text NOT NULL CHECK (
    (status = 'deleted' AND deleted_at IS NOT NULL)
    OR (length(trim(content)) >= 1 AND char_length(content) <= 5000)
  ),
  content_warning text CHECK (content_warning IS NULL OR char_length(content_warning) <= 120),
  status text NOT NULL DEFAULT 'approved' CHECK (status IN ('approved', 'hidden', 'removed', 'deleted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS support_circle_posts_circle_created_idx
  ON public.support_circle_posts (circle_id, created_at DESC)
  WHERE status = 'approved' AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.support_circle_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  circle_id uuid NOT NULL REFERENCES public.support_circles(id) ON DELETE CASCADE,
  post_id uuid NOT NULL REFERENCES public.support_circle_posts(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  content text NOT NULL CHECK (
    (status = 'deleted' AND deleted_at IS NOT NULL)
    OR (length(trim(content)) >= 1 AND char_length(content) <= 1500)
  ),
  status text NOT NULL DEFAULT 'approved' CHECK (status IN ('approved', 'hidden', 'removed', 'deleted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS support_circle_comments_post_created_idx
  ON public.support_circle_comments (post_id, created_at ASC)
  WHERE status = 'approved' AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.support_circle_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  circle_id uuid NOT NULL REFERENCES public.support_circles(id) ON DELETE CASCADE,
  reporter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_type text NOT NULL CHECK (target_type IN ('circle', 'circle_post', 'circle_comment', 'circle_member')),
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
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'under_review', 'actioned', 'dismissed')),
  escalated_to_global boolean NOT NULL DEFAULT false,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS support_circle_reports_open_uidx
  ON public.support_circle_reports (reporter_id, circle_id, target_type, target_id)
  WHERE status IN ('pending', 'under_review');
CREATE INDEX IF NOT EXISTS support_circle_reports_circle_status_idx
  ON public.support_circle_reports (circle_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS support_circle_reports_escalated_idx
  ON public.support_circle_reports (escalated_to_global, status, created_at DESC)
  WHERE escalated_to_global = true;

CREATE TABLE IF NOT EXISTS public.support_circle_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  circle_id uuid NOT NULL REFERENCES public.support_circles(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  action_type text NOT NULL CHECK (
    action_type IN (
      'hide_post',
      'hide_comment',
      'remove_content',
      'restore_content',
      'dismiss_report',
      'mark_under_review',
      'escalate_report',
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
  ),
  target_type text NOT NULL CHECK (
    target_type IN ('circle', 'circle_post', 'circle_comment', 'circle_member', 'circle_report')
  ),
  target_id uuid NOT NULL,
  report_id uuid REFERENCES public.support_circle_reports(id) ON DELETE SET NULL,
  reason text NOT NULL CHECK (length(trim(reason)) >= 1 AND char_length(reason) <= 300),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS support_circle_actions_circle_created_idx
  ON public.support_circle_actions (circle_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.support_circle_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  circle_id uuid REFERENCES public.support_circles(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (
    event_type IN (
      'join_request_received',
      'join_approved',
      'join_declined',
      'invite_received',
      'invite_accepted',
      'invite_expired',
      'member_removed',
      'circle_archived',
      'ownership_transferred'
    )
  ),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 300),
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS support_circle_notifications_user_created_idx
  ON public.support_circle_notifications (user_id, created_at DESC);

-- ============================================================================
-- 2. Triggers: Timestamps, Name Validation, Immutability & Audit Append-Only
-- ============================================================================

CREATE OR REPLACE FUNCTION public.validate_support_circle_write()
RETURNS trigger
LANGUAGE plpgsql
AS $$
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

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_support_circles_validate ON public.support_circles;
CREATE TRIGGER trg_support_circles_validate
  BEFORE INSERT OR UPDATE ON public.support_circles
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_support_circle_write();

CREATE OR REPLACE FUNCTION public.touch_circle_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_support_circle_memberships_updated ON public.support_circle_memberships;
CREATE TRIGGER trg_support_circle_memberships_updated
  BEFORE UPDATE ON public.support_circle_memberships
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_circle_updated_at();

DROP TRIGGER IF EXISTS trg_support_circle_invitations_updated ON public.support_circle_invitations;
CREATE TRIGGER trg_support_circle_invitations_updated
  BEFORE UPDATE ON public.support_circle_invitations
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_circle_updated_at();

CREATE OR REPLACE FUNCTION public.preserve_circle_post_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.circle_id <> OLD.circle_id OR NEW.author_id <> OLD.author_id OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'Circle post metadata is immutable';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_support_circle_posts_immutable ON public.support_circle_posts;
CREATE TRIGGER trg_support_circle_posts_immutable
  BEFORE UPDATE ON public.support_circle_posts
  FOR EACH ROW
  EXECUTE FUNCTION public.preserve_circle_post_immutable();

CREATE OR REPLACE FUNCTION public.preserve_circle_comment_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.circle_id <> OLD.circle_id OR NEW.post_id <> OLD.post_id OR NEW.author_id <> OLD.author_id OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'Circle comment metadata is immutable';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_support_circle_comments_immutable ON public.support_circle_comments;
CREATE TRIGGER trg_support_circle_comments_immutable
  BEFORE UPDATE ON public.support_circle_comments
  FOR EACH ROW
  EXECUTE FUNCTION public.preserve_circle_comment_immutable();

CREATE OR REPLACE FUNCTION public.preserve_circle_report_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.id <> OLD.id
    OR NEW.circle_id <> OLD.circle_id
    OR NEW.reporter_id <> OLD.reporter_id
    OR NEW.target_type <> OLD.target_type
    OR NEW.target_id <> OLD.target_id
    OR NEW.reason <> OLD.reason
    OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'Circle report metadata is immutable';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_support_circle_reports_immutable ON public.support_circle_reports;
CREATE TRIGGER trg_support_circle_reports_immutable
  BEFORE UPDATE ON public.support_circle_reports
  FOR EACH ROW
  EXECUTE FUNCTION public.preserve_circle_report_immutable();

CREATE OR REPLACE FUNCTION public.prevent_circle_action_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Circle moderation audit logs are append-only';
END;
$$;

DROP TRIGGER IF EXISTS trg_support_circle_actions_append_only ON public.support_circle_actions;
CREATE TRIGGER trg_support_circle_actions_append_only
  BEFORE UPDATE OR DELETE ON public.support_circle_actions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_circle_action_mutation();

-- ============================================================================
-- 3. Security Helper Functions (`SECURITY DEFINER`, `SET search_path = public`)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_circle_active_member(p_circle_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_active_onboarded_user()
    AND EXISTS (
      SELECT 1
      FROM public.support_circle_memberships m
      WHERE m.circle_id = p_circle_id
        AND m.user_id = auth.uid()
        AND m.status = 'active'
    );
$$;

CREATE OR REPLACE FUNCTION public.is_circle_manager(p_circle_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_active_onboarded_user()
    AND EXISTS (
      SELECT 1
      FROM public.support_circle_memberships m
      WHERE m.circle_id = p_circle_id
        AND m.user_id = auth.uid()
        AND m.status = 'active'
        AND m.role IN ('owner', 'moderator')
    );
$$;

CREATE OR REPLACE FUNCTION public.is_circle_owner(p_circle_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_active_onboarded_user()
    AND EXISTS (
      SELECT 1
      FROM public.support_circle_memberships m
      WHERE m.circle_id = p_circle_id
        AND m.user_id = auth.uid()
        AND m.status = 'active'
        AND m.role = 'owner'
    );
$$;

REVOKE ALL ON FUNCTION public.is_circle_active_member(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_circle_manager(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_circle_owner(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_circle_active_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_circle_manager(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_circle_owner(uuid) TO authenticated;

-- ============================================================================
-- 4. Row Level Security & Column-Level Least-Privilege Grants
-- ============================================================================

ALTER TABLE public.support_circles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_circle_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_circle_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_circle_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_circle_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_circle_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_circle_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_circle_notifications ENABLE ROW LEVEL SECURITY;

-- support_circles policies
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
      OR EXISTS (
        SELECT 1 FROM public.support_circle_invitations i
        WHERE i.circle_id = support_circles.id AND i.invitee_id = auth.uid() AND i.status = 'pending' AND i.expires_at > now()
      )
    )
  );

-- support_circle_memberships policies (strictly own row or same-circle active member)
DROP POLICY IF EXISTS "support_circle_memberships_select" ON public.support_circle_memberships;
CREATE POLICY "support_circle_memberships_select"
  ON public.support_circle_memberships FOR SELECT
  TO authenticated
  USING (
    public.is_active_onboarded_user()
    AND (
      user_id = auth.uid()
      OR public.is_circle_active_member(circle_id)
      OR public.is_moderator_or_admin()
    )
  );

-- support_circle_invitations policies (invitee or active circle manager only)
DROP POLICY IF EXISTS "support_circle_invitations_select" ON public.support_circle_invitations;
CREATE POLICY "support_circle_invitations_select"
  ON public.support_circle_invitations FOR SELECT
  TO authenticated
  USING (
    public.is_active_onboarded_user()
    AND (invitee_id = auth.uid() OR public.is_circle_manager(circle_id))
  );

-- support_circle_posts policies (strictly active circle members; blocked peers isolated)
DROP POLICY IF EXISTS "support_circle_posts_select" ON public.support_circle_posts;
CREATE POLICY "support_circle_posts_select"
  ON public.support_circle_posts FOR SELECT
  TO authenticated
  USING (
    public.is_circle_active_member(circle_id)
    AND (
      (status = 'approved' AND deleted_at IS NULL AND NOT public.is_blocked_between(auth.uid(), author_id))
      OR (author_id = auth.uid() AND deleted_at IS NULL)
      OR public.is_circle_manager(circle_id)
    )
  );

DROP POLICY IF EXISTS "support_circle_posts_insert_own" ON public.support_circle_posts;
CREATE POLICY "support_circle_posts_insert_own"
  ON public.support_circle_posts FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_circle_active_member(circle_id)
    AND auth.uid() = author_id
    AND status = 'approved'
    AND EXISTS (
      SELECT 1 FROM public.support_circles c WHERE c.id = circle_id AND c.archived_at IS NULL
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
    AND status IN ('approved', 'deleted')
  );

-- support_circle_comments policies
DROP POLICY IF EXISTS "support_circle_comments_select" ON public.support_circle_comments;
CREATE POLICY "support_circle_comments_select"
  ON public.support_circle_comments FOR SELECT
  TO authenticated
  USING (
    public.is_circle_active_member(circle_id)
    AND EXISTS (
      SELECT 1 FROM public.support_circle_posts p
      WHERE p.id = post_id
        AND p.circle_id = support_circle_comments.circle_id
        AND p.status = 'approved'
        AND p.deleted_at IS NULL
        AND NOT public.is_blocked_between(auth.uid(), p.author_id)
    )
    AND (
      (status = 'approved' AND deleted_at IS NULL AND NOT public.is_blocked_between(auth.uid(), author_id))
      OR (author_id = auth.uid() AND deleted_at IS NULL)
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
    AND EXISTS (
      SELECT 1
      FROM public.support_circle_posts p
      JOIN public.support_circles c ON c.id = p.circle_id
      WHERE p.id = post_id
        AND p.circle_id = support_circle_comments.circle_id
        AND c.archived_at IS NULL
        AND p.status = 'approved'
        AND p.deleted_at IS NULL
        AND NOT public.is_blocked_between(auth.uid(), p.author_id)
    )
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
    AND status IN ('approved', 'deleted')
  );

-- support_circle_reports policies (reporter_id never readable by circle managers via column grants)
DROP POLICY IF EXISTS "support_circle_reports_select" ON public.support_circle_reports;
CREATE POLICY "support_circle_reports_select"
  ON public.support_circle_reports FOR SELECT
  TO authenticated
  USING (
    public.is_active_onboarded_user()
    AND (
      reporter_id = auth.uid()
      OR public.is_circle_manager(circle_id)
      OR (escalated_to_global = true AND public.is_moderator_or_admin())
    )
  );

-- support_circle_actions policies (circle managers + global moderators only; append-only)
DROP POLICY IF EXISTS "support_circle_actions_select" ON public.support_circle_actions;
CREATE POLICY "support_circle_actions_select"
  ON public.support_circle_actions FOR SELECT
  TO authenticated
  USING (public.is_circle_manager(circle_id) OR public.is_moderator_or_admin());

-- support_circle_notifications policies (own user only)
DROP POLICY IF EXISTS "support_circle_notifications_select_own" ON public.support_circle_notifications;
CREATE POLICY "support_circle_notifications_select_own"
  ON public.support_circle_notifications FOR SELECT
  TO authenticated
  USING (public.is_active_onboarded_user() AND user_id = auth.uid());

-- Least-privilege column-level grants: hide internal UUID columns (`owner_id`, `user_id`, `author_id`, `inviter_id`, `invitee_id`, `reporter_id`, `reviewed_by`, `actor_id`, `token_hash`)
REVOKE ALL ON
  public.support_circles,
  public.support_circle_memberships,
  public.support_circle_invitations,
  public.support_circle_posts,
  public.support_circle_comments,
  public.support_circle_reports,
  public.support_circle_actions,
  public.support_circle_notifications
FROM anon, authenticated;

GRANT SELECT (id, name, description, guidelines, guidelines_version, topic, visibility, join_policy, theme_tone, member_limit, archived_at, created_at, updated_at)
  ON public.support_circles TO authenticated;

GRANT SELECT (id, circle_id, role, status, guidelines_accepted_at, guidelines_accepted_version, joined_at, created_at, updated_at)
  ON public.support_circle_memberships TO authenticated;

GRANT SELECT (id, circle_id, status, expires_at, responded_at, created_at, updated_at)
  ON public.support_circle_invitations TO authenticated;

GRANT SELECT (id, circle_id, post_type, content, content_warning, status, created_at, updated_at, deleted_at)
  ON public.support_circle_posts TO authenticated;
GRANT UPDATE (post_type, content, content_warning, status, deleted_at)
  ON public.support_circle_posts TO authenticated;

GRANT SELECT (id, circle_id, post_id, content, status, created_at, updated_at, deleted_at)
  ON public.support_circle_comments TO authenticated;
GRANT INSERT (circle_id, post_id, author_id, content, status)
  ON public.support_circle_comments TO authenticated;
GRANT UPDATE (content, status, deleted_at)
  ON public.support_circle_comments TO authenticated;

GRANT SELECT (id, circle_id, target_type, target_id, reason, description, status, escalated_to_global, reviewed_at, created_at, updated_at)
  ON public.support_circle_reports TO authenticated;

GRANT SELECT (id, circle_id, action_type, target_type, target_id, report_id, reason, created_at)
  ON public.support_circle_actions TO authenticated;

GRANT SELECT (id, circle_id, event_type, title, body, read_at, created_at)
  ON public.support_circle_notifications TO authenticated;

-- ============================================================================
-- 5. Sanitized `SECURITY DEFINER` RPCs
-- ============================================================================

CREATE OR REPLACE FUNCTION public.create_support_circle(
  p_name text,
  p_description text,
  p_guidelines text,
  p_topic text,
  p_visibility text DEFAULT 'listed',
  p_join_policy text DEFAULT 'open',
  p_theme_tone text DEFAULT 'lavender',
  p_member_limit integer DEFAULT 12
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_user_role text;
  v_active_owned integer;
  v_circle_id uuid;
  v_effective_join_policy text := p_join_policy;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_onboarded_user() THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('create_circle:' || v_uid::text));

  SELECT role INTO v_user_role FROM public.user_access WHERE user_id = v_uid;

  SELECT count(*)::int INTO v_active_owned
  FROM public.support_circles sc
  WHERE sc.owner_id = v_uid AND sc.archived_at IS NULL;

  IF COALESCE(v_user_role, 'member') = 'member' AND v_active_owned >= 1 THEN
    RAISE EXCEPTION 'You already run an active Support Circle. Archive it or transfer ownership before starting another.';
  END IF;

  IF COALESCE(v_user_role, 'member') IN ('moderator', 'admin') AND v_active_owned >= 5 THEN
    RAISE EXCEPTION 'Active circle limit reached for this account.';
  END IF;

  IF p_visibility IN ('private', 'unlisted') THEN
    v_effective_join_policy := 'invite_only';
  END IF;

  INSERT INTO public.support_circles (
    owner_id,
    name,
    description,
    guidelines,
    guidelines_version,
    topic,
    visibility,
    join_policy,
    theme_tone,
    member_limit
  )
  VALUES (
    v_uid,
    p_name,
    p_description,
    p_guidelines,
    1,
    p_topic,
    p_visibility,
    v_effective_join_policy,
    COALESCE(p_theme_tone, 'lavender'),
    COALESCE(p_member_limit, 12)
  )
  RETURNING id INTO v_circle_id;

  INSERT INTO public.support_circle_memberships (
    circle_id,
    user_id,
    role,
    status,
    guidelines_accepted_at,
    guidelines_accepted_version,
    joined_at
  )
  VALUES (
    v_circle_id,
    v_uid,
    'owner',
    'active',
    now(),
    1,
    now()
  );

  RETURN jsonb_build_object(
    'id', v_circle_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_support_circles_directory(
  p_topic text DEFAULT NULL,
  p_join_policy text DEFAULT NULL,
  p_search text DEFAULT NULL,
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  name text,
  description text,
  topic text,
  visibility text,
  join_policy text,
  theme_tone text,
  member_count integer,
  member_limit integer,
  is_full boolean,
  viewer_status text,
  viewer_role text,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH viewer AS (SELECT auth.uid() AS uid),
  cleaned AS (SELECT NULLIF(lower(trim(coalesce(p_search, ''))), '') AS q)
  SELECT
    sc.id,
    sc.name,
    sc.description,
    sc.topic,
    sc.visibility,
    sc.join_policy,
    sc.theme_tone,
    COALESCE((
      SELECT count(*)::int FROM public.support_circle_memberships m
      WHERE m.circle_id = sc.id AND m.status = 'active'
    ), 0) AS member_count,
    sc.member_limit,
    COALESCE((
      SELECT count(*)::int FROM public.support_circle_memberships m
      WHERE m.circle_id = sc.id AND m.status = 'active'
    ), 0) >= sc.member_limit AS is_full,
    vm.status AS viewer_status,
    vm.role AS viewer_role,
    sc.created_at
  FROM public.support_circles sc
  CROSS JOIN viewer v
  CROSS JOIN cleaned cl
  LEFT JOIN public.support_circle_memberships vm
    ON vm.circle_id = sc.id AND vm.user_id = v.uid
  WHERE public.is_active_onboarded_user()
    AND sc.visibility = 'listed'
    AND sc.archived_at IS NULL
    AND COALESCE(vm.status, '') <> 'banned'
    AND (p_topic IS NULL OR sc.topic = p_topic)
    AND (p_join_policy IS NULL OR sc.join_policy = p_join_policy)
    AND (
      cl.q IS NULL
      OR lower(sc.name) LIKE '%' || cl.q || '%'
      OR lower(sc.description) LIKE '%' || cl.q || '%'
    )
  ORDER BY
    CASE WHEN vm.status = 'active' THEN 0 WHEN vm.status = 'pending' THEN 1 ELSE 2 END,
    sc.created_at DESC,
    sc.id DESC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 20), 41))
  OFFSET GREATEST(0, COALESCE(p_offset, 0));
$$;

CREATE OR REPLACE FUNCTION public.get_my_support_circles()
RETURNS TABLE (
  id uuid,
  name text,
  description text,
  topic text,
  visibility text,
  join_policy text,
  theme_tone text,
  member_count integer,
  member_limit integer,
  is_full boolean,
  viewer_status text,
  viewer_role text,
  archived_at timestamptz,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    sc.id,
    sc.name,
    sc.description,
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
    m.status AS viewer_status,
    m.role AS viewer_role,
    sc.archived_at,
    sc.created_at
  FROM public.support_circle_memberships m
  JOIN public.support_circles sc ON sc.id = m.circle_id
  WHERE public.is_active_onboarded_user()
    AND m.user_id = auth.uid()
    AND m.status IN ('active', 'pending')
  ORDER BY
    (sc.archived_at IS NOT NULL) ASC,
    CASE WHEN m.status = 'active' THEN 0 ELSE 1 END,
    m.updated_at DESC;
$$;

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
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_onboarded_user() THEN
    RETURN;
  END IF;

  UPDATE public.support_circle_invitations
  SET status = 'expired', responded_at = COALESCE(responded_at, now())
  WHERE circle_id = p_circle_id AND invitee_id = v_uid AND status = 'pending' AND expires_at <= now();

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

CREATE OR REPLACE FUNCTION public.join_support_circle(
  p_circle_id uuid,
  p_accept_guidelines boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_circle public.support_circles%ROWTYPE;
  v_existing public.support_circle_memberships%ROWTYPE;
  v_active_count integer;
  v_next_status text;
  v_viewer_handle text;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_onboarded_user() THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  IF p_accept_guidelines IS NOT TRUE THEN
    RAISE EXCEPTION 'Please review and accept the circle guidelines before joining.';
  END IF;

  SELECT * INTO v_circle
  FROM public.support_circles
  WHERE id = p_circle_id
  FOR UPDATE;

  IF NOT FOUND OR v_circle.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'Support circle not found or archived';
  END IF;

  SELECT * INTO v_existing
  FROM public.support_circle_memberships
  WHERE circle_id = p_circle_id AND user_id = v_uid
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing.status = 'banned' THEN
      RAISE EXCEPTION 'You cannot join this support circle.';
    END IF;
    IF v_existing.status = 'active' THEN
      RAISE EXCEPTION 'You are already an active member of this circle.';
    END IF;
    IF v_existing.status = 'pending' THEN
      RAISE EXCEPTION 'Your join request is already awaiting approval.';
    END IF;
  END IF;

  IF v_circle.visibility IN ('private', 'unlisted') OR v_circle.join_policy = 'invite_only' THEN
    RAISE EXCEPTION 'This support circle is invite-only.';
  END IF;

  SELECT count(*)::int INTO v_active_count
  FROM public.support_circle_memberships
  WHERE circle_id = p_circle_id AND status = 'active';

  IF v_active_count >= v_circle.member_limit THEN
    RAISE EXCEPTION 'This support circle is currently full.';
  END IF;

  v_next_status := CASE WHEN v_circle.join_policy = 'open' THEN 'active' ELSE 'pending' END;

  INSERT INTO public.support_circle_memberships (
    circle_id,
    user_id,
    role,
    status,
    guidelines_accepted_at,
    guidelines_accepted_version,
    joined_at
  )
  VALUES (
    p_circle_id,
    v_uid,
    'member',
    v_next_status,
    now(),
    v_circle.guidelines_version,
    CASE WHEN v_next_status = 'active' THEN now() ELSE NULL END
  )
  ON CONFLICT (circle_id, user_id) DO UPDATE SET
    role = 'member',
    status = v_next_status,
    guidelines_accepted_at = now(),
    guidelines_accepted_version = v_circle.guidelines_version,
    joined_at = CASE WHEN v_next_status = 'active' THEN now() ELSE support_circle_memberships.joined_at END,
    left_at = NULL,
    removed_at = NULL;

  IF v_next_status = 'pending' THEN
    SELECT handle INTO v_viewer_handle FROM public.profiles WHERE user_id = v_uid;
    INSERT INTO public.support_circle_notifications (user_id, circle_id, event_type, title, body)
    SELECT
      m.user_id,
      p_circle_id,
      'join_request_received',
      'New circle join request',
      COALESCE(v_viewer_handle, 'A member') || ' requested to join ' || v_circle.name || '.'
    FROM public.support_circle_memberships m
    WHERE m.circle_id = p_circle_id AND m.status = 'active' AND m.role IN ('owner', 'moderator');
  END IF;

  RETURN jsonb_build_object('status', v_next_status, 'circle_id', p_circle_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_circle_guidelines(p_circle_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ver integer;
BEGIN
  IF v_uid IS NULL OR NOT public.is_circle_active_member(p_circle_id) THEN
    RAISE EXCEPTION 'Active circle membership required';
  END IF;

  SELECT guidelines_version INTO v_ver
  FROM public.support_circles
  WHERE id = p_circle_id AND archived_at IS NULL;

  IF v_ver IS NULL THEN
    RAISE EXCEPTION 'Circle unavailable';
  END IF;

  UPDATE public.support_circle_memberships
  SET guidelines_accepted_at = now(), guidelines_accepted_version = v_ver
  WHERE circle_id = p_circle_id AND user_id = v_uid AND status = 'active';

  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.leave_support_circle(p_circle_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_circle public.support_circles%ROWTYPE;
  v_mem public.support_circle_memberships%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_onboarded_user() THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  SELECT * INTO v_circle FROM public.support_circles WHERE id = p_circle_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Circle not found';
  END IF;

  SELECT * INTO v_mem
  FROM public.support_circle_memberships
  WHERE circle_id = p_circle_id AND user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND OR v_mem.status NOT IN ('active', 'pending') THEN
    RAISE EXCEPTION 'Membership not found';
  END IF;

  IF v_mem.role = 'owner' AND v_mem.status = 'active' AND v_circle.archived_at IS NULL THEN
    RAISE EXCEPTION 'Circle owners must transfer ownership or archive the circle before leaving.';
  END IF;

  UPDATE public.support_circle_memberships
  SET status = 'left', role = 'member', left_at = now()
  WHERE id = v_mem.id;

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_circle_members_and_requests(p_circle_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_manager boolean;
  v_members jsonb := '[]'::jsonb;
  v_requests jsonb := '[]'::jsonb;
  v_invites jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_circle_active_member(p_circle_id) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  v_is_manager := public.is_circle_manager(p_circle_id);

  UPDATE public.support_circle_invitations
  SET status = 'expired', responded_at = COALESCE(responded_at, now())
  WHERE circle_id = p_circle_id AND status = 'pending' AND expires_at <= now();

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'handle', COALESCE(pr.handle, 'kalma_member'),
      'role', m.role,
      'joinedAt', m.joined_at,
      'isSelf', (m.user_id = v_uid)
    )
    ORDER BY
      CASE m.role WHEN 'owner' THEN 0 WHEN 'moderator' THEN 1 ELSE 2 END,
      m.joined_at ASC
  ), '[]'::jsonb)
  INTO v_members
  FROM public.support_circle_memberships m
  LEFT JOIN public.profiles pr ON pr.user_id = m.user_id AND pr.onboarding_completed = true
  WHERE m.circle_id = p_circle_id AND m.status = 'active';

  IF v_is_manager THEN
    SELECT COALESCE(jsonb_agg(
      jsonb_build_object(
        'membershipId', m.id,
        'handle', COALESCE(pr.handle, 'kalma_member'),
        'requestedAt', m.updated_at
      )
      ORDER BY m.updated_at ASC
    ), '[]'::jsonb)
    INTO v_requests
    FROM public.support_circle_memberships m
    LEFT JOIN public.profiles pr ON pr.user_id = m.user_id AND pr.onboarding_completed = true
    WHERE m.circle_id = p_circle_id AND m.status = 'pending';

    SELECT COALESCE(jsonb_agg(
      jsonb_build_object(
        'invitationId', i.id,
        'inviteeHandle', COALESCE(ipr.handle, 'kalma_member'),
        'inviterHandle', COALESCE(vpr.handle, 'kalma_member'),
        'status', i.status,
        'expiresAt', i.expires_at,
        'createdAt', i.created_at
      )
      ORDER BY i.created_at DESC
    ), '[]'::jsonb)
    INTO v_invites
    FROM public.support_circle_invitations i
    LEFT JOIN public.profiles ipr ON ipr.user_id = i.invitee_id
    LEFT JOIN public.profiles vpr ON vpr.user_id = i.inviter_id
    WHERE i.circle_id = p_circle_id AND i.status = 'pending' AND i.expires_at > now();
  END IF;

  RETURN jsonb_build_object(
    'members', v_members,
    'pendingRequests', v_requests,
    'pendingInvitations', v_invites
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.review_circle_membership_request(
  p_circle_id uuid,
  p_membership_id uuid,
  p_decision text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_circle public.support_circles%ROWTYPE;
  v_req public.support_circle_memberships%ROWTYPE;
  v_active_count integer;
  v_target_handle text;
BEGIN
  IF v_uid IS NULL OR NOT public.is_circle_manager(p_circle_id) THEN
    RAISE EXCEPTION 'Forbidden: circle moderator or owner role required';
  END IF;

  IF p_decision NOT IN ('approve', 'decline') THEN
    RAISE EXCEPTION 'Invalid decision';
  END IF;

  SELECT * INTO v_circle FROM public.support_circles WHERE id = p_circle_id FOR UPDATE;
  IF NOT FOUND OR v_circle.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'Circle not found or archived';
  END IF;

  SELECT * INTO v_req
  FROM public.support_circle_memberships
  WHERE id = p_membership_id AND circle_id = p_circle_id AND status = 'pending'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pending membership request not found';
  END IF;

  SELECT handle INTO v_target_handle FROM public.profiles WHERE user_id = v_req.user_id;

  IF p_decision = 'approve' THEN
    SELECT count(*)::int INTO v_active_count
    FROM public.support_circle_memberships
    WHERE circle_id = p_circle_id AND status = 'active';

    IF v_active_count >= v_circle.member_limit THEN
      RAISE EXCEPTION 'This support circle is currently full.';
    END IF;

    UPDATE public.support_circle_memberships
    SET status = 'active', joined_at = now()
    WHERE id = v_req.id;

    INSERT INTO public.support_circle_actions (circle_id, actor_id, action_type, target_type, target_id, reason)
    VALUES (p_circle_id, v_uid, 'approve_member', 'circle_member', v_req.user_id, 'Approved join request for ' || COALESCE(v_target_handle, 'member'));

    INSERT INTO public.support_circle_notifications (user_id, circle_id, event_type, title, body)
    VALUES (v_req.user_id, p_circle_id, 'join_approved', 'Join request approved', 'Your request to join ' || v_circle.name || ' was approved.');

    RETURN jsonb_build_object('status', 'active', 'handle', COALESCE(v_target_handle, 'kalma_member'));
  ELSE
    UPDATE public.support_circle_memberships
    SET status = 'declined'
    WHERE id = v_req.id;

    INSERT INTO public.support_circle_actions (circle_id, actor_id, action_type, target_type, target_id, reason)
    VALUES (p_circle_id, v_uid, 'decline_member', 'circle_member', v_req.user_id, 'Declined join request for ' || COALESCE(v_target_handle, 'member'));

    INSERT INTO public.support_circle_notifications (user_id, circle_id, event_type, title, body)
    VALUES (v_req.user_id, p_circle_id, 'join_declined', 'Join request update', 'Your request to join ' || v_circle.name || ' was not approved at this time.');

    RETURN jsonb_build_object('status', 'declined', 'handle', COALESCE(v_target_handle, 'kalma_member'));
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.manage_circle_member(
  p_circle_id uuid,
  p_target_handle text,
  p_action text,
  p_reason text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor_role text;
  v_circle public.support_circles%ROWTYPE;
  v_target_uid uuid;
  v_target_mem public.support_circle_memberships%ROWTYPE;
  v_reason text := COALESCE(NULLIF(trim(coalesce(p_reason, '')), ''), 'Circle membership updated by moderator');
  v_action_type text;
BEGIN
  IF v_uid IS NULL OR NOT public.is_circle_manager(p_circle_id) THEN
    RAISE EXCEPTION 'Forbidden: circle moderator or owner role required';
  END IF;

  IF p_action NOT IN ('remove', 'ban', 'promote_moderator', 'demote_moderator') THEN
    RAISE EXCEPTION 'Invalid member management action';
  END IF;

  SELECT * INTO v_circle FROM public.support_circles WHERE id = p_circle_id FOR UPDATE;
  IF NOT FOUND OR v_circle.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'Circle not found or archived';
  END IF;

  SELECT role INTO v_actor_role
  FROM public.support_circle_memberships
  WHERE circle_id = p_circle_id AND user_id = v_uid AND status = 'active';

  SELECT user_id INTO v_target_uid
  FROM public.profiles
  WHERE onboarding_completed = true AND normalized_handle = lower(trim(p_target_handle))
  LIMIT 1;

  IF v_target_uid IS NULL THEN
    RAISE EXCEPTION 'Member not found';
  END IF;

  IF v_target_uid = v_uid THEN
    RAISE EXCEPTION 'You cannot apply this action to yourself';
  END IF;

  SELECT * INTO v_target_mem
  FROM public.support_circle_memberships
  WHERE circle_id = p_circle_id AND user_id = v_target_uid
  FOR UPDATE;

  IF NOT FOUND OR v_target_mem.status <> 'active' THEN
    RAISE EXCEPTION 'Target is not an active member of this circle';
  END IF;

  IF v_target_mem.role = 'owner' THEN
    RAISE EXCEPTION 'Cannot remove or demote the circle owner';
  END IF;

  IF p_action IN ('promote_moderator', 'demote_moderator') AND v_actor_role <> 'owner' THEN
    RAISE EXCEPTION 'Only the circle owner can manage circle moderators';
  END IF;

  IF v_target_mem.role = 'moderator' AND v_actor_role <> 'owner' THEN
    RAISE EXCEPTION 'Only the circle owner can remove or ban a circle moderator';
  END IF;

  IF p_action = 'remove' THEN
    UPDATE public.support_circle_memberships
    SET status = 'removed', role = 'member', removed_at = now()
    WHERE id = v_target_mem.id;
    v_action_type := 'remove_member';
    INSERT INTO public.support_circle_notifications (user_id, circle_id, event_type, title, body)
    VALUES (v_target_uid, p_circle_id, 'member_removed', 'Removed from Support Circle', 'You were removed from ' || v_circle.name || '.');
  ELSIF p_action = 'ban' THEN
    UPDATE public.support_circle_memberships
    SET status = 'banned', role = 'member', banned_at = now()
    WHERE id = v_target_mem.id;
    v_action_type := 'ban_member';
    INSERT INTO public.support_circle_notifications (user_id, circle_id, event_type, title, body)
    VALUES (v_target_uid, p_circle_id, 'member_removed', 'Removed from Support Circle', 'Your membership in ' || v_circle.name || ' has ended.');
  ELSIF p_action = 'promote_moderator' THEN
    UPDATE public.support_circle_memberships SET role = 'moderator' WHERE id = v_target_mem.id;
    v_action_type := 'promote_moderator';
  ELSE
    UPDATE public.support_circle_memberships SET role = 'member' WHERE id = v_target_mem.id;
    v_action_type := 'demote_moderator';
  END IF;

  INSERT INTO public.support_circle_actions (circle_id, actor_id, action_type, target_type, target_id, reason)
  VALUES (p_circle_id, v_uid, v_action_type, 'circle_member', v_target_uid, left(v_reason, 300));

  RETURN jsonb_build_object('ok', true, 'action', v_action_type);
END;
$$;

CREATE OR REPLACE FUNCTION public.update_support_circle_settings(
  p_circle_id uuid,
  p_name text DEFAULT NULL,
  p_description text DEFAULT NULL,
  p_guidelines text DEFAULT NULL,
  p_topic text DEFAULT NULL,
  p_visibility text DEFAULT NULL,
  p_join_policy text DEFAULT NULL,
  p_theme_tone text DEFAULT NULL,
  p_member_limit integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_circle public.support_circles%ROWTYPE;
  v_active_count integer;
  v_next_visibility text;
  v_next_join_policy text;
  v_next_limit integer;
  v_guidelines_changed boolean := false;
BEGIN
  IF v_uid IS NULL OR NOT public.is_circle_owner(p_circle_id) THEN
    RAISE EXCEPTION 'Forbidden: circle owner role required';
  END IF;

  SELECT * INTO v_circle FROM public.support_circles WHERE id = p_circle_id FOR UPDATE;
  IF NOT FOUND OR v_circle.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'Circle not found or archived';
  END IF;

  SELECT count(*)::int INTO v_active_count
  FROM public.support_circle_memberships WHERE circle_id = p_circle_id AND status = 'active';

  v_next_visibility := COALESCE(p_visibility, v_circle.visibility);
  v_next_join_policy := CASE WHEN v_next_visibility IN ('private', 'unlisted') THEN 'invite_only' ELSE COALESCE(p_join_policy, v_circle.join_policy) END;
  v_next_limit := COALESCE(p_member_limit, v_circle.member_limit);

  IF v_next_limit < v_active_count THEN
    RAISE EXCEPTION 'Capacity cannot be lower than the current active member count (%)', v_active_count;
  END IF;

  v_guidelines_changed := p_guidelines IS NOT NULL AND trim(p_guidelines) <> v_circle.guidelines;

  UPDATE public.support_circles
  SET
    name = COALESCE(p_name, name),
    description = COALESCE(p_description, description),
    guidelines = COALESCE(p_guidelines, guidelines),
    guidelines_version = CASE WHEN v_guidelines_changed THEN guidelines_version + 1 ELSE guidelines_version END,
    topic = COALESCE(p_topic, topic),
    visibility = v_next_visibility,
    join_policy = v_next_join_policy,
    theme_tone = COALESCE(p_theme_tone, theme_tone),
    member_limit = v_next_limit
  WHERE id = p_circle_id;

  INSERT INTO public.support_circle_actions (circle_id, actor_id, action_type, target_type, target_id, reason)
  VALUES (p_circle_id, v_uid, 'update_circle', 'circle', p_circle_id, 'Updated support circle details or settings');

  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.transfer_circle_ownership(
  p_circle_id uuid,
  p_target_handle text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_circle public.support_circles%ROWTYPE;
  v_target_uid uuid;
  v_target_mem public.support_circle_memberships%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.is_circle_owner(p_circle_id) THEN
    RAISE EXCEPTION 'Forbidden: circle owner role required';
  END IF;

  SELECT * INTO v_circle FROM public.support_circles WHERE id = p_circle_id FOR UPDATE;
  IF NOT FOUND OR v_circle.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'Circle not found or archived';
  END IF;

  SELECT user_id INTO v_target_uid
  FROM public.profiles
  WHERE onboarding_completed = true AND normalized_handle = lower(trim(p_target_handle))
  LIMIT 1;

  IF v_target_uid IS NULL OR v_target_uid = v_uid THEN
    RAISE EXCEPTION 'Select another active member to transfer ownership to';
  END IF;

  SELECT * INTO v_target_mem
  FROM public.support_circle_memberships
  WHERE circle_id = p_circle_id AND user_id = v_target_uid AND status = 'active'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target user must be an active member of this circle';
  END IF;

  UPDATE public.support_circles SET owner_id = v_target_uid WHERE id = p_circle_id;
  UPDATE public.support_circle_memberships SET role = 'member' WHERE circle_id = p_circle_id AND user_id = v_uid;
  UPDATE public.support_circle_memberships SET role = 'owner' WHERE id = v_target_mem.id;

  INSERT INTO public.support_circle_actions (circle_id, actor_id, action_type, target_type, target_id, reason)
  VALUES (p_circle_id, v_uid, 'transfer_ownership', 'circle_member', v_target_uid, 'Transferred circle ownership');

  INSERT INTO public.support_circle_notifications (user_id, circle_id, event_type, title, body)
  VALUES (v_target_uid, p_circle_id, 'ownership_transferred', 'Circle ownership transferred', 'You are now the owner of ' || v_circle.name || '.');

  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.archive_support_circle(
  p_circle_id uuid,
  p_reason text DEFAULT 'Archived by circle owner'
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_circle public.support_circles%ROWTYPE;
  v_reason text := COALESCE(NULLIF(trim(coalesce(p_reason, '')), ''), 'Archived by circle owner');
BEGIN
  IF v_uid IS NULL OR NOT public.is_circle_owner(p_circle_id) THEN
    RAISE EXCEPTION 'Forbidden: circle owner role required';
  END IF;

  SELECT * INTO v_circle FROM public.support_circles WHERE id = p_circle_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Circle not found';
  END IF;
  IF v_circle.archived_at IS NOT NULL THEN
    RETURN true;
  END IF;

  UPDATE public.support_circles SET archived_at = now() WHERE id = p_circle_id;

  INSERT INTO public.support_circle_actions (circle_id, actor_id, action_type, target_type, target_id, reason)
  VALUES (p_circle_id, v_uid, 'archive_circle', 'circle', p_circle_id, left(v_reason, 300));

  INSERT INTO public.support_circle_notifications (user_id, circle_id, event_type, title, body)
  SELECT
    m.user_id,
    p_circle_id,
    'circle_archived',
    'Support Circle archived',
    v_circle.name || ' has been archived and is now read-only.'
  FROM public.support_circle_memberships m
  WHERE m.circle_id = p_circle_id AND m.status = 'active' AND m.user_id <> v_uid;

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_circle_invitation(
  p_circle_id uuid,
  p_invitee_handle text,
  p_token_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_circle public.support_circles%ROWTYPE;
  v_invitee_uid uuid;
  v_invitee_handle text;
  v_existing_mem public.support_circle_memberships%ROWTYPE;
  v_active_count integer;
  v_inv_id uuid;
  v_expires timestamptz;
BEGIN
  IF v_uid IS NULL OR NOT public.is_circle_manager(p_circle_id) THEN
    RAISE EXCEPTION 'Forbidden: circle moderator or owner role required';
  END IF;

  SELECT * INTO v_circle FROM public.support_circles WHERE id = p_circle_id FOR UPDATE;
  IF NOT FOUND OR v_circle.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'Circle not found or archived';
  END IF;

  SELECT count(*)::int INTO v_active_count
  FROM public.support_circle_memberships WHERE circle_id = p_circle_id AND status = 'active';
  IF v_active_count >= v_circle.member_limit THEN
    RAISE EXCEPTION 'This support circle is currently full.';
  END IF;

  SELECT pr.user_id, pr.handle INTO v_invitee_uid, v_invitee_handle
  FROM public.profiles pr
  JOIN public.user_access ua ON ua.user_id = pr.user_id
  WHERE pr.onboarding_completed = true
    AND ua.account_status = 'active'
    AND pr.normalized_handle = lower(trim(p_invitee_handle))
  LIMIT 1;

  IF v_invitee_uid IS NULL THEN
    RAISE EXCEPTION 'No active member found with that handle';
  END IF;

  IF v_invitee_uid = v_uid THEN
    RAISE EXCEPTION 'You cannot invite yourself';
  END IF;

  SELECT * INTO v_existing_mem
  FROM public.support_circle_memberships
  WHERE circle_id = p_circle_id AND user_id = v_invitee_uid;

  IF FOUND THEN
    IF v_existing_mem.status = 'active' THEN
      RAISE EXCEPTION 'This member is already in the circle';
    END IF;
    IF v_existing_mem.status = 'banned' THEN
      RAISE EXCEPTION 'This user cannot be invited to this circle';
    END IF;
  END IF;

  UPDATE public.support_circle_invitations
  SET status = 'expired', responded_at = COALESCE(responded_at, now())
  WHERE circle_id = p_circle_id AND invitee_id = v_invitee_uid AND status = 'pending' AND expires_at <= now();

  INSERT INTO public.support_circle_invitations (
    circle_id, inviter_id, invitee_id, token_hash, status, expires_at
  )
  VALUES (
    p_circle_id, v_uid, v_invitee_uid, p_token_hash, 'pending', now() + interval '7 days'
  )
  RETURNING id, expires_at INTO v_inv_id, v_expires;

  INSERT INTO public.support_circle_notifications (user_id, circle_id, event_type, title, body)
  VALUES (
    v_invitee_uid,
    p_circle_id,
    'invite_received',
    'Support Circle invitation',
    'You were invited to join ' || v_circle.name || '.'
  );

  RETURN jsonb_build_object(
    'invitationId', v_inv_id,
    'inviteeHandle', v_invitee_handle,
    'expiresAt', v_expires
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_circle_invitation(
  p_circle_id uuid,
  p_invitation_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_circle_manager(p_circle_id) THEN
    RAISE EXCEPTION 'Forbidden: circle moderator or owner role required';
  END IF;

  UPDATE public.support_circle_invitations
  SET status = 'revoked', responded_at = now()
  WHERE id = p_invitation_id AND circle_id = p_circle_id AND status = 'pending';

  RETURN FOUND;
END;
$$;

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
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_onboarded_user() THEN
    RETURN;
  END IF;

  UPDATE public.support_circle_invitations
  SET status = 'expired', responded_at = COALESCE(responded_at, now())
  WHERE invitee_id = v_uid AND status = 'pending' AND expires_at <= now();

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

CREATE OR REPLACE FUNCTION public.respond_circle_invitation(
  p_invitation_id uuid DEFAULT NULL,
  p_token_hash text DEFAULT NULL,
  p_decision text DEFAULT 'accept',
  p_accept_guidelines boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_inv public.support_circle_invitations%ROWTYPE;
  v_circle public.support_circles%ROWTYPE;
  v_existing public.support_circle_memberships%ROWTYPE;
  v_active_count integer;
  v_my_handle text;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_onboarded_user() THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  IF p_decision NOT IN ('accept', 'decline') THEN
    RAISE EXCEPTION 'Invalid invitation response';
  END IF;

  SELECT * INTO v_inv
  FROM public.support_circle_invitations
  WHERE invitee_id = v_uid
    AND (
      (p_invitation_id IS NOT NULL AND id = p_invitation_id)
      OR (p_token_hash IS NOT NULL AND token_hash = p_token_hash)
    )
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found';
  END IF;

  IF v_inv.status = 'revoked' THEN
    RAISE EXCEPTION 'This invitation has been revoked.';
  END IF;

  IF v_inv.status = 'expired' OR (v_inv.status = 'pending' AND v_inv.expires_at <= now()) THEN
    UPDATE public.support_circle_invitations
    SET status = 'expired', responded_at = COALESCE(responded_at, now())
    WHERE id = v_inv.id;
    RAISE EXCEPTION 'This invitation has expired.';
  END IF;

  IF v_inv.status <> 'pending' THEN
    RAISE EXCEPTION 'This invitation has already been responded to.';
  END IF;

  SELECT * INTO v_circle FROM public.support_circles WHERE id = v_inv.circle_id FOR UPDATE;
  IF NOT FOUND OR v_circle.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'This support circle is no longer active.';
  END IF;

  IF p_decision = 'decline' THEN
    UPDATE public.support_circle_invitations
    SET status = 'declined', responded_at = now()
    WHERE id = v_inv.id;
    RETURN jsonb_build_object('status', 'declined', 'circleId', v_circle.id);
  END IF;

  IF p_accept_guidelines IS NOT TRUE THEN
    RAISE EXCEPTION 'Please review and accept the circle guidelines before joining.';
  END IF;

  SELECT * INTO v_existing
  FROM public.support_circle_memberships
  WHERE circle_id = v_circle.id AND user_id = v_uid
  FOR UPDATE;

  IF FOUND AND v_existing.status = 'banned' THEN
    RAISE EXCEPTION 'You cannot join this support circle.';
  END IF;

  SELECT count(*)::int INTO v_active_count
  FROM public.support_circle_memberships
  WHERE circle_id = v_circle.id AND status = 'active';

  IF v_active_count >= v_circle.member_limit THEN
    RAISE EXCEPTION 'This support circle is currently full.';
  END IF;

  INSERT INTO public.support_circle_memberships (
    circle_id, user_id, role, status, guidelines_accepted_at, guidelines_accepted_version, joined_at
  )
  VALUES (
    v_circle.id, v_uid, 'member', 'active', now(), v_circle.guidelines_version, now()
  )
  ON CONFLICT (circle_id, user_id) DO UPDATE SET
    role = CASE WHEN support_circle_memberships.status = 'active' THEN support_circle_memberships.role ELSE 'member' END,
    status = 'active',
    guidelines_accepted_at = now(),
    guidelines_accepted_version = v_circle.guidelines_version,
    joined_at = COALESCE(support_circle_memberships.joined_at, now()),
    left_at = NULL,
    removed_at = NULL;

  UPDATE public.support_circle_invitations
  SET status = 'accepted', responded_at = now()
  WHERE id = v_inv.id;

  SELECT handle INTO v_my_handle FROM public.profiles WHERE user_id = v_uid;
  INSERT INTO public.support_circle_notifications (user_id, circle_id, event_type, title, body)
  VALUES (
    v_inv.inviter_id,
    v_circle.id,
    'invite_accepted',
    'Circle invitation accepted',
    COALESCE(v_my_handle, 'A member') || ' joined ' || v_circle.name || '.'
  );

  RETURN jsonb_build_object('status', 'accepted', 'circleId', v_circle.id);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_circle_posts_feed(
  p_circle_id uuid,
  p_post_type text DEFAULT NULL,
  p_limit integer DEFAULT 15,
  p_offset integer DEFAULT 0,
  p_post_id uuid DEFAULT NULL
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
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH viewer AS (SELECT auth.uid() AS uid)
  SELECT
    p.id,
    p.circle_id,
    COALESCE(pr.handle, 'kalma_member') AS author_handle,
    COALESCE(am.role, 'member') AS author_circle_role,
    (p.author_id = v.uid) AS is_own,
    p.post_type,
    p.content,
    p.content_warning,
    p.status,
    p.created_at,
    p.updated_at,
    COALESCE((
      SELECT count(*)::int
      FROM public.support_circle_comments cc
      WHERE cc.post_id = p.id
        AND cc.circle_id = p.circle_id
        AND cc.status = 'approved'
        AND cc.deleted_at IS NULL
        AND NOT public.is_blocked_between(v.uid, cc.author_id)
    ), 0) AS comment_count
  FROM public.support_circle_posts p
  CROSS JOIN viewer v
  LEFT JOIN public.profiles pr ON pr.user_id = p.author_id AND pr.onboarding_completed = true
  LEFT JOIN public.support_circle_memberships am
    ON am.circle_id = p.circle_id AND am.user_id = p.author_id AND am.status = 'active'
  WHERE public.is_circle_active_member(p_circle_id)
    AND p.circle_id = p_circle_id
    AND p.status = 'approved'
    AND p.deleted_at IS NULL
    AND NOT public.is_blocked_between(v.uid, p.author_id)
    AND (p_post_id IS NULL OR p.id = p_post_id)
    AND (p_post_type IS NULL OR p.post_type = p_post_type)
  ORDER BY p.created_at DESC, p.id DESC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 15), 31))
  OFFSET GREATEST(0, COALESCE(p_offset, 0));
$$;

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
SET search_path = public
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

  SELECT * INTO v_circle FROM public.support_circles WHERE id = p_circle_id;
  IF NOT FOUND OR v_circle.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'Archived circles are read-only';
  END IF;

  SELECT * INTO v_mem
  FROM public.support_circle_memberships
  WHERE circle_id = p_circle_id AND user_id = v_uid AND status = 'active'
  FOR UPDATE;

  IF v_mem.guidelines_accepted_at IS NULL OR COALESCE(v_mem.guidelines_accepted_version, 0) < v_circle.guidelines_version THEN
    IF p_accept_guidelines IS NOT TRUE THEN
      RAISE EXCEPTION 'Please accept the updated circle guidelines before posting.';
    END IF;
    UPDATE public.support_circle_memberships
    SET guidelines_accepted_at = now(), guidelines_accepted_version = v_circle.guidelines_version
    WHERE id = v_mem.id;
  END IF;

  INSERT INTO public.support_circle_posts (circle_id, author_id, post_type, content, content_warning, status)
  VALUES (p_circle_id, v_uid, p_post_type, p_content, p_content_warning, 'approved')
  RETURNING support_circle_posts.id, support_circle_posts.created_at, support_circle_posts.updated_at
  INTO v_post_id, v_created, v_updated;

  SELECT handle INTO v_handle FROM public.profiles WHERE user_id = v_uid;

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

CREATE OR REPLACE FUNCTION public.get_circle_comments_page(
  p_circle_id uuid,
  p_post_id uuid,
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  circle_id uuid,
  post_id uuid,
  author_handle text,
  author_circle_role text,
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
  WITH viewer AS (SELECT auth.uid() AS uid)
  SELECT
    c.id,
    c.circle_id,
    c.post_id,
    COALESCE(pr.handle, 'kalma_member') AS author_handle,
    COALESCE(am.role, 'member') AS author_circle_role,
    (c.author_id = v.uid) AS is_own,
    c.content,
    c.status,
    c.created_at,
    c.updated_at
  FROM public.support_circle_comments c
  CROSS JOIN viewer v
  JOIN public.support_circle_posts p ON p.id = c.post_id AND p.circle_id = c.circle_id
  LEFT JOIN public.profiles pr ON pr.user_id = c.author_id AND pr.onboarding_completed = true
  LEFT JOIN public.support_circle_memberships am
    ON am.circle_id = c.circle_id AND am.user_id = c.author_id AND am.status = 'active'
  WHERE public.is_circle_active_member(p_circle_id)
    AND c.circle_id = p_circle_id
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
SET search_path = public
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
      JOIN public.support_circle_memberships m ON m.user_id = pr.user_id AND m.circle_id = p_circle_id
      WHERE pr.onboarding_completed = true AND pr.normalized_handle = lower(trim(p_target_handle))
      LIMIT 1;
    ELSE
      v_resolved_target := p_target_id;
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

-- Note: reporter identity (`reporter_id` / reporter handle) is NEVER returned to circle managers!
CREATE OR REPLACE FUNCTION public.get_circle_moderation_queue(
  p_circle_id uuid,
  p_status text DEFAULT 'pending'
)
RETURNS TABLE (
  id uuid,
  target_type text,
  target_id uuid,
  reason text,
  description text,
  status text,
  escalated_to_global boolean,
  created_at timestamptz,
  reviewed_at timestamptz,
  reviewed_by_handle text,
  target_preview jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_circle_manager(p_circle_id) THEN
    RAISE EXCEPTION 'Forbidden: circle moderator or owner role required';
  END IF;

  RETURN QUERY
  SELECT
    r.id,
    r.target_type,
    r.target_id,
    r.reason,
    r.description,
    r.status,
    r.escalated_to_global,
    r.created_at,
    r.reviewed_at,
    CASE WHEN r.reviewed_by IS NOT NULL THEN COALESCE(rvp.handle, 'circle_moderator') ELSE NULL END AS reviewed_by_handle,
    CASE
      WHEN r.target_type = 'circle_post' AND cp.id IS NOT NULL THEN jsonb_build_object(
        'kind', 'circle_post',
        'authorHandle', COALESCE(pa.handle, 'kalma_member'),
        'content', CASE WHEN cp.deleted_at IS NOT NULL THEN '[Deleted by author]' ELSE cp.content END,
        'contentWarning', cp.content_warning,
        'status', cp.status,
        'postType', cp.post_type,
        'createdAt', cp.created_at
      )
      WHEN r.target_type = 'circle_comment' AND cc.id IS NOT NULL THEN jsonb_build_object(
        'kind', 'circle_comment',
        'authorHandle', COALESCE(ca.handle, 'kalma_member'),
        'content', CASE WHEN cc.deleted_at IS NOT NULL THEN '[Deleted by author]' ELSE cc.content END,
        'status', cc.status,
        'postId', cc.post_id,
        'createdAt', cc.created_at
      )
      WHEN r.target_type = 'circle_member' THEN jsonb_build_object(
        'kind', 'circle_member',
        'authorHandle', COALESCE(mp.handle, 'kalma_member'),
        'memberStatus', mm.status
      )
      WHEN r.target_type = 'circle' THEN jsonb_build_object(
        'kind', 'circle',
        'name', sc.name
      )
      ELSE NULL
    END AS target_preview
  FROM public.support_circle_reports r
  LEFT JOIN public.profiles rvp ON rvp.user_id = r.reviewed_by
  LEFT JOIN public.support_circle_posts cp ON r.target_type = 'circle_post' AND cp.id = r.target_id
  LEFT JOIN public.profiles pa ON pa.user_id = cp.author_id
  LEFT JOIN public.support_circle_comments cc ON r.target_type = 'circle_comment' AND cc.id = r.target_id
  LEFT JOIN public.profiles ca ON ca.user_id = cc.author_id
  LEFT JOIN public.profiles mp ON r.target_type = 'circle_member' AND mp.user_id = r.target_id
  LEFT JOIN public.support_circle_memberships mm ON r.target_type = 'circle_member' AND mm.circle_id = r.circle_id AND mm.user_id = r.target_id
  LEFT JOIN public.support_circles sc ON r.target_type = 'circle' AND sc.id = r.circle_id
  WHERE r.circle_id = p_circle_id
    AND (p_status IS NULL OR p_status = 'all' OR r.status = p_status)
  ORDER BY r.created_at DESC
  LIMIT 40;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_circle_actions_log(
  p_circle_id uuid,
  p_limit integer DEFAULT 40
)
RETURNS TABLE (
  id uuid,
  actor_handle text,
  action_type text,
  target_type text,
  target_id uuid,
  target_handle text,
  report_id uuid,
  reason text,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_circle_manager(p_circle_id) THEN
    RAISE EXCEPTION 'Forbidden: circle moderator or owner role required';
  END IF;

  RETURN QUERY
  SELECT
    a.id,
    COALESCE(ap.handle, 'circle_moderator') AS actor_handle,
    a.action_type,
    a.target_type,
    a.target_id,
    CASE WHEN a.target_type = 'circle_member' THEN COALESCE(tp.handle, 'kalma_member') ELSE NULL END AS target_handle,
    a.report_id,
    a.reason,
    a.created_at
  FROM public.support_circle_actions a
  LEFT JOIN public.profiles ap ON ap.user_id = a.actor_id
  LEFT JOIN public.profiles tp ON a.target_type = 'circle_member' AND tp.user_id = a.target_id
  WHERE a.circle_id = p_circle_id
  ORDER BY a.created_at DESC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 40), 100));
END;
$$;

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
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_reason text := trim(coalesce(p_reason, ''));
  v_report_status text;
  v_action_id uuid;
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

  IF p_action_type = 'mark_under_review' THEN
    UPDATE public.support_circle_reports
    SET status = 'under_review', reviewed_by = v_uid, reviewed_at = now()
    WHERE id = COALESCE(p_report_id, p_target_id) AND circle_id = p_circle_id AND status IN ('pending', 'under_review');
    IF NOT FOUND THEN RAISE EXCEPTION 'Circle report not found'; END IF;
    v_report_status := 'under_review';
  ELSIF p_action_type = 'dismiss_report' THEN
    UPDATE public.support_circle_reports
    SET status = 'dismissed', reviewed_by = v_uid, reviewed_at = now()
    WHERE id = COALESCE(p_report_id, p_target_id) AND circle_id = p_circle_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Circle report not found'; END IF;
    v_report_status := 'dismissed';
  ELSIF p_action_type = 'escalate_report' THEN
    UPDATE public.support_circle_reports
    SET escalated_to_global = true, status = 'under_review', reviewed_by = v_uid, reviewed_at = now()
    WHERE id = COALESCE(p_report_id, p_target_id) AND circle_id = p_circle_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Circle report not found'; END IF;
    v_report_status := 'under_review';
  ELSIF p_action_type = 'hide_post' THEN
    UPDATE public.support_circle_posts
    SET status = 'hidden'
    WHERE id = p_target_id AND circle_id = p_circle_id AND deleted_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Circle post not found'; END IF;
    v_report_status := 'actioned';
  ELSIF p_action_type = 'hide_comment' THEN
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
    WHERE id = p_report_id AND circle_id = p_circle_id;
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

CREATE OR REPLACE FUNCTION public.get_moderation_escalated_circle_reports(
  p_status text DEFAULT 'pending',
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  circle_id uuid,
  circle_name text,
  target_type text,
  target_id uuid,
  reason text,
  description text,
  status text,
  created_at timestamptz,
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
    r.circle_id,
    COALESCE(sc.name, 'Support Circle') AS circle_name,
    r.target_type,
    r.target_id,
    r.reason,
    r.description,
    r.status,
    r.created_at,
    r.reviewed_at,
    COALESCE(rp.handle, 'kalma_member') AS reporter_handle,
    CASE WHEN r.reviewed_by IS NOT NULL THEN COALESCE(rvp.handle, 'kalma_moderator') ELSE NULL END AS reviewed_by_handle,
    CASE
      WHEN r.target_type = 'circle_post' AND cp.id IS NOT NULL THEN jsonb_build_object(
        'kind', 'circle_post',
        'authorHandle', COALESCE(pa.handle, 'kalma_member'),
        'content', CASE WHEN cp.deleted_at IS NOT NULL THEN '[Deleted by author]' ELSE cp.content END,
        'status', cp.status,
        'createdAt', cp.created_at
      )
      WHEN r.target_type = 'circle_comment' AND cc.id IS NOT NULL THEN jsonb_build_object(
        'kind', 'circle_comment',
        'authorHandle', COALESCE(ca.handle, 'kalma_member'),
        'content', CASE WHEN cc.deleted_at IS NOT NULL THEN '[Deleted by author]' ELSE cc.content END,
        'status', cc.status,
        'createdAt', cc.created_at
      )
      WHEN r.target_type = 'circle_member' THEN jsonb_build_object(
        'kind', 'circle_member',
        'authorHandle', COALESCE(mp.handle, 'kalma_member')
      )
      ELSE jsonb_build_object(
        'kind', 'circle',
        'name', COALESCE(sc.name, 'Support Circle'),
        'archivedAt', sc.archived_at
      )
    END AS target_preview
  FROM public.support_circle_reports r
  LEFT JOIN public.support_circles sc ON sc.id = r.circle_id
  LEFT JOIN public.profiles rp ON rp.user_id = r.reporter_id
  LEFT JOIN public.profiles rvp ON rvp.user_id = r.reviewed_by
  LEFT JOIN public.support_circle_posts cp ON r.target_type = 'circle_post' AND cp.id = r.target_id
  LEFT JOIN public.profiles pa ON pa.user_id = cp.author_id
  LEFT JOIN public.support_circle_comments cc ON r.target_type = 'circle_comment' AND cc.id = r.target_id
  LEFT JOIN public.profiles ca ON ca.user_id = cc.author_id
  LEFT JOIN public.profiles mp ON r.target_type = 'circle_member' AND mp.user_id = r.target_id
  WHERE r.escalated_to_global = true
    AND (p_status IS NULL OR p_status = 'all' OR r.status = p_status)
  ORDER BY r.created_at DESC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 20), 51))
  OFFSET GREATEST(0, COALESCE(p_offset, 0));
END;
$$;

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
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_reason text := trim(coalesce(p_reason, ''));
  v_note text := NULLIF(trim(coalesce(p_internal_note, '')), '');
  v_report_status text;
  v_target_user uuid;
  v_action_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.is_moderator_or_admin() THEN
    RAISE EXCEPTION 'Forbidden: active moderator or admin role required';
  END IF;

  IF length(v_reason) < 1 OR char_length(v_reason) > 300 THEN
    RAISE EXCEPTION 'A moderation reason (1-300 characters) is required';
  END IF;

  IF p_action_type = 'dismiss_report' THEN
    UPDATE public.support_circle_reports
    SET status = 'dismissed', reviewed_by = v_uid, reviewed_at = now()
    WHERE id = COALESCE(p_report_id, p_target_id) AND escalated_to_global = true;
    IF NOT FOUND THEN RAISE EXCEPTION 'Escalated circle report not found'; END IF;
    v_report_status := 'dismissed';
  ELSIF p_action_type = 'mark_under_review' THEN
    UPDATE public.support_circle_reports
    SET status = 'under_review', reviewed_by = v_uid, reviewed_at = now()
    WHERE id = COALESCE(p_report_id, p_target_id) AND escalated_to_global = true;
    IF NOT FOUND THEN RAISE EXCEPTION 'Escalated circle report not found'; END IF;
    v_report_status := 'under_review';
  ELSIF p_action_type = 'remove_content' THEN
    IF p_target_type = 'circle_post' THEN
      UPDATE public.support_circle_posts SET status = 'removed' WHERE id = p_target_id AND circle_id = p_circle_id;
    ELSIF p_target_type = 'circle_comment' THEN
      UPDATE public.support_circle_comments SET status = 'removed' WHERE id = p_target_id AND circle_id = p_circle_id;
    ELSE
      RAISE EXCEPTION 'Invalid target type for remove_content';
    END IF;
    IF NOT FOUND THEN RAISE EXCEPTION 'Circle content not found'; END IF;
    v_report_status := 'actioned';
  ELSIF p_action_type = 'archive_circle' THEN
    UPDATE public.support_circles SET archived_at = COALESCE(archived_at, now()) WHERE id = p_circle_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Circle not found'; END IF;
    v_report_status := 'actioned';
  ELSIF p_action_type = 'issue_warning' THEN
    IF p_target_type = 'circle_member' THEN v_target_user := p_target_id;
    ELSIF p_target_type = 'circle_post' THEN SELECT author_id INTO v_target_user FROM public.support_circle_posts WHERE id = p_target_id;
    ELSIF p_target_type = 'circle_comment' THEN SELECT author_id INTO v_target_user FROM public.support_circle_comments WHERE id = p_target_id;
    ELSIF p_target_type = 'circle' THEN SELECT owner_id INTO v_target_user FROM public.support_circles WHERE id = p_circle_id;
    END IF;
    IF v_target_user IS NULL THEN RAISE EXCEPTION 'Target user not found'; END IF;
    INSERT INTO public.account_warnings (user_id, issued_by, target_type, target_id, policy_reason)
    VALUES (
      v_target_user,
      v_uid,
      CASE WHEN p_target_type IN ('circle_post', 'circle_comment', 'circle_member') THEN p_target_type ELSE 'user' END,
      p_target_id,
      v_reason
    );
    v_report_status := 'actioned';
  ELSE
    RAISE EXCEPTION 'Invalid global circle moderation action';
  END IF;

  IF p_report_id IS NOT NULL AND v_report_status IS NOT NULL AND p_action_type NOT IN ('dismiss_report', 'mark_under_review') THEN
    UPDATE public.support_circle_reports
    SET status = v_report_status, reviewed_by = v_uid, reviewed_at = now()
    WHERE id = p_report_id;
  END IF;

  INSERT INTO public.support_circle_actions (circle_id, actor_id, action_type, target_type, target_id, report_id, reason)
  VALUES (
    p_circle_id,
    v_uid,
    CASE WHEN p_action_type IN ('dismiss_report', 'mark_under_review', 'remove_content', 'archive_circle') THEN p_action_type ELSE 'escalate_report' END,
    CASE WHEN p_target_type IN ('circle', 'circle_post', 'circle_comment', 'circle_member', 'circle_report') THEN p_target_type ELSE 'circle' END,
    p_target_id,
    p_report_id,
    v_reason
  )
  RETURNING id INTO v_action_id;

  INSERT INTO public.moderation_actions (moderator_id, action_type, target_type, target_id, reason, internal_note)
  VALUES (
    v_uid,
    CASE WHEN p_action_type IN ('mark_under_review', 'dismiss_report', 'remove_content', 'issue_warning') THEN p_action_type ELSE 'remove_content' END,
    'user',
    COALESCE(v_target_user, p_target_id),
    '[Support Circle] ' || left(v_reason, 270),
    v_note
  );

  RETURN jsonb_build_object('actionId', v_action_id, 'reportStatus', v_report_status);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_circle_notifications(p_limit integer DEFAULT 20)
RETURNS TABLE (
  id uuid,
  circle_id uuid,
  event_type text,
  title text,
  body text,
  read_at timestamptz,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT n.id, n.circle_id, n.event_type, n.title, n.body, n.read_at, n.created_at
  FROM public.support_circle_notifications n
  WHERE public.is_active_onboarded_user() AND n.user_id = auth.uid()
  ORDER BY n.created_at DESC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 20), 40));
$$;

CREATE OR REPLACE FUNCTION public.mark_circle_notifications_read(p_notification_id uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_count integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_onboarded_user() THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  UPDATE public.support_circle_notifications
  SET read_at = now()
  WHERE user_id = v_uid
    AND read_at IS NULL
    AND (p_notification_id IS NULL OR id = p_notification_id);

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- Revoke PUBLIC/anon and grant authenticated execution for all Phase 7 RPCs
REVOKE ALL ON FUNCTION public.create_support_circle(text, text, text, text, text, text, text, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_support_circles_directory(text, text, text, integer, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_my_support_circles() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_support_circle_detail(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.join_support_circle(uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.accept_circle_guidelines(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.leave_support_circle(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_circle_members_and_requests(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.review_circle_membership_request(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.manage_circle_member(uuid, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_support_circle_settings(uuid, text, text, text, text, text, text, text, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.transfer_circle_ownership(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.archive_support_circle(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_circle_invitation(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.revoke_circle_invitation(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_my_circle_invitations() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.respond_circle_invitation(uuid, text, text, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_circle_posts_feed(uuid, text, integer, integer, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_circle_post(uuid, text, text, text, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_circle_comments_page(uuid, uuid, integer, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_circle_report(uuid, text, uuid, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_circle_moderation_queue(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_circle_actions_log(uuid, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.perform_circle_moderation_action(uuid, text, text, uuid, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_moderation_escalated_circle_reports(text, integer, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.perform_global_circle_moderation_action(text, uuid, text, uuid, uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_my_circle_notifications(integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_circle_notifications_read(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_support_circle(text, text, text, text, text, text, text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_support_circles_directory(text, text, text, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_support_circles() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_support_circle_detail(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.join_support_circle(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_circle_guidelines(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.leave_support_circle(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_circle_members_and_requests(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_circle_membership_request(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.manage_circle_member(uuid, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_support_circle_settings(uuid, text, text, text, text, text, text, text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.transfer_circle_ownership(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.archive_support_circle(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_circle_invitation(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_circle_invitation(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_circle_invitations() TO authenticated;
GRANT EXECUTE ON FUNCTION public.respond_circle_invitation(uuid, text, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_circle_posts_feed(uuid, text, integer, integer, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_circle_post(uuid, text, text, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_circle_comments_page(uuid, uuid, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_circle_report(uuid, text, uuid, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_circle_moderation_queue(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_circle_actions_log(uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.perform_circle_moderation_action(uuid, text, text, uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_moderation_escalated_circle_reports(text, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.perform_global_circle_moderation_action(text, uuid, text, uuid, uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_circle_notifications(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_circle_notifications_read(uuid) TO authenticated;
