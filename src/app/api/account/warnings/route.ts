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

export const dynamic = "force-dynamic";

type WarningRpcRow = {
  id: string;
  target_type: string;
  policy_reason: string;
  created_at: string;
  acknowledged_at: string | null;
};

export async function GET(request: Request) {
  try {
    const me = await authorizeCommunityUser(request);
    if (!me.ok) return me.error;

    const rl = await checkRateLimit(`account-warnings-read:${me.id}`, 120, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many requests. Please wait a moment." }, { status: 429 }),
      );
    }

    const { data, error } = await me.supabase.rpc("get_my_account_warnings");
    if (error) return me.applyCookies(failPrivate());

    const rows = (Array.isArray(data) ? data : []) as WarningRpcRow[];
    return me.applyCookies(
      jsonPrivate({
        warnings: rows.map((row) => ({
          id: row.id,
          targetType: row.target_type,
          policyReason: row.policy_reason,
          createdAt: row.created_at,
          acknowledgedAt: row.acknowledged_at,
        })),
      }),
    );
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

    const rl = await checkRateLimit(`account-warnings-ack:${me.id}`, 60, 3600);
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

    if (!isRecord(body) || !hasOnlyAllowedKeys(body, ["warningId"]) || !isValidUuid(body.warningId)) {
      return me.applyCookies(jsonPrivate({ error: "Valid warning id is required." }, { status: 400 }));
    }

    const warningId = body.warningId.trim();
    const { data, error } = await me.supabase.rpc("acknowledge_account_warning", {
      p_warning_id: warningId,
    });

    if (error) {
      if (/not found/i.test(error.message || "")) {
        return me.applyCookies(jsonPrivate({ error: "Warning not found." }, { status: 404 }));
      }
      return me.applyCookies(failPrivate());
    }

    return me.applyCookies(
      jsonPrivate({
        ok: true,
        warningId,
        acknowledgedAt: typeof data === "string" ? data : new Date().toISOString(),
      }),
    );
  } catch {
    return failPrivate();
  }
}
