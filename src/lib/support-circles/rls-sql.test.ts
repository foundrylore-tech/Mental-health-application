import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { REPORT_REASONS } from "@/lib/community/constants";

const sqlPath = path.resolve(process.cwd(), "docs/supabase-phase7-support-circles.sql");
const sql = readFileSync(sqlPath, "utf8");
const executableSql = sql.replace(/--.*$/gm, "");

describe("Phase 7 Support Circles SQL RLS & privilege verification", () => {
  it("enables RLS on all 8 Support Circle tables", () => {
    const tables = [
      "support_circles",
      "support_circle_memberships",
      "support_circle_invitations",
      "support_circle_posts",
      "support_circle_comments",
      "support_circle_reports",
      "support_circle_actions",
      "support_circle_notifications",
    ];

    for (const table of tables) {
      expect(sql).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`);
    }
  });

  it("revokes default anon/authenticated table access and hides internal UUID and token_hash columns", () => {
    expect(sql).toContain("FROM anon, authenticated;");
    expect(sql).not.toMatch(/GRANT SELECT \([^)]*owner_id[^)]*\) ON public\.support_circles/);
    expect(sql).not.toMatch(/GRANT SELECT \([^)]*user_id[^)]*\) ON public\.support_circle_memberships/);
    expect(sql).not.toMatch(/GRANT SELECT \([^)]*(inviter_id|invitee_id|token_hash)[^)]*\) ON public\.support_circle_invitations/);
    expect(sql).not.toMatch(/GRANT SELECT \([^)]*author_id[^)]*\) ON public\.support_circle_posts/);
    expect(sql).not.toMatch(/GRANT SELECT \([^)]*author_id[^)]*\) ON public\.support_circle_comments/);
    expect(sql).not.toMatch(/GRANT SELECT \([^)]*(reporter_id|reviewed_by)[^)]*\) ON public\.support_circle_reports/);
    expect(sql).not.toMatch(/GRANT SELECT \([^)]*actor_id[^)]*\) ON public\.support_circle_actions/);
    expect(sql).not.toMatch(/GRANT SELECT \([^)]*user_id[^)]*\) ON public\.support_circle_notifications/);
  });

  it("pins search_path = public on every SECURITY DEFINER function and revokes anon", () => {
    const definerMatches = executableSql.match(/SECURITY DEFINER/g) ?? [];
    const pinnedMatches = executableSql.match(/SECURITY DEFINER\s+SET search_path = public/g) ?? [];
    expect(definerMatches.length).toBeGreaterThanOrEqual(28);
    expect(pinnedMatches.length).toBe(definerMatches.length);
    expect(executableSql).toMatch(/REVOKE ALL ON FUNCTION public\.create_support_circle\([\s\S]*?\) FROM PUBLIC, anon;/);
    expect(executableSql).toMatch(/REVOKE ALL ON FUNCTION public\.get_circle_moderation_queue\([\s\S]*?\) FROM PUBLIC, anon;/);
    expect(executableSql).toMatch(/REVOKE ALL ON FUNCTION public\.perform_global_circle_moderation_action\([\s\S]*?\) FROM PUBLIC, anon;/);
  });

  it("enforces append-only audit log, private/unlisted=invite_only constraint, and capacity limits", () => {
    expect(sql).toContain("BEFORE UPDATE OR DELETE ON public.support_circle_actions");
    expect(sql).toContain("CONSTRAINT support_circles_private_invite_only CHECK (visibility NOT IN ('private', 'unlisted') OR join_policy = 'invite_only')");
    expect(sql).toContain("member_limit integer NOT NULL DEFAULT 12 CHECK (member_limit >= 3 AND member_limit <= 12)");
    expect(sql).toContain("get_circle_moderation_queue");
    expect(sql).not.toMatch(/reporter_handle/i.source + /[\s\S]{0,80}FROM public\.support_circle_reports/);
    expect(executableSql).not.toContain("visibility IN ('listed', 'unlisted')");
    expect(executableSql).toContain("v_circle.visibility IN ('private', 'unlisted')");
  });

  it("verifies Phase 7 access correction migration pins search_path and closes unlisted UUID access", () => {
    const correctionPath = path.resolve(process.cwd(), "docs/supabase-phase7-access-correction.sql");
    const correctionSql = readFileSync(correctionPath, "utf8");
    const execCorrection = correctionSql.replace(/--.*$/gm, "");
    const definerMatches = execCorrection.match(/SECURITY DEFINER/g) ?? [];
    const pinnedMatches = execCorrection.match(/SECURITY DEFINER\s+SET search_path = public/g) ?? [];
    expect(definerMatches.length).toBe(4);
    expect(pinnedMatches.length).toBe(4);
    expect(execCorrection).toContain("OR (sc.visibility = 'listed' AND sc.archived_at IS NULL)");
    expect(execCorrection).not.toContain("visibility IN ('listed', 'unlisted')");
    expect(execCorrection).toContain("IF v_circle.visibility IN ('private', 'unlisted') OR v_circle.join_policy = 'invite_only' THEN");
    expect(execCorrection).toContain("REVOKE ALL ON FUNCTION public.get_support_circle_detail(uuid) FROM PUBLIC, anon;");
    expect(execCorrection).toContain("REVOKE ALL ON FUNCTION public.join_support_circle(uuid, boolean) FROM PUBLIC, anon;");
  });

  it("aligns support_circle_reports CHECK constraint with application REPORT_REASONS and avoids private tables", () => {
    for (const reason of REPORT_REASONS) {
      expect(executableSql).toContain(`'${reason.value}'`);
    }
    expect(executableSql).not.toMatch(/journal_entries|mood_entries/i);
  });
});
