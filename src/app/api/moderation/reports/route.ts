import { isValidReportStatus } from "@/lib/community/constants";
import { authorizeModerator, failPrivate, jsonPrivate } from "@/lib/community/server";
import { checkRateLimit, RATE_LIMIT_UNAVAILABLE_MESSAGE } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const DEFAULT_QUEUE_LIMIT = 20;
const MAX_QUEUE_LIMIT = 50;

type ReportQueueRpcRow = {
  id: string;
  target_type: "post" | "comment" | "user";
  target_id: string;
  reason: string;
  description: string | null;
  status: "pending" | "under_review" | "actioned" | "dismissed";
  created_at: string;
  updated_at: string;
  reviewed_at: string | null;
  reporter_handle: string;
  reviewed_by_handle: string | null;
  target_preview: Record<string, unknown> | null;
};

type ActionLogRpcRow = {
  id: string;
  moderator_handle: string;
  action_type: string;
  target_type: string;
  target_id: string;
  target_handle: string | null;
  report_id: string | null;
  reason: string;
  internal_note: string | null;
  created_at: string;
};

export async function GET(request: Request) {
  try {
    const mod = await authorizeModerator(request);
    if (!mod.ok) return mod.error;

    const rl = await checkRateLimit(`moderation-read:${mod.id}`, 200, 3600);
    if (rl.unavailable) {
      return mod.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return mod.applyCookies(
        jsonPrivate({ error: "Too many moderation requests. Please wait a moment." }, { status: 429 }),
      );
    }

    const url = new URL(request.url);
    const statusParam = url.searchParams.get("status") ?? "pending";
    if (statusParam !== "all" && !isValidReportStatus(statusParam)) {
      return mod.applyCookies(jsonPrivate({ error: "Invalid report status filter." }, { status: 400 }));
    }

    const rawLimit = url.searchParams.get("limit");
    const rawOffset = url.searchParams.get("offset");
    const limit = rawLimit ? Number(rawLimit) : DEFAULT_QUEUE_LIMIT;
    const offset = rawOffset ? Number(rawOffset) : 0;

    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_QUEUE_LIMIT || !Number.isInteger(offset) || offset < 0) {
      return mod.applyCookies(jsonPrivate({ error: "Invalid pagination parameters." }, { status: 400 }));
    }

    const [reportsRes, actionsRes, circleReportsRes] = await Promise.all([
      mod.supabase.rpc("get_moderation_reports_queue", {
        p_status: statusParam,
        p_limit: limit + 1,
        p_offset: offset,
      }),
      mod.supabase.rpc("get_moderation_actions_log", {
        p_limit: 40,
      }),
      mod.supabase.rpc("get_moderation_escalated_circle_reports", {
        p_status: statusParam,
        p_limit: 20,
        p_offset: 0,
      }),
    ]);

    if (reportsRes.error || actionsRes.error) {
      return mod.applyCookies(failPrivate());
    }

    const rawReports = (Array.isArray(reportsRes.data) ? reportsRes.data : []) as ReportQueueRpcRow[];
    const hasMore = rawReports.length > limit;
    const reportRows = hasMore ? rawReports.slice(0, limit) : rawReports;
    const actionRows = (Array.isArray(actionsRes.data) ? actionsRes.data : []) as ActionLogRpcRow[];
    const circleRows = (
      !circleReportsRes.error && Array.isArray(circleReportsRes.data) ? circleReportsRes.data : []
    ) as Array<Record<string, unknown>>;

    const reports = reportRows.map((r) => ({
      id: r.id,
      targetType: r.target_type,
      targetId: r.target_id,
      reason: r.reason,
      description: r.description,
      status: r.status,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      reviewedAt: r.reviewed_at,
      reporterHandle: r.reporter_handle || "kalma_member",
      reviewedByHandle: r.reviewed_by_handle,
      targetPreview: r.target_preview,
    }));

    const actions = actionRows.map((a) => ({
      id: a.id,
      moderatorHandle: a.moderator_handle || "kalma_moderator",
      actionType: a.action_type,
      targetType: a.target_type,
      targetId: a.target_id,
      targetHandle: a.target_handle,
      reportId: a.report_id,
      reason: a.reason,
      internalNote: a.internal_note,
      createdAt: a.created_at,
    }));

    const circleReports = circleRows.map((cr) => ({
      id: String(cr.id),
      circleId: String(cr.circle_id),
      circleName: String(cr.circle_name || "Support Circle"),
      targetType: String(cr.target_type),
      targetId: String(cr.target_id),
      reason: String(cr.reason),
      description: typeof cr.description === "string" ? cr.description : null,
      status: String(cr.status),
      createdAt: String(cr.created_at),
      reviewedAt: typeof cr.reviewed_at === "string" ? cr.reviewed_at : null,
      reporterHandle: String(cr.reporter_handle || "kalma_member"),
      reviewedByHandle: typeof cr.reviewed_by_handle === "string" ? cr.reviewed_by_handle : null,
      targetPreview: cr.target_preview && typeof cr.target_preview === "object" ? cr.target_preview : null,
    }));

    return mod.applyCookies(jsonPrivate({ reports, hasMore, actions, circleReports }));
  } catch {
    return failPrivate();
  }
}
