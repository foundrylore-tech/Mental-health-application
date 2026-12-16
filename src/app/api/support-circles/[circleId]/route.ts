import { isValidUuid, normalizePlainText } from "@/lib/community/constants";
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
import { validateCircleInput } from "@/lib/support-circles/constants";
import { mapCircleDetailRow } from "@/lib/support-circles/server";

export const dynamic = "force-dynamic";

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

    const rl = await checkRateLimit(`circle-detail-read:${me.id}`, 300, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many requests. Please wait a moment." }, { status: 429 }),
      );
    }

    const { data, error } = await me.supabase.rpc("get_support_circle_detail", {
      p_circle_id: circleId.trim(),
    });

    if (error) return me.applyCookies(failPrivate());
    const rows = (Array.isArray(data) ? data : []) as Array<Record<string, unknown>>;
    if (rows.length === 0) {
      return me.applyCookies(jsonPrivate({ error: "Support circle not found or unavailable." }, { status: 404 }));
    }

    return me.applyCookies(jsonPrivate({ circle: mapCircleDetailRow(rows[0]) }));
  } catch {
    return failPrivate();
  }
}

export async function PATCH(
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

    const rl = await checkRateLimit(`circle-settings:${me.id}`, 30, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many circle updates. Please wait a moment." }, { status: 429 }),
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return me.applyCookies(jsonPrivate({ error: "Invalid JSON." }, { status: 400 }));
    }

    if (!isRecord(body)) {
      return me.applyCookies(jsonPrivate({ error: "Invalid circle update payload." }, { status: 400 }));
    }

    const normalizedCircleId = circleId.trim();

    if (body.action === "archive") {
      if (!hasOnlyAllowedKeys(body, ["action", "reason"])) {
        return me.applyCookies(jsonPrivate({ error: "Invalid archive payload." }, { status: 400 }));
      }
      const reason =
        typeof body.reason === "string"
          ? normalizePlainText(body.reason).trim().slice(0, 300) || "Archived by circle owner"
          : "Archived by circle owner";

      const { error } = await me.supabase.rpc("archive_support_circle", {
        p_circle_id: normalizedCircleId,
        p_reason: reason,
      });

      if (error) {
        const msg = error.message || "";
        if (/forbidden/i.test(msg)) return me.applyCookies(jsonPrivate({ error: msg }, { status: 403 }));
        if (/not found/i.test(msg)) return me.applyCookies(jsonPrivate({ error: msg }, { status: 404 }));
        return me.applyCookies(failPrivate());
      }

      const detailRes = await me.supabase.rpc("get_support_circle_detail", { p_circle_id: normalizedCircleId });
      const detailRow = Array.isArray(detailRes.data)
        ? (detailRes.data[0] as Record<string, unknown> | undefined)
        : undefined;
      return me.applyCookies(
        jsonPrivate({ ok: true, circle: detailRow ? mapCircleDetailRow(detailRow) : null }),
      );
    }

    if (body.action === "transfer_ownership") {
      if (!hasOnlyAllowedKeys(body, ["action", "targetHandle"])) {
        return me.applyCookies(jsonPrivate({ error: "Invalid ownership transfer payload." }, { status: 400 }));
      }
      if (typeof body.targetHandle !== "string" || !validHandle(body.targetHandle.trim())) {
        return me.applyCookies(jsonPrivate({ error: "Valid member handle is required." }, { status: 400 }));
      }
      const { error } = await me.supabase.rpc("transfer_circle_ownership", {
        p_circle_id: normalizedCircleId,
        p_target_handle: body.targetHandle.trim(),
      });
      if (error) {
        const msg = error.message || "";
        if (/forbidden/i.test(msg)) return me.applyCookies(jsonPrivate({ error: msg }, { status: 403 }));
        if (/select another|active member/i.test(msg)) {
          return me.applyCookies(jsonPrivate({ error: msg }, { status: 400 }));
        }
        return me.applyCookies(failPrivate());
      }
      const detailRes = await me.supabase.rpc("get_support_circle_detail", { p_circle_id: normalizedCircleId });
      const detailRow = Array.isArray(detailRes.data)
        ? (detailRes.data[0] as Record<string, unknown> | undefined)
        : undefined;
      return me.applyCookies(
        jsonPrivate({ ok: true, circle: detailRow ? mapCircleDetailRow(detailRow) : null }),
      );
    }

    if (
      !hasOnlyAllowedKeys(body, [
        "name",
        "description",
        "guidelines",
        "topic",
        "visibility",
        "joinPolicy",
        "themeTone",
        "memberLimit",
      ])
    ) {
      return me.applyCookies(jsonPrivate({ error: "Invalid circle settings payload." }, { status: 400 }));
    }

    const validated = validateCircleInput(body, { partial: true });
    if (!validated.ok) {
      return me.applyCookies(jsonPrivate({ error: validated.error }, { status: 400 }));
    }

    const v = validated.data;
    const { error } = await me.supabase.rpc("update_support_circle_settings", {
      p_circle_id: normalizedCircleId,
      p_name: v.name ?? null,
      p_description: v.description ?? null,
      p_guidelines: v.guidelines ?? null,
      p_topic: v.topic ?? null,
      p_visibility: v.visibility ?? null,
      p_join_policy: v.joinPolicy ?? null,
      p_theme_tone: v.themeTone ?? null,
      p_member_limit: v.memberLimit ?? null,
    });

    if (error) {
      const msg = error.message || "";
      if (/forbidden/i.test(msg)) return me.applyCookies(jsonPrivate({ error: msg }, { status: 403 }));
      if (/not found/i.test(msg)) return me.applyCookies(jsonPrivate({ error: msg }, { status: 404 }));
      if (/capacity|cannot|invalid|required/i.test(msg)) {
        return me.applyCookies(jsonPrivate({ error: msg }, { status: 400 }));
      }
      return me.applyCookies(failPrivate());
    }

    const detailRes = await me.supabase.rpc("get_support_circle_detail", { p_circle_id: normalizedCircleId });
    const detailRow = Array.isArray(detailRes.data)
      ? (detailRes.data[0] as Record<string, unknown> | undefined)
      : undefined;

    return me.applyCookies(
      jsonPrivate({ ok: true, circle: detailRow ? mapCircleDetailRow(detailRow) : null }),
    );
  } catch {
    return failPrivate();
  }
}
