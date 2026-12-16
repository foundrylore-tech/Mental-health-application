import { isValidUuid } from "@/lib/community/constants";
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
  validateCircleCommentInput,
  type CircleContentStatus,
  type CircleMemberRole,
} from "@/lib/support-circles/constants";
import type { CircleCommentDTO } from "@/lib/support-circles/server";

export const dynamic = "force-dynamic";

const DEFAULT_COMMENT_LIMIT = 20;
const MAX_COMMENT_LIMIT = 50;

type CircleCommentRpcRow = {
  id: string;
  circle_id: string;
  post_id: string;
  author_handle: string;
  author_circle_role: CircleMemberRole;
  is_own: boolean;
  content: string;
  status: CircleContentStatus;
  created_at: string;
  updated_at: string;
};

type InsertedCommentRow = {
  id: string;
  circle_id: string;
  post_id: string;
  content: string;
  status: CircleContentStatus;
  created_at: string;
  updated_at: string;
};

function rpcRowToCommentDTO(row: CircleCommentRpcRow): CircleCommentDTO {
  return {
    id: row.id,
    circleId: row.circle_id,
    postId: row.post_id,
    authorHandle: row.author_handle || "kalma_member",
    authorCircleRole: row.author_circle_role || "member",
    isOwn: Boolean(row.is_own),
    content: row.content,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    edited: isEditedTimestamp(row.created_at, row.updated_at),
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
    const url = new URL(request.url);
    const postId = url.searchParams.get("postId");
    if (!isValidUuid(circleId) || !isValidUuid(postId)) {
      return me.applyCookies(jsonPrivate({ error: "Valid circle and post ids are required." }, { status: 400 }));
    }

    const rl = await checkRateLimit(`circle-comments-read:${me.id}`, 300, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many comment requests. Please wait a moment." }, { status: 429 }),
      );
    }

    const rawLimit = url.searchParams.get("limit");
    const rawOffset = url.searchParams.get("offset");
    const limit = rawLimit ? Number(rawLimit) : DEFAULT_COMMENT_LIMIT;
    const offset = rawOffset ? Number(rawOffset) : 0;

    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_COMMENT_LIMIT || !Number.isInteger(offset) || offset < 0) {
      return me.applyCookies(jsonPrivate({ error: "Invalid pagination parameters." }, { status: 400 }));
    }

    const normalizedCircleId = circleId.trim();
    const { data: activeMember, error: memberErr } = await me.supabase.rpc("is_circle_active_member", {
      p_circle_id: normalizedCircleId,
    });
    if (memberErr) return me.applyCookies(failPrivate());
    if (activeMember !== true) {
      return me.applyCookies(
        jsonPrivate({ error: "Only active circle members can read replies." }, { status: 403 }),
      );
    }

    const { data, error } = await me.supabase.rpc("get_circle_comments_page", {
      p_circle_id: normalizedCircleId,
      p_post_id: postId.trim(),
      p_limit: limit + 1,
      p_offset: offset,
    });

    if (error) return me.applyCookies(failPrivate());

    const rows = (Array.isArray(data) ? data : []) as CircleCommentRpcRow[];
    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;

    return me.applyCookies(
      jsonPrivate({
        comments: pageRows.map(rpcRowToCommentDTO),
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

    const rl = await checkRateLimit(`circle-comment-create:${me.id}`, 45, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Please pause a bit before replying again." }, { status: 429 }),
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return me.applyCookies(jsonPrivate({ error: "Invalid JSON." }, { status: 400 }));
    }

    if (!isRecord(body) || !hasOnlyAllowedKeys(body, ["postId", "content"]) || !isValidUuid(body.postId)) {
      return me.applyCookies(jsonPrivate({ error: "Invalid comment payload." }, { status: 400 }));
    }

    const validated = validateCircleCommentInput(body.content);
    if (!validated.ok) {
      return me.applyCookies(jsonPrivate({ error: validated.error }, { status: 400 }));
    }

    const normalizedCircleId = circleId.trim();
    const postId = body.postId.trim();

    const { data: postRow, error: postError } = await me.supabase
      .from("support_circle_posts")
      .select("id")
      .eq("id", postId)
      .eq("circle_id", normalizedCircleId)
      .eq("status", "approved")
      .is("deleted_at", null)
      .maybeSingle();

    if (postError) return me.applyCookies(failPrivate());
    if (!postRow) {
      return me.applyCookies(
        jsonPrivate({ error: "Cannot comment on a post that is unavailable." }, { status: 404 }),
      );
    }

    const { data, error } = await me.supabase
      .from("support_circle_comments")
      .insert({
        circle_id: normalizedCircleId,
        post_id: postId,
        author_id: me.id,
        content: validated.content,
        status: "approved",
      })
      .select("id, circle_id, post_id, content, status, created_at, updated_at")
      .single();

    if (error || !data) {
      const status = error?.code === "42501" ? 403 : 500;
      return me.applyCookies(
        failPrivate(status, status === 403 ? "Cannot comment on this circle post." : "Unable to save reply."),
      );
    }

    const row = data as InsertedCommentRow;
    const comment: CircleCommentDTO = {
      id: row.id,
      circleId: row.circle_id,
      postId: row.post_id,
      authorHandle: me.handle,
      authorCircleRole: "member",
      isOwn: true,
      content: row.content,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      edited: isEditedTimestamp(row.created_at, row.updated_at),
    };

    return me.applyCookies(jsonPrivate({ comment }, { status: 201 }));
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

    const rl = await checkRateLimit(`circle-comment-edit:${me.id}`, 60, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many comment updates. Please wait a moment." }, { status: 429 }),
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return me.applyCookies(jsonPrivate({ error: "Invalid JSON." }, { status: 400 }));
    }

    if (!isRecord(body) || !hasOnlyAllowedKeys(body, ["id", "content"]) || !isValidUuid(body.id)) {
      return me.applyCookies(jsonPrivate({ error: "Invalid comment update payload." }, { status: 400 }));
    }

    const validated = validateCircleCommentInput(body.content);
    if (!validated.ok) {
      return me.applyCookies(jsonPrivate({ error: validated.error }, { status: 400 }));
    }

    const { data, error } = await me.supabase
      .from("support_circle_comments")
      .update({ content: validated.content })
      .eq("id", body.id.trim())
      .eq("circle_id", circleId.trim())
      .eq("status", "approved")
      .is("deleted_at", null)
      .select("id, circle_id, post_id, content, status, created_at, updated_at")
      .maybeSingle();

    if (error) return me.applyCookies(failPrivate());
    if (!data) {
      return me.applyCookies(jsonPrivate({ error: "Reply not found or cannot be edited." }, { status: 404 }));
    }

    const row = data as InsertedCommentRow;
    const comment: CircleCommentDTO = {
      id: row.id,
      circleId: row.circle_id,
      postId: row.post_id,
      authorHandle: me.handle,
      authorCircleRole: "member",
      isOwn: true,
      content: row.content,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      edited: isEditedTimestamp(row.created_at, row.updated_at),
    };

    return me.applyCookies(jsonPrivate({ comment }));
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
    const commentId = new URL(request.url).searchParams.get("id");
    if (!isValidUuid(circleId) || !isValidUuid(commentId)) {
      return me.applyCookies(jsonPrivate({ error: "Valid circle and reply ids are required." }, { status: 400 }));
    }

    const rl = await checkRateLimit(`circle-comment-delete:${me.id}`, 40, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many delete requests. Please wait a moment." }, { status: 429 }),
      );
    }

    const normalizedCommentId = commentId.trim();
    const { data, error } = await me.supabase
      .from("support_circle_comments")
      .update({
        status: "deleted",
        deleted_at: new Date().toISOString(),
        content: "",
      })
      .eq("id", normalizedCommentId)
      .eq("circle_id", circleId.trim())
      .eq("status", "approved")
      .is("deleted_at", null)
      .select("id");

    if (error) return me.applyCookies(failPrivate());
    if (!data || data.length === 0) {
      return me.applyCookies(jsonPrivate({ error: "Reply not found or already deleted." }, { status: 404 }));
    }

    return me.applyCookies(jsonPrivate({ ok: true, id: normalizedCommentId }));
  } catch {
    return failPrivate();
  }
}
