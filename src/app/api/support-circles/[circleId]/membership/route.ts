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

    const rl = await checkRateLimit(`circle-members-read:${me.id}`, 240, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many requests. Please wait a moment." }, { status: 429 }),
      );
    }

    const { data, error } = await me.supabase.rpc("get_circle_members_and_requests", {
      p_circle_id: circleId.trim(),
    });

    if (error) {
      if (/forbidden/i.test(error.message || "")) {
        return me.applyCookies(jsonPrivate({ error: "Active membership is required to view circle members." }, { status: 403 }));
      }
      return me.applyCookies(failPrivate());
    }

    const payload = (isRecord(data) ? data : {}) as Record<string, unknown>;
    return me.applyCookies(
      jsonPrivate({
        members: Array.isArray(payload.members) ? payload.members : [],
        pendingRequests: Array.isArray(payload.pendingRequests) ? payload.pendingRequests : [],
        pendingInvitations: Array.isArray(payload.pendingInvitations) ? payload.pendingInvitations : [],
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

    const rl = await checkRateLimit(`circle-join:${me.id}`, 30, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many membership requests. Please wait a moment." }, { status: 429 }),
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return me.applyCookies(jsonPrivate({ error: "Invalid JSON." }, { status: 400 }));
    }

    if (!isRecord(body)) {
      return me.applyCookies(jsonPrivate({ error: "Invalid membership payload." }, { status: 400 }));
    }

    const normalizedCircleId = circleId.trim();

    if (body.action === "accept_guidelines") {
      if (!hasOnlyAllowedKeys(body, ["action"])) {
        return me.applyCookies(jsonPrivate({ error: "Invalid guidelines payload." }, { status: 400 }));
      }
      const { error } = await me.supabase.rpc("accept_circle_guidelines", {
        p_circle_id: normalizedCircleId,
      });
      if (error) {
        if (/required|forbidden/i.test(error.message || "")) {
          return me.applyCookies(jsonPrivate({ error: error.message }, { status: 403 }));
        }
        return me.applyCookies(failPrivate());
      }
      return me.applyCookies(jsonPrivate({ ok: true }));
    }

    if (!hasOnlyAllowedKeys(body, ["acceptGuidelines"])) {
      return me.applyCookies(jsonPrivate({ error: "Invalid join payload." }, { status: 400 }));
    }

    const { data, error } = await me.supabase.rpc("join_support_circle", {
      p_circle_id: normalizedCircleId,
      p_accept_guidelines: body.acceptGuidelines === true,
    });

    if (error) {
      const msg = error.message || "";
      if (/guidelines/i.test(msg)) {
        return me.applyCookies(jsonPrivate({ error: msg }, { status: 400 }));
      }
      if (/full|already/i.test(msg)) {
        return me.applyCookies(jsonPrivate({ error: msg }, { status: 409 }));
      }
      if (/invite-only|cannot join/i.test(msg)) {
        return me.applyCookies(jsonPrivate({ error: msg }, { status: 403 }));
      }
      if (/not found/i.test(msg)) {
        return me.applyCookies(jsonPrivate({ error: "Support circle is unavailable." }, { status: 404 }));
      }
      return me.applyCookies(failPrivate());
    }

    const resData = (isRecord(data) ? data : {}) as { status?: string };
    return me.applyCookies(
      jsonPrivate(
        {
          status: resData.status ?? "active",
          circleId: normalizedCircleId,
        },
        { status: 201 },
      ),
    );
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

    const rl = await checkRateLimit(`circle-manage-member:${me.id}`, 60, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many membership updates. Please wait a moment." }, { status: 429 }),
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return me.applyCookies(jsonPrivate({ error: "Invalid JSON." }, { status: 400 }));
    }

    if (!isRecord(body)) {
      return me.applyCookies(jsonPrivate({ error: "Invalid payload." }, { status: 400 }));
    }

    const normalizedCircleId = circleId.trim();

    if (body.decision === "approve" || body.decision === "decline") {
      if (!hasOnlyAllowedKeys(body, ["membershipId", "decision"]) || !isValidUuid(body.membershipId)) {
        return me.applyCookies(jsonPrivate({ error: "Valid membership request id is required." }, { status: 400 }));
      }
      const { data, error } = await me.supabase.rpc("review_circle_membership_request", {
        p_circle_id: normalizedCircleId,
        p_membership_id: body.membershipId.trim(),
        p_decision: body.decision,
      });

      if (error) {
        const msg = error.message || "";
        if (/forbidden/i.test(msg)) return me.applyCookies(jsonPrivate({ error: msg }, { status: 403 }));
        if (/full/i.test(msg)) return me.applyCookies(jsonPrivate({ error: msg }, { status: 409 }));
        if (/not found/i.test(msg)) return me.applyCookies(jsonPrivate({ error: msg }, { status: 404 }));
        return me.applyCookies(failPrivate());
      }
      return me.applyCookies(jsonPrivate({ result: data }));
    }

    if (
      !hasOnlyAllowedKeys(body, ["targetHandle", "action", "reason"]) ||
      typeof body.targetHandle !== "string" ||
      !validHandle(body.targetHandle.trim()) ||
      typeof body.action !== "string" ||
      !["remove", "ban", "promote_moderator", "demote_moderator"].includes(body.action)
    ) {
      return me.applyCookies(jsonPrivate({ error: "Invalid member management payload." }, { status: 400 }));
    }

    const reason =
      typeof body.reason === "string" ? normalizePlainText(body.reason).trim().slice(0, 300) : "";

    const { data, error } = await me.supabase.rpc("manage_circle_member", {
      p_circle_id: normalizedCircleId,
      p_target_handle: body.targetHandle.trim(),
      p_action: body.action,
      p_reason: reason,
    });

    if (error) {
      const msg = error.message || "";
      if (/forbidden|only the circle owner/i.test(msg)) {
        return me.applyCookies(jsonPrivate({ error: msg }, { status: 403 }));
      }
      if (/not found|not an active member/i.test(msg)) {
        return me.applyCookies(jsonPrivate({ error: msg }, { status: 404 }));
      }
      if (/cannot|yourself|owner/i.test(msg)) {
        return me.applyCookies(jsonPrivate({ error: msg }, { status: 400 }));
      }
      return me.applyCookies(failPrivate());
    }

    return me.applyCookies(jsonPrivate({ result: data }));
  } catch {
    return failPrivate();
  }
}

export async function DELETE(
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

    const rl = await checkRateLimit(`circle-leave:${me.id}`, 20, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many requests. Please wait a moment." }, { status: 429 }),
      );
    }

    const { error } = await me.supabase.rpc("leave_support_circle", {
      p_circle_id: circleId.trim(),
    });

    if (error) {
      const msg = error.message || "";
      if (/transfer ownership or archive/i.test(msg)) {
        return me.applyCookies(jsonPrivate({ error: msg }, { status: 409 }));
      }
      if (/not found/i.test(msg)) {
        return me.applyCookies(jsonPrivate({ error: msg }, { status: 404 }));
      }
      return me.applyCookies(failPrivate());
    }

    return me.applyCookies(jsonPrivate({ ok: true }));
  } catch {
    return failPrivate();
  }
}
