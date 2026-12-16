import {
  isValidUuid,
} from "@/lib/community/constants";
import {
  authorizeCommunityUser,
  failPrivate,
  hasOnlyAllowedKeys,
  isRecord,
  jsonPrivate,
} from "@/lib/community/server";
import { checkRateLimit, RATE_LIMIT_UNAVAILABLE_MESSAGE } from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/supabase/origin";
import {
  isValidCircleJoinPolicy,
  isValidCircleTopic,
  normalizeSingleLineText,
  validateCircleInput,
} from "@/lib/support-circles/constants";
import {
  mapCircleDetailRow,
  mapDirectoryRow,
  type CircleNotificationDTO,
} from "@/lib/support-circles/server";

export const dynamic = "force-dynamic";

const DEFAULT_DIRECTORY_LIMIT = 20;
const MAX_DIRECTORY_LIMIT = 40;

export async function GET(request: Request) {
  try {
    const me = await authorizeCommunityUser(request);
    if (!me.ok) return me.error;

    const rl = await checkRateLimit(`circle-directory-read:${me.id}`, 240, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many requests. Please wait a moment." }, { status: 429 }),
      );
    }

    const url = new URL(request.url);
    const topicParam = url.searchParams.get("topic");
    const joinPolicyParam = url.searchParams.get("joinPolicy");
    const searchParam = url.searchParams.get("search");

    if (topicParam !== null && topicParam !== "" && topicParam !== "all" && !isValidCircleTopic(topicParam)) {
      return me.applyCookies(jsonPrivate({ error: "Invalid topic filter." }, { status: 400 }));
    }
    if (
      joinPolicyParam !== null &&
      joinPolicyParam !== "" &&
      joinPolicyParam !== "all" &&
      !isValidCircleJoinPolicy(joinPolicyParam)
    ) {
      return me.applyCookies(jsonPrivate({ error: "Invalid join policy filter." }, { status: 400 }));
    }

    const rawLimit = url.searchParams.get("limit");
    const rawOffset = url.searchParams.get("offset");
    const limit = rawLimit ? Number(rawLimit) : DEFAULT_DIRECTORY_LIMIT;
    const offset = rawOffset ? Number(rawOffset) : 0;

    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_DIRECTORY_LIMIT || !Number.isInteger(offset) || offset < 0) {
      return me.applyCookies(jsonPrivate({ error: "Invalid pagination parameters." }, { status: 400 }));
    }

    const search = searchParam ? normalizeSingleLineText(searchParam).slice(0, 80) : null;

    const [dirRes, myRes, notifRes] = await Promise.all([
      me.supabase.rpc("get_support_circles_directory", {
        p_topic: topicParam && topicParam !== "all" ? topicParam : null,
        p_join_policy: joinPolicyParam && joinPolicyParam !== "all" ? joinPolicyParam : null,
        p_search: search && search.length > 0 ? search : null,
        p_limit: limit + 1,
        p_offset: offset,
      }),
      me.supabase.rpc("get_my_support_circles"),
      me.supabase.rpc("get_my_circle_notifications", { p_limit: 12 }),
    ]);

    if (dirRes.error || myRes.error) {
      return me.applyCookies(failPrivate());
    }

    const rawDir = (Array.isArray(dirRes.data) ? dirRes.data : []) as Array<Record<string, unknown>>;
    const hasMore = rawDir.length > limit;
    const dirRows = hasMore ? rawDir.slice(0, limit) : rawDir;
    const myRows = (Array.isArray(myRes.data) ? myRes.data : []) as Array<Record<string, unknown>>;
    const rawNotifs = (Array.isArray(notifRes.data) ? notifRes.data : []) as Array<Record<string, unknown>>;

    const notifications: CircleNotificationDTO[] = rawNotifs.map((n) => ({
      id: String(n.id),
      circleId: isValidUuid(n.circle_id) ? String(n.circle_id) : null,
      eventType: String(n.event_type),
      title: String(n.title),
      body: String(n.body),
      readAt: typeof n.read_at === "string" ? n.read_at : null,
      createdAt: String(n.created_at),
    }));

    return me.applyCookies(
      jsonPrivate({
        directory: dirRows.map(mapDirectoryRow),
        hasMore,
        myCircles: myRows.map(mapDirectoryRow),
        notifications,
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

    const rl = await checkRateLimit(`circle-create:${me.id}`, 5, 86400);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Please pause before creating another support circle." }, { status: 429 }),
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
      return me.applyCookies(jsonPrivate({ error: "Invalid support circle payload." }, { status: 400 }));
    }

    const validated = validateCircleInput(body);
    if (!validated.ok) {
      return me.applyCookies(jsonPrivate({ error: validated.error }, { status: 400 }));
    }

    const v = validated.data;
    const { data, error } = await me.supabase.rpc("create_support_circle", {
      p_name: v.name,
      p_description: v.description,
      p_guidelines: v.guidelines,
      p_topic: v.topic,
      p_visibility: v.visibility,
      p_join_policy: v.joinPolicy,
      p_theme_tone: v.themeTone ?? "lavender",
      p_member_limit: v.memberLimit ?? 12,
    });

    if (error || !data) {
      const msg = error?.message || "";
      if (/already run an active|limit reached/i.test(msg)) {
        return me.applyCookies(jsonPrivate({ error: msg }, { status: 409 }));
      }
      if (/cannot claim|required|invalid|between|invite-only/i.test(msg)) {
        return me.applyCookies(jsonPrivate({ error: msg }, { status: 400 }));
      }
      return me.applyCookies(failPrivate());
    }

    const circleId = (data as { id?: string }).id;
    if (!isValidUuid(circleId)) {
      return me.applyCookies(failPrivate());
    }

    const detailRes = await me.supabase.rpc("get_support_circle_detail", {
      p_circle_id: circleId,
    });
    const detailRow = Array.isArray(detailRes.data)
      ? (detailRes.data[0] as Record<string, unknown> | undefined)
      : undefined;

    return me.applyCookies(
      jsonPrivate(
        {
          circle: detailRow ? mapCircleDetailRow(detailRow) : { id: circleId },
        },
        { status: 201 },
      ),
    );
  } catch {
    return failPrivate();
  }
}
