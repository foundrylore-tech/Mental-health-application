import {
  getFeaturedChallengeForDate,
  getGentleAlternativeChallenges,
  isValidIanaTimeZone,
  resolveLocalDateString,
} from "@/lib/challenges/date";
import {
  authorizeCommunityUser,
  failPrivate,
  hasOnlyAllowedKeys,
  isRecord,
  jsonPrivate,
} from "@/lib/community/server";
import { checkRateLimit, RATE_LIMIT_UNAVAILABLE_MESSAGE } from "@/lib/rate-limit";
import { getDailyChallengeById, isValidChallengeId } from "@/lib/relax/catalog";
import { verifySameOrigin } from "@/lib/supabase/origin";

export const dynamic = "force-dynamic";

const DEFAULT_TIMEZONE = "UTC";

type CompletionRow = {
  id: string;
  challenge_id: string;
  challenge_date: string;
  completed_at: string;
};

export async function GET(request: Request) {
  try {
    const me = await authorizeCommunityUser(request);
    if (!me.ok) return me.error;

    const rl = await checkRateLimit(`challenges-read:${me.id}`, 180, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many requests. Please wait a moment." }, { status: 429 }),
      );
    }

    const url = new URL(request.url);
    const rawTz = url.searchParams.get("tz");
    const timeZone = rawTz ? rawTz.trim() : DEFAULT_TIMEZONE;

    if (!isValidIanaTimeZone(timeZone)) {
      return me.applyCookies(jsonPrivate({ error: "Invalid timezone identifier." }, { status: 400 }));
    }

    const todayDate = resolveLocalDateString(timeZone);
    const featuredChallenge = getFeaturedChallengeForDate(todayDate);
    const alternatives = getGentleAlternativeChallenges(featuredChallenge.id);

    const { data, error } = await me.supabase
      .from("daily_challenge_completions")
      .select("id, challenge_id, challenge_date, completed_at")
      .eq("user_id", me.id)
      .order("challenge_date", { ascending: false })
      .limit(30);

    if (error) {
      return me.applyCookies(failPrivate());
    }

    const rows = (data ?? []) as CompletionRow[];
    const history = rows.map((row) => {
      const meta = getDailyChallengeById(row.challenge_id);
      return {
        id: row.id,
        challengeId: row.challenge_id,
        challengeDate: row.challenge_date,
        completedAt: row.completed_at,
        title: meta?.title ?? "Daily gentle moment",
        category: meta?.category ?? "Everyday care",
      };
    });

    const todayCompletion = history.find((item) => item.challengeDate === todayDate) ?? null;

    return me.applyCookies(
      jsonPrivate({
        timeZone,
        todayDate,
        featuredChallenge,
        alternatives,
        todayCompletion,
        history,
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

    const rl = await checkRateLimit(`challenges-complete:${me.id}`, 30, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Please pause before recording another completion." }, { status: 429 }),
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return me.applyCookies(jsonPrivate({ error: "Invalid JSON." }, { status: 400 }));
    }

    if (!isRecord(body) || !hasOnlyAllowedKeys(body, ["challengeId", "timeZone"])) {
      return me.applyCookies(jsonPrivate({ error: "Invalid challenge payload." }, { status: 400 }));
    }

    if (!isValidChallengeId(body.challengeId)) {
      return me.applyCookies(jsonPrivate({ error: "Choose a valid daily challenge." }, { status: 400 }));
    }

    const rawTz = typeof body.timeZone === "string" ? body.timeZone.trim() : DEFAULT_TIMEZONE;
    if (!isValidIanaTimeZone(rawTz)) {
      return me.applyCookies(jsonPrivate({ error: "Valid IANA timezone is required." }, { status: 400 }));
    }

    const todayDate = resolveLocalDateString(rawTz);

    const { data: existing, error: existingErr } = await me.supabase
      .from("daily_challenge_completions")
      .select("id, challenge_id, challenge_date, completed_at")
      .eq("user_id", me.id)
      .eq("challenge_date", todayDate)
      .maybeSingle();

    if (existingErr) {
      return me.applyCookies(failPrivate());
    }

    if (existing) {
      const row = existing as CompletionRow;
      return me.applyCookies(
        jsonPrivate(
          {
            error: "You have already noted a gentle challenge for today. Rest is enough for today.",
            completion: {
              id: row.id,
              challengeId: row.challenge_id,
              challengeDate: row.challenge_date,
              completedAt: row.completed_at,
            },
          },
          { status: 409 },
        ),
      );
    }

    const { data, error } = await me.supabase
      .from("daily_challenge_completions")
      .insert({
        user_id: me.id,
        challenge_id: body.challengeId,
        challenge_date: todayDate,
      })
      .select("id, challenge_id, challenge_date, completed_at")
      .single();

    if (error || !data) {
      if (error?.code === "23505") {
        return me.applyCookies(
          jsonPrivate(
            { error: "You have already noted a gentle challenge for today." },
            { status: 409 },
          ),
        );
      }
      return me.applyCookies(failPrivate());
    }

    const row = data as CompletionRow;
    const meta = getDailyChallengeById(row.challenge_id);

    return me.applyCookies(
      jsonPrivate(
        {
          completion: {
            id: row.id,
            challengeId: row.challenge_id,
            challengeDate: row.challenge_date,
            completedAt: row.completed_at,
            title: meta?.title ?? "Daily gentle moment",
            category: meta?.category ?? "Everyday care",
          },
        },
        { status: 201 },
      ),
    );
  } catch {
    return failPrivate();
  }
}
