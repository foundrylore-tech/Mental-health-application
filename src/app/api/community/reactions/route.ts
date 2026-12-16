import { isValidReactionType, isValidUuid } from "@/lib/community/constants";
import {
  authorizeCommunityUser,
  emptyReactionCounts,
  failPrivate,
  hasOnlyAllowedKeys,
  isRecord,
  jsonPrivate,
} from "@/lib/community/server";
import { checkRateLimit, RATE_LIMIT_UNAVAILABLE_MESSAGE } from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/supabase/origin";

export const dynamic = "force-dynamic";

function mapReactionError(error: { code?: string; message?: string }) {
  const msg = error.message || "";
  if (/unavailable|not found/i.test(msg)) {
    return { status: 404, message: "This post is unavailable." };
  }
  if (/forbidden/i.test(msg) || error.code === "42501") {
    return { status: 403, message: "Cannot react to this post." };
  }
  if (/invalid/i.test(msg)) {
    return { status: 400, message: "Choose a valid supportive reaction." };
  }
  return { status: 500, message: "Unable to save reaction." };
}

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return jsonPrivate({ error: "Invalid request origin." }, { status: 403 });
  }

  try {
    const me = await authorizeCommunityUser(request);
    if (!me.ok) return me.error;

    const rl = await checkRateLimit(`community-reaction:${me.id}`, 90, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many reaction updates. Please wait a moment." }, { status: 429 }),
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return me.applyCookies(jsonPrivate({ error: "Invalid JSON." }, { status: 400 }));
    }

    if (!isRecord(body) || !hasOnlyAllowedKeys(body, ["postId", "reactionType"])) {
      return me.applyCookies(jsonPrivate({ error: "Invalid reaction payload." }, { status: 400 }));
    }

    if (!isValidUuid(body.postId)) {
      return me.applyCookies(jsonPrivate({ error: "Valid post id is required." }, { status: 400 }));
    }

    const postId = body.postId.trim();
    if (body.reactionType !== null && !isValidReactionType(body.reactionType)) {
      return me.applyCookies(jsonPrivate({ error: "Choose a valid supportive reaction." }, { status: 400 }));
    }

    const { data, error } = await me.supabase.rpc("set_community_reaction", {
      p_post_id: postId,
      p_reaction_type: body.reactionType,
    });

    if (error || !data) {
      const mapped = mapReactionError(error ?? {});
      return me.applyCookies(failPrivate(mapped.status, mapped.message));
    }

    const payload = data as {
      post_id?: string;
      reaction_counts?: Record<string, number>;
      viewer_reaction?: string | null;
    };

    return me.applyCookies(
      jsonPrivate({
        postId: payload.post_id ?? postId,
        reactionCounts: payload.reaction_counts ?? emptyReactionCounts(),
        viewerReaction: payload.viewer_reaction ?? null,
      }),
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

    const rl = await checkRateLimit(`community-reaction:${me.id}`, 90, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many reaction updates. Please wait a moment." }, { status: 429 }),
      );
    }

    const postId = new URL(request.url).searchParams.get("postId");
    if (!isValidUuid(postId)) {
      return me.applyCookies(jsonPrivate({ error: "Valid post id is required." }, { status: 400 }));
    }

    const normalizedPostId = postId.trim();
    const { data, error } = await me.supabase.rpc("set_community_reaction", {
      p_post_id: normalizedPostId,
      p_reaction_type: null,
    });

    if (error || !data) {
      const mapped = mapReactionError(error ?? {});
      return me.applyCookies(failPrivate(mapped.status, mapped.message));
    }

    const payload = data as {
      post_id?: string;
      reaction_counts?: Record<string, number>;
      viewer_reaction?: string | null;
    };

    return me.applyCookies(
      jsonPrivate({
        postId: payload.post_id ?? normalizedPostId,
        reactionCounts: payload.reaction_counts ?? emptyReactionCounts(),
        viewerReaction: payload.viewer_reaction ?? null,
      }),
    );
  } catch {
    return failPrivate();
  }
}
