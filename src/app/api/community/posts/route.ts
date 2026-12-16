import {
  isValidPostType,
  isValidTopic,
  isValidUuid,
  validatePostInput,
  type CommunityPostType,
  type CommunityReactionType,
  type CommunityTopicSlug,
  type ContentStatus,
} from "@/lib/community/constants";
import {
  authorizeCommunityUser,
  COMMUNITY_GUIDELINES_POST_CONFIRM_VERSION,
  emptyReactionCounts,
  failPrivate,
  hasOnlyAllowedKeys,
  hasPostGuidelinesConfirmation,
  isEditedTimestamp,
  isRecord,
  jsonPrivate,
  type CommunityPostDTO,
  type ReactionCounts,
} from "@/lib/community/server";
import { checkRateLimit, RATE_LIMIT_UNAVAILABLE_MESSAGE } from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/supabase/origin";

export const dynamic = "force-dynamic";

const DEFAULT_PAGE_LIMIT = 15;
const MAX_PAGE_LIMIT = 30;

type FeedRpcRow = {
  id: string;
  author_handle: string;
  is_own: boolean;
  topic: CommunityTopicSlug;
  post_type: CommunityPostType;
  content: string;
  content_warning: string | null;
  status: ContentStatus;
  created_at: string;
  updated_at: string;
  reaction_counts: Partial<ReactionCounts> | null;
  viewer_reaction: CommunityReactionType | null;
  comment_count: number;
};

type InsertedPostRow = {
  id: string;
  topic: CommunityTopicSlug;
  post_type: CommunityPostType;
  content: string;
  content_warning: string | null;
  status: ContentStatus;
  created_at: string;
  updated_at: string;
};

function normalizeCounts(raw: Partial<ReactionCounts> | null | undefined): ReactionCounts {
  const base = emptyReactionCounts();
  if (!raw) return base;
  for (const key of Object.keys(base) as Array<keyof ReactionCounts>) {
    const v = raw[key];
    if (typeof v === "number" && Number.isFinite(v)) {
      base[key] = v;
    }
  }
  return base;
}

function rpcRowToPostDTO(row: FeedRpcRow): CommunityPostDTO {
  return {
    id: row.id,
    authorHandle: row.author_handle || "kalma_member",
    isOwn: Boolean(row.is_own),
    topic: row.topic,
    postType: row.post_type,
    content: row.content,
    contentWarning: row.content_warning,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    edited: isEditedTimestamp(row.created_at, row.updated_at),
    reactionCounts: normalizeCounts(row.reaction_counts),
    viewerReaction: row.viewer_reaction ?? null,
    commentCount: typeof row.comment_count === "number" ? row.comment_count : 0,
  };
}

export async function GET(request: Request) {
  try {
    const me = await authorizeCommunityUser(request);
    if (!me.ok) return me.error;

    const rl = await checkRateLimit(`community-read:${me.id}`, 240, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many community requests. Please wait a moment." }, { status: 429 }),
      );
    }

    const url = new URL(request.url);
    const singleId = url.searchParams.get("id");

    if (singleId !== null) {
      if (!isValidUuid(singleId)) {
        return me.applyCookies(jsonPrivate({ error: "Invalid post id." }, { status: 400 }));
      }

      const { data, error } = await me.supabase.rpc("get_community_posts_feed", {
        p_topic: null,
        p_post_type: null,
        p_limit: 1,
        p_offset: 0,
        p_post_id: singleId.trim(),
      });

      if (error) return me.applyCookies(failPrivate());
      const rows = (Array.isArray(data) ? data : []) as FeedRpcRow[];
      if (rows.length === 0) {
        return me.applyCookies(jsonPrivate({ error: "This post is unavailable." }, { status: 404 }));
      }

      return me.applyCookies(
        jsonPrivate({
          post: rpcRowToPostDTO(rows[0]),
        }),
      );
    }

    const topicParam = url.searchParams.get("topic");
    const postTypeParam = url.searchParams.get("postType");
    if (topicParam !== null && topicParam !== "" && topicParam !== "all" && !isValidTopic(topicParam)) {
      return me.applyCookies(jsonPrivate({ error: "Invalid topic filter." }, { status: 400 }));
    }
    if (postTypeParam !== null && postTypeParam !== "" && postTypeParam !== "all" && !isValidPostType(postTypeParam)) {
      return me.applyCookies(jsonPrivate({ error: "Invalid post category filter." }, { status: 400 }));
    }

    const rawLimit = url.searchParams.get("limit");
    const rawOffset = url.searchParams.get("offset");
    const limit = rawLimit ? Number(rawLimit) : DEFAULT_PAGE_LIMIT;
    const offset = rawOffset ? Number(rawOffset) : 0;

    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_LIMIT || !Number.isInteger(offset) || offset < 0) {
      return me.applyCookies(jsonPrivate({ error: "Invalid pagination parameters." }, { status: 400 }));
    }

    const [feedRes, guidelinesConfirmed] = await Promise.all([
      me.supabase.rpc("get_community_posts_feed", {
        p_topic: topicParam && topicParam !== "all" ? topicParam : null,
        p_post_type: postTypeParam && postTypeParam !== "all" ? postTypeParam : null,
        p_limit: limit + 1,
        p_offset: offset,
        p_post_id: null,
      }),
      hasPostGuidelinesConfirmation(me.supabase, me.id),
    ]);

    if (feedRes.error) return me.applyCookies(failPrivate());

    const rows = (Array.isArray(feedRes.data) ? feedRes.data : []) as FeedRpcRow[];
    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;

    return me.applyCookies(
      jsonPrivate({
        posts: pageRows.map(rpcRowToPostDTO),
        hasMore,
        guidelinesConfirmed,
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

    const rl = await checkRateLimit(`community-post:${me.id}`, 20, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Please pause a bit before sharing another post." }, { status: 429 }),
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
      !hasOnlyAllowedKeys(body, ["topic", "postType", "content", "contentWarning", "guidelinesConfirmed"])
    ) {
      return me.applyCookies(jsonPrivate({ error: "Invalid post payload." }, { status: 400 }));
    }

    const validated = validatePostInput(body);
    if (!validated.ok) {
      return me.applyCookies(jsonPrivate({ error: validated.error }, { status: 400 }));
    }

    const alreadyConfirmed = await hasPostGuidelinesConfirmation(me.supabase, me.id);
    if (!alreadyConfirmed) {
      if (body.guidelinesConfirmed !== true) {
        return me.applyCookies(
          jsonPrivate(
            { error: "Please confirm the Community Guidelines reminder before sharing your first post." },
            { status: 400 },
          ),
        );
      }

      const { error: consentError } = await me.supabase.from("user_consents").insert({
        user_id: me.id,
        policy_type: "community_guidelines",
        policy_version: COMMUNITY_GUIDELINES_POST_CONFIRM_VERSION,
      });

      if (consentError) {
        return me.applyCookies(failPrivate(500, "Unable to record guidelines confirmation."));
      }
    }

    const { data, error } = await me.supabase
      .from("community_posts")
      .insert({
        author_id: me.id,
        topic: validated.topic,
        post_type: validated.postType,
        content: validated.content,
        content_warning: validated.contentWarning,
        status: "approved",
      })
      .select("id, topic, post_type, content, content_warning, status, created_at, updated_at")
      .single();

    if (error || !data) {
      return me.applyCookies(failPrivate());
    }

    const row = data as InsertedPostRow;
    const post: CommunityPostDTO = {
      id: row.id,
      authorHandle: me.handle,
      isOwn: true,
      topic: row.topic,
      postType: row.post_type,
      content: row.content,
      contentWarning: row.content_warning,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      edited: isEditedTimestamp(row.created_at, row.updated_at),
      reactionCounts: emptyReactionCounts(),
      viewerReaction: null,
      commentCount: 0,
    };

    return me.applyCookies(
      jsonPrivate(
        {
          post,
          guidelinesConfirmed: true,
        },
        { status: 201 },
      ),
    );
  } catch {
    return failPrivate();
  }
}

export async function PATCH(request: Request) {
  if (!verifySameOrigin(request)) {
    return jsonPrivate({ error: "Invalid request origin." }, { status: 403 });
  }

  try {
    const me = await authorizeCommunityUser(request);
    if (!me.ok) return me.error;

    const rl = await checkRateLimit(`community-post-edit:${me.id}`, 40, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many post updates. Please wait a moment." }, { status: 429 }),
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
      !hasOnlyAllowedKeys(body, ["id", "topic", "postType", "content", "contentWarning"])
    ) {
      return me.applyCookies(jsonPrivate({ error: "Invalid post update payload." }, { status: 400 }));
    }

    if (!isValidUuid(body.id)) {
      return me.applyCookies(jsonPrivate({ error: "Valid post id is required." }, { status: 400 }));
    }

    const validated = validatePostInput(body);
    if (!validated.ok) {
      return me.applyCookies(jsonPrivate({ error: validated.error }, { status: 400 }));
    }

    const postId = body.id.trim();
    const { data: updated, error: updateError } = await me.supabase
      .from("community_posts")
      .update({
        topic: validated.topic,
        post_type: validated.postType,
        content: validated.content,
        content_warning: validated.contentWarning,
      })
      .eq("id", postId)
      .eq("status", "approved")
      .is("deleted_at", null)
      .select("id")
      .maybeSingle();

    if (updateError) return me.applyCookies(failPrivate());
    if (!updated) {
      return me.applyCookies(jsonPrivate({ error: "Post not found or cannot be edited." }, { status: 404 }));
    }

    const { data: feedData, error: feedError } = await me.supabase.rpc("get_community_posts_feed", {
      p_topic: null,
      p_post_type: null,
      p_limit: 1,
      p_offset: 0,
      p_post_id: postId,
    });

    if (feedError || !Array.isArray(feedData) || feedData.length === 0) {
      return me.applyCookies(failPrivate());
    }

    return me.applyCookies(
      jsonPrivate({
        post: rpcRowToPostDTO(feedData[0] as FeedRpcRow),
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

    const rl = await checkRateLimit(`community-post-delete:${me.id}`, 30, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many delete requests. Please wait a moment." }, { status: 429 }),
      );
    }

    const id = new URL(request.url).searchParams.get("id");
    if (!isValidUuid(id)) {
      return me.applyCookies(jsonPrivate({ error: "Valid post id is required." }, { status: 400 }));
    }

    const postId = id.trim();
    const { data, error } = await me.supabase
      .from("community_posts")
      .update({
        status: "deleted",
        deleted_at: new Date().toISOString(),
        content: "",
        content_warning: null,
      })
      .eq("id", postId)
      .eq("status", "approved")
      .is("deleted_at", null)
      .select("id");

    if (error) return me.applyCookies(failPrivate());
    if (!data || data.length === 0) {
      return me.applyCookies(jsonPrivate({ error: "Post not found or already deleted." }, { status: 404 }));
    }

    return me.applyCookies(jsonPrivate({ ok: true, id: postId }));
  } catch {
    return failPrivate();
  }
}
