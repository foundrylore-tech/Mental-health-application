import { isValidReactionType, isValidUuid } from "@/lib/community/constants";
import {
  authorizeCommunityUser,
  buildReactionSummary,
  emptyReactionCounts,
  failPrivate,
  hasOnlyAllowedKeys,
  isRecord,
  jsonPrivate,
} from "@/lib/community/server";
import { allowRateLimit } from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/supabase/origin";

export const dynamic = "force-dynamic";

async function loadPostReactionSummary(
  supabase: Awaited<ReturnType<typeof import("@/lib/supabase/server").createSupabaseRouteClient>>["supabase"],
  postId: string,
  viewerId: string,
) {
  const { data, error } = await supabase
    .from("community_reactions")
    .select("post_id, user_id, reaction_type")
    .eq("post_id", postId);

  if (error) {
    return { ok: false as const };
  }

  const { countsByPost, viewerByPost } = buildReactionSummary(
    (data ?? []) as Array<{ post_id: string; user_id: string; reaction_type: string }>,
    viewerId,
  );

  return {
    ok: true as const,
    reactionCounts: countsByPost.get(postId) ?? emptyReactionCounts(),
    viewerReaction: viewerByPost.get(postId) ?? null,
  };
}

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return jsonPrivate({ error: "Invalid request origin." }, { status: 403 });
  }

  try {
    const me = await authorizeCommunityUser(request);
    if (!me.ok) return me.error;

    if (!(await allowRateLimit(`community-reaction:${me.id}`, 90, 3600))) {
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

    const { data: postRow, error: postError } = await me.supabase
      .from("community_posts")
      .select("id")
      .eq("id", postId)
      .eq("status", "approved")
      .is("deleted_at", null)
      .maybeSingle();

    if (postError) return me.applyCookies(failPrivate());
    if (!postRow) {
      return me.applyCookies(jsonPrivate({ error: "This post is unavailable." }, { status: 404 }));
    }

    if (body.reactionType === null) {
      const { error: deleteError } = await me.supabase
        .from("community_reactions")
        .delete()
        .eq("post_id", postId)
        .eq("user_id", me.id);
      if (deleteError) return me.applyCookies(failPrivate());
    } else {
      const { error: upsertError } = await me.supabase
        .from("community_reactions")
        .upsert(
          {
            post_id: postId,
            user_id: me.id,
            reaction_type: body.reactionType,
          },
          { onConflict: "post_id,user_id" },
        );

      if (upsertError) {
        const status = upsertError.code === "42501" ? 403 : 500;
        const msg = status === 403 ? "Cannot react to this post." : "Unable to save reaction.";
        return me.applyCookies(failPrivate(status, msg));
      }
    }

    const summary = await loadPostReactionSummary(me.supabase, postId, me.id);
    if (!summary.ok) return me.applyCookies(failPrivate());

    return me.applyCookies(
      jsonPrivate({
        postId,
        reactionCounts: summary.reactionCounts,
        viewerReaction: summary.viewerReaction,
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

    if (!(await allowRateLimit(`community-reaction:${me.id}`, 90, 3600))) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many reaction updates. Please wait a moment." }, { status: 429 }),
      );
    }

    const postId = new URL(request.url).searchParams.get("postId");
    if (!isValidUuid(postId)) {
      return me.applyCookies(jsonPrivate({ error: "Valid post id is required." }, { status: 400 }));
    }

    const normalizedPostId = postId.trim();
    const { error } = await me.supabase
      .from("community_reactions")
      .delete()
      .eq("post_id", normalizedPostId)
      .eq("user_id", me.id);

    if (error) return me.applyCookies(failPrivate());

    const summary = await loadPostReactionSummary(me.supabase, normalizedPostId, me.id);
    if (!summary.ok) return me.applyCookies(failPrivate());

    return me.applyCookies(
      jsonPrivate({
        postId: normalizedPostId,
        reactionCounts: summary.reactionCounts,
        viewerReaction: summary.viewerReaction,
      }),
    );
  } catch {
    return failPrivate();
  }
}
