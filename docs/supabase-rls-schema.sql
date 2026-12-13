-- KALMA Supabase PostgreSQL Schema with Row Level Security (RLS)
-- Safe for BOTH fresh Supabase databases and upgrades from Phase 3/4 Better Auth tables.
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

DO $$
DECLARE
  v_id_type text;
  v_user_id_type text;
  v_created_type text;
  v_updated_type text;
  v_rec record;
BEGIN
  SELECT data_type INTO v_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'id';

  SELECT data_type INTO v_user_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'user_id';

  IF v_id_type = 'text' OR v_user_id_type = 'text' THEN
    FOR v_rec IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.profiles', v_rec.policyname);
    END LOOP;

    FOR v_rec IN
      SELECT conname FROM pg_constraint WHERE conrelid = 'public.profiles'::regclass AND contype = 'f'
    LOOP
      EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS %I', v_rec.conname);
    END LOOP;

    DELETE FROM public.profiles p
    WHERE CASE
      WHEN p.user_id::text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p.user_id::text::uuid)
      ELSE true
    END;

    IF v_id_type = 'text' THEN
      ALTER TABLE public.profiles ALTER COLUMN id DROP DEFAULT;
      ALTER TABLE public.profiles
        ALTER COLUMN id TYPE uuid USING (
          CASE
            WHEN id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN id::uuid
            ELSE gen_random_uuid()
          END
        );
    END IF;
    ALTER TABLE public.profiles ALTER COLUMN id SET DEFAULT gen_random_uuid();

    IF v_user_id_type = 'text' THEN
      ALTER TABLE public.profiles ALTER COLUMN user_id TYPE uuid USING user_id::uuid;
    END IF;

    SELECT data_type INTO v_created_type
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'created_at';
    IF v_created_type = 'timestamp without time zone' THEN
      ALTER TABLE public.profiles ALTER COLUMN created_at TYPE timestamptz USING created_at AT TIME ZONE 'UTC';
    END IF;

    SELECT data_type INTO v_updated_type
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'updated_at';
    IF v_updated_type = 'timestamp without time zone' THEN
      ALTER TABLE public.profiles ALTER COLUMN updated_at TYPE timestamptz USING updated_at AT TIME ZONE 'UTC';
    END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.profiles'::regclass
      AND contype = 'f'
      AND confrelid = 'auth.users'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_user_id_auth_fk
      FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.profiles'::regclass AND conname = 'profiles_handle_format'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_handle_format
      CHECK (normalized_handle ~ '^[a-z][a-z0-9_]{2,19}$');
  END IF;
END $$;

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

DO $$
DECLARE
  v_id_type text;
  v_user_id_type text;
  v_created_type text;
  v_updated_type text;
  v_rec record;
BEGIN
  SELECT data_type INTO v_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'user_access' AND column_name = 'id';

  SELECT data_type INTO v_user_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'user_access' AND column_name = 'user_id';

  IF v_id_type = 'text' OR v_user_id_type = 'text' THEN
    FOR v_rec IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'user_access'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.user_access', v_rec.policyname);
    END LOOP;

    FOR v_rec IN
      SELECT conname FROM pg_constraint WHERE conrelid = 'public.user_access'::regclass AND contype = 'f'
    LOOP
      EXECUTE format('ALTER TABLE public.user_access DROP CONSTRAINT IF EXISTS %I', v_rec.conname);
    END LOOP;

    DELETE FROM public.user_access ua
    WHERE CASE
      WHEN ua.user_id::text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = ua.user_id::text::uuid)
      ELSE true
    END;

    IF v_id_type = 'text' THEN
      ALTER TABLE public.user_access ALTER COLUMN id DROP DEFAULT;
      ALTER TABLE public.user_access
        ALTER COLUMN id TYPE uuid USING (
          CASE
            WHEN id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN id::uuid
            ELSE gen_random_uuid()
          END
        );
    END IF;
    ALTER TABLE public.user_access ALTER COLUMN id SET DEFAULT gen_random_uuid();

    IF v_user_id_type = 'text' THEN
      ALTER TABLE public.user_access ALTER COLUMN user_id TYPE uuid USING user_id::uuid;
    END IF;

    SELECT data_type INTO v_created_type
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_access' AND column_name = 'created_at';
    IF v_created_type = 'timestamp without time zone' THEN
      ALTER TABLE public.user_access ALTER COLUMN created_at TYPE timestamptz USING created_at AT TIME ZONE 'UTC';
    END IF;

    SELECT data_type INTO v_updated_type
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_access' AND column_name = 'updated_at';
    IF v_updated_type = 'timestamp without time zone' THEN
      ALTER TABLE public.user_access ALTER COLUMN updated_at TYPE timestamptz USING updated_at AT TIME ZONE 'UTC';
    END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.user_access'::regclass
      AND contype = 'f'
      AND confrelid = 'auth.users'::regclass
  ) THEN
    ALTER TABLE public.user_access
      ADD CONSTRAINT user_access_user_id_auth_fk
      FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.user_access'::regclass AND conname = 'user_access_role_check'
  ) THEN
    ALTER TABLE public.user_access
      ADD CONSTRAINT user_access_role_check
      CHECK (role IN ('member', 'moderator', 'admin'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.user_access'::regclass AND conname = 'user_access_status_check'
  ) THEN
    ALTER TABLE public.user_access
      ADD CONSTRAINT user_access_status_check
      CHECK (account_status IN ('active', 'suspended'));
  END IF;
END $$;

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

DO $$
DECLARE
  v_id_type text;
  v_user_id_type text;
  v_accepted_type text;
  v_rec record;
BEGIN
  SELECT data_type INTO v_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'user_consents' AND column_name = 'id';

  SELECT data_type INTO v_user_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'user_consents' AND column_name = 'user_id';

  IF v_id_type = 'text' OR v_user_id_type = 'text' THEN
    FOR v_rec IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'user_consents'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.user_consents', v_rec.policyname);
    END LOOP;

    FOR v_rec IN
      SELECT conname FROM pg_constraint WHERE conrelid = 'public.user_consents'::regclass AND contype = 'f'
    LOOP
      EXECUTE format('ALTER TABLE public.user_consents DROP CONSTRAINT IF EXISTS %I', v_rec.conname);
    END LOOP;

    DELETE FROM public.user_consents uc
    WHERE CASE
      WHEN uc.user_id::text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = uc.user_id::text::uuid)
      ELSE true
    END;

    IF v_id_type = 'text' THEN
      ALTER TABLE public.user_consents ALTER COLUMN id DROP DEFAULT;
      ALTER TABLE public.user_consents
        ALTER COLUMN id TYPE uuid USING (
          CASE
            WHEN id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN id::uuid
            ELSE gen_random_uuid()
          END
        );
    END IF;
    ALTER TABLE public.user_consents ALTER COLUMN id SET DEFAULT gen_random_uuid();

    IF v_user_id_type = 'text' THEN
      ALTER TABLE public.user_consents ALTER COLUMN user_id TYPE uuid USING user_id::uuid;
    END IF;

    SELECT data_type INTO v_accepted_type
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_consents' AND column_name = 'accepted_at';
    IF v_accepted_type = 'timestamp without time zone' THEN
      ALTER TABLE public.user_consents ALTER COLUMN accepted_at TYPE timestamptz USING accepted_at AT TIME ZONE 'UTC';
    END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.user_consents'::regclass
      AND contype = 'f'
      AND confrelid = 'auth.users'::regclass
  ) THEN
    ALTER TABLE public.user_consents
      ADD CONSTRAINT user_consents_user_id_auth_fk
      FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.user_consents'::regclass AND conname = 'user_consents_policy_type_check'
  ) THEN
    ALTER TABLE public.user_consents
      ADD CONSTRAINT user_consents_policy_type_check
      CHECK (policy_type IN ('terms', 'privacy', 'community_guidelines', 'age_18_plus'));
  END IF;
END $$;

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

DO $$
DECLARE
  v_id_type text;
  v_user_id_type text;
  v_rec record;
BEGIN
  SELECT data_type INTO v_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'mood_entries' AND column_name = 'id';

  SELECT data_type INTO v_user_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'mood_entries' AND column_name = 'user_id';

  IF v_id_type = 'text' OR v_user_id_type = 'text' THEN
    FOR v_rec IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mood_entries'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.mood_entries', v_rec.policyname);
    END LOOP;

    FOR v_rec IN
      SELECT conname FROM pg_constraint WHERE conrelid = 'public.mood_entries'::regclass AND contype = 'f'
    LOOP
      EXECUTE format('ALTER TABLE public.mood_entries DROP CONSTRAINT IF EXISTS %I', v_rec.conname);
    END LOOP;

    DELETE FROM public.mood_entries me
    WHERE CASE
      WHEN me.user_id::text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = me.user_id::text::uuid)
      ELSE true
    END;

    IF v_id_type = 'text' THEN
      ALTER TABLE public.mood_entries ALTER COLUMN id DROP DEFAULT;
      ALTER TABLE public.mood_entries
        ALTER COLUMN id TYPE uuid USING (
          CASE
            WHEN id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN id::uuid
            ELSE gen_random_uuid()
          END
        );
    END IF;
    ALTER TABLE public.mood_entries ALTER COLUMN id SET DEFAULT gen_random_uuid();

    IF v_user_id_type = 'text' THEN
      ALTER TABLE public.mood_entries ALTER COLUMN user_id TYPE uuid USING user_id::uuid;
    END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.mood_entries'::regclass
      AND contype = 'f'
      AND confrelid = 'auth.users'::regclass
  ) THEN
    ALTER TABLE public.mood_entries
      ADD CONSTRAINT mood_entries_user_id_auth_fk
      FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.mood_entries'::regclass AND conname = 'mood_entries_mood_check'
  ) THEN
    ALTER TABLE public.mood_entries
      ADD CONSTRAINT mood_entries_mood_check
      CHECK (mood IN ('really-hard', 'low', 'okay', 'good', 'great'));
  END IF;
END $$;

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

-- 5. Journal Entries (private encrypted reflections, isolated via RLS)
CREATE TABLE IF NOT EXISTS public.journal_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  ciphertext text NOT NULL,
  iv text NOT NULL,
  auth_tag text NOT NULL,
  encryption_key_version text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DO $$
DECLARE
  v_id_type text;
  v_user_id_type text;
  v_rec record;
BEGIN
  SELECT data_type INTO v_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'journal_entries' AND column_name = 'id';

  SELECT data_type INTO v_user_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'journal_entries' AND column_name = 'user_id';

  IF v_id_type = 'text' OR v_user_id_type = 'text' THEN
    FOR v_rec IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'journal_entries'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.journal_entries', v_rec.policyname);
    END LOOP;

    FOR v_rec IN
      SELECT conname FROM pg_constraint WHERE conrelid = 'public.journal_entries'::regclass AND contype = 'f'
    LOOP
      EXECUTE format('ALTER TABLE public.journal_entries DROP CONSTRAINT IF EXISTS %I', v_rec.conname);
    END LOOP;

    DELETE FROM public.journal_entries je
    WHERE CASE
      WHEN je.user_id::text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = je.user_id::text::uuid)
      ELSE true
    END;

    IF v_id_type = 'text' THEN
      ALTER TABLE public.journal_entries ALTER COLUMN id DROP DEFAULT;
      ALTER TABLE public.journal_entries
        ALTER COLUMN id TYPE uuid USING (
          CASE
            WHEN id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN id::uuid
            ELSE gen_random_uuid()
          END
        );
    END IF;
    ALTER TABLE public.journal_entries ALTER COLUMN id SET DEFAULT gen_random_uuid();

    IF v_user_id_type = 'text' THEN
      ALTER TABLE public.journal_entries ALTER COLUMN user_id TYPE uuid USING user_id::uuid;
    END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.journal_entries'::regclass
      AND contype = 'f'
      AND confrelid = 'auth.users'::regclass
  ) THEN
    ALTER TABLE public.journal_entries
      ADD CONSTRAINT journal_entries_user_id_auth_fk
      FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS journal_entries_user_created_idx
  ON public.journal_entries (user_id, created_at DESC);

ALTER TABLE public.journal_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "journal_entries_select_own" ON public.journal_entries;
CREATE POLICY "journal_entries_select_own"
  ON public.journal_entries FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "journal_entries_insert_own" ON public.journal_entries;
CREATE POLICY "journal_entries_insert_own"
  ON public.journal_entries FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "journal_entries_update_own" ON public.journal_entries;
CREATE POLICY "journal_entries_update_own"
  ON public.journal_entries FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "journal_entries_delete_own" ON public.journal_entries;
CREATE POLICY "journal_entries_delete_own"
  ON public.journal_entries FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.preserve_journal_entry_timestamps()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.created_at = OLD.created_at;
  NEW.updated_at = GREATEST(now(), OLD.updated_at + interval '1 millisecond');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_journal_entries_timestamps ON public.journal_entries;
CREATE TRIGGER trg_journal_entries_timestamps
  BEFORE UPDATE ON public.journal_entries
  FOR EACH ROW
  EXECUTE FUNCTION public.preserve_journal_entry_timestamps();

-- 6. Least-privilege grants & lockdown of legacy Better Auth tables
GRANT USAGE ON SCHEMA public TO anon, authenticated;
REVOKE ALL ON public.profiles, public.user_access, public.user_consents, public.mood_entries, public.journal_entries FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT, INSERT ON public.user_access TO authenticated;
GRANT SELECT, INSERT ON public.user_consents TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mood_entries TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.journal_entries TO authenticated;

DO $$
DECLARE
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY['user', 'session', 'account', 'verification', 'rate_limit', 'api_rate_limits']
  LOOP
    IF to_regclass(format('public.%I', v_tbl)) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);
      EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', v_tbl);
    END IF;
  END LOOP;
END $$;

-- 7. Phase 6: Community, Peer Interaction & Moderation
-- Authoritative, idempotent DDL + triggers + SECURITY DEFINER helpers + RLS policies
-- are maintained in `docs/supabase-phase6-community.sql` so existing deployments
-- can apply Phase 6 additively after Phases 1-5:
--   - public.community_posts (UUID PK, author_id -> auth.users(id), status: approved|hidden|removed|deleted)
--   - public.community_comments (UUID PK, post_id -> community_posts(id), author_id -> auth.users(id))
--   - public.community_reactions (UUID PK, UNIQUE(post_id, user_id), 4 supportive reaction types)
--   - public.user_blocks (UUID PK, CHECK(blocker_id <> blocked_id), UNIQUE(blocker_id, blocked_id))
--   - public.community_reports (UUID PK, partial unique open report per reporter+target)
--   - public.moderation_actions (UUID PK, append-only audit trail via perform_moderation_action RPC)
-- Private tables (`journal_entries`, `mood_entries`, `user_consents`, `profiles` emails) remain
-- strictly isolated and are never joined or exposed by Community or Moderation policies/RPCs.

