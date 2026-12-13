import {
  isValidModerationActionType,
  isValidUuid,
  MODERATION_NOTE_MAX_LENGTH,
  MODERATION_REASON_MAX_LENGTH,
  normalizePlainText,
} from "@/lib/community/constants";
import {
  authorizeModerator,
  failPrivate,
  hasOnlyAllowedKeys,
  isRecord,
  jsonPrivate,
} from "@/lib/community/server";
import { allowRateLimit } from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/supabase/origin";

export const dynamic = "force-dynamic";

const ALLOWED_ACTION_TARGETS = new Set(["post", "comment", "user", "report"]);

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return jsonPrivate({ error: "Invalid request origin." }, { status: 403 });
  }

  try {
    const mod = await authorizeModerator(request);
    if (!mod.ok) return mod.error;

    if (!(await allowRateLimit(`moderation-action:${mod.id}`, 120, 3600))) {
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
      !hasOnlyAllowedKeys(body, ["actionType", "targetType", "targetId", "reportId", "reason", "internalNote"])
    ) {
      return mod.applyCookies(jsonPrivate({ error: "Invalid moderation action payload." }, { status: 400 }));
    }

    if (!isValidModerationActionType(body.actionType)) {
      return mod.applyCookies(jsonPrivate({ error: "Choose a valid moderation action." }, { status: 400 }));
    }

    if (typeof body.targetType !== "string" || !ALLOWED_ACTION_TARGETS.has(body.targetType)) {
      return mod.applyCookies(jsonPrivate({ error: "Invalid target type." }, { status: 400 }));
    }

    if (!isValidUuid(body.targetId)) {
      return mod.applyCookies(jsonPrivate({ error: "Valid target id is required." }, { status: 400 }));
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

    const { data, error } = await mod.supabase.rpc("perform_moderation_action", {
      p_action_type: body.actionType,
      p_target_type: body.targetType,
      p_target_id: body.targetId.trim(),
      p_report_id: reportId,
      p_reason: reason,
      p_internal_note: internalNote,
    });

    if (error) {
      const msg = error.message || "";
      if (/forbidden|cannot suspend|moderators cannot/i.test(msg)) {
        return mod.applyCookies(jsonPrivate({ error: msg }, { status: 403 }));
      }
      if (/not found/i.test(msg)) {
        return mod.applyCookies(jsonPrivate({ error: msg }, { status: 404 }));
      }
      if (/required|invalid|must be|already closed/i.test(msg)) {
        return mod.applyCookies(jsonPrivate({ error: msg }, { status: 400 }));
      }
      return mod.applyCookies(failPrivate());
    }

    return mod.applyCookies(jsonPrivate({ action: data }));
  } catch {
    return failPrivate();
  }
}
