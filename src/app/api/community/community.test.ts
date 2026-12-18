import { beforeEach, describe, expect, it, vi } from "vitest";

type Role = "member" | "moderator" | "admin";
type AccountStatus = "active" | "suspended";

type StoredPost = {
  id: string;
  author_id: string;
  topic: string;
  post_type: string;
  content: string;
  content_warning: string | null;
  status: "approved" | "hidden" | "removed" | "deleted";
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

type StoredComment = {
  id: string;
  post_id: string;
  author_id: string;
  content: string;
  status: "approved" | "hidden" | "removed" | "deleted";
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

type StoredReaction = {
  id: string;
  post_id: string;
  user_id: string;
  reaction_type: string;
  created_at: string;
};

type StoredBlock = {
  id: string;
  blocker_id: string;
  blocked_id: string;
  created_at: string;
};

type StoredReport = {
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

type StoredModAction = {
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

type StoredConsent = {
  id: string;
  user_id: string;
  policy_type: string;
  policy_version: string;
  accepted_at: string;
};

type StoredAccountWarning = {
  id: string;
  user_id: string;
  issued_by: string;
  moderation_action_id: string | null;
  report_id: string | null;
  target_type: string;
  target_id: string | null;
  policy_reason: string;
  created_at: string;
  acknowledged_at: string | null;
};

const USER_ALICE = "11111111-1111-4111-8111-111111111111";
const USER_BOB = "22222222-2222-4222-8222-222222222222";
const USER_MOD = "33333333-3333-4333-8333-333333333333";
const USER_ADMIN = "44444444-4444-4444-8444-444444444444";

let uuidSeq = 1;
function nextUuid() {
  const hex = (uuidSeq++).toString(16).padStart(12, "0");
  return `aaaaaaaa-aaaa-4aaa-8aaa-${hex}`;
}

const state = vi.hoisted(() => ({
  hasConfig: true,
  currentUser: null as null | { id: string; email: string; email_confirmed_at: string | null },
  accessByUser: new Map<string, { role: Role; account_status: AccountStatus }>(),
  profileByUser: new Map<string, { handle: string; normalized_handle: string; onboarding_completed: boolean }>(),
  consents: [] as StoredConsent[],
  posts: [] as StoredPost[],
  comments: [] as StoredComment[],
  reactions: [] as StoredReaction[],
  blocks: [] as StoredBlock[],
  reports: [] as StoredReport[],
  modActions: [] as StoredModAction[],
  accountWarnings: [] as StoredAccountWarning[],
  rateLimitAllowed: true,
  rateLimitStatus: null as null | "allowed" | "limited" | "unavailable",
  throwDbError: false,
  clockMs: Date.parse("2026-12-13T10:00:00.000Z"),
}));

function nowIso() {
  state.clockMs += 2000;
  return new Date(state.clockMs).toISOString();
}

function isActiveOnboarded(userId: string | undefined): boolean {
  if (!userId) return false;
  const access = state.accessByUser.get(userId);
  const profile = state.profileByUser.get(userId);
  return Boolean(access && access.account_status === "active" && profile?.onboarding_completed);
}

function isModOrAdmin(userId: string | undefined): boolean {
  if (!isActiveOnboarded(userId) || !userId) return false;
  const role = state.accessByUser.get(userId)?.role;
  return role === "moderator" || role === "admin";
}

function isBlockedBetween(a: string, b: string): boolean {
  return state.blocks.some(
    (ub) => (ub.blocker_id === a && ub.blocked_id === b) || (ub.blocker_id === b && ub.blocked_id === a),
  );
}

function canSeePost(viewerId: string, p: StoredPost): boolean {
  if (!isActiveOnboarded(viewerId)) return false;
  if (p.status === "approved" && p.deleted_at === null && !isBlockedBetween(viewerId, p.author_id)) return true;
  if (p.author_id === viewerId && p.deleted_at === null) return true;
  if (isModOrAdmin(viewerId)) return true;
  return false;
}

function canSeeComment(viewerId: string, c: StoredComment): boolean {
  if (!isActiveOnboarded(viewerId)) return false;
  const parent = state.posts.find((p) => p.id === c.post_id);
  if (
    c.status === "approved" &&
    c.deleted_at === null &&
    !isBlockedBetween(viewerId, c.author_id) &&
    parent &&
    parent.status === "approved" &&
    parent.deleted_at === null &&
    !isBlockedBetween(viewerId, parent.author_id)
  ) {
    return true;
  }
  if (c.author_id === viewerId && c.deleted_at === null) return true;
  if (isModOrAdmin(viewerId)) return true;
  return false;
}

vi.mock("@/lib/rate-limit", () => ({
  RATE_LIMIT_UNAVAILABLE_MESSAGE: "Service protection check is temporarily unavailable. Please try again shortly.",
  checkRateLimit: vi.fn(async () => {
    const status = state.rateLimitStatus ?? (state.rateLimitAllowed ? "allowed" : "limited");
    return {
      status,
      allowed: status === "allowed",
      limited: status === "limited",
      unavailable: status === "unavailable",
    };
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  hasSupabaseConfig: vi.fn(() => state.hasConfig),
  createSupabaseRouteClient: vi.fn(async () => {
    const viewerId = state.currentUser?.id ?? "";

    const makeBuilder = <T extends Record<string, unknown>>(
      getVisibleRows: () => T[],
    ) => {
      const filters: Array<(row: T) => boolean> = [];
      const orders: Array<{ col: string; ascending: boolean }> = [];
      let limitVal: number | null = null;
      let rangeVal: [number, number] | null = null;

      const execute = () => {
        if (state.throwDbError) {
          return { data: null, error: { message: "Simulated DB failure" } };
        }
        let rows = getVisibleRows().filter((r) => filters.every((fn) => fn(r)));
        if (orders.length > 0) {
          rows = [...rows].sort((a, b) => {
            for (const o of orders) {
              const va = String(a[o.col] ?? "");
              const vb = String(b[o.col] ?? "");
              if (va !== vb) return o.ascending ? va.localeCompare(vb) : vb.localeCompare(va);
            }
            return 0;
          });
        }
        if (rangeVal) {
          rows = rows.slice(rangeVal[0], rangeVal[1] + 1);
        } else if (limitVal !== null) {
          rows = rows.slice(0, limitVal);
        }
        return { data: rows, error: null };
      };

      const builder = {
        select() {
          return builder;
        },
        eq(col: string, val: unknown) {
          filters.push((r) => r[col] === val);
          return builder;
        },
        in(col: string, vals: unknown[]) {
          filters.push((r) => vals.includes(r[col]));
          return builder;
        },
        is(col: string, val: null) {
          filters.push((r) => (r[col] ?? null) === val);
          return builder;
        },
        order(col: string, opts?: { ascending?: boolean }) {
          orders.push({ col, ascending: opts?.ascending ?? true });
          return builder;
        },
        limit(n: number) {
          limitVal = n;
          return builder;
        },
        range(from: number, to: number) {
          rangeVal = [from, to];
          return builder;
        },
        async maybeSingle() {
          const res = execute();
          if (res.error) return res;
          return { data: res.data?.[0] ?? null, error: null };
        },
        then<TResult1 = { data: T[] | null; error: { message: string } | null }>(
          onfulfilled?: ((value: { data: T[] | null; error: { message: string } | null }) => TResult1 | PromiseLike<TResult1>) | null,
        ) {
          return Promise.resolve(execute()).then(onfulfilled ?? undefined);
        },
      };
      return builder;
    };

    const supabase = {
      auth: {
        getUser: vi.fn(async () => ({
          data: { user: state.currentUser },
          error: state.currentUser ? null : { message: "Not authenticated" },
        })),
      },
      rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
        if (state.throwDbError) return { data: null, error: { message: "Simulated RPC failure" } };

        if (fn === "get_public_handles") {
          if (!isActiveOnboarded(viewerId)) return { data: [], error: null };
          const ids = (args.target_user_ids as string[]) ?? [];
          const out: Array<{ user_id: string; handle: string }> = [];
          for (const id of ids) {
            const p = state.profileByUser.get(id);
            if (p?.onboarding_completed) out.push({ user_id: id, handle: p.handle });
          }
          return { data: out, error: null };
        }

        if (fn === "resolve_user_id_by_handle") {
          if (!isActiveOnboarded(viewerId)) return { data: null, error: null };
          const normalized = String(args.target_handle ?? "").trim().toLowerCase();
          for (const [id, p] of state.profileByUser.entries()) {
            if (p.onboarding_completed && p.normalized_handle === normalized) {
              return { data: id, error: null };
            }
          }
          return { data: null, error: null };
        }

        if (fn === "get_moderation_user_statuses") {
          if (!isModOrAdmin(viewerId)) return { data: [], error: null };
          const ids = (args.target_user_ids as string[]) ?? [];
          return {
            data: ids
              .map((id) => {
                const ua = state.accessByUser.get(id);
                return ua ? { user_id: id, account_status: ua.account_status } : null;
              })
              .filter(Boolean),
            error: null,
          };
        }

        if (fn === "perform_moderation_action") {
          if (!isModOrAdmin(viewerId)) {
            return { data: null, error: { message: "Forbidden: active moderator or admin role required" } };
          }
          const actorRole = state.accessByUser.get(viewerId)!.role;
          const actionType = String(args.p_action_type);
          const targetType = String(args.p_target_type);
          const targetId = String(args.p_target_id);
          const reportId = args.p_report_id ? String(args.p_report_id) : null;
          const reason = String(args.p_reason ?? "").trim();
          const note = args.p_internal_note ? String(args.p_internal_note).trim() : null;

          if (!reason) return { data: null, error: { message: "A moderation reason is required" } };

          let nextReportStatus: StoredReport["status"] | null = null;
          if (actionType === "mark_under_review") {
            const r = state.reports.find((x) => x.id === (reportId ?? targetId));
            if (!r) return { data: null, error: { message: "Report not found" } };
            if (r.status !== "pending" && r.status !== "under_review") {
              return { data: null, error: { message: "Report already closed" } };
            }
            r.status = "under_review";
            r.reviewed_at = nowIso();
            r.reviewed_by = viewerId;
            nextReportStatus = "under_review";
          } else if (actionType === "dismiss_report") {
            const r = state.reports.find((x) => x.id === (reportId ?? targetId));
            if (!r) return { data: null, error: { message: "Report not found" } };
            if (r.status !== "pending" && r.status !== "under_review") {
              return { data: null, error: { message: "Report already closed" } };
            }
            r.status = "dismissed";
            r.reviewed_at = nowIso();
            r.reviewed_by = viewerId;
            nextReportStatus = "dismissed";
          } else if (actionType === "hide_post") {
            if (reportId) {
              const r = state.reports.find((x) => x.id === reportId);
              if (!r) return { data: null, error: { message: "Report not found" } };
              if (r.status !== "pending" && r.status !== "under_review") {
                return { data: null, error: { message: "Report already closed" } };
              }
            }
            const p = state.posts.find((x) => x.id === targetId && !x.deleted_at);
            if (!p) return { data: null, error: { message: "Post not found" } };
            p.status = "hidden";
            p.updated_at = nowIso();
            nextReportStatus = "actioned";
          } else if (actionType === "hide_comment") {
            if (reportId) {
              const r = state.reports.find((x) => x.id === reportId);
              if (!r) return { data: null, error: { message: "Report not found" } };
              if (r.status !== "pending" && r.status !== "under_review") {
                return { data: null, error: { message: "Report already closed" } };
              }
            }
            const c = state.comments.find((x) => x.id === targetId && !x.deleted_at);
            if (!c) return { data: null, error: { message: "Comment not found" } };
            c.status = "hidden";
            c.updated_at = nowIso();
            nextReportStatus = "actioned";
          } else if (actionType === "remove_content") {
            if (reportId) {
              const r = state.reports.find((x) => x.id === reportId);
              if (!r) return { data: null, error: { message: "Report not found" } };
              if (r.status !== "pending" && r.status !== "under_review") {
                return { data: null, error: { message: "Report already closed" } };
              }
            }
            if (targetType === "post") {
              const p = state.posts.find((x) => x.id === targetId && !x.deleted_at);
              if (!p) return { data: null, error: { message: "Post not found" } };
              p.status = "removed";
            } else if (targetType === "comment") {
              const c = state.comments.find((x) => x.id === targetId && !x.deleted_at);
              if (!c) return { data: null, error: { message: "Comment not found" } };
              c.status = "removed";
            }
            nextReportStatus = "actioned";
          } else if (actionType === "restore_content") {
            if (targetType === "post") {
              const p = state.posts.find((x) => x.id === targetId && x.status === "hidden" && !x.deleted_at);
              if (!p) return { data: null, error: { message: "Hidden post not found" } };
              p.status = "approved";
            } else if (targetType === "comment") {
              const c = state.comments.find((x) => x.id === targetId && x.status === "hidden" && !x.deleted_at);
              if (!c) return { data: null, error: { message: "Hidden comment not found" } };
              c.status = "approved";
            }
          } else if (actionType === "issue_warning" || actionType === "suspend_account") {
            if (reportId) {
              const r = state.reports.find((x) => x.id === reportId);
              if (!r) return { data: null, error: { message: "Report not found" } };
              if (r.status !== "pending" && r.status !== "under_review") {
                return { data: null, error: { message: "Report already closed" } };
              }
            }
            let targetUserId: string | null = null;
            if (targetType === "user") targetUserId = targetId;
            if (targetType === "post") targetUserId = state.posts.find((x) => x.id === targetId)?.author_id ?? null;
            if (targetType === "comment") targetUserId = state.comments.find((x) => x.id === targetId)?.author_id ?? null;
            if (!targetUserId) return { data: null, error: { message: "Target user not found" } };

            if (actionType === "suspend_account") {
              if (targetUserId === viewerId) {
                return { data: null, error: { message: "Cannot suspend your own account" } };
              }
              const targetAccess = state.accessByUser.get(targetUserId);
              if (!targetAccess) return { data: null, error: { message: "Target user access record not found" } };
              if (actorRole === "moderator" && targetAccess.role === "admin") {
                return { data: null, error: { message: "Moderators cannot suspend administrator accounts" } };
              }
              targetAccess.account_status = "suspended";
            }
            nextReportStatus = "actioned";
          }

          if (reportId && nextReportStatus && !["mark_under_review", "dismiss_report"].includes(actionType)) {
            const r = state.reports.find((x) => x.id === reportId);
            if (r && (r.status === "pending" || r.status === "under_review")) {
              r.status = nextReportStatus;
              r.reviewed_at = nowIso();
              r.reviewed_by = viewerId;
            }
          }

          const actionRow: StoredModAction = {
            id: nextUuid(),
            moderator_id: viewerId,
            action_type: actionType,
            target_type: targetType,
            target_id: targetId,
            report_id: reportId,
            reason,
            internal_note: note,
            created_at: nowIso(),
          };
          state.modActions.push(actionRow);

          let warningId: string | null = null;
          if (actionType === "issue_warning") {
            let targetUserId: string | null = null;
            if (targetType === "user") targetUserId = targetId;
            if (targetType === "post") targetUserId = state.posts.find((x) => x.id === targetId)?.author_id ?? null;
            if (targetType === "comment") targetUserId = state.comments.find((x) => x.id === targetId)?.author_id ?? null;
            if (targetUserId) {
              warningId = nextUuid();
              state.accountWarnings.push({
                id: warningId,
                user_id: targetUserId,
                issued_by: viewerId,
                moderation_action_id: actionRow.id,
                report_id: reportId,
                target_type: targetType,
                target_id: targetId,
                policy_reason: reason,
                created_at: actionRow.created_at,
                acknowledged_at: null,
              });
            }
          }

          return {
            data: {
              action_id: actionRow.id,
              warning_id: warningId,
              action_type: actionRow.action_type,
              target_type: actionRow.target_type,
              target_id: actionRow.target_id,
              report_id: actionRow.report_id,
              report_status: nextReportStatus,
            },
            error: null,
          };
        }

        if (fn === "get_my_account_warnings") {
          if (!isActiveOnboarded(viewerId)) return { data: [], error: null };
          return {
            data: state.accountWarnings
              .filter((w) => w.user_id === viewerId)
              .sort((a, b) => b.created_at.localeCompare(a.created_at))
              .map((w) => ({
                id: w.id,
                target_type: w.target_type,
                policy_reason: w.policy_reason,
                created_at: w.created_at,
                acknowledged_at: w.acknowledged_at,
              })),
            error: null,
          };
        }

        if (fn === "acknowledge_account_warning") {
          if (!isActiveOnboarded(viewerId)) {
            return { data: null, error: { message: "Authentication required" } };
          }
          const warning = state.accountWarnings.find(
            (w) => w.id === args.p_warning_id && w.user_id === viewerId,
          );
          if (!warning) {
            return { data: null, error: { message: "Warning not found" } };
          }
          if (!warning.acknowledged_at) {
            warning.acknowledged_at = nowIso();
          }
          return { data: warning.acknowledged_at, error: null };
        }

        if (fn === "get_community_posts_feed") {
          if (!isActiveOnboarded(viewerId)) return { data: [], error: null };
          const pTopic = args.p_topic ? String(args.p_topic) : null;
          const pPostType = args.p_post_type ? String(args.p_post_type) : null;
          const pPostId = args.p_post_id ? String(args.p_post_id) : null;
          const pLimit = Number(args.p_limit ?? 15);
          const pOffset = Number(args.p_offset ?? 0);

          const filtered = state.posts
            .filter(
              (p) =>
                p.status === "approved" &&
                p.deleted_at === null &&
                !isBlockedBetween(viewerId, p.author_id) &&
                (!pPostId || p.id === pPostId) &&
                (!pTopic || p.topic === pTopic) &&
                (!pPostType || p.post_type === pPostType),
            )
            .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))
            .slice(pOffset, pOffset + pLimit);

          const out = filtered.map((p) => {
            const visibleReacts = state.reactions.filter(
              (r) => r.post_id === p.id && !isBlockedBetween(viewerId, r.user_id),
            );
            const reactionCounts = {
              "sending-support": visibleReacts.filter((r) => r.reaction_type === "sending-support").length,
              "i-understand": visibleReacts.filter((r) => r.reaction_type === "i-understand").length,
              "thank-you": visibleReacts.filter((r) => r.reaction_type === "thank-you").length,
              "celebrating-you": visibleReacts.filter((r) => r.reaction_type === "celebrating-you").length,
            };
            const viewerReaction =
              state.reactions.find((r) => r.post_id === p.id && r.user_id === viewerId)?.reaction_type ?? null;
            const commentCount = state.comments.filter(
              (c) =>
                c.post_id === p.id &&
                c.status === "approved" &&
                c.deleted_at === null &&
                !isBlockedBetween(viewerId, c.author_id),
            ).length;

            return {
              id: p.id,
              author_handle: state.profileByUser.get(p.author_id)?.handle ?? "kalma_member",
              is_own: p.author_id === viewerId,
              topic: p.topic,
              post_type: p.post_type,
              content: p.content,
              content_warning: p.content_warning,
              status: p.status,
              created_at: p.created_at,
              updated_at: p.updated_at,
              reaction_counts: reactionCounts,
              viewer_reaction: viewerReaction,
              comment_count: commentCount,
            };
          });

          return { data: out, error: null };
        }

        if (fn === "get_community_comments_page") {
          if (!isActiveOnboarded(viewerId)) return { data: [], error: null };
          const postId = String(args.p_post_id);
          const pLimit = Number(args.p_limit ?? 20);
          const pOffset = Number(args.p_offset ?? 0);
          const post = state.posts.find((p) => p.id === postId);
          if (!post || post.status !== "approved" || post.deleted_at !== null || isBlockedBetween(viewerId, post.author_id)) {
            return { data: [], error: null };
          }
          const rows = state.comments
            .filter(
              (c) =>
                c.post_id === postId &&
                c.status === "approved" &&
                c.deleted_at === null &&
                !isBlockedBetween(viewerId, c.author_id),
            )
            .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
            .slice(pOffset, pOffset + pLimit)
            .map((c) => ({
              id: c.id,
              post_id: c.post_id,
              author_handle: state.profileByUser.get(c.author_id)?.handle ?? "kalma_member",
              is_own: c.author_id === viewerId,
              content: c.content,
              status: c.status,
              created_at: c.created_at,
              updated_at: c.updated_at,
            }));
          return { data: rows, error: null };
        }

        if (fn === "set_community_reaction") {
          if (!isActiveOnboarded(viewerId)) return { data: null, error: { code: "42501", message: "Forbidden" } };
          const postId = String(args.p_post_id);
          const reactionType = args.p_reaction_type ? String(args.p_reaction_type) : null;
          const post = state.posts.find((p) => p.id === postId);
          if (!post || post.status !== "approved" || post.deleted_at !== null || isBlockedBetween(viewerId, post.author_id)) {
            return { data: null, error: { message: "Post unavailable" } };
          }
          if (reactionType === null) {
            state.reactions = state.reactions.filter((r) => !(r.post_id === postId && r.user_id === viewerId));
          } else {
            const existing = state.reactions.find((r) => r.post_id === postId && r.user_id === viewerId);
            if (existing) existing.reaction_type = reactionType;
            else {
              state.reactions.push({
                id: nextUuid(),
                post_id: postId,
                user_id: viewerId,
                reaction_type: reactionType,
                created_at: nowIso(),
              });
            }
          }
          const visibleReacts = state.reactions.filter(
            (r) => r.post_id === postId && !isBlockedBetween(viewerId, r.user_id),
          );
          return {
            data: {
              post_id: postId,
              reaction_counts: {
                "sending-support": visibleReacts.filter((r) => r.reaction_type === "sending-support").length,
                "i-understand": visibleReacts.filter((r) => r.reaction_type === "i-understand").length,
                "thank-you": visibleReacts.filter((r) => r.reaction_type === "thank-you").length,
                "celebrating-you": visibleReacts.filter((r) => r.reaction_type === "celebrating-you").length,
              },
              viewer_reaction: reactionType,
            },
            error: null,
          };
        }

        if (fn === "get_my_blocked_members") {
          if (!isActiveOnboarded(viewerId)) return { data: [], error: null };
          const rows = state.blocks
            .filter((b) => b.blocker_id === viewerId)
            .sort((a, b) => b.created_at.localeCompare(a.created_at))
            .map((b) => ({
              id: b.id,
              handle: state.profileByUser.get(b.blocked_id)?.handle ?? "kalma_member",
              created_at: b.created_at,
            }));
          return { data: rows, error: null };
        }

        if (fn === "block_community_member") {
          if (!isActiveOnboarded(viewerId)) return { data: null, error: { code: "42501", message: "Forbidden" } };
          let targetUserId: string | null = null;
          if (args.p_post_id) {
            targetUserId = state.posts.find((p) => p.id === args.p_post_id)?.author_id ?? null;
          } else if (args.p_comment_id) {
            targetUserId = state.comments.find((c) => c.id === args.p_comment_id)?.author_id ?? null;
          } else if (args.p_handle) {
            const norm = String(args.p_handle).trim().toLowerCase();
            for (const [uid, p] of state.profileByUser.entries()) {
              if (p.onboarding_completed && p.normalized_handle === norm) targetUserId = uid;
            }
          }
          if (!targetUserId) return { data: null, error: { message: "Member not found" } };
          if (targetUserId === viewerId) return { data: null, error: { message: "Cannot block yourself" } };
          if (state.blocks.some((b) => b.blocker_id === viewerId && b.blocked_id === targetUserId)) {
            return { data: null, error: { code: "23505", message: "Duplicate block" } };
          }
          const block: StoredBlock = {
            id: nextUuid(),
            blocker_id: viewerId,
            blocked_id: targetUserId,
            created_at: nowIso(),
          };
          state.blocks.push(block);
          return {
            data: [
              {
                id: block.id,
                handle: state.profileByUser.get(targetUserId)?.handle ?? "kalma_member",
                created_at: block.created_at,
              },
            ],
            error: null,
          };
        }

        if (fn === "unblock_community_member") {
          if (!isActiveOnboarded(viewerId)) return { data: false, error: { code: "42501", message: "Forbidden" } };
          const before = state.blocks.length;
          if (args.p_block_id) {
            state.blocks = state.blocks.filter((b) => !(b.id === args.p_block_id && b.blocker_id === viewerId));
          } else if (args.p_handle) {
            const norm = String(args.p_handle).trim().toLowerCase();
            let targetId: string | null = null;
            for (const [uid, p] of state.profileByUser.entries()) {
              if (p.normalized_handle === norm) targetId = uid;
            }
            if (targetId) {
              state.blocks = state.blocks.filter((b) => !(b.blocked_id === targetId && b.blocker_id === viewerId));
            }
          }
          return { data: state.blocks.length < before, error: null };
        }

        if (fn === "submit_community_report") {
          if (!isActiveOnboarded(viewerId)) return { data: null, error: { code: "42501", message: "Forbidden" } };
          const targetType = String(args.p_target_type) as "post" | "comment" | "user";
          let resolvedTarget: string | null = null;
          let targetAuthor: string | null = null;
          if (targetType === "post") {
            const p = state.posts.find((x) => x.id === args.p_target_id && !x.deleted_at);
            if (!p) return { data: null, error: { message: "Target not found" } };
            resolvedTarget = p.id;
            targetAuthor = p.author_id;
          } else if (targetType === "comment") {
            const c = state.comments.find((x) => x.id === args.p_target_id && !x.deleted_at);
            if (!c) return { data: null, error: { message: "Target not found" } };
            resolvedTarget = c.id;
            targetAuthor = c.author_id;
          } else {
            if (args.p_handle) {
              const norm = String(args.p_handle).trim().toLowerCase();
              for (const [uid, p] of state.profileByUser.entries()) {
                if (p.onboarding_completed && p.normalized_handle === norm) resolvedTarget = uid;
              }
            } else {
              resolvedTarget = args.p_target_id ? String(args.p_target_id) : null;
            }
            if (!resolvedTarget) return { data: null, error: { message: "Member not found" } };
            targetAuthor = resolvedTarget;
          }
          if (targetAuthor === viewerId) {
            return { data: null, error: { message: "Cannot report your own content" } };
          }
          const dup = state.reports.some(
            (r) =>
              r.reporter_id === viewerId &&
              r.target_type === targetType &&
              r.target_id === resolvedTarget &&
              (r.status === "pending" || r.status === "under_review"),
          );
          if (dup) return { data: null, error: { code: "23505", message: "Duplicate open report" } };
          const ts = nowIso();
          const rep: StoredReport = {
            id: nextUuid(),
            reporter_id: viewerId,
            target_type: targetType,
            target_id: resolvedTarget,
            reason: String(args.p_reason),
            description: args.p_description ? String(args.p_description) : null,
            status: "pending",
            created_at: ts,
            updated_at: ts,
            reviewed_at: null,
            reviewed_by: null,
          };
          state.reports.push(rep);
          return {
            data: [
              {
                id: rep.id,
                target_type: rep.target_type,
                reason: rep.reason,
                status: rep.status,
                created_at: rep.created_at,
              },
            ],
            error: null,
          };
        }

        if (fn === "get_my_community_reports") {
          if (!isActiveOnboarded(viewerId)) return { data: [], error: null };
          return {
            data: state.reports
              .filter((r) => r.reporter_id === viewerId)
              .sort((a, b) => b.created_at.localeCompare(a.created_at))
              .map((r) => ({
                id: r.id,
                target_type: r.target_type,
                target_id: r.target_id,
                reason: r.reason,
                status: r.status,
                created_at: r.created_at,
                reviewed_at: r.reviewed_at,
              })),
            error: null,
          };
        }

        if (fn === "get_moderation_reports_queue") {
          if (!isModOrAdmin(viewerId)) {
            return { data: null, error: { message: "Forbidden: active moderator or admin role required" } };
          }
          const pStatus = args.p_status ? String(args.p_status) : "pending";
          const pLimit = Number(args.p_limit ?? 20);
          const pOffset = Number(args.p_offset ?? 0);
          const rows = state.reports
            .filter((r) => pStatus === "all" || r.status === pStatus)
            .sort((a, b) => b.created_at.localeCompare(a.created_at))
            .slice(pOffset, pOffset + pLimit)
            .map((r) => {
              let target_preview: Record<string, unknown> | null = null;
              if (r.target_type === "post") {
                const cp = state.posts.find((p) => p.id === r.target_id);
                if (cp) {
                  target_preview = {
                    kind: "post",
                    authorHandle: state.profileByUser.get(cp.author_id)?.handle ?? "kalma_member",
                    accountStatus: state.accessByUser.get(cp.author_id)?.account_status ?? "active",
                    content: cp.deleted_at ? "[Deleted by author]" : cp.content,
                    contentWarning: cp.content_warning,
                    status: cp.status,
                    topic: cp.topic,
                    postType: cp.post_type,
                    createdAt: cp.created_at,
                  };
                }
              } else if (r.target_type === "comment") {
                const cc = state.comments.find((c) => c.id === r.target_id);
                if (cc) {
                  target_preview = {
                    kind: "comment",
                    authorHandle: state.profileByUser.get(cc.author_id)?.handle ?? "kalma_member",
                    accountStatus: state.accessByUser.get(cc.author_id)?.account_status ?? "active",
                    content: cc.deleted_at ? "[Deleted by author]" : cc.content,
                    status: cc.status,
                    postId: cc.post_id,
                    createdAt: cc.created_at,
                  };
                }
              } else if (r.target_type === "user") {
                target_preview = {
                  kind: "user",
                  authorHandle: state.profileByUser.get(r.target_id)?.handle ?? "kalma_member",
                  accountStatus: state.accessByUser.get(r.target_id)?.account_status ?? "active",
                };
              }
              return {
                id: r.id,
                target_type: r.target_type,
                target_id: r.target_id,
                reason: r.reason,
                description: r.description,
                status: r.status,
                created_at: r.created_at,
                updated_at: r.updated_at,
                reviewed_at: r.reviewed_at,
                reporter_handle: state.profileByUser.get(r.reporter_id)?.handle ?? "kalma_member",
                reviewed_by_handle: r.reviewed_by
                  ? state.profileByUser.get(r.reviewed_by)?.handle ?? "kalma_moderator"
                  : null,
                target_preview,
              };
            });
          return { data: rows, error: null };
        }

        if (fn === "get_moderation_actions_log") {
          if (!isModOrAdmin(viewerId)) {
            return { data: null, error: { message: "Forbidden: active moderator or admin role required" } };
          }
          const pLimit = Number(args.p_limit ?? 40);
          const rows = [...state.modActions]
            .sort((a, b) => b.created_at.localeCompare(a.created_at))
            .slice(0, pLimit)
            .map((a) => ({
              id: a.id,
              moderator_handle: state.profileByUser.get(a.moderator_id)?.handle ?? "kalma_moderator",
              action_type: a.action_type,
              target_type: a.target_type,
              target_id: a.target_id,
              target_handle:
                a.target_type === "user"
                  ? state.profileByUser.get(a.target_id)?.handle ?? "kalma_member"
                  : null,
              report_id: a.report_id,
              reason: a.reason,
              internal_note: a.internal_note,
              created_at: a.created_at,
            }));
          return { data: rows, error: null };
        }

        return { data: null, error: { message: `Unsupported RPC ${fn}` } };
      }),
      from: vi.fn((table: string) => {
        if (table === "user_access") {
          return makeBuilder(() =>
            Array.from(state.accessByUser.entries()).map(([user_id, val]) => ({ user_id, ...val })),
          );
        }
        if (table === "profiles") {
          return makeBuilder(() =>
            Array.from(state.profileByUser.entries()).map(([user_id, val]) => ({ user_id, ...val })),
          );
        }
        if (table === "user_consents") {
          return {
            ...makeBuilder(() => state.consents.filter((c) => c.user_id === viewerId)),
            insert: vi.fn(async (payload: { user_id: string; policy_type: string; policy_version: string }) => {
              if (state.throwDbError) return { error: { message: "Simulated DB failure" } };
              state.consents.push({
                id: nextUuid(),
                user_id: payload.user_id,
                policy_type: payload.policy_type,
                policy_version: payload.policy_version,
                accepted_at: nowIso(),
              });
              return { error: null };
            }),
          };
        }

        if (table === "community_posts") {
          return {
            ...makeBuilder(() => state.posts.filter((p) => canSeePost(viewerId, p))),
            insert: vi.fn((payload: Partial<StoredPost>) => ({
              select: () => ({
                single: async () => {
                  if (state.throwDbError) return { data: null, error: { message: "Simulated DB failure" } };
                  if (!isActiveOnboarded(viewerId) || payload.author_id !== viewerId) {
                    return { data: null, error: { code: "42501", message: "RLS denied" } };
                  }
                  const ts = nowIso();
                  const row: StoredPost = {
                    id: nextUuid(),
                    author_id: viewerId,
                    topic: String(payload.topic),
                    post_type: String(payload.post_type),
                    content: String(payload.content),
                    content_warning: (payload.content_warning as string | null) ?? null,
                    status: "approved",
                    created_at: ts,
                    updated_at: ts,
                    deleted_at: null,
                  };
                  state.posts.push(row);
                  return { data: row, error: null };
                },
              }),
            })),
            update: vi.fn((payload: Partial<StoredPost>) => {
              const filters: Array<(p: StoredPost) => boolean> = [];
              const updBuilder = {
                eq(col: string, val: unknown) {
                  filters.push((p) => (p as Record<string, unknown>)[col] === val);
                  return updBuilder;
                },
                is(col: string, val: null) {
                  filters.push((p) => ((p as Record<string, unknown>)[col] ?? null) === val);
                  return updBuilder;
                },
                select() {
                  return updBuilder;
                },
                async maybeSingle() {
                  const res = await updBuilder.exec();
                  return { data: res.data?.[0] ?? null, error: res.error };
                },
                async exec() {
                  if (state.throwDbError) return { data: null, error: { message: "Simulated DB failure" } };
                  const matched = state.posts.filter(
                    (p) =>
                      p.author_id === viewerId &&
                      p.status === "approved" &&
                      p.deleted_at === null &&
                      filters.every((fn) => fn(p)),
                  );
                  for (const p of matched) {
                    Object.assign(p, payload, { updated_at: nowIso() });
                  }
                  return { data: matched, error: null };
                },
                then<TResult1 = { data: StoredPost[] | null; error: { message: string } | null }>(
                  onfulfilled?: ((value: { data: StoredPost[] | null; error: { message: string } | null }) => TResult1 | PromiseLike<TResult1>) | null,
                ) {
                  return updBuilder.exec().then(onfulfilled ?? undefined);
                },
              };
              return updBuilder;
            }),
          };
        }

        if (table === "community_comments") {
          return {
            ...makeBuilder(() => state.comments.filter((c) => canSeeComment(viewerId, c))),
            insert: vi.fn((payload: Partial<StoredComment>) => ({
              select: () => ({
                single: async () => {
                  if (state.throwDbError) return { data: null, error: { message: "Simulated DB failure" } };
                  const parent = state.posts.find((p) => p.id === payload.post_id);
                  if (
                    !isActiveOnboarded(viewerId) ||
                    payload.author_id !== viewerId ||
                    !parent ||
                    parent.status !== "approved" ||
                    parent.deleted_at !== null ||
                    isBlockedBetween(viewerId, parent.author_id)
                  ) {
                    return { data: null, error: { code: "42501", message: "RLS denied" } };
                  }
                  const ts = nowIso();
                  const row: StoredComment = {
                    id: nextUuid(),
                    post_id: String(payload.post_id),
                    author_id: viewerId,
                    content: String(payload.content),
                    status: "approved",
                    created_at: ts,
                    updated_at: ts,
                    deleted_at: null,
                  };
                  state.comments.push(row);
                  return { data: row, error: null };
                },
              }),
            })),
            update: vi.fn((payload: Partial<StoredComment>) => {
              const filters: Array<(c: StoredComment) => boolean> = [];
              const updBuilder = {
                eq(col: string, val: unknown) {
                  filters.push((c) => (c as Record<string, unknown>)[col] === val);
                  return updBuilder;
                },
                is(col: string, val: null) {
                  filters.push((c) => ((c as Record<string, unknown>)[col] ?? null) === val);
                  return updBuilder;
                },
                select() {
                  return updBuilder;
                },
                async maybeSingle() {
                  const res = await updBuilder.exec();
                  return { data: res.data?.[0] ?? null, error: res.error };
                },
                async exec() {
                  if (state.throwDbError) return { data: null, error: { message: "Simulated DB failure" } };
                  const matched = state.comments.filter(
                    (c) =>
                      c.author_id === viewerId &&
                      c.status === "approved" &&
                      c.deleted_at === null &&
                      filters.every((fn) => fn(c)),
                  );
                  for (const c of matched) {
                    Object.assign(c, payload, { updated_at: nowIso() });
                  }
                  return { data: matched, error: null };
                },
                then<TResult1 = { data: StoredComment[] | null; error: { message: string } | null }>(
                  onfulfilled?: ((value: { data: StoredComment[] | null; error: { message: string } | null }) => TResult1 | PromiseLike<TResult1>) | null,
                ) {
                  return updBuilder.exec().then(onfulfilled ?? undefined);
                },
              };
              return updBuilder;
            }),
          };
        }

        if (table === "community_reactions") {
          return {
            ...makeBuilder(() =>
              state.reactions.filter((r) => {
                const p = state.posts.find((x) => x.id === r.post_id);
                return Boolean(
                  p &&
                    p.status === "approved" &&
                    p.deleted_at === null &&
                    !isBlockedBetween(viewerId, r.user_id) &&
                    !isBlockedBetween(viewerId, p.author_id),
                );
              }),
            ),
            upsert: vi.fn(async (payload: { post_id: string; user_id: string; reaction_type: string }) => {
              if (state.throwDbError) return { error: { message: "Simulated DB failure" } };
              const p = state.posts.find((x) => x.id === payload.post_id);
              if (
                !p ||
                p.status !== "approved" ||
                p.deleted_at !== null ||
                isBlockedBetween(viewerId, p.author_id)
              ) {
                return { error: { code: "42501", message: "RLS denied" } };
              }
              const existing = state.reactions.find(
                (r) => r.post_id === payload.post_id && r.user_id === payload.user_id,
              );
              if (existing) {
                existing.reaction_type = payload.reaction_type;
              } else {
                state.reactions.push({
                  id: nextUuid(),
                  post_id: payload.post_id,
                  user_id: payload.user_id,
                  reaction_type: payload.reaction_type,
                  created_at: nowIso(),
                });
              }
              return { error: null };
            }),
            delete: vi.fn(() => {
              const filters: Array<(r: StoredReaction) => boolean> = [];
              const delBuilder = {
                eq(col: string, val: unknown) {
                  filters.push((r) => (r as Record<string, unknown>)[col] === val);
                  return delBuilder;
                },
                then<TResult1 = { error: { message: string } | null }>(
                  onfulfilled?: ((value: { error: { message: string } | null }) => TResult1 | PromiseLike<TResult1>) | null,
                ) {
                  state.reactions = state.reactions.filter(
                    (r) => !(r.user_id === viewerId && filters.every((fn) => fn(r))),
                  );
                  return Promise.resolve({ error: null }).then(onfulfilled ?? undefined);
                },
              };
              return delBuilder;
            }),
          };
        }

        if (table === "user_blocks") {
          return {
            ...makeBuilder(() => state.blocks.filter((b) => b.blocker_id === viewerId)),
            insert: vi.fn((payload: { blocker_id: string; blocked_id: string }) => ({
              select: () => ({
                single: async () => {
                  if (state.throwDbError) return { data: null, error: { message: "Simulated DB failure" } };
                  if (payload.blocker_id !== viewerId || payload.blocker_id === payload.blocked_id) {
                    return { data: null, error: { code: "42501", message: "RLS denied" } };
                  }
                  if (
                    state.blocks.some(
                      (b) => b.blocker_id === payload.blocker_id && b.blocked_id === payload.blocked_id,
                    )
                  ) {
                    return { data: null, error: { code: "23505", message: "Duplicate block" } };
                  }
                  const row: StoredBlock = {
                    id: nextUuid(),
                    blocker_id: payload.blocker_id,
                    blocked_id: payload.blocked_id,
                    created_at: nowIso(),
                  };
                  state.blocks.push(row);
                  return { data: row, error: null };
                },
              }),
            })),
            delete: vi.fn(() => {
              const filters: Array<(b: StoredBlock) => boolean> = [];
              const delBuilder = {
                eq(col: string, val: unknown) {
                  filters.push((b) => (b as Record<string, unknown>)[col] === val);
                  return delBuilder;
                },
                select() {
                  const deleted: StoredBlock[] = [];
                  state.blocks = state.blocks.filter((b) => {
                    const match = b.blocker_id === viewerId && filters.every((fn) => fn(b));
                    if (match) deleted.push(b);
                    return !match;
                  });
                  return Promise.resolve({ data: deleted, error: null });
                },
              };
              return delBuilder;
            }),
          };
        }

        if (table === "community_reports") {
          return {
            ...makeBuilder(() =>
              state.reports.filter((r) => r.reporter_id === viewerId || isModOrAdmin(viewerId)),
            ),
            insert: vi.fn((payload: Partial<StoredReport>) => ({
              select: () => ({
                single: async () => {
                  if (state.throwDbError) return { data: null, error: { message: "Simulated DB failure" } };
                  const dup = state.reports.some(
                    (r) =>
                      r.reporter_id === payload.reporter_id &&
                      r.target_type === payload.target_type &&
                      r.target_id === payload.target_id &&
                      (r.status === "pending" || r.status === "under_review"),
                  );
                  if (dup) {
                    return { data: null, error: { code: "23505", message: "Duplicate open report" } };
                  }
                  const ts = nowIso();
                  const row: StoredReport = {
                    id: nextUuid(),
                    reporter_id: viewerId,
                    target_type: payload.target_type as "post" | "comment" | "user",
                    target_id: String(payload.target_id),
                    reason: String(payload.reason),
                    description: (payload.description as string | null) ?? null,
                    status: "pending",
                    created_at: ts,
                    updated_at: ts,
                    reviewed_at: null,
                    reviewed_by: null,
                  };
                  state.reports.push(row);
                  return { data: row, error: null };
                },
              }),
            })),
          };
        }

        if (table === "moderation_actions") {
          return makeBuilder(() => (isModOrAdmin(viewerId) ? state.modActions : []));
        }

        throw new Error(`Unexpected table ${table}`);
      }),
    };

    return {
      supabase,
      applyCookies: <T>(res: T): T => res,
    };
  }),
}));

import * as warningsRoute from "@/app/api/account/warnings/route";
import * as blocksRoute from "@/app/api/community/blocks/route";
import * as commentsRoute from "@/app/api/community/comments/route";
import * as postsRoute from "@/app/api/community/posts/route";
import * as reactionsRoute from "@/app/api/community/reactions/route";
import * as reportsRoute from "@/app/api/community/reports/route";
import * as modActionsRoute from "@/app/api/moderation/actions/route";
import * as modReportsRoute from "@/app/api/moderation/reports/route";

function req(url: string, init?: RequestInit & { origin?: string }) {
  const headers = new Headers(init?.headers);
  headers.set("origin", init?.origin ?? "http://localhost:3000");
  headers.set("host", "localhost:3000");
  return new Request(`http://localhost:3000${url}`, { ...init, headers });
}

function actAs(userId: string | null, opts?: { verified?: boolean }) {
  if (!userId) {
    state.currentUser = null;
    return;
  }
  state.currentUser = {
    id: userId,
    email: `${userId}@example.com`,
    email_confirmed_at: opts?.verified === false ? null : "2026-12-13T09:00:00.000Z",
  };
}

describe("Phase 6 Community & Moderation API integration suite", () => {
  beforeEach(() => {
    state.hasConfig = true;
    state.currentUser = null;
    state.rateLimitAllowed = true;
    state.rateLimitStatus = null;
    state.throwDbError = false;
    state.consents = [];
    state.posts = [];
    state.comments = [];
    state.reactions = [];
    state.blocks = [];
    state.reports = [];
    state.modActions = [];
    state.accountWarnings = [];
    state.accessByUser = new Map([
      [USER_ALICE, { role: "member", account_status: "active" }],
      [USER_BOB, { role: "member", account_status: "active" }],
      [USER_MOD, { role: "moderator", account_status: "active" }],
      [USER_ADMIN, { role: "admin", account_status: "active" }],
    ]);
    state.profileByUser = new Map([
      [USER_ALICE, { handle: "quiet_finch", normalized_handle: "quiet_finch", onboarding_completed: true }],
      [USER_BOB, { handle: "warm_cedar", normalized_handle: "warm_cedar", onboarding_completed: true }],
      [USER_MOD, { handle: "lantern_mod", normalized_handle: "lantern_mod", onboarding_completed: true }],
      [USER_ADMIN, { handle: "lantern_admin", normalized_handle: "lantern_admin", onboarding_completed: true }],
    ]);
  });

  it("blocks unauthenticated, unverified, suspended, non-onboarded, and cross-origin requests", async () => {
    const unauth = await postsRoute.GET(req("/api/community/posts"));
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get("Cache-Control")).toContain("no-store");

    actAs(USER_ALICE, { verified: false });
    const unverified = await postsRoute.GET(req("/api/community/posts"));
    expect(unverified.status).toBe(403);

    actAs(USER_ALICE);
    state.accessByUser.set(USER_ALICE, { role: "member", account_status: "suspended" });
    expect((await postsRoute.GET(req("/api/community/posts"))).status).toBe(403);

    state.accessByUser.set(USER_ALICE, { role: "member", account_status: "active" });
    state.profileByUser.set(USER_ALICE, {
      handle: "quiet_finch",
      normalized_handle: "quiet_finch",
      onboarding_completed: false,
    });
    expect((await postsRoute.GET(req("/api/community/posts"))).status).toBe(403);

    state.profileByUser.set(USER_ALICE, {
      handle: "quiet_finch",
      normalized_handle: "quiet_finch",
      onboarding_completed: true,
    });
    const csrfBlocked = await postsRoute.POST(
      req("/api/community/posts", {
        method: "POST",
        origin: "https://evil.example",
        body: JSON.stringify({}),
      }),
    );
    expect(csrfBlocked.status).toBe(403);
  });

  it("requires first-time guidelines confirmation, creates/edits/filters posts, preserves createdAt, and scrubs soft-deleted posts", async () => {
    actAs(USER_ALICE);

    const missingConfirm = await postsRoute.POST(
      req("/api/community/posts", {
        method: "POST",
        body: JSON.stringify({
          topic: "small-wins",
          postType: "small-win",
          content: "Took a slow walk today.",
        }),
      }),
    );
    expect(missingConfirm.status).toBe(400);

    const createdRes = await postsRoute.POST(
      req("/api/community/posts", {
        method: "POST",
        body: JSON.stringify({
          topic: "small-wins",
          postType: "small-win",
          content: "Took a slow walk today.",
          contentWarning: "Mentions fatigue",
          guidelinesConfirmed: true,
        }),
      }),
    );
    expect(createdRes.status).toBe(201);
    const createdJson = (await createdRes.json()) as {
      post: { id: string; authorHandle: string; createdAt: string; edited: boolean; authorId?: string; email?: string };
    };
    expect(createdJson.post.authorHandle).toBe("quiet_finch");
    expect(createdJson.post.edited).toBe(false);
    expect(createdJson.post.authorId).toBeUndefined();
    expect(createdJson.post.email).toBeUndefined();
    expect(state.consents).toHaveLength(1);

    // Second post succeeds without re-sending guidelinesConfirmed
    const secondRes = await postsRoute.POST(
      req("/api/community/posts", {
        method: "POST",
        body: JSON.stringify({
          topic: "daily-check-ins",
          postType: "discussion",
          content: "Checking in before evening.",
        }),
      }),
    );
    expect(secondRes.status).toBe(201);

    // Topic filtering & chronological ordering (newest first)
    const filteredRes = await postsRoute.GET(req("/api/community/posts?topic=small-wins"));
    const filteredJson = (await filteredRes.json()) as { posts: Array<{ id: string }> };
    expect(filteredJson.posts.map((p) => p.id)).toEqual([createdJson.post.id]);

    // Author edit preserves createdAt and sets edited=true
    const editRes = await postsRoute.PATCH(
      req("/api/community/posts", {
        method: "PATCH",
        body: JSON.stringify({
          id: createdJson.post.id,
          topic: "small-wins",
          postType: "small-win",
          content: "Took a slow walk today and rested well.",
          contentWarning: null,
        }),
      }),
    );
    expect(editRes.status).toBe(200);
    const editJson = (await editRes.json()) as { post: { createdAt: string; edited: boolean } };
    expect(editJson.post.createdAt).toBe(createdJson.post.createdAt);
    expect(editJson.post.edited).toBe(true);

    // Cross-user edit & delete rejected
    actAs(USER_BOB);
    expect(
      (
        await postsRoute.PATCH(
          req("/api/community/posts", {
            method: "PATCH",
            body: JSON.stringify({
              id: createdJson.post.id,
              topic: "small-wins",
              postType: "small-win",
              content: "Hijacked",
            }),
          }),
        )
      ).status,
    ).toBe(404);
    expect(
      (await postsRoute.DELETE(req(`/api/community/posts?id=${createdJson.post.id}`, { method: "DELETE" }))).status,
    ).toBe(404);

    // Author soft-deletes and content is scrubbed
    actAs(USER_ALICE);
    const delRes = await postsRoute.DELETE(
      req(`/api/community/posts?id=${createdJson.post.id}`, { method: "DELETE" }),
    );
    expect(delRes.status).toBe(200);
    const stored = state.posts.find((p) => p.id === createdJson.post.id)!;
    expect(stored.status).toBe("deleted");
    expect(stored.deleted_at).not.toBeNull();
    expect(stored.content).toBe("");
    expect((await postsRoute.GET(req(`/api/community/posts?id=${createdJson.post.id}`))).status).toBe(404);
  });

  it("supports flat comments, reactions (1-per-user-per-post), and unavailable post rejections", async () => {
    actAs(USER_ALICE);
    const postRes = await postsRoute.POST(
      req("/api/community/posts", {
        method: "POST",
        body: JSON.stringify({
          topic: "general-support",
          postType: "question",
          content: "How do you wind down after a long day?",
          guidelinesConfirmed: true,
        }),
      }),
    );
    const postId = ((await postRes.json()) as { post: { id: string } }).post.id;

    // Bob replies and reacts
    actAs(USER_BOB);
    const c1Res = await commentsRoute.POST(
      req("/api/community/comments", {
        method: "POST",
        body: JSON.stringify({ postId, content: "Warm tea and putting my phone away." }),
      }),
    );
    expect(c1Res.status).toBe(201);
    const commentId = ((await c1Res.json()) as { comment: { id: string } }).comment.id;

    // Edit own comment
    const cEditRes = await commentsRoute.PATCH(
      req("/api/community/comments", {
        method: "PATCH",
        body: JSON.stringify({ id: commentId, content: "Warm tea and dimming the lights." }),
      }),
    );
    expect(cEditRes.status).toBe(200);
    expect(((await cEditRes.json()) as { comment: { edited: boolean } }).comment.edited).toBe(true);

    // Reaction create, switch, and clear
    const r1 = await reactionsRoute.POST(
      req("/api/community/reactions", {
        method: "POST",
        body: JSON.stringify({ postId, reactionType: "sending-support" }),
      }),
    );
    expect(r1.status).toBe(200);
    const r1Json = (await r1.json()) as { reactionCounts: Record<string, number> };
    expect(r1Json.reactionCounts["sending-support"]).toBe(1);

    const r2 = await reactionsRoute.POST(
      req("/api/community/reactions", {
        method: "POST",
        body: JSON.stringify({ postId, reactionType: "i-understand" }),
      }),
    );
    const r2Json = (await r2.json()) as {
      reactionCounts: Record<string, number>;
      viewerReaction: string | null;
    };
    expect(r2Json.reactionCounts["sending-support"]).toBe(0);
    expect(r2Json.reactionCounts["i-understand"]).toBe(1);
    expect(r2Json.viewerReaction).toBe("i-understand");

    const rDel = await reactionsRoute.DELETE(req(`/api/community/reactions?postId=${postId}`, { method: "DELETE" }));
    const rDelJson = (await rDel.json()) as { viewerReaction: string | null };
    expect(rDelJson.viewerReaction).toBeNull();

    // Alice deletes her post -> Bob cannot comment or react anymore
    actAs(USER_ALICE);
    await postsRoute.DELETE(req(`/api/community/posts?id=${postId}`, { method: "DELETE" }));

    actAs(USER_BOB);
    expect(
      (
        await commentsRoute.POST(
          req("/api/community/comments", {
            method: "POST",
            body: JSON.stringify({ postId, content: "Too late" }),
          }),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await reactionsRoute.POST(
          req("/api/community/reactions", {
            method: "POST",
            body: JSON.stringify({ postId, reactionType: "thank-you" }),
          }),
        )
      ).status,
    ).toBe(404);
  });

  it("enforces self-block denial, duplicate block prevention, bidirectional hiding, private block list, and unblock", async () => {
    actAs(USER_ALICE);
    const pAliceRes = await postsRoute.POST(
      req("/api/community/posts", {
        method: "POST",
        body: JSON.stringify({
          topic: "daily-check-ins",
          postType: "discussion",
          content: "Alice post",
          guidelinesConfirmed: true,
        }),
      }),
    );
    const alicePostId = ((await pAliceRes.json()) as { post: { id: string } }).post.id;

    actAs(USER_BOB);
    const pBobRes = await postsRoute.POST(
      req("/api/community/posts", {
        method: "POST",
        body: JSON.stringify({
          topic: "daily-check-ins",
          postType: "discussion",
          content: "Bob post",
          guidelinesConfirmed: true,
        }),
      }),
    );
    const bobPostId = ((await pBobRes.json()) as { post: { id: string } }).post.id;

    // Self block rejected
    expect(
      (
        await blocksRoute.POST(
          req("/api/community/blocks", {
            method: "POST",
            body: JSON.stringify({ handle: "warm_cedar" }),
          }),
        )
      ).status,
    ).toBe(400);

    // Alice blocks Bob via postId
    actAs(USER_ALICE);
    const bRes = await blocksRoute.POST(
      req("/api/community/blocks", {
        method: "POST",
        body: JSON.stringify({ postId: bobPostId }),
      }),
    );
    expect(bRes.status).toBe(201);
    const blockId = ((await bRes.json()) as { block: { id: string } }).block.id;

    // Duplicate block returns 409
    expect(
      (
        await blocksRoute.POST(
          req("/api/community/blocks", {
            method: "POST",
            body: JSON.stringify({ handle: "warm_cedar" }),
          }),
        )
      ).status,
    ).toBe(409);

    // Alice cannot see Bob's post
    const aliceFeed = (await (await postsRoute.GET(req("/api/community/posts"))).json()) as {
      posts: Array<{ id: string }>;
    };
    expect(aliceFeed.posts.map((p) => p.id)).toEqual([alicePostId]);

    // Bob cannot see Alice's post, cannot comment on it, and cannot read Alice's block list
    actAs(USER_BOB);
    const bobFeed = (await (await postsRoute.GET(req("/api/community/posts"))).json()) as {
      posts: Array<{ id: string }>;
    };
    expect(bobFeed.posts.map((p) => p.id)).toEqual([bobPostId]);
    expect(
      (
        await commentsRoute.POST(
          req("/api/community/comments", {
            method: "POST",
            body: JSON.stringify({ postId: alicePostId, content: "Can I comment?" }),
          }),
        )
      ).status,
    ).toBe(404);
    const bobBlocks = (await (await blocksRoute.GET(req("/api/community/blocks"))).json()) as {
      blocks: unknown[];
    };
    expect(bobBlocks.blocks).toEqual([]);

    // Alice unblocks Bob -> visibility restored
    actAs(USER_ALICE);
    expect((await blocksRoute.DELETE(req(`/api/community/blocks?id=${blockId}`, { method: "DELETE" }))).status).toBe(200);
    const aliceFeedAfter = (await (await postsRoute.GET(req("/api/community/posts"))).json()) as {
      posts: unknown[];
    };
    expect(aliceFeedAfter.posts).toHaveLength(2);
  });

  it("handles reporting (duplicate protection, self-report rejection, urgent guidance) and complete moderation workflow with immutable audit log", async () => {
    actAs(USER_BOB);
    const postRes = await postsRoute.POST(
      req("/api/community/posts", {
        method: "POST",
        body: JSON.stringify({
          topic: "anxiety-overthinking",
          postType: "discussion",
          content: "Harmful post content",
          guidelinesConfirmed: true,
        }),
      }),
    );
    const postId = ((await postRes.json()) as { post: { id: string } }).post.id;

    // Self-report rejected
    expect(
      (
        await reportsRoute.POST(
          req("/api/community/reports", {
            method: "POST",
            body: JSON.stringify({ targetType: "post", targetId: postId, reason: "other" }),
          }),
        )
      ).status,
    ).toBe(400);

    // Alice reports Bob's post for urgent reason
    actAs(USER_ALICE);
    const repRes = await reportsRoute.POST(
      req("/api/community/reports", {
        method: "POST",
        body: JSON.stringify({
          targetType: "post",
          targetId: postId,
          reason: "harmful-advice",
          description: "Giving unsafe medication advice.",
        }),
      }),
    );
    expect(repRes.status).toBe(201);
    const repJson = (await repRes.json()) as {
      report: { id: string };
      urgentNotice: boolean;
      supportGuidance: { urgentPath: string; emergencyNumber: string; crisisHotline: string };
    };
    expect(repJson.urgentNotice).toBe(true);
    expect(repJson.supportGuidance.urgentPath).toBe("/support/urgent");
    expect(repJson.supportGuidance.emergencyNumber).toBe("911");
    expect(repJson.supportGuidance.crisisHotline).toBe("1553");

    // Duplicate open report returns 409
    expect(
      (
        await reportsRoute.POST(
          req("/api/community/reports", {
            method: "POST",
            body: JSON.stringify({
              targetType: "post",
              targetId: postId,
              reason: "harmful-advice",
            }),
          }),
        )
      ).status,
    ).toBe(409);

    // Member cannot access moderation queue or perform actions
    expect((await modReportsRoute.GET(req("/api/moderation/reports"))).status).toBe(403);
    expect(
      (
        await modActionsRoute.POST(
          req("/api/moderation/actions", {
            method: "POST",
            body: JSON.stringify({
              actionType: "hide_post",
              targetType: "post",
              targetId: postId,
              reason: "Unauthorized attempt",
            }),
          }),
        )
      ).status,
    ).toBe(403);

    // Moderator loads queue -> sees safe report & post preview, zero emails/journals/moods
    actAs(USER_MOD);
    const queueRes = await modReportsRoute.GET(req("/api/moderation/reports?status=pending"));
    expect(queueRes.status).toBe(200);
    const queueJson = (await queueRes.json()) as {
      reports: Array<{ targetPreview: { authorHandle: string } }>;
    };
    expect(queueJson.reports).toHaveLength(1);
    expect(queueJson.reports[0].targetPreview.authorHandle).toBe("warm_cedar");
    expect(JSON.stringify(queueJson)).not.toContain("@example.com");

    // Moderator hides post -> audit row created & feed excludes hidden post
    const hideRes = await modActionsRoute.POST(
      req("/api/moderation/actions", {
        method: "POST",
        body: JSON.stringify({
          actionType: "hide_post",
          targetType: "post",
          targetId: postId,
          reportId: repJson.report.id,
          reason: "Unsafe medication advice",
          internalNote: "First warning",
        }),
      }),
    );
    expect(hideRes.status).toBe(200);
    expect(state.posts[0].status).toBe("hidden");
    expect(state.reports[0].status).toBe("actioned");
    expect(state.modActions).toHaveLength(1);

    actAs(USER_ALICE);
    const aliceFeed = (await (await postsRoute.GET(req("/api/community/posts"))).json()) as {
      posts: unknown[];
    };
    expect(aliceFeed.posts).toHaveLength(0);

    // Moderator restores hidden post -> feed shows it again
    actAs(USER_MOD);
    expect(
      (
        await modActionsRoute.POST(
          req("/api/moderation/actions", {
            method: "POST",
            body: JSON.stringify({
              actionType: "restore_content",
              targetType: "post",
              targetId: postId,
              reason: "Reviewed and cleared",
            }),
          }),
        )
      ).status,
    ).toBe(200);
    expect(state.posts[0].status).toBe("approved");

    // Moderator cannot suspend self or admin, can suspend Bob
    expect(
      (
        await modActionsRoute.POST(
          req("/api/moderation/actions", {
            method: "POST",
            body: JSON.stringify({
              actionType: "suspend_account",
              targetType: "user",
              targetId: USER_ADMIN,
              reason: "Attempt escalation",
            }),
          }),
        )
      ).status,
    ).toBe(403);

    expect(
      (
        await modActionsRoute.POST(
          req("/api/moderation/actions", {
            method: "POST",
            body: JSON.stringify({
              actionType: "suspend_account",
              targetType: "user",
              targetId: USER_BOB,
              reason: "Repeated safety violations",
            }),
          }),
        )
      ).status,
    ).toBe(200);

    // Suspended Bob is immediately locked out of Community APIs
    actAs(USER_BOB);
    expect((await postsRoute.GET(req("/api/community/posts"))).status).toBe(403);
  });

  it("delivers user-facing guidelines warnings without exposing internal notes or another user's warnings", async () => {
    actAs(USER_BOB);
    const postRes = await postsRoute.POST(
      req("/api/community/posts", {
        method: "POST",
        body: JSON.stringify({
          topic: "general-support",
          postType: "discussion",
          content: "Please stop taking medication cold turkey.",
          guidelinesConfirmed: true,
        }),
      }),
    );
    const postId = ((await postRes.json()) as { post: { id: string } }).post.id;

    actAs(USER_MOD);
    const warnRes = await modActionsRoute.POST(
      req("/api/moderation/actions", {
        method: "POST",
        body: JSON.stringify({
          actionType: "issue_warning",
          targetType: "post",
          targetId: postId,
          reason: "Please avoid giving medical or medication advice.",
          internalNote: "Private moderator note — never visible to members.",
        }),
      }),
    );
    expect(warnRes.status).toBe(200);
    expect(state.accountWarnings).toHaveLength(1);

    // Alice cannot see Bob's warning
    actAs(USER_ALICE);
    const aliceWarnings = (await (await warningsRoute.GET(req("/api/account/warnings"))).json()) as {
      warnings: unknown[];
    };
    expect(aliceWarnings.warnings).toHaveLength(0);

    // Bob sees the warning reason, never internalNote or issuer UUID, and can acknowledge it
    actAs(USER_BOB);
    const bobWarningsRes = await warningsRoute.GET(req("/api/account/warnings"));
    expect(bobWarningsRes.status).toBe(200);
    const bobWarningsText = await bobWarningsRes.text();
    expect(bobWarningsText).toContain("Please avoid giving medical or medication advice.");
    expect(bobWarningsText).not.toContain("Private moderator note");
    expect(bobWarningsText).not.toContain(USER_MOD);
    const bobWarnings = JSON.parse(bobWarningsText) as {
      warnings: Array<{ id: string; acknowledgedAt: string | null }>;
    };
    expect(bobWarnings.warnings).toHaveLength(1);
    expect(bobWarnings.warnings[0].acknowledgedAt).toBeNull();

    const ackRes = await warningsRoute.POST(
      req("/api/account/warnings", {
        method: "POST",
        body: JSON.stringify({ warningId: bobWarnings.warnings[0].id }),
      }),
    );
    expect(ackRes.status).toBe(200);
    expect(state.accountWarnings[0].acknowledged_at).not.toBeNull();
  });

  it("enforces rate limiting and returns generic error responses on DB failures", async () => {
    actAs(USER_ALICE);
    state.rateLimitStatus = null;
    state.rateLimitAllowed = false;
    const limited = await postsRoute.POST(
      req("/api/community/posts", {
        method: "POST",
        body: JSON.stringify({
          topic: "general-support",
          postType: "discussion",
          content: "Rate limited post",
          guidelinesConfirmed: true,
        }),
      }),
    );
    expect(limited.status).toBe(429);

    state.rateLimitStatus = "unavailable";
    const unavailable = await postsRoute.POST(
      req("/api/community/posts", {
        method: "POST",
        body: JSON.stringify({
          topic: "general-support",
          postType: "discussion",
          content: "Rate limiter unavailable post",
          guidelinesConfirmed: true,
        }),
      }),
    );
    expect(unavailable.status).toBe(503);

    state.rateLimitStatus = null;
    state.rateLimitAllowed = true;
    state.throwDbError = true;
    const dbErr = await postsRoute.GET(req("/api/community/posts"));
    expect(dbErr.status).toBe(500);
    const errBody = (await dbErr.json()) as { error: string };
    expect(errBody.error).not.toContain("Simulated");
  });

  it("rejects mismatched action/target pairs (400), concurrent actions on already-closed reports (409), missing targets (404), and cross-user warning acknowledgement (404)", async () => {
    actAs(USER_BOB);
    const postRes = await postsRoute.POST(
      req("/api/community/posts", {
        method: "POST",
        body: JSON.stringify({
          topic: "general-support",
          postType: "discussion",
          content: "Post for concurrency check",
          guidelinesConfirmed: true,
        }),
      }),
    );
    const postId = ((await postRes.json()) as { post: { id: string } }).post.id;

    // Missing report target returns 404
    actAs(USER_ALICE);
    expect(
      (
        await reportsRoute.POST(
          req("/api/community/reports", {
            method: "POST",
            body: JSON.stringify({
              targetType: "post",
              targetId: "99999999-9999-4999-8999-999999999999",
              reason: "spam-scam",
            }),
          }),
        )
      ).status,
    ).toBe(404);

    const repRes = await reportsRoute.POST(
      req("/api/community/reports", {
        method: "POST",
        body: JSON.stringify({
          targetType: "post",
          targetId: postId,
          reason: "spam-scam",
        }),
      }),
    );
    const reportId = ((await repRes.json()) as { report: { id: string } }).report.id;

    // Mismatched actionType/targetType returns 400
    actAs(USER_MOD);
    expect(
      (
        await modActionsRoute.POST(
          req("/api/moderation/actions", {
            method: "POST",
            body: JSON.stringify({
              actionType: "hide_post",
              targetType: "comment",
              targetId: postId,
              reportId,
              reason: "Mismatched target test",
            }),
          }),
        )
      ).status,
    ).toBe(400);

    // Moderator closes report by dismissing; concurrent moderator attempting to action/dismiss again receives 409
    expect(
      (
        await modActionsRoute.POST(
          req("/api/moderation/actions", {
            method: "POST",
            body: JSON.stringify({
              actionType: "dismiss_report",
              targetType: "report",
              targetId: reportId,
              reportId,
              reason: "Reviewed and found within guidelines",
            }),
          }),
        )
      ).status,
    ).toBe(200);

    const concurrentHide = await modActionsRoute.POST(
      req("/api/moderation/actions", {
        method: "POST",
        body: JSON.stringify({
          actionType: "hide_post",
          targetType: "post",
          targetId: postId,
          reportId,
          reason: "Concurrent second moderator action",
        }),
      }),
    );
    expect(concurrentHide.status).toBe(409);

    // Re-reporting after previous report dismissal succeeds (duplicate guard is only for open reports)
    actAs(USER_ALICE);
    const reReportRes = await reportsRoute.POST(
      req("/api/community/reports", {
        method: "POST",
        body: JSON.stringify({
          targetType: "post",
          targetId: postId,
          reason: "other",
          description: "Edited with new concern.",
        }),
      }),
    );
    expect(reReportRes.status).toBe(201);

    // Cross-user warning acknowledgement fails with 404
    actAs(USER_MOD);
    const warnRes = await modActionsRoute.POST(
      req("/api/moderation/actions", {
        method: "POST",
        body: JSON.stringify({
          actionType: "issue_warning",
          targetType: "user",
          targetId: USER_BOB,
          reason: "Please follow guidelines",
        }),
      }),
    );
    expect(warnRes.status).toBe(200);
    const warningId = ((await warnRes.json()) as { action: { warning_id: string } }).action.warning_id;

    actAs(USER_ALICE);
    expect(
      (
        await warningsRoute.POST(
          req("/api/account/warnings", {
            method: "POST",
            body: JSON.stringify({ warningId }),
          }),
        )
      ).status,
    ).toBe(404);
  });
});
