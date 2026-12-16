import { isValidUuid, validateCommentInput, type ContentStatus } from "@/lib/community/constants";
import {
  authorizeCommunityUser,
  failPrivate,
  hasOnlyAllowedKeys,
  isEditedTimestamp,
  isRecord,
  jsonPrivate,
  type CommunityCommentDTO,
} from "@/lib/community/server";
import { checkRateLimit, RATE_LIMIT_UNAVAILABLE_MESSAGE } from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/supabase/origin";

export const dynamic = "force-dynamic";

const DEFAULT_COMMENT_LIMIT = 20;
const MAX_COMMENT_LIMIT = 50;

type CommentRpcRow = {
  id: string;
  post_id: string;
  author_handle: string;
  is_own: boolean;
  content: string;
  status: ContentStatus;
  created_at: string;
  updated_at: string;
};

type InsertedCommentRow = {
  id: string;
  post_id: string;
  content: string;
  status: ContentStatus;
  created_at: string;
  updated_at: string;
};

function rpcRowToCommentDTO(row: CommentRpcRow): CommunityCommentDTO {
  return {
    id: row.id,
    postId: row.post_id,
    authorHandle: row.author_handle || "kalma_member",
    isOwn: Boolean(row.is_own),
    content: row.content,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    edited: isEditedTimestamp(row.created_at, row.updated_at),
  };
}

export async function GET(request: Request) {
  try {
    const me = await authorizeCommunityUser(request);
    if (!me.ok) return me.error;

    const rl = await checkRateLimit(`community-comment-read:${me.id}`, 300, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many comment requests. Please wait a moment." }, { status: 429 }),
      );
    }

    const url = new URL(request.url);
    const postId = url.searchParams.get("postId");
    if (!isValidUuid(postId)) {
      return me.applyCookies(jsonPrivate({ error: "Valid post id is required." }, { status: 400 }));
    }

    const rawLimit = url.searchParams.get("limit");
    const rawOffset = url.searchParams.get("offset");
    const limit = rawLimit ? Number(rawLimit) : DEFAULT_COMMENT_LIMIT;
    const offset = rawOffset ? Number(rawOffset) : 0;

    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_COMMENT_LIMIT || !Number.isInteger(offset) || offset < 0) {
      return me.applyCookies(jsonPrivate({ error: "Invalid pagination parameters." }, { status: 400 }));
    }

    const normalizedPostId = postId.trim();
    const { data: postRow, error: postError } = await me.supabase
      .from("community_posts")
      .select("id")
      .eq("id", normalizedPostId)
      .eq("status", "approved")
      .is("deleted_at", null)
      .maybeSingle();

    if (postError) return me.applyCookies(failPrivate());
    if (!postRow) {
      return me.applyCookies(jsonPrivate({ error: "This post is unavailable." }, { status: 404 }));
    }

    const { data, error } = await me.supabase.rpc("get_community_comments_page", {
      p_post_id: normalizedPostId,
      p_limit: limit + 1,
      p_offset: offset,
    });

    if (error) return me.applyCookies(failPrivate());

    const rows = (Array.isArray(data) ? data : []) as CommentRpcRow[];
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

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return jsonPrivate({ error: "Invalid request origin." }, { status: 403 });
  }

  try {
    const me = await authorizeCommunityUser(request);
    if (!me.ok) return me.error;

    const rl = await checkRateLimit(`community-comment:${me.id}`, 40, 3600);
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

    if (!isRecord(body) || !hasOnlyAllowedKeys(body, ["postId", "content"])) {
      return me.applyCookies(jsonPrivate({ error: "Invalid comment payload." }, { status: 400 }));
    }

    if (!isValidUuid(body.postId)) {
      return me.applyCookies(jsonPrivate({ error: "Valid post id is required." }, { status: 400 }));
    }

    const validated = validateCommentInput(body.content);
    if (!validated.ok) {
      return me.applyCookies(jsonPrivate({ error: validated.error }, { status: 400 }));
    }

    const postId = body.postId.trim();
    const { data: postRow, error: postError } = await me.supabase
      .from("community_posts")
      .select("id")
      .eq("id", postId)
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
      .from("community_comments")
      .insert({
        post_id: postId,
        author_id: me.id,
        content: validated.content,
        status: "approved",
      })
      .select("id, post_id, content, status, created_at, updated_at")
      .single();

    if (error || !data) {
      const status = error?.code === "42501" ? 403 : 500;
      const msg = status === 403 ? "Cannot comment on this post." : "Unable to post reply.";
      return me.applyCookies(failPrivate(status, msg));
    }

    const row = data as InsertedCommentRow;
    const comment: CommunityCommentDTO = {
      id: row.id,
      postId: row.post_id,
      authorHandle: me.handle,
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

export async function PATCH(request: Request) {
  if (!verifySameOrigin(request)) {
    return jsonPrivate({ error: "Invalid request origin." }, { status: 403 });
  }

  try {
    const me = await authorizeCommunityUser(request);
    if (!me.ok) return me.error;

    const rl = await checkRateLimit(`community-comment-edit:${me.id}`, 60, 3600);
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

    if (!isRecord(body) || !hasOnlyAllowedKeys(body, ["id", "content"])) {
      return me.applyCookies(jsonPrivate({ error: "Invalid comment update payload." }, { status: 400 }));
    }

    if (!isValidUuid(body.id)) {
      return me.applyCookies(jsonPrivate({ error: "Valid comment id is required." }, { status: 400 }));
    }

    const validated = validateCommentInput(body.content);
    if (!validated.ok) {
      return me.applyCookies(jsonPrivate({ error: validated.error }, { status: 400 }));
    }

    const commentId = body.id.trim();
    const { data, error } = await me.supabase
      .from("community_comments")
      .update({ content: validated.content })
      .eq("id", commentId)
      .eq("status", "approved")
      .is("deleted_at", null)
      .select("id, post_id, content, status, created_at, updated_at")
      .maybeSingle();

    if (error) return me.applyCookies(failPrivate());
    if (!data) {
      return me.applyCookies(jsonPrivate({ error: "Comment not found or cannot be edited." }, { status: 404 }));
    }

    const row = data as InsertedCommentRow;
    const comment: CommunityCommentDTO = {
      id: row.id,
      postId: row.post_id,
      authorHandle: me.handle,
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

export async function DELETE(request: Request) {
  if (!verifySameOrigin(request)) {
    return jsonPrivate({ error: "Invalid request origin." }, { status: 403 });
  }

  try {
    const me = await authorizeCommunityUser(request);
    if (!me.ok) return me.error;

    const rl = await checkRateLimit(`community-comment-delete:${me.id}`, 40, 3600);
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
      return me.applyCookies(jsonPrivate({ error: "Valid comment id is required." }, { status: 400 }));
    }

    const commentId = id.trim();
    const { data, error } = await me.supabase
      .from("community_comments")
      .update({
        status: "deleted",
        deleted_at: new Date().toISOString(),
        content: "",
      })
      .eq("id", commentId)
      .eq("status", "approved")
      .is("deleted_at", null)
      .select("id");

    if (error) return me.applyCookies(failPrivate());
    if (!data || data.length === 0) {
      return me.applyCookies(jsonPrivate({ error: "Comment not found or already deleted." }, { status: 404 }));
    }

    return me.applyCookies(jsonPrivate({ ok: true, id: commentId }));
  } catch {
    return failPrivate();
  }
}
