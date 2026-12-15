-- KALMA Phase 8: Relaxation Activities, Favorites & Daily Challenges
-- Additive, idempotent migration targeting the live Supabase Auth UUID schema (`auth.users`).
-- Strictly scoped to private user activity favorites and optional daily challenge completions.
-- Zero access from `anon`, zero cross-user visibility, and zero links to mood_entries or journal_entries.

-- ============================================================================
-- 1. User Activity Favorites Table
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.user_activity_favorites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  activity_id text NOT NULL CHECK (
    activity_id IN (
      'breathing-gentle-4-6',
      'breathing-balanced-4-4',
      'breathing-user-paced',
      'grounding-5-4-3-2-1',
      'grounding-present-moment',
      'grounding-gentle-body',
      'mindfulness-quiet-reset',
      'mindfulness-soft-shoulders',
      'mindfulness-racing-thoughts',
      'mindfulness-evening-unwind',
      'mindfulness-kind-pause',
      'sound-gentle-rain',
      'sound-ocean-waves',
      'sound-forest-ambience',
      'sound-soft-wind',
      'sound-night-crickets',
      'sound-calm-ambient',
      'play-memory-match',
      'play-pattern-puzzle',
      'play-digital-coloring',
      'hobby-creative-prompts'
    )
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_activity_favorites_user_activity_unique UNIQUE (user_id, activity_id)
);

CREATE INDEX IF NOT EXISTS user_activity_favorites_user_created_idx
  ON public.user_activity_favorites (user_id, created_at DESC);

-- ============================================================================
-- 2. Daily Challenge Completions Table
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.daily_challenge_completions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  challenge_id text NOT NULL CHECK (
    challenge_id IN (
      'challenge-slow-sip',
      'challenge-five-senses',
      'challenge-unclench-jaw',
      'challenge-step-outside-light',
      'challenge-clear-small-corner',
      'challenge-color-a-tile',
      'challenge-kind-message-self',
      'challenge-screen-pause',
      'challenge-gentle-stretch',
      'challenge-quiet-soundscape'
    )
  ),
  challenge_date date NOT NULL,
  completed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT daily_challenge_completions_user_date_unique UNIQUE (user_id, challenge_date)
);

CREATE INDEX IF NOT EXISTS daily_challenge_completions_user_date_idx
  ON public.daily_challenge_completions (user_id, challenge_date DESC);

-- ============================================================================
-- 3. Immutability Guard on Challenge Completions
-- ============================================================================

CREATE OR REPLACE FUNCTION public.prevent_daily_challenge_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Daily challenge completions cannot be modified once recorded';
END;
$$;

DROP TRIGGER IF EXISTS trg_daily_challenge_completions_immutable ON public.daily_challenge_completions;
CREATE TRIGGER trg_daily_challenge_completions_immutable
  BEFORE UPDATE OR DELETE ON public.daily_challenge_completions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_daily_challenge_mutation();

-- ============================================================================
-- 4. Row Level Security & Least-Privilege Grants
-- ============================================================================

ALTER TABLE public.user_activity_favorites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_challenge_completions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_activity_favorites_select_own" ON public.user_activity_favorites;
CREATE POLICY "user_activity_favorites_select_own"
  ON public.user_activity_favorites FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() AND public.is_active_onboarded_user());

DROP POLICY IF EXISTS "user_activity_favorites_insert_own" ON public.user_activity_favorites;
CREATE POLICY "user_activity_favorites_insert_own"
  ON public.user_activity_favorites FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.is_active_onboarded_user());

DROP POLICY IF EXISTS "user_activity_favorites_delete_own" ON public.user_activity_favorites;
CREATE POLICY "user_activity_favorites_delete_own"
  ON public.user_activity_favorites FOR DELETE
  TO authenticated
  USING (user_id = auth.uid() AND public.is_active_onboarded_user());

DROP POLICY IF EXISTS "daily_challenge_completions_select_own" ON public.daily_challenge_completions;
CREATE POLICY "daily_challenge_completions_select_own"
  ON public.daily_challenge_completions FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() AND public.is_active_onboarded_user());

DROP POLICY IF EXISTS "daily_challenge_completions_insert_own" ON public.daily_challenge_completions;
CREATE POLICY "daily_challenge_completions_insert_own"
  ON public.daily_challenge_completions FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.is_active_onboarded_user());

REVOKE ALL ON TABLE public.user_activity_favorites FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.daily_challenge_completions FROM PUBLIC, anon, authenticated;

GRANT SELECT (id, activity_id, created_at), INSERT (user_id, activity_id), DELETE
  ON public.user_activity_favorites TO authenticated;

GRANT SELECT (id, challenge_id, challenge_date, completed_at), INSERT (user_id, challenge_id, challenge_date)
  ON public.daily_challenge_completions TO authenticated;
