-- Apply after supabase-phase12-moderation-hardening.sql in isolated staging first.
-- A removed item cannot become hidden and then be restored. Allow soft deletion.
BEGIN;
CREATE OR REPLACE FUNCTION public.kalma_guard_removed_content()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF OLD.status = 'removed' AND NEW.status::text NOT IN ('removed', 'deleted') THEN
    RAISE EXCEPTION 'Content already removed';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.kalma_guard_removed_content() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS kalma_guard_removed_content ON public.community_posts;
CREATE TRIGGER kalma_guard_removed_content BEFORE UPDATE OF status ON public.community_posts
  FOR EACH ROW EXECUTE FUNCTION public.kalma_guard_removed_content();
DROP TRIGGER IF EXISTS kalma_guard_removed_content ON public.community_comments;
CREATE TRIGGER kalma_guard_removed_content BEFORE UPDATE OF status ON public.community_comments
  FOR EACH ROW EXECUTE FUNCTION public.kalma_guard_removed_content();
DROP TRIGGER IF EXISTS kalma_guard_removed_content ON public.support_circle_posts;
CREATE TRIGGER kalma_guard_removed_content BEFORE UPDATE OF status ON public.support_circle_posts
  FOR EACH ROW EXECUTE FUNCTION public.kalma_guard_removed_content();
DROP TRIGGER IF EXISTS kalma_guard_removed_content ON public.support_circle_comments;
CREATE TRIGGER kalma_guard_removed_content BEFORE UPDATE OF status ON public.support_circle_comments
  FOR EACH ROW EXECUTE FUNCTION public.kalma_guard_removed_content();
COMMIT;
-- Verify each table in staging with disposable fixtures. A removed-to-hidden or
-- removed-to-approved update must fail. A hidden-to-approved restore should succeed.
-- Rollback if necessary by dropping only the four named triggers then the function.
