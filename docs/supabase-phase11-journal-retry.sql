-- Kalma Phase 11.1 — Safe Retry for Journal Creation
-- Additive, idempotent migration for `public.journal_entries`.
-- Do NOT edit historical migration scripts (`docs/supabase-rls-schema.sql`, etc.).
--
-- =============================================================================
-- PREFLIGHT VERIFICATION CHECKS (run manually in Supabase SQL Editor before apply)
-- =============================================================================
-- 1. Confirm `public.journal_entries` exists and RLS is enabled:
--      SELECT relname, relrowsecurity
--      FROM pg_class
--      WHERE oid = 'public.journal_entries'::regclass;
-- 2. Confirm existing owner-only RLS policies remain present:
--      SELECT policyname, cmd, roles
--      FROM pg_policies
--      WHERE schemaname = 'public' AND tablename = 'journal_entries';
-- 3. Confirm no conflicting duplicate non-null keys exist if re-applying:
--      SELECT user_id, client_request_id, count(*)
--      FROM public.journal_entries
--      WHERE client_request_id IS NOT NULL
--      GROUP BY user_id, client_request_id
--      HAVING count(*) > 1;
--
-- =============================================================================
-- OWNER APPLICATION ORDER (MIGRATION-FIRST ROLLOUT)
-- =============================================================================
-- 1. Apply THIS migration in the Supabase SQL Editor first while the Phase 10
--    application is live. Because `client_request_id` is nullable and excluded
--    from the partial unique index when NULL, existing unkeyed inserts continue
--    creating distinct entries cleanly.
-- 2. Verify post-migration schema & index exist (check block at bottom).
-- 3. Deploy the Phase 11 application build that sends and validates
--    `clientRequestId`.
--
-- =============================================================================
-- MINIMAL PERMISSIONS & PRIVACY NOTES
-- =============================================================================
-- * `anon` remains revoked (`REVOKE ALL ON public.journal_entries FROM anon`).
-- * Existing RLS policies (`auth.uid() = user_id` for SELECT/INSERT/UPDATE/DELETE
--   TO authenticated) are unchanged so every query and duplicate lookup remains
--   strictly isolated to the authenticated owner without requiring service role.
-- * `client_request_id` is immutable on UPDATE (enforced by trigger below) and
--   is never returned by journal APIs or included in personal data exports.
--
-- =============================================================================
-- ROLLBACK GUIDANCE (after reverting app deployment to pre-Phase 11 code)
-- =============================================================================
--   BEGIN;
--   DROP TRIGGER IF EXISTS trg_journal_entries_immutable_client_request ON public.journal_entries;
--   DROP FUNCTION IF EXISTS public.preserve_journal_entry_client_request_id();
--   DROP INDEX IF EXISTS public.journal_entries_user_client_request_idx;
--   ALTER TABLE public.journal_entries DROP COLUMN IF EXISTS client_request_id;
--   COMMIT;

BEGIN;

ALTER TABLE public.journal_entries
  ADD COLUMN IF NOT EXISTS client_request_id uuid;

CREATE UNIQUE INDEX IF NOT EXISTS journal_entries_user_client_request_idx
  ON public.journal_entries (user_id, client_request_id)
  WHERE client_request_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.preserve_journal_entry_client_request_id()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.client_request_id := OLD.client_request_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_journal_entries_immutable_client_request ON public.journal_entries;
CREATE TRIGGER trg_journal_entries_immutable_client_request
  BEFORE UPDATE ON public.journal_entries
  FOR EACH ROW
  EXECUTE FUNCTION public.preserve_journal_entry_client_request_id();

COMMIT;

-- Post-apply verification query (safe read-only check):
-- SELECT column_name, data_type, is_nullable
-- FROM information_schema.columns
-- WHERE table_schema = 'public'
--   AND table_name = 'journal_entries'
--   AND column_name = 'client_request_id';
--
-- SELECT indexname, indexdef
-- FROM pg_indexes
-- WHERE schemaname = 'public'
--   AND tablename = 'journal_entries'
--   AND indexname = 'journal_entries_user_client_request_idx';
