import {
  getReportReasonMeta,
  isValidUuid,
  normalizePlainText,
  REPORT_DESCRIPTION_MAX_LENGTH,
} from "@/lib/community/constants";
import {
  authorizeCommunityUser,
  failPrivate,
  hasOnlyAllowedKeys,
  isRecord,
  jsonPrivate,
} from "@/lib/community/server";
import { validHandle } from "@/lib/handles";
import { checkRateLimit, RATE_LIMIT_UNAVAILABLE_MESSAGE } from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/supabase/origin";
import { isValidCircleReportReason } from "@/lib/support-circles/constants";

export const dynamic = "force-dynamic";

const ALLOWED_TARGET_TYPES = new Set(["circle", "circle_post", "circle_comment", "circle_member"]);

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

    const rl = await checkRateLimit(`circle-report:${me.id}`, 15, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many reports submitted recently. Please wait before submitting another." }, { status: 429 }),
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
      !hasOnlyAllowedKeys(body, ["targetType", "targetId", "handle", "reason", "description"])
    ) {
      return me.applyCookies(jsonPrivate({ error: "Invalid report payload." }, { status: 400 }));
    }

    if (typeof body.targetType !== "string" || !ALLOWED_TARGET_TYPES.has(body.targetType)) {
      return me.applyCookies(jsonPrivate({ error: "Choose a valid report target type." }, { status: 400 }));
    }

    if (!isValidCircleReportReason(body.reason)) {
      return me.applyCookies(jsonPrivate({ error: "Choose a valid report reason." }, { status: 400 }));
    }

    let description: string | null = null;
    if (body.description !== undefined && body.description !== null) {
      if (typeof body.description !== "string") {
        return me.applyCookies(jsonPrivate({ error: "Report details must be plain text." }, { status: 400 }));
      }
      const cleaned = normalizePlainText(body.description).trim();
      if (cleaned.length > REPORT_DESCRIPTION_MAX_LENGTH) {
        return me.applyCookies(
          jsonPrivate(
            { error: `Report details must be ${REPORT_DESCRIPTION_MAX_LENGTH} characters or fewer.` },
            { status: 400 },
          ),
        );
      }
      description = cleaned.length > 0 ? cleaned : null;
    }

    const normalizedCircleId = circleId.trim();
    let pTargetId: string | null = null;
    let pHandle: string | null = null;

    if (body.targetType === "circle") {
      pTargetId = normalizedCircleId;
    } else if (body.targetType === "circle_post" || body.targetType === "circle_comment") {
      if (!isValidUuid(body.targetId)) {
        return me.applyCookies(jsonPrivate({ error: "Valid target id is required." }, { status: 400 }));
      }
      pTargetId = body.targetId.trim();
    } else if (typeof body.handle === "string" && validHandle(body.handle.trim())) {
      pHandle = body.handle.trim();
    } else if (isValidUuid(body.targetId)) {
      pTargetId = body.targetId.trim();
    } else {
      return me.applyCookies(jsonPrivate({ error: "Valid circle member handle is required." }, { status: 400 }));
    }

    const { data, error } = await me.supabase.rpc("submit_circle_report", {
      p_circle_id: normalizedCircleId,
      p_target_type: body.targetType,
      p_target_id: pTargetId,
      p_target_handle: pHandle,
      p_reason: body.reason,
      p_description: description,
    });

    if (error) {
      const msg = error.message || "";
      if (error.code === "23505" || /duplicate/i.test(msg)) {
        return me.applyCookies(
          jsonPrivate({ error: "You already have an open report for this item." }, { status: 409 }),
        );
      }
      if (/forbidden/i.test(msg)) return me.applyCookies(jsonPrivate({ error: msg }, { status: 403 }));
      if (/cannot report your own/i.test(msg)) return me.applyCookies(jsonPrivate({ error: msg }, { status: 400 }));
      if (/not found/i.test(msg)) return me.applyCookies(jsonPrivate({ error: msg }, { status: 404 }));
      return me.applyCookies(failPrivate());
    }

    const rows = (Array.isArray(data) ? data : [data]) as Array<{
      id: string;
      circle_id: string;
      target_type: string;
      reason: string;
      status: string;
      escalated_to_global: boolean;
      created_at: string;
    }>;
    const row = rows[0];
    if (!row) return me.applyCookies(failPrivate());

    const reasonMeta = getReportReasonMeta(body.reason);
    const urgentNotice = Boolean(reasonMeta?.urgentNotice);

    return me.applyCookies(
      jsonPrivate(
        {
          report: {
            id: row.id,
            circleId: row.circle_id,
            targetType: row.target_type,
            reason: row.reason,
            status: row.status,
            escalatedToGlobal: Boolean(row.escalated_to_global),
            createdAt: row.created_at,
          },
          urgentNotice,
          supportGuidance: {
            message:
              "Reporting notifies circle moderators (and severe safety concerns escalate to Kalma moderators), but Kalma is not monitored around the clock and cannot respond to emergencies.",
            urgentPath: "/support/urgent",
            emergencyNumber: "911",
            crisisHotline: "1553",
          },
        },
        { status: 201 },
      ),
    );
  } catch {
    return failPrivate();
  }
}
