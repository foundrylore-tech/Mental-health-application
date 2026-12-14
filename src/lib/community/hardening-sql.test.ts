import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const sqlPath = path.resolve(process.cwd(), "docs/supabase-phase6-hardening.sql");
const sql = readFileSync(sqlPath, "utf8");
const executableSql = sql.replace(/--.*$/gm, "");

describe("Phase 6 Hardening SQL verification", () => {
  it("enables RLS and immutability on account_warnings and hides issued_by from members", () => {
    expect(sql).toContain("ALTER TABLE public.account_warnings ENABLE ROW LEVEL SECURITY;");
    expect(sql).toContain("BEFORE UPDATE ON public.account_warnings");
    expect(sql).toContain(
      "GRANT SELECT (id, user_id, moderation_action_id, target_type, target_id, policy_reason, created_at, acknowledged_at)\n  ON public.account_warnings TO authenticated;",
    );
    expect(sql).not.toMatch(/GRANT SELECT \([^)]*issued_by[^)]*\) ON public\.account_warnings/);
  });

  it("revokes direct SELECT on internal user UUID columns across all 6 Phase 6 tables", () => {
    expect(sql).toContain(
      "GRANT SELECT (id, topic, post_type, content, content_warning, status, created_at, updated_at, deleted_at)\n  ON public.community_posts TO authenticated;",
    );
    expect(sql).toContain(
      "GRANT SELECT (id, post_id, content, status, created_at, updated_at, deleted_at)\n  ON public.community_comments TO authenticated;",
    );
    expect(sql).toContain("GRANT SELECT (id, post_id, reaction_type, created_at) ON public.community_reactions TO authenticated;");
    expect(sql).toContain("GRANT SELECT (id, created_at) ON public.user_blocks TO authenticated;");
    expect(sql).toContain(
      "GRANT SELECT (id, target_type, target_id, reason, description, status, created_at, updated_at, reviewed_at)\n  ON public.community_reports TO authenticated;",
    );
    expect(sql).toContain(
      "GRANT SELECT (id, action_type, target_type, target_id, report_id, reason, created_at)\n  ON public.moderation_actions TO authenticated;",
    );

    expect(sql).not.toMatch(/GRANT SELECT \([^)]*author_id[^)]*\) ON public\.community_posts/);
    expect(sql).not.toMatch(/GRANT SELECT \([^)]*author_id[^)]*\) ON public\.community_comments/);
    expect(sql).not.toMatch(/GRANT SELECT \([^)]*user_id[^)]*\) ON public\.community_reactions/);
    expect(sql).not.toMatch(/GRANT SELECT \([^)]*reporter_id[^)]*\) ON public\.community_reports/);
    expect(sql).not.toMatch(/GRANT SELECT \([^)]*(moderator_id|internal_note)[^)]*\) ON public\.moderation_actions/);
  });

  it("pins search_path = public on every SECURITY DEFINER function and revokes anon", () => {
    const definerMatches = executableSql.match(/SECURITY DEFINER/g) ?? [];
    const pinnedMatches = executableSql.match(/SECURITY DEFINER\s+SET search_path = public/g) ?? [];
    expect(definerMatches.length).toBeGreaterThanOrEqual(14);
    expect(pinnedMatches.length).toBe(definerMatches.length);
    expect(executableSql).toMatch(/REVOKE ALL ON FUNCTION public\.get_my_account_warnings\(\) FROM PUBLIC, anon;/);
    expect(executableSql).toMatch(/REVOKE ALL ON FUNCTION public\.get_moderation_reports_queue\([\s\S]*?\) FROM PUBLIC, anon;/);
  });

  it("never exposes or queries private journal_entries or mood_entries", () => {
    expect(executableSql).not.toMatch(/journal_entries|mood_entries/i);
  });
});
