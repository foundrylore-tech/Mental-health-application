import { NextResponse } from "next/server";
import { moodValues, type MoodValue } from "@/db/modules/mood-entries";
import { isValidUuid } from "@/lib/community/constants";
import { checkRateLimit, RATE_LIMIT_UNAVAILABLE_MESSAGE } from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/supabase/origin";
import { createSupabaseRouteClient, hasSupabaseConfig } from "@/lib/supabase/server";

type MoodRow = {
  id: string;
  user_id: string;
  mood: MoodValue;
  created_at: string;
  updated_at: string;
};

function jsonPrivate(body: unknown, init?: ResponseInit) {
  const res = NextResponse.json(body, init);
  res.headers.set("Cache-Control", "private, no-store, max-age=0");
  res.headers.set("Pragma", "no-cache");
  return res;
}

function toClientEntry(row: MoodRow) {
  return {
    id: row.id,
    userId: row.user_id,
    mood: row.mood,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function owner(request: Request) {
  if (!hasSupabaseConfig()) {
    return { ok: false as const, error: jsonPrivate({ error: "Database is not configured." }, { status: 503 }) };
  }

  const { supabase, applyCookies } = await createSupabaseRouteClient(request);
  const wrapCookies = <T extends NextResponse>(res: T): T => {
    const withCookies = applyCookies(res);
    withCookies.headers.set("Cache-Control", "private, no-store, max-age=0");
    withCookies.headers.set("Pragma", "no-cache");
    return withCookies;
  };

  const { data: userData, error: authError } = await supabase.auth.getUser();
  const user = userData?.user;

  if (authError || !user) {
    return { ok: false as const, error: wrapCookies(jsonPrivate({ error: "Authentication required." }, { status: 401 })) };
  }
  if (!user.email_confirmed_at) {
    return { ok: false as const, error: wrapCookies(jsonPrivate({ error: "Verified email required." }, { status: 403 })) };
  }

  const [{ data: access }, { data: profile }] = await Promise.all([
    supabase.from("user_access").select("account_status").eq("user_id", user.id).maybeSingle(),
    supabase.from("profiles").select("onboarding_completed").eq("user_id", user.id).maybeSingle(),
  ]);

  if (!access || access.account_status !== "active") {
    return { ok: false as const, error: wrapCookies(jsonPrivate({ error: "Account unavailable." }, { status: 403 })) };
  }
  if (!profile?.onboarding_completed) {
    return { ok: false as const, error: wrapCookies(jsonPrivate({ error: "Complete onboarding first." }, { status: 403 })) };
  }

  return { ok: true as const, id: user.id, supabase, applyCookies: wrapCookies };
}

const validMood = (v: unknown): v is MoodValue =>
  typeof v === "string" && (moodValues as readonly string[]).includes(v);

const fail = () => jsonPrivate({ error: "Unable to complete this request." }, { status: 500 });

export async function GET(request: Request) {
  try {
    const me = await owner(request);
    if (!me.ok) return me.error;

    const rl = await checkRateLimit(`mood-read:${me.id}`, 120, 3600);
    if (rl.unavailable) {
      return me.applyCookies(jsonPrivate({ error: RATE_LIMIT_UNAVAILABLE_MESSAGE }, { status: 503 }));
    }
    if (rl.limited) {
      return me.applyCookies(jsonPrivate({ error: "Please wait before loading mood history again." }, { status: 429 }));
    }

    const url = new URL(request.url);
    const days = Number(url.searchParams.get("days") || 30);
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || 50)));
    const offset = Math.max(0, Number(url.searchParams.get("offset") || 0));

    if (![7, 30, 90].includes(days) || !Number.isInteger(limit) || !Number.isInteger(offset)) {
      return me.applyCookies(
        jsonPrivate({ error: "Invalid history range or pagination." }, { status: 400 }),
      );
    }

    const since = new Date(Date.now() - days * 86400000).toISOString();
    const { data, error } = await me.supabase
      .from("mood_entries")
      .select("id, user_id, mood, created_at, updated_at")
      .eq("user_id", me.id)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) return me.applyCookies(fail());

    return me.applyCookies(
      jsonPrivate({ entries: ((data ?? []) as MoodRow[]).map(toClientEntry) }),
    );
  } catch {
    return fail();
  }
}

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return jsonPrivate({ error: "Invalid request origin." }, { status: 403 });
  }
  try {
    const me = await owner(request);
    if (!me.ok) return me.error;

    const rl = await checkRateLimit(`mood:${me.id}`, 40, 3600);
    if (rl.unavailable) {
      return me.applyCookies(jsonPrivate({ error: RATE_LIMIT_UNAVAILABLE_MESSAGE }, { status: 503 }));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Please wait before checking in again." }, { status: 429 }),
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return me.applyCookies(jsonPrivate({ error: "Invalid JSON." }, { status: 400 }));
    }

    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      !validMood((body as { mood?: unknown }).mood) ||
      Object.keys(body).some((k) => k !== "mood")
    ) {
      return me.applyCookies(jsonPrivate({ error: "Choose a valid mood." }, { status: 400 }));
    }

    const { data, error } = await me.supabase
      .from("mood_entries")
      .insert({ user_id: me.id, mood: (body as { mood: MoodValue }).mood })
      .select("id, user_id, mood, created_at, updated_at")
      .single();

    if (error || !data) return me.applyCookies(fail());

    return me.applyCookies(jsonPrivate({ entry: toClientEntry(data as MoodRow) }, { status: 201 }));
  } catch {
    return fail();
  }
}

export async function PATCH(request: Request) {
  if (!verifySameOrigin(request)) {
    return jsonPrivate({ error: "Invalid request origin." }, { status: 403 });
  }
  try {
    const me = await owner(request);
    if (!me.ok) return me.error;

    const rl = await checkRateLimit(`mood-update:${me.id}`, 60, 3600);
    if (rl.unavailable) {
      return me.applyCookies(jsonPrivate({ error: RATE_LIMIT_UNAVAILABLE_MESSAGE }, { status: 503 }));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Please wait before updating more check-ins." }, { status: 429 }),
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return me.applyCookies(jsonPrivate({ error: "Invalid JSON." }, { status: 400 }));
    }

    const b = body as { id?: unknown; mood?: unknown };
    if (
      !b ||
      typeof b !== "object" ||
      Array.isArray(b) ||
      !isValidUuid(b.id) ||
      !validMood(b.mood) ||
      Object.keys(b).some((k) => !["id", "mood"].includes(k))
    ) {
      return me.applyCookies(jsonPrivate({ error: "Invalid entry or mood." }, { status: 400 }));
    }

    const { data, error } = await me.supabase
      .from("mood_entries")
      .update({ mood: b.mood, updated_at: new Date().toISOString() })
      .eq("id", b.id.trim())
      .eq("user_id", me.id)
      .select("id, user_id, mood, created_at, updated_at")
      .maybeSingle();

    if (error) return me.applyCookies(fail());
    return data
      ? me.applyCookies(jsonPrivate({ entry: toClientEntry(data as MoodRow) }))
      : me.applyCookies(jsonPrivate({ error: "Entry not found." }, { status: 404 }));
  } catch {
    return fail();
  }
}

export async function DELETE(request: Request) {
  if (!verifySameOrigin(request)) {
    return jsonPrivate({ error: "Invalid request origin." }, { status: 403 });
  }
  try {
    const me = await owner(request);
    if (!me.ok) return me.error;

    const rl = await checkRateLimit(`mood-delete:${me.id}`, 60, 3600);
    if (rl.unavailable) {
      return me.applyCookies(jsonPrivate({ error: RATE_LIMIT_UNAVAILABLE_MESSAGE }, { status: 503 }));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Please wait before deleting more check-ins." }, { status: 429 }),
      );
    }

    const id = new URL(request.url).searchParams.get("id");
    if (!isValidUuid(id)) {
      return me.applyCookies(jsonPrivate({ error: "Valid entry id required." }, { status: 400 }));
    }

    const { data, error } = await me.supabase
      .from("mood_entries")
      .delete()
      .eq("id", id.trim())
      .eq("user_id", me.id)
      .select("id");

    if (error) return me.applyCookies(fail());
    return data && data.length > 0
      ? me.applyCookies(jsonPrivate({ ok: true }))
      : me.applyCookies(jsonPrivate({ error: "Entry not found." }, { status: 404 }));
  } catch {
    return fail();
  }
}
