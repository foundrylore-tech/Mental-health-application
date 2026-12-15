-- KALMA Phase 7 Access Correction (Pre-Phase 8 Security Fix)
-- Additive, idempotent migration restricting `unlisted` Support Circles so they cannot be
-- retrieved or directly joined by UUID without an active/pending membership, a valid pending
-- invitation, or a moderator/admin role.
-- Does NOT drop tables, alter UUID user identities, or delete existing memberships/invitations.

-- 1. Ensure existing unlisted circles cannot remain open to uninvited UUID joins
UPDATE public.support_circles
SET join_policy = 'invite_only',
    updated_at = now()
WHERE visibility = 'unlisted'
  AND join_policy <> 'invite_only';

-- 2. Enforce invite-only constraint at table level for both `private` and `unlisted`
ALTER TABLE public.support_circles
  DROP CONSTRAINT IF EXISTS support_circles_private_invite_only;

ALTER TABLE public.support_circles
  ADD CONSTRAINT support_circles_private_invite_only
  CHECK (visibility NOT IN ('private', 'unlisted') OR join_policy = 'invite_only');

-- 3. Keep trigger aligned for both `private` and `unlisted`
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

-- 4. Update create_support_circle to enforce invite_only for unlisted as well as private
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

REVOKE ALL ON FUNCTION public.create_support_circle(text, text, text, text, text, text, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_support_circle(text, text, text, text, text, text, text, integer) TO authenticated;

-- 5. Restrict get_support_circle_detail: `unlisted` behaves like `private` (requires membership, pending invite, or mod/admin)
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

REVOKE ALL ON FUNCTION public.get_support_circle_detail(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_support_circle_detail(uuid) TO authenticated;

-- 6. Reject direct join_support_circle on both `private` and `unlisted` circles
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

REVOKE ALL ON FUNCTION public.join_support_circle(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_support_circle(uuid, boolean) TO authenticated;

-- 7. Keep update_support_circle_settings aligned for `unlisted` as well as `private`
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

REVOKE ALL ON FUNCTION public.update_support_circle_settings(uuid, text, text, text, text, text, text, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_support_circle_settings(uuid, text, text, text, text, text, text, text, integer) TO authenticated;
