import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { VALID_ACTIVITY_IDS, VALID_CHALLENGE_IDS } from "@/lib/relax/catalog";

const sqlPath = path.resolve(process.cwd(), "docs/supabase-phase8-activities.sql");
const sql = readFileSync(sqlPath, "utf8");
const executableSql = sql.replace(/--.*$/gm, "");

describe("Phase 8 Activities & Daily Challenges SQL RLS Verification", () => {
  it("enables RLS on both Phase 8 tables and revokes all anon/public table access", () => {
    expect(executableSql).toContain("ALTER TABLE public.user_activity_favorites ENABLE ROW LEVEL SECURITY;");
    expect(executableSql).toContain("ALTER TABLE public.daily_challenge_completions ENABLE ROW LEVEL SECURITY;");
    expect(executableSql).toContain("REVOKE ALL ON TABLE public.user_activity_favorites FROM PUBLIC, anon, authenticated;");
    expect(executableSql).toContain("REVOKE ALL ON TABLE public.daily_challenge_completions FROM PUBLIC, anon, authenticated;");
  });

  it("scopes all policies strictly to user_id = auth.uid() AND active onboarded accounts with zero moderator bypass", () => {
    expect(executableSql).toContain("USING (user_id = auth.uid() AND public.is_active_onboarded_user())");
    expect(executableSql).toContain("WITH CHECK (user_id = auth.uid() AND public.is_active_onboarded_user())");
    expect(executableSql).not.toMatch(/is_moderator_or_admin/i);
    expect(executableSql).not.toMatch(/mood_entries|journal_entries|community_posts|support_circles/i);
  });

  it("enforces immutability trigger on daily_challenge_completions and exact catalog ID constraints", () => {
    expect(executableSql).toContain("BEFORE UPDATE OR DELETE ON public.daily_challenge_completions");
    expect(executableSql).toContain("UNIQUE (user_id, activity_id)");
    expect(executableSql).toContain("UNIQUE (user_id, challenge_date)");

    for (const id of VALID_ACTIVITY_IDS) {
      expect(executableSql).toContain(`'${id}'`);
    }
    for (const id of VALID_CHALLENGE_IDS) {
      expect(executableSql).toContain(`'${id}'`);
    }
  });
});
