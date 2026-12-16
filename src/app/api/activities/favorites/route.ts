import {
  authorizeCommunityUser,
  failPrivate,
  hasOnlyAllowedKeys,
  isRecord,
  jsonPrivate,
} from "@/lib/community/server";
import { checkRateLimit, RATE_LIMIT_UNAVAILABLE_MESSAGE } from "@/lib/rate-limit";
import { getCatalogActivity, isValidActivityId } from "@/lib/relax/catalog";
import { verifySameOrigin } from "@/lib/supabase/origin";

export const dynamic = "force-dynamic";

type FavoriteRow = {
  id: string;
  activity_id: string;
  created_at: string;
};

export async function GET(request: Request) {
  try {
    const me = await authorizeCommunityUser(request);
    if (!me.ok) return me.error;

    const rl = await checkRateLimit(`activity-fav-read:${me.id}`, 180, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many requests. Please wait a moment." }, { status: 429 }),
      );
    }

    const { data, error } = await me.supabase
      .from("user_activity_favorites")
      .select("id, activity_id, created_at")
      .eq("user_id", me.id)
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      return me.applyCookies(failPrivate());
    }

    const rows = (data ?? []) as FavoriteRow[];
    const favorites = rows
      .filter((row) => isValidActivityId(row.activity_id))
      .map((row) => ({
        id: row.id,
        activityId: row.activity_id,
        createdAt: row.created_at,
        activity: getCatalogActivity(row.activity_id),
      }));

    return me.applyCookies(
      jsonPrivate({
        favorites,
        favoriteIds: favorites.map((f) => f.activityId),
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

    const rl = await checkRateLimit(`activity-fav-write:${me.id}`, 60, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Please pause before updating favorites again." }, { status: 429 }),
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
      !hasOnlyAllowedKeys(body, ["activityId"]) ||
      !isValidActivityId(body.activityId)
    ) {
      return me.applyCookies(
        jsonPrivate({ error: "Choose a valid activity to save to favorites." }, { status: 400 }),
      );
    }

    const activityId = body.activityId;

    const { data: existing, error: existingErr } = await me.supabase
      .from("user_activity_favorites")
      .select("id, activity_id, created_at")
      .eq("user_id", me.id)
      .eq("activity_id", activityId)
      .maybeSingle();

    if (existingErr) {
      return me.applyCookies(failPrivate());
    }

    if (existing) {
      const row = existing as FavoriteRow;
      return me.applyCookies(
        jsonPrivate(
          {
            favorite: {
              id: row.id,
              activityId: row.activity_id,
              createdAt: row.created_at,
            },
            alreadySaved: true,
          },
          { status: 200 },
        ),
      );
    }

    const { data, error } = await me.supabase
      .from("user_activity_favorites")
      .insert({ user_id: me.id, activity_id: activityId })
      .select("id, activity_id, created_at")
      .single();

    if (error || !data) {
      if (error?.code === "23505") {
        return me.applyCookies(jsonPrivate({ alreadySaved: true, activityId }, { status: 200 }));
      }
      return me.applyCookies(failPrivate());
    }

    const inserted = data as FavoriteRow;
    return me.applyCookies(
      jsonPrivate(
        {
          favorite: {
            id: inserted.id,
            activityId: inserted.activity_id,
            createdAt: inserted.created_at,
          },
          alreadySaved: false,
        },
        { status: 201 },
      ),
    );
  } catch {
    return failPrivate();
  }
}

export async function DELETE(request: Request) {
  if (!verifySameOrigin(request)) {
    return jsonPrivate({ error: "Invalid request origin." }, { status: 403 });
  }

  try {
    const me = await authorizeCommunityUser(request);
    if (!me.ok) return me.error;

    const rl = await checkRateLimit(`activity-fav-write:${me.id}`, 60, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Please pause before updating favorites again." }, { status: 429 }),
      );
    }

    const url = new URL(request.url);
    const activityId = url.searchParams.get("activityId");

    if (!isValidActivityId(activityId)) {
      return me.applyCookies(jsonPrivate({ error: "Valid activityId is required." }, { status: 400 }));
    }

    const { data, error } = await me.supabase
      .from("user_activity_favorites")
      .delete()
      .eq("user_id", me.id)
      .eq("activity_id", activityId)
      .select("id");

    if (error) {
      return me.applyCookies(failPrivate());
    }

    if (!data || data.length === 0) {
      return me.applyCookies(jsonPrivate({ error: "Favorite not found." }, { status: 404 }));
    }

    return me.applyCookies(jsonPrivate({ ok: true, activityId }));
  } catch {
    return failPrivate();
  }
}
