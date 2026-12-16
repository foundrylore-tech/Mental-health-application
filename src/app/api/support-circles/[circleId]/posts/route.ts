import { isValidUuid, type CommunityPostType } from "@/lib/community/constants";
import {
  authorizeCommunityUser,
  failPrivate,
  hasOnlyAllowedKeys,
  isEditedTimestamp,
  isRecord,
  jsonPrivate,
} from "@/lib/community/server";
import { checkRateLimit, RATE_LIMIT_UNAVAILABLE_MESSAGE } from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/supabase/origin";
import {
  isValidCirclePostType,
  validateCirclePostInput,
  type CircleContentStatus,
  type CircleMemberRole,
} from "@/lib/support-circles/constants";
import type { CirclePostDTO } from "@/lib/support-circles/server";

export const dynamic = "force-dynamic";

const DEFAULT_PAGE_LIMIT = 15;
const MAX_PAGE_LIMIT = 30;

type CirclePostRpcRow = {
  id: string;
  circle_id: string;
  author_handle: string;
  author_circle_role: CircleMemberRole;
  is_own: boolean;
  post_type: CommunityPostType;
  content: string;
  content_warning: string | null;
  status: CircleContentStatus;
  created_at: string;
  updated_at: string;
  comment_count: number;
};

function rpcRowToCirclePostDTO(row: CirclePostRpcRow): CirclePostDTO {
  return {
    id: row.id,
    circleId: row.circle_id,
    authorHandle: row.author_handle || "kalma_member",
    authorCircleRole: row.author_circle_role || "member",
    isOwn: Boolean(row.is_own),
    postType: row.post_type,
    content: row.content,
    contentWarning: row.content_warning,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    edited: isEditedTimestamp(row.created_at, row.updated_at),
    commentCount: typeof row.comment_count === "number" ? row.comment_count : 0,
  };
}

export async function GET(
  request: Request,
  context: { params: Promise<{ circleId: string }> },
) {
  try {
    const me = await authorizeCommunityUser(request);
    if (!me.ok) return me.error;

    const { circleId } = await context.params;
    if (!isValidUuid(circleId)) {
      return me.applyCookies(jsonPrivate({ error: "Invalid support circle id." }, { status: 400 }));
    }

    const rl = await checkRateLimit(`circle-posts-read:${me.id}`, 300, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many requests. Please wait a moment." }, { status: 429 }),
      );
    }

    const normalizedCircleId = circleId.trim();
    const { data: activeMember, error: memberErr } = await me.supabase.rpc("is_circle_active_member", {
      p_circle_id: normalizedCircleId,
    });
    if (memberErr) return me.applyCookies(failPrivate());
    if (activeMember !== true) {
      return me.applyCookies(
        jsonPrivate({ error: "Only active members of this circle can view discussions." }, { status: 403 }),
      );
    }

    const url = new URL(request.url);
    const postTypeParam = url.searchParams.get("postType");
    if (
      postTypeParam !== null &&
      postTypeParam !== "" &&
      postTypeParam !== "all" &&
      !isValidCirclePostType(postTypeParam)
    ) {
      return me.applyCookies(jsonPrivate({ error: "Invalid post category filter." }, { status: 400 }));
    }

    const rawLimit = url.searchParams.get("limit");
    const rawOffset = url.searchParams.get("offset");
    const limit = rawLimit ? Number(rawLimit) : DEFAULT_PAGE_LIMIT;
    const offset = rawOffset ? Number(rawOffset) : 0;

    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_LIMIT || !Number.isInteger(offset) || offset < 0) {
      return me.applyCookies(jsonPrivate({ error: "Invalid pagination parameters." }, { status: 400 }));
    }

    const { data, error } = await me.supabase.rpc("get_circle_posts_feed", {
      p_circle_id: normalizedCircleId,
      p_post_type: postTypeParam && postTypeParam !== "all" ? postTypeParam : null,
      p_limit: limit + 1,
      p_offset: offset,
      p_post_id: null,
    });

    if (error) return me.applyCookies(failPrivate());

    const rows = (Array.isArray(data) ? data : []) as CirclePostRpcRow[];
    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;

    return me.applyCookies(
      jsonPrivate({
        posts: pageRows.map(rpcRowToCirclePostDTO),
        hasMore,
      }),
    );
  } catch {
    return failPrivate();
  }
}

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

    const rl = await checkRateLimit(`circle-post-create:${me.id}`, 30, 3600);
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
      !hasOnlyAllowedKeys(body, ["postType", "content", "contentWarning", "acceptGuidelines"])
    ) {
      return me.applyCookies(jsonPrivate({ error: "Invalid post payload." }, { status: 400 }));
    }

    const validated = validateCirclePostInput(body);
    if (!validated.ok) {
      return me.applyCookies(jsonPrivate({ error: validated.error }, { status: 400 }));
    }

    const { data, error } = await me.supabase.rpc("create_circle_post", {
      p_circle_id: circleId.trim(),
      p_post_type: validated.postType,
      p_content: validated.content,
      p_content_warning: validated.contentWarning,
      p_accept_guidelines: body.acceptGuidelines === true,
    });

    if (error) {
      const msg = error.message || "";
      if (/forbidden/i.test(msg)) return me.applyCookies(jsonPrivate({ error: msg }, { status: 403 }));
      if (/archived/i.test(msg)) return me.applyCookies(jsonPrivate({ error: msg }, { status: 409 }));
      if (/guidelines/i.test(msg)) return me.applyCookies(jsonPrivate({ error: msg }, { status: 400 }));
      return me.applyCookies(failPrivate());
    }

    const rows = (Array.isArray(data) ? data : [data]) as CirclePostRpcRow[];
    if (!rows[0]) return me.applyCookies(failPrivate());

    return me.applyCookies(jsonPrivate({ post: rpcRowToCirclePostDTO(rows[0]) }, { status: 201 }));
  } catch {
    return failPrivate();
  }
}

export async function PATCH(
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

    const rl = await checkRateLimit(`circle-post-edit:${me.id}`, 40, 3600);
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
      !hasOnlyAllowedKeys(body, ["id", "postType", "content", "contentWarning"]) ||
      !isValidUuid(body.id)
    ) {
      return me.applyCookies(jsonPrivate({ error: "Invalid post update payload." }, { status: 400 }));
    }

    const validated = validateCirclePostInput(body);
    if (!validated.ok) {
      return me.applyCookies(jsonPrivate({ error: validated.error }, { status: 400 }));
    }

    const normalizedCircleId = circleId.trim();
    const postId = body.id.trim();

    const { data: updated, error: updateError } = await me.supabase
      .from("support_circle_posts")
      .update({
        post_type: validated.postType,
        content: validated.content,
        content_warning: validated.contentWarning,
      })
      .eq("id", postId)
      .eq("circle_id", normalizedCircleId)
      .eq("status", "approved")
      .is("deleted_at", null)
      .select("id")
      .maybeSingle();

    if (updateError) return me.applyCookies(failPrivate());
    if (!updated) {
      return me.applyCookies(jsonPrivate({ error: "Post not found or cannot be edited." }, { status: 404 }));
    }

    const { data: feedData, error: feedError } = await me.supabase.rpc("get_circle_posts_feed", {
      p_circle_id: normalizedCircleId,
      p_post_type: null,
      p_limit: 1,
      p_offset: 0,
      p_post_id: postId,
    });

    if (feedError || !Array.isArray(feedData) || feedData.length === 0) {
      return me.applyCookies(failPrivate());
    }

    return me.applyCookies(
      jsonPrivate({ post: rpcRowToCirclePostDTO(feedData[0] as CirclePostRpcRow) }),
    );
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
    const postId = new URL(request.url).searchParams.get("id");
    if (!isValidUuid(circleId) || !isValidUuid(postId)) {
      return me.applyCookies(jsonPrivate({ error: "Valid circle and post ids are required." }, { status: 400 }));
    }

    const rl = await checkRateLimit(`circle-post-delete:${me.id}`, 40, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many delete requests. Please wait a moment." }, { status: 429 }),
      );
    }

    const normalizedCircleId = circleId.trim();
    const normalizedPostId = postId.trim();

    const { data, error } = await me.supabase
      .from("support_circle_posts")
      .update({
        status: "deleted",
        deleted_at: new Date().toISOString(),
        content: "",
        content_warning: null,
      })
      .eq("id", normalizedPostId)
      .eq("circle_id", normalizedCircleId)
      .eq("status", "approved")
      .is("deleted_at", null)
      .select("id");

    if (error) return me.applyCookies(failPrivate());
    if (!data || data.length === 0) {
      return me.applyCookies(jsonPrivate({ error: "Post not found or already deleted." }, { status: 404 }));
    }

    return me.applyCookies(jsonPrivate({ ok: true, id: normalizedPostId }));
  } catch {
    return failPrivate();
  }
}
