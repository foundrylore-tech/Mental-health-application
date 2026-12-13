import { isValidUuid } from "@/lib/community/constants";
import {
  authorizeCommunityUser,
  failPrivate,
  fetchPublicHandlesMap,
  hasOnlyAllowedKeys,
  isRecord,
  jsonPrivate,
} from "@/lib/community/server";
import { validHandle } from "@/lib/handles";
import { allowRateLimit } from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/supabase/origin";

export const dynamic = "force-dynamic";

type BlockRow = {
  id: string;
  blocked_id: string;
  created_at: string;
};

export async function GET(request: Request) {
  try {
    const me = await authorizeCommunityUser(request);
    if (!me.ok) return me.error;

    if (!(await allowRateLimit(`community-block-read:${me.id}`, 120, 3600))) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many requests. Please wait a moment." }, { status: 429 }),
      );
    }

    const { data, error } = await me.supabase
      .from("user_blocks")
      .select("id, blocked_id, created_at")
      .eq("blocker_id", me.id)
      .order("created_at", { ascending: false });

    if (error) return me.applyCookies(failPrivate());

    const rows = (data ?? []) as BlockRow[];
    const handles = await fetchPublicHandlesMap(
      me.supabase,
      rows.map((r) => r.blocked_id),
    );

    return me.applyCookies(
      jsonPrivate({
        blocks: rows.map((row) => ({
          id: row.id,
          handle: handles.get(row.blocked_id) ?? "kalma_member",
          createdAt: row.created_at,
        })),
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

    if (!(await allowRateLimit(`community-block:${me.id}`, 30, 3600))) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many block actions. Please wait a moment." }, { status: 429 }),
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return me.applyCookies(jsonPrivate({ error: "Invalid JSON." }, { status: 400 }));
    }

    if (!isRecord(body) || !hasOnlyAllowedKeys(body, ["handle", "postId", "commentId"])) {
      return me.applyCookies(jsonPrivate({ error: "Invalid block payload." }, { status: 400 }));
    }

    let targetUserId: string | null = null;

    if (body.postId !== undefined) {
      if (!isValidUuid(body.postId)) {
        return me.applyCookies(jsonPrivate({ error: "Valid post id is required." }, { status: 400 }));
      }
      const { data: postRow, error } = await me.supabase
        .from("community_posts")
        .select("author_id")
        .eq("id", body.postId.trim())
        .maybeSingle();
      if (error) return me.applyCookies(failPrivate());
      targetUserId = (postRow?.author_id as string | undefined) ?? null;
    } else if (body.commentId !== undefined) {
      if (!isValidUuid(body.commentId)) {
        return me.applyCookies(jsonPrivate({ error: "Valid comment id is required." }, { status: 400 }));
      }
      const { data: commentRow, error } = await me.supabase
        .from("community_comments")
        .select("author_id")
        .eq("id", body.commentId.trim())
        .maybeSingle();
      if (error) return me.applyCookies(failPrivate());
      targetUserId = (commentRow?.author_id as string | undefined) ?? null;
    } else if (body.handle !== undefined) {
      if (typeof body.handle !== "string" || !validHandle(body.handle.trim())) {
        return me.applyCookies(jsonPrivate({ error: "Valid member handle is required." }, { status: 400 }));
      }
      const { data: resolvedId, error } = await me.supabase.rpc("resolve_user_id_by_handle", {
        target_handle: body.handle.trim(),
      });
      if (error) return me.applyCookies(failPrivate());
      targetUserId = typeof resolvedId === "string" ? resolvedId : null;
    } else {
      return me.applyCookies(
        jsonPrivate({ error: "Provide a member handle, post, or comment to block." }, { status: 400 }),
      );
    }

    if (!targetUserId) {
      return me.applyCookies(jsonPrivate({ error: "Member not found." }, { status: 404 }));
    }

    if (targetUserId === me.id) {
      return me.applyCookies(jsonPrivate({ error: "You cannot block yourself." }, { status: 400 }));
    }

    const { data, error } = await me.supabase
      .from("user_blocks")
      .insert({
        blocker_id: me.id,
        blocked_id: targetUserId,
      })
      .select("id, blocked_id, created_at")
      .single();

    if (error) {
      if (error.code === "23505") {
        return me.applyCookies(jsonPrivate({ error: "You have already blocked this member." }, { status: 409 }));
      }
      return me.applyCookies(failPrivate());
    }

    const handles = await fetchPublicHandlesMap(me.supabase, [targetUserId]);
    return me.applyCookies(
      jsonPrivate(
        {
          block: {
            id: data.id,
            handle: handles.get(targetUserId) ?? "kalma_member",
            createdAt: data.created_at,
          },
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

    if (!(await allowRateLimit(`community-block:${me.id}`, 30, 3600))) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many block actions. Please wait a moment." }, { status: 429 }),
      );
    }

    const url = new URL(request.url);
    const blockId = url.searchParams.get("id");
    const handle = url.searchParams.get("handle");

    if (blockId !== null) {
      if (!isValidUuid(blockId)) {
        return me.applyCookies(jsonPrivate({ error: "Valid block id is required." }, { status: 400 }));
      }
      const { data, error } = await me.supabase
        .from("user_blocks")
        .delete()
        .eq("id", blockId.trim())
        .eq("blocker_id", me.id)
        .select("id");
      if (error) return me.applyCookies(failPrivate());
      if (!data || data.length === 0) {
        return me.applyCookies(jsonPrivate({ error: "Block entry not found." }, { status: 404 }));
      }
      return me.applyCookies(jsonPrivate({ ok: true }));
    }

    if (handle !== null) {
      if (!validHandle(handle.trim())) {
        return me.applyCookies(jsonPrivate({ error: "Valid member handle is required." }, { status: 400 }));
      }
      const { data: resolvedId, error: rpcError } = await me.supabase.rpc("resolve_user_id_by_handle", {
        target_handle: handle.trim(),
      });
      if (rpcError) return me.applyCookies(failPrivate());
      if (typeof resolvedId !== "string") {
        return me.applyCookies(jsonPrivate({ error: "Block entry not found." }, { status: 404 }));
      }
      const { data, error } = await me.supabase
        .from("user_blocks")
        .delete()
        .eq("blocker_id", me.id)
        .eq("blocked_id", resolvedId)
        .select("id");
      if (error) return me.applyCookies(failPrivate());
      if (!data || data.length === 0) {
        return me.applyCookies(jsonPrivate({ error: "Block entry not found." }, { status: 404 }));
      }
      return me.applyCookies(jsonPrivate({ ok: true }));
    }

    return me.applyCookies(jsonPrivate({ error: "Block id or handle is required." }, { status: 400 }));
  } catch {
    return failPrivate();
  }
}
