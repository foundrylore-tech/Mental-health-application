import type { ModerationActionType, ReportStatus } from "./constants";

export type GlobalCircleActionType =
  | "mark_under_review"
  | "dismiss_report"
  | "remove_content"
  | "issue_warning"
  | "archive_circle";

export type LocalCircleActionType =
  | "hide_post"
  | "hide_comment"
  | "remove_content"
  | "restore_content"
  | "dismiss_report"
  | "mark_under_review"
  | "escalate_report";

export type CommunityActionTargetType = "post" | "comment" | "user" | "report";
export type CircleActionTargetType =
  | "circle"
  | "circle_post"
  | "circle_comment"
  | "circle_member"
  | "circle_report";

const COMMUNITY_TARGETS = new Set<string>(["post", "comment", "user", "report"]);
const CIRCLE_TARGETS = new Set<string>([
  "circle",
  "circle_post",
  "circle_comment",
  "circle_member",
  "circle_report",
]);

export function validateCommunityModerationPayload(
  actionType: string,
  targetType: string,
): { ok: true } | { ok: false; error: string } {
  if (!COMMUNITY_TARGETS.has(targetType)) {
    return { ok: false, error: "Invalid community moderation target type." };
  }

  switch (actionType) {
    case "mark_under_review":
    case "dismiss_report":
      return targetType === "report"
        ? { ok: true }
        : { ok: false, error: `${actionType} must target a report.` };
    case "hide_post":
      return targetType === "post"
        ? { ok: true }
        : { ok: false, error: "hide_post must target a post." };
    case "hide_comment":
      return targetType === "comment"
        ? { ok: true }
        : { ok: false, error: "hide_comment must target a comment." };
    case "remove_content":
    case "restore_content":
      return targetType === "post" || targetType === "comment"
        ? { ok: true }
        : { ok: false, error: `${actionType} must target a post or comment.` };
    case "issue_warning":
    case "suspend_account":
      return targetType === "post" || targetType === "comment" || targetType === "user"
        ? { ok: true }
        : { ok: false, error: `${actionType} must target a user, post, or comment.` };
    default:
      return { ok: false, error: "Choose a valid moderation action." };
  }
}

export function validateGlobalCircleModerationPayload(
  actionType: string,
  targetType: string,
  targetId: string,
  circleId: string,
): { ok: true } | { ok: false; error: string } {
  if (!CIRCLE_TARGETS.has(targetType)) {
    return { ok: false, error: "Invalid Support Circle target type." };
  }

  switch (actionType) {
    case "mark_under_review":
    case "dismiss_report":
      return targetType === "circle_report"
        ? { ok: true }
        : { ok: false, error: `${actionType} must target a circle report.` };
    case "remove_content":
      return targetType === "circle_post" || targetType === "circle_comment"
        ? { ok: true }
        : { ok: false, error: "remove_content must target a circle post or reply." };
    case "archive_circle":
      if (targetType !== "circle") {
        return { ok: false, error: "archive_circle must target a circle." };
      }
      if (targetId.trim() !== circleId.trim()) {
        return { ok: false, error: "Target circle id must match the selected Support Circle." };
      }
      return { ok: true };
    case "issue_warning":
      return targetType === "circle" ||
        targetType === "circle_post" ||
        targetType === "circle_comment" ||
        targetType === "circle_member"
        ? { ok: true }
        : { ok: false, error: "issue_warning must target a circle, post, reply, or member." };
    default:
      return { ok: false, error: "Choose a valid Support Circle moderation action." };
  }
}

export function validateLocalCircleModerationPayload(
  actionType: string,
  targetType: string,
): { ok: true } | { ok: false; error: string } {
  if (!CIRCLE_TARGETS.has(targetType)) {
    return { ok: false, error: "Invalid Support Circle target type." };
  }

  switch (actionType) {
    case "mark_under_review":
    case "dismiss_report":
    case "escalate_report":
      return targetType === "circle_report"
        ? { ok: true }
        : { ok: false, error: `${actionType} must target a circle report.` };
    case "hide_post":
      return targetType === "circle_post"
        ? { ok: true }
        : { ok: false, error: "hide_post must target a circle post." };
    case "hide_comment":
      return targetType === "circle_comment"
        ? { ok: true }
        : { ok: false, error: "hide_comment must target a circle reply." };
    case "remove_content":
    case "restore_content":
      return targetType === "circle_post" || targetType === "circle_comment"
        ? { ok: true }
        : { ok: false, error: `${actionType} must target a circle post or reply.` };
    default:
      return { ok: false, error: "Invalid circle moderation action." };
  }
}

export function isReportClosed(status: ReportStatus): boolean {
  return status === "actioned" || status === "dismissed";
}

export function getCommunityReportActions(params: {
  targetType: "post" | "comment" | "user";
  targetStatus?: string | null;
  reportStatus: ReportStatus;
}): Array<{ value: ModerationActionType; label: string }> {
  const { targetType, targetStatus, reportStatus } = params;
  const closed = isReportClosed(reportStatus);
  const options: Array<{ value: ModerationActionType; label: string }> = [];

  if (reportStatus === "pending") {
    options.push({ value: "mark_under_review", label: "Mark under review" });
  }

  if (targetType === "post") {
    if (targetStatus === "hidden") {
      options.push({ value: "restore_content", label: "Restore hidden post" });
    } else if (!closed && targetStatus !== "removed" && targetStatus !== "deleted") {
      options.push({ value: "hide_post", label: "Hide post" });
    }
    if (!closed && targetStatus !== "removed" && targetStatus !== "deleted") {
      options.push({ value: "remove_content", label: "Remove post permanently" });
    }
  }

  if (targetType === "comment") {
    if (targetStatus === "hidden") {
      options.push({ value: "restore_content", label: "Restore hidden reply" });
    } else if (!closed && targetStatus !== "removed" && targetStatus !== "deleted") {
      options.push({ value: "hide_comment", label: "Hide reply" });
    }
    if (!closed && targetStatus !== "removed" && targetStatus !== "deleted") {
      options.push({ value: "remove_content", label: "Remove reply permanently" });
    }
  }

  if (!closed) {
    options.push({ value: "issue_warning", label: "Issue guidelines warning" });
    options.push({ value: "suspend_account", label: "Temporarily suspend account" });
    options.push({ value: "dismiss_report", label: "Dismiss report" });
  }

  return options;
}

export function getGlobalCircleReportActions(params: {
  targetType: "circle" | "circle_post" | "circle_comment" | "circle_member";
  reportStatus: ReportStatus;
  targetStatus?: string | null;
  circleArchived?: boolean;
}): Array<{ value: GlobalCircleActionType; label: string }> {
  const { targetType, reportStatus, targetStatus, circleArchived } = params;
  if (isReportClosed(reportStatus)) {
    return [];
  }

  const options: Array<{ value: GlobalCircleActionType; label: string }> = [];
  if (reportStatus === "pending") {
    options.push({ value: "mark_under_review", label: "Mark under review" });
  }
  if (
    (targetType === "circle_post" || targetType === "circle_comment") &&
    targetStatus !== "removed" &&
    targetStatus !== "deleted"
  ) {
    options.push({ value: "remove_content", label: "Remove circle content" });
  }
  options.push({ value: "issue_warning", label: "Issue guidelines warning" });
  if (!circleArchived) {
    options.push({ value: "archive_circle", label: "Archive Support Circle (read-only)" });
  }
  options.push({ value: "dismiss_report", label: "Dismiss report" });
  return options;
}

export function getLocalCircleReportActions(params: {
  targetType: string;
  reportStatus: ReportStatus;
  escalatedToGlobal: boolean;
  targetStatus?: string | null;
}): Array<{ value: LocalCircleActionType; label: string }> {
  const { targetType, reportStatus, escalatedToGlobal, targetStatus } = params;
  const closed = isReportClosed(reportStatus);
  const options: Array<{ value: LocalCircleActionType; label: string }> = [];

  if (reportStatus === "pending") {
    options.push({ value: "mark_under_review", label: "Mark under review" });
  }

  if (targetType === "circle_post") {
    if (targetStatus === "hidden") {
      options.push({ value: "restore_content", label: "Restore hidden post" });
    } else if (!closed && targetStatus !== "removed" && targetStatus !== "deleted") {
      options.push({ value: "hide_post", label: "Hide post from circle" });
    }
    if (!closed && targetStatus !== "removed" && targetStatus !== "deleted") {
      options.push({ value: "remove_content", label: "Remove post permanently" });
    }
  }

  if (targetType === "circle_comment") {
    if (targetStatus === "hidden") {
      options.push({ value: "restore_content", label: "Restore hidden reply" });
    } else if (!closed && targetStatus !== "removed" && targetStatus !== "deleted") {
      options.push({ value: "hide_comment", label: "Hide reply from circle" });
    }
    if (!closed && targetStatus !== "removed" && targetStatus !== "deleted") {
      options.push({ value: "remove_content", label: "Remove reply permanently" });
    }
  }

  if (!closed && !escalatedToGlobal) {
    options.push({ value: "escalate_report", label: "Escalate to Calma safety team" });
  }

  if (!closed) {
    options.push({ value: "dismiss_report", label: "Dismiss report" });
  }

  return options;
}

export function isHighImpactCommunityAction(actionType: ModerationActionType): boolean {
  return actionType === "remove_content" || actionType === "suspend_account";
}

export function isHighImpactGlobalCircleAction(actionType: GlobalCircleActionType): boolean {
  return actionType === "remove_content" || actionType === "archive_circle";
}

export function isHighImpactLocalCircleAction(actionType: string): boolean {
  return actionType === "remove_content";
}

export function mapModerationRpcErrorStatus(message: string): 400 | 403 | 404 | 409 | 500 {
  if (/already closed|already archived|already responded|already deleted|already removed/i.test(message)) {
    return 409;
  }
  if (/forbidden|cannot suspend|moderators cannot/i.test(message)) {
    return 403;
  }
  if (/not found/i.test(message)) {
    return 404;
  }
  if (/require[ds]?|invalid|must be|cannot/i.test(message)) {
    return 400;
  }
  return 500;
}

export function moderationErrorMessage(status: 400 | 403 | 404 | 409): string {
  switch (status) {
    case 400: return "Check the action and its target, then try again.";
    case 403: return "You do not have permission to perform this action.";
    case 404: return "This report or item could not be found.";
    case 409: return "This item has already changed. Refresh before trying again.";
  }
}
