import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const sqlPath = path.resolve(process.cwd(), "docs/supabase-phase6-community.sql");
const sql = readFileSync(sqlPath, "utf8");

describe("Phase 6 Supabase RLS & security SQL verification", () => {
  const tables = [
    "community_posts",
    "community_comments",
    "community_reactions",
    "user_blocks",
    "community_reports",
    "moderation_actions",
  ];

  it("enables Row Level Security on all 6 Phase 6 tables", () => {
    for (const tbl of tables) {
      expect(sql).toContain(`ALTER TABLE public.${tbl} ENABLE ROW LEVEL SECURITY;`);
    }
  });

  it("revokes anon access on all tables and SECURITY DEFINER functions", () => {
    expect(sql).toMatch(/REVOKE ALL ON[\s\S]*public\.community_posts[\s\S]*FROM anon, authenticated;/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.get_public_handles\(uuid\[\]\) FROM PUBLIC, anon;/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.get_moderation_user_statuses\(uuid\[\]\) FROM PUBLIC, anon;/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.perform_moderation_action\([\s\S]*?\) FROM PUBLIC, anon;/);
  });

  it("enforces bidirectional user block isolation on posts, comments, and reactions", () => {
    expect(sql).toContain("NOT public.is_blocked_between(auth.uid(), author_id)");
    expect(sql).toContain("NOT public.is_blocked_between(auth.uid(), p.author_id)");
    expect(sql).toContain("NOT public.is_blocked_between(auth.uid(), user_id)");
    expect(sql).toContain("auth.uid() = blocker_id");
  });

  it("keeps moderation_actions strictly append-only and non-writable by clients", () => {
    expect(sql).toContain("GRANT SELECT ON public.moderation_actions TO authenticated;");
    expect(sql).not.toMatch(/GRANT .*INSERT.*ON public\.moderation_actions/i);
    expect(sql).toContain("BEFORE UPDATE OR DELETE ON public.moderation_actions");
  });

  it("pins search_path = public on every SECURITY DEFINER function", () => {
    const executableSql = sql.replace(/--.*$/gm, "");
    const definerMatches = executableSql.match(/SECURITY DEFINER/g) ?? [];
    const pinnedMatches = executableSql.match(/SECURITY DEFINER\s+SET search_path = public/g) ?? [];
    expect(pinnedMatches.length).toBe(7);
    expect(pinnedMatches.length).toBe(definerMatches.length);
  });

  it("never reads or touches private journal_entries or mood_entries", () => {
    const executableSql = sql.replace(/--.*$/gm, "");
    expect(executableSql).not.toMatch(/journal_entries|mood_entries/i);
  });
});
