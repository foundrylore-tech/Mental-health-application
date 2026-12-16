import { isValidUuid } from "@/lib/community/constants";
import {
  authorizeCommunityUser,
  failPrivate,
  hasOnlyAllowedKeys,
  isRecord,
  jsonPrivate,
} from "@/lib/community/server";
import { checkRateLimit, RATE_LIMIT_UNAVAILABLE_MESSAGE } from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/supabase/origin";
import { hashInviteToken, type CircleNotificationDTO, type ViewerCircleInvitationDTO } from "@/lib/support-circles/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const me = await authorizeCommunityUser(request);
    if (!me.ok) return me.error;

    const rl = await checkRateLimit(`circle-invites-read:${me.id}`, 120, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many requests. Please wait a moment." }, { status: 429 }),
      );
    }

    const [invRes, notifRes] = await Promise.all([
      me.supabase.rpc("get_my_circle_invitations"),
      me.supabase.rpc("get_my_circle_notifications", { p_limit: 20 }),
    ]);

    if (invRes.error || notifRes.error) {
      return me.applyCookies(failPrivate());
    }

    const invRows = (Array.isArray(invRes.data) ? invRes.data : []) as Array<Record<string, unknown>>;
    const notifRows = (Array.isArray(notifRes.data) ? notifRes.data : []) as Array<Record<string, unknown>>;

    const invitations: ViewerCircleInvitationDTO[] = invRows.map((row) => ({
      id: String(row.id),
      circleId: String(row.circle_id),
      circleName: String(row.circle_name),
      circleTopic: row.circle_topic as ViewerCircleInvitationDTO["circleTopic"],
      circleVisibility: row.circle_visibility as ViewerCircleInvitationDTO["circleVisibility"],
      inviterHandle: String(row.inviter_handle || "kalma_member"),
      status: String(row.status),
      expiresAt: String(row.expires_at),
      createdAt: String(row.created_at),
      isFull: Boolean(row.is_full),
    }));

    const notifications: CircleNotificationDTO[] = notifRows.map((row) => ({
      id: String(row.id),
      circleId: isValidUuid(row.circle_id) ? String(row.circle_id) : null,
      eventType: String(row.event_type),
      title: String(row.title),
      body: String(row.body),
      readAt: typeof row.read_at === "string" ? row.read_at : null,
      createdAt: String(row.created_at),
    }));

    return me.applyCookies(jsonPrivate({ invitations, notifications }));
  } catch {
    return failPrivate();
  }
}

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return jsonPrivate({ error: "Invalid request origin." }, { status: 403 });
  }

  try {
    const me = await authorizeCommunityUser(request);
    if (!me.ok) return me.error;

    const rl = await checkRateLimit(`circle-invites-respond:${me.id}`, 60, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many requests. Please wait a moment." }, { status: 429 }),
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

    if (body.action === "mark_notifications_read") {
      if (!hasOnlyAllowedKeys(body, ["action", "notificationId"])) {
        return me.applyCookies(jsonPrivate({ error: "Invalid notification payload." }, { status: 400 }));
      }
      let pNotifId: string | null = null;
      if (body.notificationId !== undefined && body.notificationId !== null) {
        if (!isValidUuid(body.notificationId)) {
          return me.applyCookies(jsonPrivate({ error: "Valid notification id is required." }, { status: 400 }));
        }
        pNotifId = body.notificationId.trim();
      }
      const { error } = await me.supabase.rpc("mark_circle_notifications_read", {
        p_notification_id: pNotifId,
      });
      if (error) return me.applyCookies(failPrivate());
      return me.applyCookies(jsonPrivate({ ok: true }));
    }

    if (
      !hasOnlyAllowedKeys(body, ["invitationId", "token", "decision", "acceptGuidelines"]) ||
      (body.decision !== "accept" && body.decision !== "decline")
    ) {
      return me.applyCookies(jsonPrivate({ error: "Invalid invitation response payload." }, { status: 400 }));
    }

    let pInvitationId: string | null = null;
    let pTokenHash: string | null = null;

    if (body.invitationId !== undefined && body.invitationId !== null) {
      if (!isValidUuid(body.invitationId)) {
        return me.applyCookies(jsonPrivate({ error: "Valid invitation id is required." }, { status: 400 }));
      }
      pInvitationId = body.invitationId.trim();
    } else if (typeof body.token === "string" && body.token.trim().length >= 16) {
      pTokenHash = hashInviteToken(body.token);
    } else {
      return me.applyCookies(jsonPrivate({ error: "Invitation id or token is required." }, { status: 400 }));
    }

    const { data, error } = await me.supabase.rpc("respond_circle_invitation", {
      p_invitation_id: pInvitationId,
      p_token_hash: pTokenHash,
      p_decision: body.decision,
      p_accept_guidelines: body.acceptGuidelines === true,
    });

    if (error) {
      const msg = error.message || "";
      if (/not found/i.test(msg)) return me.applyCookies(jsonPrivate({ error: msg }, { status: 404 }));
      if (/full|revoked|expired|already been responded/i.test(msg)) {
        return me.applyCookies(jsonPrivate({ error: msg }, { status: 409 }));
      }
      if (/cannot join/i.test(msg)) return me.applyCookies(jsonPrivate({ error: msg }, { status: 403 }));
      if (/guidelines/i.test(msg)) return me.applyCookies(jsonPrivate({ error: msg }, { status: 400 }));
      return me.applyCookies(failPrivate());
    }

    return me.applyCookies(jsonPrivate({ result: data }));
  } catch {
    return failPrivate();
  }
}
