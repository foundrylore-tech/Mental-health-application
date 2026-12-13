-- KALMA Supabase PostgreSQL Schema with Row Level Security (RLS)
-- Run this in the Supabase SQL Editor (Dashboard -> SQL Editor -> New query).
-- Works with Supabase Auth (auth.users) and enforces per-user ownership via auth.uid().

-- 1. Profiles (public pseudonymous identity, separate from private auth.users.email)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  handle text NOT NULL,
  normalized_handle text NOT NULL UNIQUE,
  onboarding_completed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profiles_handle_format CHECK (normalized_handle ~ '^[a-z][a-z0-9_]{2,19}$')
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
CREATE POLICY "profiles_select_own"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
CREATE POLICY "profiles_insert_own"
  ON public.profiles FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Safe handle availability check without exposing any profile rows or user_ids
CREATE OR REPLACE FUNCTION public.is_handle_available(candidate text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NOT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE normalized_handle = lower(trim(candidate))
  );
$$;

REVOKE ALL ON FUNCTION public.is_handle_available(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_handle_available(text) TO anon, authenticated;

-- 2. User Access (server/admin-controlled roles and account status)
CREATE TABLE IF NOT EXISTS public.user_access (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'moderator', 'admin')),
  account_status text NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'suspended')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.user_access ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_access_select_own" ON public.user_access;
CREATE POLICY "user_access_select_own"
  ON public.user_access FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Users can only initialize their own default member/active record; role/status escalation is blocked by RLS
DROP POLICY IF EXISTS "user_access_insert_member_only" ON public.user_access;
CREATE POLICY "user_access_insert_member_only"
  ON public.user_access FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND role = 'member'
    AND account_status = 'active'
  );

-- 3. User Consents (append-only auditable record of explicit policy acceptances)
CREATE TABLE IF NOT EXISTS public.user_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  policy_type text NOT NULL CHECK (policy_type IN ('terms', 'privacy', 'community_guidelines', 'age_18_plus')),
  policy_version text NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS user_consents_user_id_idx
  ON public.user_consents (user_id);

ALTER TABLE public.user_consents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_consents_select_own" ON public.user_consents;
CREATE POLICY "user_consents_select_own"
  ON public.user_consents FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "user_consents_insert_own" ON public.user_consents;
CREATE POLICY "user_consents_insert_own"
  ON public.user_consents FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

-- 4. Mood Entries (private per-user check-ins, isolated via RLS)
CREATE TABLE IF NOT EXISTS public.mood_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  mood text NOT NULL CHECK (mood IN ('really-hard', 'low', 'okay', 'good', 'great')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS mood_entries_user_created_idx
  ON public.mood_entries (user_id, created_at DESC);

ALTER TABLE public.mood_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "mood_entries_select_own" ON public.mood_entries;
CREATE POLICY "mood_entries_select_own"
  ON public.mood_entries FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "mood_entries_insert_own" ON public.mood_entries;
CREATE POLICY "mood_entries_insert_own"
  ON public.mood_entries FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "mood_entries_update_own" ON public.mood_entries;
CREATE POLICY "mood_entries_update_own"
  ON public.mood_entries FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "mood_entries_delete_own" ON public.mood_entries;
CREATE POLICY "mood_entries_delete_own"
  ON public.mood_entries FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- Trigger to preserve created_at and automatically refresh updated_at on mood_entries updates
CREATE OR REPLACE FUNCTION public.preserve_mood_entry_timestamps()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.created_at = OLD.created_at;
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_mood_entries_timestamps ON public.mood_entries;
CREATE TRIGGER trg_mood_entries_timestamps
  BEFORE UPDATE ON public.mood_entries
  FOR EACH ROW
  EXECUTE FUNCTION public.preserve_mood_entry_timestamps();
