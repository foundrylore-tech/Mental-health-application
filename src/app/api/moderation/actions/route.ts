import {
  isValidModerationActionType,
  isValidUuid,
  MODERATION_NOTE_MAX_LENGTH,
  MODERATION_REASON_MAX_LENGTH,
  normalizePlainText,
} from "@/lib/community/constants";
import {
  mapModerationRpcErrorStatus,
  moderationErrorMessage,
  validateCommunityModerationPayload,
  validateGlobalCircleModerationPayload,
} from "@/lib/community/moderation-helpers";
import {
  authorizeModerator,
  failPrivate,
  hasOnlyAllowedKeys,
  isRecord,
  jsonPrivate,
} from "@/lib/community/server";
import { checkRateLimit, RATE_LIMIT_UNAVAILABLE_MESSAGE } from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/supabase/origin";

export const dynamic = "force-dynamic";

const ALLOWED_ACTION_TARGETS = new Set([
  "post",
  "comment",
  "user",
  "report",
  "circle",
  "circle_post",
  "circle_comment",
  "circle_member",
  "circle_report",
]);

const ALLOWED_GLOBAL_CIRCLE_ACTIONS = new Set([
  "mark_under_review",
  "dismiss_report",
  "remove_content",
  "issue_warning",
  "archive_circle",
]);

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return jsonPrivate({ error: "Invalid request origin." }, { status: 403 });
  }

  try {
    const mod = await authorizeModerator(request);
    if (!mod.ok) return mod.error;

    const rl = await checkRateLimit(`moderation-action:${mod.id}`, 120, 3600);
    if (rl.unavailable) {
      return mod.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return mod.applyCookies(
        jsonPrivate({ error: "Too many moderation actions. Please wait a moment." }, { status: 429 }),
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return mod.applyCookies(jsonPrivate({ error: "Invalid JSON." }, { status: 400 }));
    }

    if (
      !isRecord(body) ||
      !hasOnlyAllowedKeys(body, ["actionType", "targetType", "targetId", "reportId", "circleId", "reason", "internalNote"])
    ) {
      return mod.applyCookies(jsonPrivate({ error: "Invalid moderation action payload." }, { status: 400 }));
    }

    const isCircleEscalation = body.circleId !== undefined && body.circleId !== null;
    if (isCircleEscalation) {
      if (!isValidUuid(body.circleId)) {
        return mod.applyCookies(jsonPrivate({ error: "Valid circle id is required." }, { status: 400 }));
      }
      if (typeof body.actionType !== "string" || !ALLOWED_GLOBAL_CIRCLE_ACTIONS.has(body.actionType)) {
        return mod.applyCookies(jsonPrivate({ error: "Choose a valid moderation action." }, { status: 400 }));
      }
    } else if (!isValidModerationActionType(body.actionType)) {
      return mod.applyCookies(jsonPrivate({ error: "Choose a valid moderation action." }, { status: 400 }));
    }

    if (typeof body.targetType !== "string" || !ALLOWED_ACTION_TARGETS.has(body.targetType)) {
      return mod.applyCookies(jsonPrivate({ error: "Invalid target type." }, { status: 400 }));
    }

    if (!isValidUuid(body.targetId)) {
      return mod.applyCookies(jsonPrivate({ error: "Valid target id is required." }, { status: 400 }));
    }

    const pairingCheck = isCircleEscalation
      ? validateGlobalCircleModerationPayload(
          String(body.actionType),
          body.targetType,
          body.targetId,
          String(body.circleId),
        )
      : validateCommunityModerationPayload(String(body.actionType), body.targetType);
    if (!pairingCheck.ok) {
      return mod.applyCookies(jsonPrivate({ error: pairingCheck.error }, { status: 400 }));
    }

    let reportId: string | null = null;
    if (body.reportId !== undefined && body.reportId !== null) {
      if (!isValidUuid(body.reportId)) {
        return mod.applyCookies(jsonPrivate({ error: "Valid report id is required." }, { status: 400 }));
      }
      reportId = body.reportId.trim();
    }

    if (typeof body.reason !== "string") {
      return mod.applyCookies(jsonPrivate({ error: "A moderation reason is required." }, { status: 400 }));
    }
    const reason = normalizePlainText(body.reason).trim();
    if (reason.length < 1 || reason.length > MODERATION_REASON_MAX_LENGTH) {
      return mod.applyCookies(
        jsonPrivate(
          { error: `Moderation reason must be 1 to ${MODERATION_REASON_MAX_LENGTH} characters.` },
          { status: 400 },
        ),
      );
    }

    let internalNote: string | null = null;
    if (body.internalNote !== undefined && body.internalNote !== null) {
      if (typeof body.internalNote !== "string") {
        return mod.applyCookies(jsonPrivate({ error: "Internal note must be plain text." }, { status: 400 }));
      }
      const cleaned = normalizePlainText(body.internalNote).trim();
      if (cleaned.length > MODERATION_NOTE_MAX_LENGTH) {
        return mod.applyCookies(
          jsonPrivate(
            { error: `Internal note must be ${MODERATION_NOTE_MAX_LENGTH} characters or fewer.` },
            { status: 400 },
          ),
        );
      }
      internalNote = cleaned.length > 0 ? cleaned : null;
    }

    const rpcResult = isCircleEscalation
      ? await mod.supabase.rpc("perform_global_circle_moderation_action", {
          p_action_type: body.actionType,
          p_circle_id: String(body.circleId).trim(),
          p_target_type: body.targetType,
          p_target_id: body.targetId.trim(),
          p_report_id: reportId,
          p_reason: reason,
          p_internal_note: internalNote,
        })
      : await mod.supabase.rpc("perform_moderation_action", {
          p_action_type: body.actionType,
          p_target_type: body.targetType,
          p_target_id: body.targetId.trim(),
          p_report_id: reportId,
          p_reason: reason,
          p_internal_note: internalNote,
        });

    const { data, error } = rpcResult;

    if (error) {
      const msg = error.message || "";
      const status = mapModerationRpcErrorStatus(msg);
      if (status === 500) {
        return mod.applyCookies(failPrivate());
      }
      return mod.applyCookies(jsonPrivate({ error: moderationErrorMessage(status) }, { status }));
    }

    return mod.applyCookies(jsonPrivate({ action: data }));
  } catch {
    return failPrivate();
  }
}
