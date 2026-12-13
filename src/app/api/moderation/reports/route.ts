import { isValidReportStatus } from "@/lib/community/constants";
import { authorizeModerator, failPrivate, fetchPublicHandlesMap, jsonPrivate } from "@/lib/community/server";
import { allowRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const DEFAULT_QUEUE_LIMIT = 20;
const MAX_QUEUE_LIMIT = 50;

type ReportRow = {
  id: string;
  reporter_id: string;
  target_type: "post" | "comment" | "user";
  target_id: string;
  reason: string;
  description: string | null;
  status: "pending" | "under_review" | "actioned" | "dismissed";
  created_at: string;
  updated_at: string;
  reviewed_at: string | null;
  reviewed_by: string | null;
};

type PostSnippetRow = {
  id: string;
  author_id: string;
  topic: string;
  post_type: string;
  content: string;
  content_warning: string | null;
  status: string;
  created_at: string;
  deleted_at: string | null;
};

type CommentSnippetRow = {
  id: string;
  post_id: string;
  author_id: string;
  content: string;
  status: string;
  created_at: string;
  deleted_at: string | null;
};

type ActionRow = {
  id: string;
  moderator_id: string;
  action_type: string;
  target_type: string;
  target_id: string;
  report_id: string | null;
  reason: string;
  internal_note: string | null;
  created_at: string;
};

export async function GET(request: Request) {
  try {
    const mod = await authorizeModerator(request);
    if (!mod.ok) return mod.error;

    if (!(await allowRateLimit(`moderation-read:${mod.id}`, 200, 3600))) {
      return mod.applyCookies(
        jsonPrivate({ error: "Too many moderation requests. Please wait a moment." }, { status: 429 }),
      );
    }

    const url = new URL(request.url);
    const statusParam = url.searchParams.get("status") ?? "pending";
    if (statusParam !== "all" && !isValidReportStatus(statusParam)) {
      return mod.applyCookies(jsonPrivate({ error: "Invalid report status filter." }, { status: 400 }));
    }

    const rawLimit = url.searchParams.get("limit");
    const rawOffset = url.searchParams.get("offset");
    const limit = rawLimit ? Number(rawLimit) : DEFAULT_QUEUE_LIMIT;
    const offset = rawOffset ? Number(rawOffset) : 0;

    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_QUEUE_LIMIT || !Number.isInteger(offset) || offset < 0) {
      return mod.applyCookies(jsonPrivate({ error: "Invalid pagination parameters." }, { status: 400 }));
    }

    let reportQuery = mod.supabase
      .from("community_reports")
      .select("id, reporter_id, target_type, target_id, reason, description, status, created_at, updated_at, reviewed_at, reviewed_by");

    if (statusParam !== "all") {
      reportQuery = reportQuery.eq("status", statusParam);
    }

    const [reportsRes, actionsRes] = await Promise.all([
      reportQuery.order("created_at", { ascending: false }).range(offset, offset + limit),
      mod.supabase
        .from("moderation_actions")
        .select("id, moderator_id, action_type, target_type, target_id, report_id, reason, internal_note, created_at")
        .order("created_at", { ascending: false })
        .limit(40),
    ]);

    if (reportsRes.error || actionsRes.error) {
      return mod.applyCookies(failPrivate());
    }

    const rawReports = (reportsRes.data ?? []) as ReportRow[];
    const hasMore = rawReports.length > limit;
    const reportRows = hasMore ? rawReports.slice(0, limit) : rawReports;
    const actionRows = (actionsRes.data ?? []) as ActionRow[];

    const postIds = reportRows.filter((r) => r.target_type === "post").map((r) => r.target_id);
    const commentIds = reportRows.filter((r) => r.target_type === "comment").map((r) => r.target_id);
    const userTargetIds = reportRows.filter((r) => r.target_type === "user").map((r) => r.target_id);

    const [postsRes, commentsRes] = await Promise.all([
      postIds.length > 0
        ? mod.supabase
            .from("community_posts")
            .select("id, author_id, topic, post_type, content, content_warning, status, created_at, deleted_at")
            .in("id", postIds)
        : Promise.resolve({ data: [], error: null }),
      commentIds.length > 0
        ? mod.supabase
            .from("community_comments")
            .select("id, post_id, author_id, content, status, created_at, deleted_at")
            .in("id", commentIds)
        : Promise.resolve({ data: [], error: null }),
    ]);

    const postMap = new Map<string, PostSnippetRow>();
    for (const p of (postsRes.data ?? []) as PostSnippetRow[]) {
      postMap.set(p.id, p);
    }
    const commentMap = new Map<string, CommentSnippetRow>();
    for (const c of (commentsRes.data ?? []) as CommentSnippetRow[]) {
      commentMap.set(c.id, c);
    }

    const allUserIds = new Set<string>();
    for (const r of reportRows) {
      allUserIds.add(r.reporter_id);
      if (r.reviewed_by) allUserIds.add(r.reviewed_by);
      if (r.target_type === "user") allUserIds.add(r.target_id);
    }
    for (const p of postMap.values()) allUserIds.add(p.author_id);
    for (const c of commentMap.values()) allUserIds.add(c.author_id);
    for (const a of actionRows) {
      allUserIds.add(a.moderator_id);
      if (a.target_type === "user") allUserIds.add(a.target_id);
    }

    const statusTargetUserIds = Array.from(
      new Set<string>([
        ...userTargetIds,
        ...Array.from(postMap.values()).map((p) => p.author_id),
        ...Array.from(commentMap.values()).map((c) => c.author_id),
      ]),
    );

    const [handles, userStatusRes] = await Promise.all([
      fetchPublicHandlesMap(mod.supabase, Array.from(allUserIds)),
      statusTargetUserIds.length > 0
        ? mod.supabase.rpc("get_moderation_user_statuses", {
            target_user_ids: statusTargetUserIds,
          })
        : Promise.resolve({ data: [], error: null }),
    ]);

    const accountStatusMap = new Map<string, string>();
    if (Array.isArray(userStatusRes.data)) {
      for (const row of userStatusRes.data as Array<{ user_id?: string; account_status?: string }>) {
        if (row.user_id && row.account_status) {
          accountStatusMap.set(row.user_id, row.account_status);
        }
      }
    }

    const reports = reportRows.map((r) => {
      let targetPreview: {
        kind: "post" | "comment" | "user";
        authorHandle: string;
        accountStatus: string | null;
        content?: string;
        contentWarning?: string | null;
        status?: string;
        topic?: string;
        postType?: string;
        postId?: string;
        createdAt?: string;
      } | null = null;

      if (r.target_type === "post") {
        const p = postMap.get(r.target_id);
        if (p) {
          targetPreview = {
            kind: "post",
            authorHandle: handles.get(p.author_id) ?? "kalma_member",
            accountStatus: accountStatusMap.get(p.author_id) ?? null,
            content: p.deleted_at ? "[Deleted by author]" : p.content,
            contentWarning: p.content_warning,
            status: p.status,
            topic: p.topic,
            postType: p.post_type,
            createdAt: p.created_at,
          };
        }
      } else if (r.target_type === "comment") {
        const c = commentMap.get(r.target_id);
        if (c) {
          targetPreview = {
            kind: "comment",
            authorHandle: handles.get(c.author_id) ?? "kalma_member",
            accountStatus: accountStatusMap.get(c.author_id) ?? null,
            content: c.deleted_at ? "[Deleted by author]" : c.content,
            status: c.status,
            postId: c.post_id,
            createdAt: c.created_at,
          };
        }
      } else {
        targetPreview = {
          kind: "user",
          authorHandle: handles.get(r.target_id) ?? "kalma_member",
          accountStatus: accountStatusMap.get(r.target_id) ?? null,
        };
      }

      return {
        id: r.id,
        targetType: r.target_type,
        targetId: r.target_id,
        reason: r.reason,
        description: r.description,
        status: r.status,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        reviewedAt: r.reviewed_at,
        reporterHandle: handles.get(r.reporter_id) ?? "kalma_member",
        reviewedByHandle: r.reviewed_by ? handles.get(r.reviewed_by) ?? "kalma_moderator" : null,
        targetPreview,
      };
    });

    const actions = actionRows.map((a) => ({
      id: a.id,
      moderatorHandle: handles.get(a.moderator_id) ?? "kalma_moderator",
      actionType: a.action_type,
      targetType: a.target_type,
      targetId: a.target_id,
      targetHandle: a.target_type === "user" ? handles.get(a.target_id) ?? "kalma_member" : null,
      reportId: a.report_id,
      reason: a.reason,
      internalNote: a.internal_note,
      createdAt: a.created_at,
    }));

    return mod.applyCookies(jsonPrivate({ reports, hasMore, actions }));
  } catch {
    return failPrivate();
  }
}
