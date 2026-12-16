import { isValidUuid } from "@/lib/community/constants";
import {
  authorizeCommunityUser,
  failPrivate,
  hasOnlyAllowedKeys,
  isRecord,
  jsonPrivate,
} from "@/lib/community/server";
import { validHandle } from "@/lib/handles";
import { checkRateLimit, RATE_LIMIT_UNAVAILABLE_MESSAGE } from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/supabase/origin";

export const dynamic = "force-dynamic";

type BlockRpcRow = {
  id: string;
  handle: string;
  created_at: string;
};

export async function GET(request: Request) {
  try {
    const me = await authorizeCommunityUser(request);
    if (!me.ok) return me.error;

    const rl = await checkRateLimit(`community-block-read:${me.id}`, 120, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many requests. Please wait a moment." }, { status: 429 }),
      );
    }

    const { data, error } = await me.supabase.rpc("get_my_blocked_members");
    if (error) return me.applyCookies(failPrivate());

    const rows = (Array.isArray(data) ? data : []) as BlockRpcRow[];
    return me.applyCookies(
      jsonPrivate({
        blocks: rows.map((row) => ({
          id: row.id,
          handle: row.handle || "kalma_member",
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

    const rl = await checkRateLimit(`community-block:${me.id}`, 30, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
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

    let pPostId: string | null = null;
    let pCommentId: string | null = null;
    let pHandle: string | null = null;

    if (body.postId !== undefined) {
      if (!isValidUuid(body.postId)) {
        return me.applyCookies(jsonPrivate({ error: "Valid post id is required." }, { status: 400 }));
      }
      pPostId = body.postId.trim();
    } else if (body.commentId !== undefined) {
      if (!isValidUuid(body.commentId)) {
        return me.applyCookies(jsonPrivate({ error: "Valid comment id is required." }, { status: 400 }));
      }
      pCommentId = body.commentId.trim();
    } else if (body.handle !== undefined) {
      if (typeof body.handle !== "string" || !validHandle(body.handle.trim())) {
        return me.applyCookies(jsonPrivate({ error: "Valid member handle is required." }, { status: 400 }));
      }
      pHandle = body.handle.trim();
    } else {
      return me.applyCookies(
        jsonPrivate({ error: "Provide a member handle, post, or comment to block." }, { status: 400 }),
      );
    }

    const { data, error } = await me.supabase.rpc("block_community_member", {
      p_post_id: pPostId,
      p_comment_id: pCommentId,
      p_handle: pHandle,
    });

    if (error) {
      const msg = error.message || "";
      if (error.code === "23505" || /already blocked/i.test(msg)) {
        return me.applyCookies(jsonPrivate({ error: "You have already blocked this member." }, { status: 409 }));
      }
      if (/yourself/i.test(msg)) {
        return me.applyCookies(jsonPrivate({ error: "You cannot block yourself." }, { status: 400 }));
      }
      if (/not found/i.test(msg)) {
        return me.applyCookies(jsonPrivate({ error: "Member not found." }, { status: 404 }));
      }
      return me.applyCookies(failPrivate());
    }

    const rows = (Array.isArray(data) ? data : [data]) as BlockRpcRow[];
    const row = rows[0];
    if (!row) return me.applyCookies(failPrivate());

    return me.applyCookies(
      jsonPrivate(
        {
          block: {
            id: row.id,
            handle: row.handle || "kalma_member",
            createdAt: row.created_at,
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

    const rl = await checkRateLimit(`community-block:${me.id}`, 30, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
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
      const { data, error } = await me.supabase.rpc("unblock_community_member", {
        p_block_id: blockId.trim(),
        p_handle: null,
      });
      if (error) return me.applyCookies(failPrivate());
      if (data !== true) {
        return me.applyCookies(jsonPrivate({ error: "Block entry not found." }, { status: 404 }));
      }
      return me.applyCookies(jsonPrivate({ ok: true }));
    }

    if (handle !== null) {
      if (!validHandle(handle.trim())) {
        return me.applyCookies(jsonPrivate({ error: "Valid member handle is required." }, { status: 400 }));
      }
      const { data, error } = await me.supabase.rpc("unblock_community_member", {
        p_block_id: null,
        p_handle: handle.trim(),
      });
      if (error) return me.applyCookies(failPrivate());
      if (data !== true) {
        return me.applyCookies(jsonPrivate({ error: "Block entry not found." }, { status: 404 }));
      }
      return me.applyCookies(jsonPrivate({ ok: true }));
    }

    return me.applyCookies(jsonPrivate({ error: "Block id or handle is required." }, { status: 400 }));
  } catch {
    return failPrivate();
  }
}
