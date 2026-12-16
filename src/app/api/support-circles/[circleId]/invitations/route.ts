import { isValidUuid } from "@/lib/community/constants";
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
import { createInviteTokenPair } from "@/lib/support-circles/server";

export const dynamic = "force-dynamic";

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

    const rl = await checkRateLimit(`circle-invite-create:${me.id}`, 30, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many invitations sent recently. Please wait a moment." }, { status: 429 }),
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
      !hasOnlyAllowedKeys(body, ["handle"]) ||
      typeof body.handle !== "string" ||
      !validHandle(body.handle.trim())
    ) {
      return me.applyCookies(jsonPrivate({ error: "Valid member handle is required." }, { status: 400 }));
    }

    const { tokenHash } = createInviteTokenPair();

    const { data, error } = await me.supabase.rpc("create_circle_invitation", {
      p_circle_id: circleId.trim(),
      p_invitee_handle: body.handle.trim(),
      p_token_hash: tokenHash,
    });

    if (error) {
      const msg = error.message || "";
      if (error.code === "23505" || /duplicate/i.test(msg)) {
        return me.applyCookies(
          jsonPrivate({ error: "This member already has a pending invitation." }, { status: 409 }),
        );
      }
      if (/forbidden/i.test(msg)) return me.applyCookies(jsonPrivate({ error: msg }, { status: 403 }));
      if (/full|already in the circle/i.test(msg)) {
        return me.applyCookies(jsonPrivate({ error: msg }, { status: 409 }));
      }
      if (/cannot invite|cannot be invited/i.test(msg)) {
        return me.applyCookies(jsonPrivate({ error: msg }, { status: 400 }));
      }
      if (/no active member|not found/i.test(msg)) {
        return me.applyCookies(jsonPrivate({ error: msg }, { status: 404 }));
      }
      return me.applyCookies(failPrivate());
    }

    return me.applyCookies(jsonPrivate({ invitation: data }, { status: 201 }));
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
    const invitationId = new URL(request.url).searchParams.get("invitationId");
    if (!isValidUuid(circleId) || !isValidUuid(invitationId)) {
      return me.applyCookies(jsonPrivate({ error: "Valid circle and invitation ids are required." }, { status: 400 }));
    }

    const rl = await checkRateLimit(`circle-invite-revoke:${me.id}`, 40, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many requests. Please wait a moment." }, { status: 429 }),
      );
    }

    const { data, error } = await me.supabase.rpc("revoke_circle_invitation", {
      p_circle_id: circleId.trim(),
      p_invitation_id: invitationId.trim(),
    });

    if (error) {
      if (/forbidden/i.test(error.message || "")) {
        return me.applyCookies(jsonPrivate({ error: error.message }, { status: 403 }));
      }
      return me.applyCookies(failPrivate());
    }

    if (data !== true) {
      return me.applyCookies(jsonPrivate({ error: "Pending invitation not found." }, { status: 404 }));
    }

    return me.applyCookies(jsonPrivate({ ok: true }));
  } catch {
    return failPrivate();
  }
}
