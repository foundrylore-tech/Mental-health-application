import {
  isValidPostType,
  isValidTopic,
  isValidUuid,
  validatePostInput,
  type CommunityPostType,
  type CommunityTopicSlug,
  type ContentStatus,
} from "@/lib/community/constants";
import {
  authorizeCommunityUser,
  buildReactionSummary,
  COMMUNITY_GUIDELINES_POST_CONFIRM_VERSION,
  emptyReactionCounts,
  failPrivate,
  fetchPublicHandlesMap,
  hasOnlyAllowedKeys,
  hasPostGuidelinesConfirmation,
  isEditedTimestamp,
  isRecord,
  jsonPrivate,
  type CommunityPostDTO,
} from "@/lib/community/server";
import { allowRateLimit } from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/supabase/origin";

export const dynamic = "force-dynamic";

const DEFAULT_PAGE_LIMIT = 15;
const MAX_PAGE_LIMIT = 30;

type PostRow = {
  id: string;
  author_id: string;
  topic: CommunityTopicSlug;
  post_type: CommunityPostType;
  content: string;
  content_warning: string | null;
  status: ContentStatus;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

function toPostDTO(
  row: PostRow,
  viewerId: string,
  handles: Map<string, string>,
  counts = emptyReactionCounts(),
  viewerReaction: CommunityPostDTO["viewerReaction"] = null,
  commentCount = 0,
): CommunityPostDTO {
  return {
    id: row.id,
    authorHandle: handles.get(row.author_id) ?? "kalma_member",
    isOwn: row.author_id === viewerId,
    topic: row.topic,
    postType: row.post_type,
    content: row.content,
    contentWarning: row.content_warning,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    edited: isEditedTimestamp(row.created_at, row.updated_at),
    reactionCounts: counts,
    viewerReaction,
    commentCount,
  };
}

export async function GET(request: Request) {
  try {
    const me = await authorizeCommunityUser(request);
    if (!me.ok) return me.error;

    if (!(await allowRateLimit(`community-read:${me.id}`, 240, 3600))) {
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

      const { data: postRow, error } = await me.supabase
        .from("community_posts")
        .select("id, author_id, topic, post_type, content, content_warning, status, created_at, updated_at, deleted_at")
        .eq("id", singleId.trim())
        .eq("status", "approved")
        .is("deleted_at", null)
        .maybeSingle();

      if (error) return me.applyCookies(failPrivate());
      if (!postRow) {
        return me.applyCookies(jsonPrivate({ error: "This post is unavailable." }, { status: 404 }));
      }

      const row = postRow as PostRow;
      const [handles, reactionsRes, commentsRes] = await Promise.all([
        fetchPublicHandlesMap(me.supabase, [row.author_id]),
        me.supabase.from("community_reactions").select("post_id, user_id, reaction_type").eq("post_id", row.id),
        me.supabase
          .from("community_comments")
          .select("id")
          .eq("post_id", row.id)
          .eq("status", "approved")
          .is("deleted_at", null),
      ]);

      const { countsByPost, viewerByPost } = buildReactionSummary(
        (reactionsRes.data ?? []) as Array<{ post_id: string; user_id: string; reaction_type: string }>,
        me.id,
      );

      return me.applyCookies(
        jsonPrivate({
          post: toPostDTO(
            row,
            me.id,
            handles,
            countsByPost.get(row.id) ?? emptyReactionCounts(),
            viewerByPost.get(row.id) ?? null,
            Array.isArray(commentsRes.data) ? commentsRes.data.length : 0,
          ),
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

    let query = me.supabase
      .from("community_posts")
      .select("id, author_id, topic, post_type, content, content_warning, status, created_at, updated_at, deleted_at")
      .eq("status", "approved")
      .is("deleted_at", null);

    if (topicParam && topicParam !== "all") {
      query = query.eq("topic", topicParam);
    }
    if (postTypeParam && postTypeParam !== "all") {
      query = query.eq("post_type", postTypeParam);
    }

    const { data, error } = await query
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + limit);

    if (error) return me.applyCookies(failPrivate());

    const rows = (data ?? []) as PostRow[];
    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const postIds = pageRows.map((r) => r.id);
    const authorIds = pageRows.map((r) => r.author_id);

    const [handles, reactionsRes, commentsRes, guidelinesConfirmed] = await Promise.all([
      fetchPublicHandlesMap(me.supabase, authorIds),
      postIds.length > 0
        ? me.supabase.from("community_reactions").select("post_id, user_id, reaction_type").in("post_id", postIds)
        : Promise.resolve({ data: [], error: null }),
      postIds.length > 0
        ? me.supabase
            .from("community_comments")
            .select("post_id")
            .in("post_id", postIds)
            .eq("status", "approved")
            .is("deleted_at", null)
        : Promise.resolve({ data: [], error: null }),
      hasPostGuidelinesConfirmation(me.supabase, me.id),
    ]);

    const { countsByPost, viewerByPost } = buildReactionSummary(
      (reactionsRes.data ?? []) as Array<{ post_id: string; user_id: string; reaction_type: string }>,
      me.id,
    );

    const commentCountByPost = new Map<string, number>();
    for (const c of (commentsRes.data ?? []) as Array<{ post_id: string }>) {
      commentCountByPost.set(c.post_id, (commentCountByPost.get(c.post_id) ?? 0) + 1);
    }

    const posts = pageRows.map((row) =>
      toPostDTO(
        row,
        me.id,
        handles,
        countsByPost.get(row.id) ?? emptyReactionCounts(),
        viewerByPost.get(row.id) ?? null,
        commentCountByPost.get(row.id) ?? 0,
      ),
    );

    return me.applyCookies(
      jsonPrivate({
        posts,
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

    if (!(await allowRateLimit(`community-post:${me.id}`, 20, 3600))) {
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
      .select("id, author_id, topic, post_type, content, content_warning, status, created_at, updated_at, deleted_at")
      .single();

    if (error || !data) {
      return me.applyCookies(failPrivate());
    }

    const handles = new Map([[me.id, me.handle]]);
    return me.applyCookies(
      jsonPrivate(
        {
          post: toPostDTO(data as PostRow, me.id, handles),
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

    if (!(await allowRateLimit(`community-post-edit:${me.id}`, 40, 3600))) {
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
    const { data: existing, error: fetchError } = await me.supabase
      .from("community_posts")
      .select("id, author_id, status, deleted_at")
      .eq("id", postId)
      .eq("author_id", me.id)
      .is("deleted_at", null)
      .maybeSingle();

    if (fetchError) return me.applyCookies(failPrivate());
    if (!existing || existing.status !== "approved") {
      return me.applyCookies(jsonPrivate({ error: "Post not found or cannot be edited." }, { status: 404 }));
    }

    const { data: updated, error: updateError } = await me.supabase
      .from("community_posts")
      .update({
        topic: validated.topic,
        post_type: validated.postType,
        content: validated.content,
        content_warning: validated.contentWarning,
      })
      .eq("id", postId)
      .eq("author_id", me.id)
      .eq("status", "approved")
      .is("deleted_at", null)
      .select("id, author_id, topic, post_type, content, content_warning, status, created_at, updated_at, deleted_at")
      .maybeSingle();

    if (updateError) return me.applyCookies(failPrivate());
    if (!updated) {
      return me.applyCookies(jsonPrivate({ error: "Post not found or cannot be edited." }, { status: 404 }));
    }

    const [reactionsRes, commentsRes] = await Promise.all([
      me.supabase.from("community_reactions").select("post_id, user_id, reaction_type").eq("post_id", postId),
      me.supabase
        .from("community_comments")
        .select("id")
        .eq("post_id", postId)
        .eq("status", "approved")
        .is("deleted_at", null),
    ]);

    const { countsByPost, viewerByPost } = buildReactionSummary(
      (reactionsRes.data ?? []) as Array<{ post_id: string; user_id: string; reaction_type: string }>,
      me.id,
    );

    const handles = new Map([[me.id, me.handle]]);
    return me.applyCookies(
      jsonPrivate({
        post: toPostDTO(
          updated as PostRow,
          me.id,
          handles,
          countsByPost.get(postId) ?? emptyReactionCounts(),
          viewerByPost.get(postId) ?? null,
          Array.isArray(commentsRes.data) ? commentsRes.data.length : 0,
        ),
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

    if (!(await allowRateLimit(`community-post-delete:${me.id}`, 30, 3600))) {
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
      .eq("author_id", me.id)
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
