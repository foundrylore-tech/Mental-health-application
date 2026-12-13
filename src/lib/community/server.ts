import { NextResponse } from "next/server";
import {
  COMMUNITY_REACTIONS,
  type CommunityPostType,
  type CommunityReactionType,
  type CommunityTopicSlug,
  type ContentStatus,
} from "@/lib/community/constants";
import { createSupabaseRouteClient, hasSupabaseConfig } from "@/lib/supabase/server";

export const COMMUNITY_GUIDELINES_POST_CONFIRM_VERSION = "community-post-confirm-2026-12-13";

export type CommunityRole = "member" | "moderator" | "admin";

export type ReactionCounts = Record<CommunityReactionType, number>;

export type CommunityPostDTO = {
  id: string;
  authorHandle: string;
  isOwn: boolean;
  topic: CommunityTopicSlug;
  postType: CommunityPostType;
  content: string;
  contentWarning: string | null;
  status: ContentStatus;
  createdAt: string;
  updatedAt: string;
  edited: boolean;
  reactionCounts: ReactionCounts;
  viewerReaction: CommunityReactionType | null;
  commentCount: number;
};

export type CommunityCommentDTO = {
  id: string;
  postId: string;
  authorHandle: string;
  isOwn: boolean;
  content: string;
  status: ContentStatus;
  createdAt: string;
  updatedAt: string;
  edited: boolean;
};

export function emptyReactionCounts(): ReactionCounts {
  return {
    "sending-support": 0,
    "i-understand": 0,
    "thank-you": 0,
    "celebrating-you": 0,
  };
}

export function jsonPrivate(body: unknown, init?: ResponseInit) {
  const response = NextResponse.json(body, init);
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  response.headers.set("Pragma", "no-cache");
  return response;
}

export function failPrivate(status = 500, message = "Unable to complete this request.") {
  return jsonPrivate({ error: message }, { status });
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function hasOnlyAllowedKeys(obj: Record<string, unknown>, allowed: readonly string[]): boolean {
  const set = new Set(allowed);
  return Object.keys(obj).every((key) => set.has(key));
}

export function isEditedTimestamp(createdAt: string, updatedAt: string): boolean {
  const createdMs = Date.parse(createdAt);
  const updatedMs = Date.parse(updatedAt);
  if (Number.isNaN(createdMs) || Number.isNaN(updatedMs)) return false;
  return updatedMs - createdMs > 1500;
}

export async function authorizeCommunityUser(request: Request) {
  if (!hasSupabaseConfig()) {
    return { ok: false as const, error: failPrivate(503, "Database is not configured.") };
  }

  const { supabase, applyCookies } = await createSupabaseRouteClient(request);
  const wrapCookies = <T extends NextResponse>(res: T): T => {
    const withCookies = applyCookies(res);
    withCookies.headers.set("Cache-Control", "private, no-store, max-age=0");
    withCookies.headers.set("Pragma", "no-cache");
    return withCookies;
  };

  const { data: userData, error: authError } = await supabase.auth.getUser();
  const user = userData?.user;

  if (authError || !user) {
    return {
      ok: false as const,
      error: wrapCookies(jsonPrivate({ error: "Authentication required." }, { status: 401 })),
    };
  }
  if (!user.email_confirmed_at) {
    return {
      ok: false as const,
      error: wrapCookies(jsonPrivate({ error: "Verified email required." }, { status: 403 })),
    };
  }

  const [{ data: access, error: accessErr }, { data: profile, error: profileErr }] = await Promise.all([
    supabase.from("user_access").select("role, account_status").eq("user_id", user.id).maybeSingle(),
    supabase
      .from("profiles")
      .select("handle, onboarding_completed")
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);

  if (accessErr || profileErr) {
    return {
      ok: false as const,
      error: wrapCookies(failPrivate(500, "Unable to verify account status.")),
    };
  }

  if (!access || access.account_status !== "active") {
    return {
      ok: false as const,
      error: wrapCookies(jsonPrivate({ error: "Account unavailable." }, { status: 403 })),
    };
  }
  if (!profile?.onboarding_completed || !profile.handle) {
    return {
      ok: false as const,
      error: wrapCookies(jsonPrivate({ error: "Complete onboarding first." }, { status: 403 })),
    };
  }

  return {
    ok: true as const,
    id: user.id,
    role: access.role as CommunityRole,
    handle: profile.handle as string,
    supabase,
    applyCookies: wrapCookies,
  };
}

export async function authorizeModerator(request: Request) {
  const me = await authorizeCommunityUser(request);
  if (!me.ok) return me;

  if (me.role !== "moderator" && me.role !== "admin") {
    return {
      ok: false as const,
      error: me.applyCookies(jsonPrivate({ error: "Moderator access required." }, { status: 403 })),
    };
  }

  return me;
}

export async function fetchPublicHandlesMap(
  supabase: Awaited<ReturnType<typeof createSupabaseRouteClient>>["supabase"],
  userIds: string[],
): Promise<Map<string, string>> {
  const uniqueIds = Array.from(new Set(userIds.filter((id) => typeof id === "string" && id.length > 0)));
  const map = new Map<string, string>();
  if (uniqueIds.length === 0) return map;

  const { data, error } = await supabase.rpc("get_public_handles", {
    target_user_ids: uniqueIds,
  });

  if (error || !Array.isArray(data)) return map;
  for (const row of data as Array<{ user_id?: string; handle?: string }>) {
    if (row.user_id && row.handle) {
      map.set(row.user_id, row.handle);
    }
  }
  return map;
}

export async function hasPostGuidelinesConfirmation(
  supabase: Awaited<ReturnType<typeof createSupabaseRouteClient>>["supabase"],
  userId: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from("user_consents")
    .select("id")
    .eq("user_id", userId)
    .eq("policy_type", "community_guidelines")
    .eq("policy_version", COMMUNITY_GUIDELINES_POST_CONFIRM_VERSION)
    .limit(1);

  if (error || !Array.isArray(data)) return false;
  return data.length > 0;
}

export function buildReactionSummary(
  rows: Array<{ post_id: string; user_id: string; reaction_type: string }>,
  viewerId: string,
) {
  const countsByPost = new Map<string, ReactionCounts>();
  const viewerByPost = new Map<string, CommunityReactionType>();
  const validSet = new Set<string>(COMMUNITY_REACTIONS.map((r) => r.value));

  for (const row of rows) {
    if (!validSet.has(row.reaction_type)) continue;
    const type = row.reaction_type as CommunityReactionType;
    let counts = countsByPost.get(row.post_id);
    if (!counts) {
      counts = emptyReactionCounts();
      countsByPost.set(row.post_id, counts);
    }
    counts[type] += 1;
    if (row.user_id === viewerId) {
      viewerByPost.set(row.post_id, type);
    }
  }

  return { countsByPost, viewerByPost };
}
