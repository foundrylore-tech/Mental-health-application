import { isValidReportStatus, isValidUuid, MODERATION_REASON_MAX_LENGTH, normalizePlainText } from "@/lib/community/constants";
import {
  mapModerationRpcErrorStatus,
  moderationErrorMessage,
  validateLocalCircleModerationPayload,
} from "@/lib/community/moderation-helpers";
import {
  authorizeCommunityUser,
  failPrivate,
  hasOnlyAllowedKeys,
  isRecord,
  jsonPrivate,
} from "@/lib/community/server";
import { checkRateLimit, RATE_LIMIT_UNAVAILABLE_MESSAGE } from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/supabase/origin";

export const dynamic = "force-dynamic";

const ALLOWED_CIRCLE_MOD_ACTIONS = new Set([
  "hide_post",
  "hide_comment",
  "remove_content",
  "restore_content",
  "dismiss_report",
  "mark_under_review",
  "escalate_report",
]);

const ALLOWED_CIRCLE_TARGETS = new Set([
  "circle",
  "circle_post",
  "circle_comment",
  "circle_member",
  "circle_report",
]);

export async function GET(
  request: Request,
  context: { params: Promise<{ circleId: string }> },
) {
  try {
    const me = await authorizeCommunityUser(request);
    if (!me.ok) return me.error;

    const { circleId } = await context.params;
    if (!isValidUuid(circleId)) {
      return me.applyCookies(jsonPrivate({ error: "Invalid support circle id." }, { status: 400 }));
    }

    const rl = await checkRateLimit(`circle-mod-read:${me.id}`, 180, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many requests. Please wait a moment." }, { status: 429 }),
      );
    }

    const url = new URL(request.url);
    const statusParam = url.searchParams.get("status") ?? "pending";
    if (statusParam !== "all" && !isValidReportStatus(statusParam)) {
      return me.applyCookies(jsonPrivate({ error: "Invalid report status filter." }, { status: 400 }));
    }

    const normalizedCircleId = circleId.trim();
    const [queueRes, logRes] = await Promise.all([
      me.supabase.rpc("get_circle_moderation_queue", {
        p_circle_id: normalizedCircleId,
        p_status: statusParam,
      }),
      me.supabase.rpc("get_circle_actions_log", {
        p_circle_id: normalizedCircleId,
        p_limit: 40,
      }),
    ]);

    if (queueRes.error || logRes.error) {
      const msg = queueRes.error?.message || logRes.error?.message || "";
      if (/forbidden/i.test(msg)) {
        return me.applyCookies(
          jsonPrivate({ error: "Circle owner or moderator role required." }, { status: 403 }),
        );
      }
      return me.applyCookies(failPrivate());
    }

    const rawReports = (Array.isArray(queueRes.data) ? queueRes.data : []) as Array<Record<string, unknown>>;
    const rawActions = (Array.isArray(logRes.data) ? logRes.data : []) as Array<Record<string, unknown>>;

    return me.applyCookies(
      jsonPrivate({
        reports: rawReports.map((r) => ({
          id: String(r.id),
          targetType: String(r.target_type),
          targetId: String(r.target_id),
          reason: String(r.reason),
          description: typeof r.description === "string" ? r.description : null,
          status: String(r.status),
          escalatedToGlobal: Boolean(r.escalated_to_global),
          createdAt: String(r.created_at),
          reviewedAt: typeof r.reviewed_at === "string" ? r.reviewed_at : null,
          reviewedByHandle: typeof r.reviewed_by_handle === "string" ? r.reviewed_by_handle : null,
          targetPreview: isRecord(r.target_preview) ? r.target_preview : null,
        })),
        actions: rawActions.map((a) => ({
          id: String(a.id),
          actorHandle: String(a.actor_handle || "circle_moderator"),
          actionType: String(a.action_type),
          targetType: String(a.target_type),
          targetId: a.target_type === "circle_member" ? null : String(a.target_id),
          targetHandle: typeof a.target_handle === "string" ? a.target_handle : null,
          reportId: isValidUuid(a.report_id) ? String(a.report_id) : null,
          reason: String(a.reason),
          createdAt: String(a.created_at),
        })),
      }),
    );
  } catch {
    return failPrivate();
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ circleId: string }> },
) {
  if (!verifySameOrigin(request)) {
    return jsonPrivate({ error: "Invalid request origin." }, { status: 403 });
  }

  try {
    const me = await authorizeCommunityUser(request);
    if (!me.ok) return me.error;

    const { circleId } = await context.params;
    if (!isValidUuid(circleId)) {
      return me.applyCookies(jsonPrivate({ error: "Invalid support circle id." }, { status: 400 }));
    }

    const rl = await checkRateLimit(`circle-mod-action:${me.id}`, 90, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many moderation actions. Please wait a moment." }, { status: 429 }),
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return me.applyCookies(jsonPrivate({ error: "Invalid JSON." }, { status: 400 }));
    }

    if (
      !isRecord(body) ||
      !hasOnlyAllowedKeys(body, ["actionType", "targetType", "targetId", "reportId", "reason"]) ||
      typeof body.actionType !== "string" ||
      !ALLOWED_CIRCLE_MOD_ACTIONS.has(body.actionType) ||
      typeof body.targetType !== "string" ||
      !ALLOWED_CIRCLE_TARGETS.has(body.targetType) ||
      !isValidUuid(body.targetId) ||
      typeof body.reason !== "string"
    ) {
      return me.applyCookies(jsonPrivate({ error: "Invalid circle moderation action payload." }, { status: 400 }));
    }

    const pairingCheck = validateLocalCircleModerationPayload(body.actionType, body.targetType);
    if (!pairingCheck.ok) {
      return me.applyCookies(jsonPrivate({ error: pairingCheck.error }, { status: 400 }));
    }

    const reason = normalizePlainText(body.reason).trim();
    if (reason.length < 1 || reason.length > MODERATION_REASON_MAX_LENGTH) {
      return me.applyCookies(
        jsonPrivate(
          { error: `Moderation reason must be 1 to ${MODERATION_REASON_MAX_LENGTH} characters.` },
          { status: 400 },
        ),
      );
    }

    let reportId: string | null = null;
    if (body.reportId !== undefined && body.reportId !== null) {
      if (!isValidUuid(body.reportId)) {
        return me.applyCookies(jsonPrivate({ error: "Valid report id is required." }, { status: 400 }));
      }
      reportId = body.reportId.trim();
    }

    const { data, error } = await me.supabase.rpc("perform_circle_moderation_action", {
      p_circle_id: circleId.trim(),
      p_action_type: body.actionType,
      p_target_type: body.targetType,
      p_target_id: body.targetId.trim(),
      p_report_id: reportId,
      p_reason: reason,
    });

    if (error) {
      const msg = error.message || "";
      const status = mapModerationRpcErrorStatus(msg);
      if (status === 500) {
        return me.applyCookies(failPrivate());
      }
      return me.applyCookies(jsonPrivate({ error: moderationErrorMessage(status) }, { status }));
    }

    return me.applyCookies(jsonPrivate({ action: data }));
  } catch {
    return failPrivate();
  }
}
