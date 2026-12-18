import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  getCommunityReportActions,
  getGlobalCircleReportActions,
  getLocalCircleReportActions,
  isHighImpactCommunityAction,
  isHighImpactGlobalCircleAction,
  isHighImpactLocalCircleAction,
  mapModerationRpcErrorStatus,
  moderationErrorMessage,
  validateCommunityModerationPayload,
  validateGlobalCircleModerationPayload,
  validateLocalCircleModerationPayload,
} from "./moderation-helpers";

describe("moderation-helpers", () => {
  it("validates community action/target pairs strictly", () => {
    expect(validateCommunityModerationPayload("hide_post", "post").ok).toBe(true);
    expect(validateCommunityModerationPayload("hide_post", "comment").ok).toBe(false);
    expect(validateCommunityModerationPayload("hide_post", "circle_post").ok).toBe(false);
    expect(validateCommunityModerationPayload("hide_comment", "post").ok).toBe(false);
    expect(validateCommunityModerationPayload("dismiss_report", "post").ok).toBe(false);
    expect(validateCommunityModerationPayload("dismiss_report", "report").ok).toBe(true);
    expect(validateCommunityModerationPayload("suspend_account", "report").ok).toBe(false);
    expect(validateCommunityModerationPayload("suspend_account", "user").ok).toBe(true);
  });

  it("validates global & local circle action/target pairs and archive targetId match", () => {
    const circleId = "11111111-1111-4111-8111-111111111111";
    const otherId = "22222222-2222-4222-8222-222222222222";

    expect(
      validateGlobalCircleModerationPayload("archive_circle", "circle", circleId, circleId).ok,
    ).toBe(true);
    expect(
      validateGlobalCircleModerationPayload("archive_circle", "circle", otherId, circleId).ok,
    ).toBe(false);
    expect(
      validateGlobalCircleModerationPayload("remove_content", "circle", circleId, circleId).ok,
    ).toBe(false);
    expect(
      validateGlobalCircleModerationPayload("remove_content", "circle_post", otherId, circleId).ok,
    ).toBe(true);

    expect(validateLocalCircleModerationPayload("escalate_report", "circle_report").ok).toBe(true);
    expect(validateLocalCircleModerationPayload("escalate_report", "circle_post").ok).toBe(false);
    expect(validateLocalCircleModerationPayload("hide_post", "circle_comment").ok).toBe(false);
    expect(validateLocalCircleModerationPayload("hide_comment", "circle_comment").ok).toBe(true);
  });

  it("filters closed reports out of destructive/dismiss actions while preserving restore for hidden targets", () => {
    expect(
      getCommunityReportActions({
        targetType: "post",
        targetStatus: "approved",
        reportStatus: "dismissed",
      }),
    ).toEqual([]);

    expect(
      getCommunityReportActions({
        targetType: "post",
        targetStatus: "hidden",
        reportStatus: "actioned",
      }),
    ).toEqual([{ value: "restore_content", label: "Restore hidden post" }]);

    expect(
      getGlobalCircleReportActions({
        targetType: "circle_post",
        reportStatus: "actioned",
        targetStatus: "removed",
        circleArchived: false,
      }),
    ).toEqual([]);

    expect(
      getLocalCircleReportActions({
        targetType: "circle_comment",
        reportStatus: "actioned",
        escalatedToGlobal: false,
        targetStatus: "hidden",
      }),
    ).toEqual([{ value: "restore_content", label: "Restore hidden reply" }]);
  });

  it("does not offer hiding or restoring removed or deleted content", () => {
    for (const targetStatus of ["removed", "deleted"]) {
      const common = { targetStatus, reportStatus: "pending" as const };
      const actions = [
        ...getCommunityReportActions({ ...common, targetType: "post" }),
        ...getCommunityReportActions({ ...common, targetType: "comment" }),
        ...getLocalCircleReportActions({ ...common, targetType: "circle_post", escalatedToGlobal: false }),
        ...getLocalCircleReportActions({ ...common, targetType: "circle_comment", escalatedToGlobal: false }),
      ];
      expect(actions.some(({ value }) => ["hide_post", "hide_comment", "restore_content", "remove_content"].includes(value))).toBe(false);
      expect(actions.some(({ value }) => value === "dismiss_report")).toBe(true);
    }
  });

  it("uses fixed public messages for recognized moderation errors", () => {
    for (const text of ["Invalid", "Forbidden", "Not found", "Already removed"]) {
      const status = mapModerationRpcErrorStatus(text + " private-canary");
      if (status === 500) throw new Error("Expected mapped status");
      expect(moderationErrorMessage(status)).not.toContain("private-canary");
    }
  });

  it("flags high-impact actions and maps RPC errors cleanly", () => {
    expect(isHighImpactCommunityAction("remove_content")).toBe(true);
    expect(isHighImpactCommunityAction("suspend_account")).toBe(true);
    expect(isHighImpactCommunityAction("hide_post")).toBe(false);

    expect(isHighImpactGlobalCircleAction("archive_circle")).toBe(true);
    expect(isHighImpactGlobalCircleAction("remove_content")).toBe(true);
    expect(isHighImpactGlobalCircleAction("issue_warning")).toBe(false);

    expect(isHighImpactLocalCircleAction("remove_content")).toBe(true);
    expect(isHighImpactLocalCircleAction("hide_post")).toBe(false);

    expect(mapModerationRpcErrorStatus("Report already closed")).toBe(409);
    expect(mapModerationRpcErrorStatus("Escalated circle report already closed")).toBe(409);
    expect(mapModerationRpcErrorStatus("Forbidden: moderator role required")).toBe(403);
    expect(mapModerationRpcErrorStatus("Circle member not found")).toBe(404);
    expect(mapModerationRpcErrorStatus("Invalid target type")).toBe(400);
    expect(mapModerationRpcErrorStatus("unexpected postgres crash")).toBe(500);
  });

  it("verifies Phase 12 SQL hardening migration enforces membership, FOR UPDATE closed-report locks, search_path, and zero private table refs", () => {
    const sqlPath = path.resolve(process.cwd(), "docs/supabase-phase12-moderation-hardening.sql");
    const sql = readFileSync(sqlPath, "utf8");
    const execSql = sql.replace(/--.*$/gm, "");

    const definers = execSql.match(/SECURITY DEFINER/g) ?? [];
    const pinned = execSql.match(/SECURITY DEFINER\s+SET search_path = public, pg_temp/g) ?? [];
    expect(definers.length).toBe(4);
    expect(pinned.length).toBe(4);

    expect(execSql).toContain("FROM public.support_circle_memberships m");
    expect(execSql).toContain("AND m.user_id = p_target_id");
    expect(execSql).toContain("FOR UPDATE");
    expect(execSql).toContain("already closed");
    expect(execSql).toContain("REVOKE ALL ON FUNCTION public.submit_circle_report(");
    expect(execSql).toContain("REVOKE ALL ON FUNCTION public.perform_moderation_action(");
    expect(execSql).toContain("REVOKE ALL ON FUNCTION public.perform_circle_moderation_action(");
    expect(execSql).toContain("REVOKE ALL ON FUNCTION public.perform_global_circle_moderation_action(");
    expect(execSql).not.toMatch(/journal_entries|mood_entries/i);
  });
});
