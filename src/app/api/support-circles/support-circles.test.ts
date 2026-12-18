import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashInviteToken } from "@/lib/support-circles/server";

type Role = "member" | "moderator" | "admin";
type AccountStatus = "active" | "suspended";

type StoredCircle = {
  id: string;
  owner_id: string;
  name: string;
  description: string;
  guidelines: string;
  guidelines_version: number;
  topic: string;
  visibility: "listed" | "unlisted" | "private";
  join_policy: "open" | "approval" | "invite_only";
  theme_tone: "lavender" | "primary" | "sky" | "moss" | "apricot";
  member_limit: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
};

type StoredMembership = {
  id: string;
  circle_id: string;
  user_id: string;
  role: "owner" | "moderator" | "member";
  status: "pending" | "active" | "declined" | "left" | "removed" | "banned";
  guidelines_accepted_at: string | null;
  guidelines_accepted_version: number | null;
  joined_at: string | null;
  left_at: string | null;
  removed_at: string | null;
  banned_at: string | null;
  created_at: string;
  updated_at: string;
};

type StoredInvitation = {
  id: string;
  circle_id: string;
  inviter_id: string;
  invitee_id: string;
  token_hash: string;
  status: "pending" | "accepted" | "declined" | "revoked" | "expired";
  expires_at: string;
  responded_at: string | null;
  created_at: string;
  updated_at: string;
};

type StoredCirclePost = {
  id: string;
  circle_id: string;
  author_id: string;
  post_type: "discussion" | "question" | "small-win" | "encouragement";
  content: string;
  content_warning: string | null;
  status: "approved" | "hidden" | "removed" | "deleted";
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

type StoredCircleComment = {
  id: string;
  circle_id: string;
  post_id: string;
  author_id: string;
  content: string;
  status: "approved" | "hidden" | "removed" | "deleted";
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

type StoredCircleReport = {
  id: string;
  circle_id: string;
  reporter_id: string;
  target_type: "circle" | "circle_post" | "circle_comment" | "circle_member";
  target_id: string;
  reason: string;
  description: string | null;
  status: "pending" | "under_review" | "actioned" | "dismissed";
  escalated_to_global: boolean;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
};

type StoredCircleAction = {
  id: string;
  circle_id: string;
  actor_id: string;
  action_type: string;
  target_type: string;
  target_id: string;
  report_id: string | null;
  reason: string;
  created_at: string;
};

type StoredCircleNotification = {
  id: string;
  user_id: string;
  circle_id: string | null;
  event_type: string;
  title: string;
  body: string;
  read_at: string | null;
  created_at: string;
};

type StoredBlock = { blocker_id: string; blocked_id: string };
type StoredWarning = { id: string; user_id: string; policy_reason: string; target_type: string; target_id: string };

const USER_ALICE = "11111111-1111-4111-8111-111111111111";
const USER_BOB = "22222222-2222-4222-8222-222222222222";
const USER_CAROL = "33333333-3333-4333-8333-333333333333";
const USER_MOD = "44444444-4444-4444-8444-444444444444";

let seq = 1;
function nextUuid() {
  const hex = (seq++).toString(16).padStart(12, "0");
  return `bbbbbbbb-bbbb-4bbb-8bbb-${hex}`;
}

const state = vi.hoisted(() => ({
  hasConfig: true,
  currentUser: null as null | { id: string; email: string; email_confirmed_at: string | null },
  accessByUser: new Map<string, { role: Role; account_status: AccountStatus }>(),
  profileByUser: new Map<string, { handle: string; normalized_handle: string; onboarding_completed: boolean }>(),
  circles: [] as StoredCircle[],
  memberships: [] as StoredMembership[],
  invitations: [] as StoredInvitation[],
  posts: [] as StoredCirclePost[],
  comments: [] as StoredCircleComment[],
  reports: [] as StoredCircleReport[],
  actions: [] as StoredCircleAction[],
  notifications: [] as StoredCircleNotification[],
  blocks: [] as StoredBlock[],
  warnings: [] as StoredWarning[],
  rateLimitAllowed: true,
  rateLimitStatus: null as null | "allowed" | "limited" | "unavailable",
  throwDbError: false,
  clockMs: Date.parse("2026-12-14T08:00:00.000Z"),
}));

function nowIso() {
  state.clockMs += 1000;
  return new Date(state.clockMs).toISOString();
}

function isActiveOnboarded(uid: string) {
  const access = state.accessByUser.get(uid);
  const prof = state.profileByUser.get(uid);
  return Boolean(access && access.account_status === "active" && prof?.onboarding_completed);
}

function isModOrAdmin(uid: string) {
  if (!isActiveOnboarded(uid)) return false;
  const role = state.accessByUser.get(uid)?.role;
  return role === "moderator" || role === "admin";
}

function isCircleActiveMember(uid: string, circleId: string) {
  if (!isActiveOnboarded(uid)) return false;
  return state.memberships.some((m) => m.circle_id === circleId && m.user_id === uid && m.status === "active");
}

function getMemberRole(uid: string, circleId: string) {
  return state.memberships.find((m) => m.circle_id === circleId && m.user_id === uid && m.status === "active")?.role ?? null;
}

function isCircleManager(uid: string, circleId: string) {
  const role = getMemberRole(uid, circleId);
  return role === "owner" || role === "moderator";
}

function isBlockedBetween(a: string, b: string) {
  return state.blocks.some((bl) => (bl.blocker_id === a && bl.blocked_id === b) || (bl.blocker_id === b && bl.blocked_id === a));
}

function activeMemberCount(circleId: string) {
  return state.memberships.filter((m) => m.circle_id === circleId && m.status === "active").length;
}

function resolveHandle(uid: string) {
  return state.profileByUser.get(uid)?.handle ?? "kalma_member";
}

function resolveUserByHandle(handle: string) {
  const norm = handle.trim().toLowerCase();
  for (const [uid, p] of state.profileByUser.entries()) {
    if (p.onboarding_completed && p.normalized_handle === norm) return uid;
  }
  return null;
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
    const uid = state.currentUser?.id ?? "";

    const makeTableBuilder = (table: string) => {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      let mode: "select" | "insert" | "update" = "select";
      let insertPayload: Record<string, unknown> | null = null;
      let updatePayload: Record<string, unknown> | null = null;

      const run = () => {
        if (state.throwDbError) return { data: null, error: { message: "Simulated failure" } };

        if (table === "user_access") {
          const accessRows = Array.from(state.accessByUser.entries())
            .map(([id, a]) => ({ user_id: id, role: a.role, account_status: a.account_status }))
            .filter((r) => filters.every((f) => f(r as unknown as Record<string, unknown>)));
          return { data: accessRows, error: null };
        }

        if (table === "profiles") {
          const profRows = Array.from(state.profileByUser.entries())
            .map(([id, p]) => ({ user_id: id, ...p }))
            .filter((r) => filters.every((f) => f(r as unknown as Record<string, unknown>)));
          return { data: profRows, error: null };
        }

        if (table === "support_circle_posts") {
          if (mode === "update" && updatePayload) {
            const matched = state.posts.filter(
              (p) =>
                isCircleActiveMember(uid, p.circle_id) &&
                p.author_id === uid &&
                p.deleted_at === null &&
                p.status === "approved" &&
                state.circles.some((c) => c.id === p.circle_id && c.archived_at === null) &&
                filters.every((f) => f(p as unknown as Record<string, unknown>)),
            );
            for (const p of matched) {
              Object.assign(p, updatePayload, { updated_at: nowIso() });
            }
            return { data: matched.map((m) => ({ ...m })), error: null };
          }
          const visible = state.posts.filter(
            (p) =>
              isCircleActiveMember(uid, p.circle_id) &&
              p.status === "approved" &&
              p.deleted_at === null &&
              !isBlockedBetween(uid, p.author_id) &&
              filters.every((f) => f(p as unknown as Record<string, unknown>)),
          );
          return { data: visible.map((m) => ({ ...m })), error: null };
        }

        if (table === "support_circle_comments") {
          if (mode === "insert" && insertPayload) {
            const cId = String(insertPayload.circle_id);
            const postId = String(insertPayload.post_id);
            const parent = state.posts.find((p) => p.id === postId && p.circle_id === cId && p.status === "approved" && !p.deleted_at);
            const circle = state.circles.find((c) => c.id === cId && !c.archived_at);
            if (!isCircleActiveMember(uid, cId) || !parent || !circle || isBlockedBetween(uid, parent.author_id)) {
              return { data: null, error: { code: "42501", message: "RLS denied" } };
            }
            const ts = nowIso();
            const row: StoredCircleComment = {
              id: nextUuid(),
              circle_id: cId,
              post_id: postId,
              author_id: uid,
              content: String(insertPayload.content),
              status: "approved",
              created_at: ts,
              updated_at: ts,
              deleted_at: null,
            };
            state.comments.push(row);
            return { data: [row], error: null };
          }
          if (mode === "update" && updatePayload) {
            const matched = state.comments.filter(
              (c) =>
                isCircleActiveMember(uid, c.circle_id) &&
                c.author_id === uid &&
                c.deleted_at === null &&
                c.status === "approved" &&
                state.circles.some((ci) => ci.id === c.circle_id && ci.archived_at === null) &&
                filters.every((f) => f(c as unknown as Record<string, unknown>)),
            );
            for (const c of matched) {
              Object.assign(c, updatePayload, { updated_at: nowIso() });
            }
            return { data: matched.map((m) => ({ ...m })), error: null };
          }
        }

        return { data: [], error: null };
      };

      const builder = {
        select() {
          return builder;
        },
        insert(payload: Record<string, unknown>) {
          mode = "insert";
          insertPayload = payload;
          return builder;
        },
        update(payload: Record<string, unknown>) {
          mode = "update";
          updatePayload = payload;
          return builder;
        },
        eq(col: string, val: unknown) {
          filters.push((r) => r[col] === val);
          return builder;
        },
        is(col: string, val: null) {
          filters.push((r) => (r[col] ?? null) === val);
          return builder;
        },
        async maybeSingle() {
          const res = run();
          if (res.error) return res;
          return { data: (res.data as unknown[])?.[0] ?? null, error: null };
        },
        async single() {
          const res = run();
          if (res.error) return res;
          const row = (res.data as unknown[])?.[0];
          return row ? { data: row, error: null } : { data: null, error: { message: "No row" } };
        },
        then<T>(cb?: (v: { data: unknown; error: unknown }) => T | PromiseLike<T>) {
          return Promise.resolve(run()).then(cb);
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
      from: vi.fn((table: string) => makeTableBuilder(table)),
      rpc: vi.fn(async (fn: string, args: Record<string, unknown> = {}) => {
        if (state.throwDbError) return { data: null, error: { message: "Simulated DB failure" } };

        if (fn === "is_circle_active_member") {
          return { data: isCircleActiveMember(uid, String(args.p_circle_id)), error: null };
        }

        if (fn === "create_support_circle") {
          if (!isActiveOnboarded(uid)) return { data: null, error: { message: "Forbidden" } };
          const role = state.accessByUser.get(uid)!.role;
          const activeOwned = state.circles.filter((c) => c.owner_id === uid && c.archived_at === null).length;
          if (role === "member" && activeOwned >= 1) {
            return { data: null, error: { message: "You already run an active Support Circle. Archive or transfer ownership before creating another." } };
          }
          const ts = nowIso();
          const vis = String(args.p_visibility ?? "listed") as StoredCircle["visibility"];
          const policy =
            vis === "private" || vis === "unlisted"
              ? "invite_only"
              : (String(args.p_join_policy ?? "open") as StoredCircle["join_policy"]);
          const circle: StoredCircle = {
            id: nextUuid(),
            owner_id: uid,
            name: String(args.p_name),
            description: String(args.p_description),
            guidelines: String(args.p_guidelines),
            guidelines_version: 1,
            topic: String(args.p_topic),
            visibility: vis,
            join_policy: policy,
            theme_tone: String(args.p_theme_tone ?? "lavender") as StoredCircle["theme_tone"],
            member_limit: Number(args.p_member_limit ?? 12),
            archived_at: null,
            created_at: ts,
            updated_at: ts,
          };
          state.circles.push(circle);
          state.memberships.push({
            id: nextUuid(),
            circle_id: circle.id,
            user_id: uid,
            role: "owner",
            status: "active",
            guidelines_accepted_at: ts,
            guidelines_accepted_version: 1,
            joined_at: ts,
            left_at: null,
            removed_at: null,
            banned_at: null,
            created_at: ts,
            updated_at: ts,
          });
          return { data: { id: circle.id }, error: null };
        }

        if (fn === "get_support_circles_directory") {
          if (!isActiveOnboarded(uid)) return { data: null, error: { message: "Forbidden" } };
          const topic = args.p_topic ? String(args.p_topic) : null;
          const joinPolicy = args.p_join_policy ? String(args.p_join_policy) : null;
          const search = args.p_search ? String(args.p_search).toLowerCase() : null;
          const limit = Number(args.p_limit ?? 20);
          const offset = Number(args.p_offset ?? 0);
          const rows = state.circles
            .filter(
              (c) =>
                c.visibility === "listed" &&
                c.archived_at === null &&
                (!topic || c.topic === topic) &&
                (!joinPolicy || c.join_policy === joinPolicy) &&
                (!search || c.name.toLowerCase().includes(search) || c.description.toLowerCase().includes(search)),
            )
            .slice(offset, offset + limit)
            .map((c) => {
              const mem = state.memberships.find((m) => m.circle_id === c.id && m.user_id === uid);
              const cnt = activeMemberCount(c.id);
              return {
                ...c,
                member_count: cnt,
                is_full: cnt >= c.member_limit,
                viewer_status: mem?.status ?? null,
                viewer_role: mem?.status === "active" ? mem.role : null,
              };
            });
          return { data: rows, error: null };
        }

        if (fn === "get_my_support_circles") {
          if (!isActiveOnboarded(uid)) return { data: [], error: null };
          const myCircleIds = new Set(state.memberships.filter((m) => m.user_id === uid && m.status === "active").map((m) => m.circle_id));
          return {
            data: state.circles
              .filter((c) => myCircleIds.has(c.id))
              .map((c) => {
                const mem = state.memberships.find((m) => m.circle_id === c.id && m.user_id === uid);
                const cnt = activeMemberCount(c.id);
                return {
                  ...c,
                  member_count: cnt,
                  is_full: cnt >= c.member_limit,
                  viewer_status: mem?.status ?? null,
                  viewer_role: mem?.role ?? null,
                };
              }),
            error: null,
          };
        }

        if (fn === "get_support_circle_detail") {
          const cid = String(args.p_circle_id);
          const c = state.circles.find((x) => x.id === cid);
          if (!c || !isActiveOnboarded(uid)) return { data: [], error: null };
          const mem = state.memberships.find((m) => m.circle_id === cid && m.user_id === uid);
          const hasPendingInvite = state.invitations.some(
            (i) => i.circle_id === cid && i.invitee_id === uid && i.status === "pending" && Date.parse(i.expires_at) > state.clockMs,
          );
          if (
            (c.visibility === "private" || c.visibility === "unlisted") &&
            mem?.status !== "active" &&
            mem?.status !== "pending" &&
            !hasPendingInvite &&
            !isModOrAdmin(uid)
          ) {
            return { data: [], error: null };
          }
          if (c.archived_at && mem?.status !== "active" && !isModOrAdmin(uid)) {
            return { data: [], error: null };
          }
          const cnt = activeMemberCount(c.id);
          return {
            data: [
              {
                ...c,
                member_count: cnt,
                is_full: cnt >= c.member_limit,
                viewer_status: mem?.status ?? null,
                viewer_role: mem?.status === "active" ? mem.role : null,
                viewer_guidelines_accepted: Boolean(
                  mem?.status === "active" && (mem.guidelines_accepted_version ?? 0) >= c.guidelines_version,
                ),
                viewer_has_pending_invite: hasPendingInvite,
              },
            ],
            error: null,
          };
        }

        if (fn === "join_support_circle") {
          const cid = String(args.p_circle_id);
          const accept = args.p_accept_guidelines === true;
          if (!isActiveOnboarded(uid)) return { data: null, error: { message: "Forbidden" } };
          if (!accept) return { data: null, error: { message: "You must accept the Support Circle guidelines before joining." } };
          const c = state.circles.find((x) => x.id === cid && !x.archived_at);
          if (!c) return { data: null, error: { message: "Support circle not found or archived" } };
          if (c.visibility === "private" || c.visibility === "unlisted" || c.join_policy === "invite_only") {
            return { data: null, error: { message: "This support circle is invite-only." } };
          }
          const existing = state.memberships.find((m) => m.circle_id === cid && m.user_id === uid);
          if (existing?.status === "banned") return { data: null, error: { message: "You cannot join this support circle." } };
          if (existing?.status === "active") return { data: null, error: { message: "You are already an active member of this circle." } };
          if (existing?.status === "pending") return { data: null, error: { message: "Your join request is already pending approval." } };
          if (activeMemberCount(cid) >= c.member_limit) {
            return { data: null, error: { message: "This support circle is currently full." } };
          }
          const ts = nowIso();
          const nextStatus = c.join_policy === "approval" ? "pending" : "active";
          if (existing) {
            existing.status = nextStatus;
            existing.role = "member";
            existing.guidelines_accepted_at = ts;
            existing.guidelines_accepted_version = c.guidelines_version;
            existing.joined_at = nextStatus === "active" ? ts : null;
          } else {
            state.memberships.push({
              id: nextUuid(),
              circle_id: cid,
              user_id: uid,
              role: "member",
              status: nextStatus,
              guidelines_accepted_at: ts,
              guidelines_accepted_version: c.guidelines_version,
              joined_at: nextStatus === "active" ? ts : null,
              left_at: null,
              removed_at: null,
              banned_at: null,
              created_at: ts,
              updated_at: ts,
            });
          }
          if (nextStatus === "pending") {
            for (const mgr of state.memberships.filter((m) => m.circle_id === cid && m.status === "active" && (m.role === "owner" || m.role === "moderator"))) {
              state.notifications.push({
                id: nextUuid(),
                user_id: mgr.user_id,
                circle_id: cid,
                event_type: "join_request_received",
                title: "New circle join request",
                body: `${resolveHandle(uid)} asked to join ${c.name}.`,
                read_at: null,
                created_at: ts,
              });
            }
          }
          return { data: { status: nextStatus }, error: null };
        }

        if (fn === "accept_circle_guidelines") {
          const cid = String(args.p_circle_id);
          const c = state.circles.find((x) => x.id === cid);
          const mem = state.memberships.find((m) => m.circle_id === cid && m.user_id === uid && m.status === "active");
          if (!c || !mem) return { data: null, error: { message: "Active membership required" } };
          mem.guidelines_accepted_at = nowIso();
          mem.guidelines_accepted_version = c.guidelines_version;
          return { data: true, error: null };
        }

        if (fn === "leave_support_circle") {
          const cid = String(args.p_circle_id);
          const mem = state.memberships.find((m) => m.circle_id === cid && m.user_id === uid && m.status === "active");
          const c = state.circles.find((x) => x.id === cid);
          if (!mem) return { data: null, error: { message: "Active circle membership not found" } };
          if (mem.role === "owner" && !c?.archived_at) {
            return { data: null, error: { message: "Circle owners must transfer ownership or archive the circle before leaving." } };
          }
          mem.status = "left";
          mem.left_at = nowIso();
          return { data: true, error: null };
        }

        if (fn === "get_circle_members_and_requests") {
          const cid = String(args.p_circle_id);
          if (!isCircleActiveMember(uid, cid)) return { data: null, error: { message: "Forbidden" } };
          const mgr = isCircleManager(uid, cid);
          return {
            data: {
              members: state.memberships
                .filter((m) => m.circle_id === cid && m.status === "active")
                .map((m) => ({ handle: resolveHandle(m.user_id), role: m.role, joinedAt: m.joined_at, isSelf: m.user_id === uid })),
              pendingRequests: mgr
                ? state.memberships
                    .filter((m) => m.circle_id === cid && m.status === "pending")
                    .map((m) => ({ membershipId: m.id, handle: resolveHandle(m.user_id), requestedAt: m.created_at }))
                : [],
              pendingInvitations: mgr
                ? state.invitations
                    .filter((i) => i.circle_id === cid && i.status === "pending" && Date.parse(i.expires_at) > state.clockMs)
                    .map((i) => ({
                      invitationId: i.id,
                      inviteeHandle: resolveHandle(i.invitee_id),
                      inviterHandle: resolveHandle(i.inviter_id),
                      status: i.status,
                      expiresAt: i.expires_at,
                      createdAt: i.created_at,
                    }))
                : [],
            },
            error: null,
          };
        }

        if (fn === "review_circle_membership_request") {
          const cid = String(args.p_circle_id);
          const mid = String(args.p_membership_id);
          const decision = String(args.p_decision);
          if (!isCircleManager(uid, cid)) return { data: null, error: { message: "Forbidden: circle moderator or owner role required" } };
          const c = state.circles.find((x) => x.id === cid && !x.archived_at);
          const req = state.memberships.find((m) => m.id === mid && m.circle_id === cid && m.status === "pending");
          if (!c || !req) return { data: null, error: { message: "Pending membership request not found" } };
          const ts = nowIso();
          if (decision === "approve") {
            if (activeMemberCount(cid) >= c.member_limit) return { data: null, error: { message: "This support circle is currently full." } };
            req.status = "active";
            req.joined_at = ts;
            state.notifications.push({
              id: nextUuid(),
              user_id: req.user_id,
              circle_id: cid,
              event_type: "join_approved",
              title: "Join request approved",
              body: `Your request to join ${c.name} was approved.`,
              read_at: null,
              created_at: ts,
            });
            return { data: { status: "active", handle: resolveHandle(req.user_id) }, error: null };
          }
          req.status = "declined";
          state.notifications.push({
            id: nextUuid(),
            user_id: req.user_id,
            circle_id: cid,
            event_type: "join_declined",
            title: "Join request update",
            body: `Your request to join ${c.name} was not approved.`,
            read_at: null,
            created_at: ts,
          });
          return { data: { status: "declined", handle: resolveHandle(req.user_id) }, error: null };
        }

        if (fn === "manage_circle_member") {
          const cid = String(args.p_circle_id);
          const targetHandle = String(args.p_target_handle);
          const action = String(args.p_action);
          if (!isCircleManager(uid, cid)) return { data: null, error: { message: "Forbidden" } };
          const actorRole = getMemberRole(uid, cid);
          const targetUid = resolveUserByHandle(targetHandle);
          if (!targetUid) return { data: null, error: { message: "Member not found" } };
          if (targetUid === uid) return { data: null, error: { message: "You cannot apply this action to yourself" } };
          const mem = state.memberships.find((m) => m.circle_id === cid && m.user_id === targetUid && m.status === "active");
          if (!mem) return { data: null, error: { message: "Target is not an active member" } };
          if (mem.role === "owner") return { data: null, error: { message: "Cannot remove or demote the circle owner" } };
          if ((action === "promote_moderator" || action === "demote_moderator" || mem.role === "moderator") && actorRole !== "owner") {
            return { data: null, error: { message: "Only the circle owner can manage circle moderators" } };
          }
          const ts = nowIso();
          if (action === "remove") {
            mem.status = "removed";
            mem.role = "member";
            mem.removed_at = ts;
          } else if (action === "ban") {
            mem.status = "banned";
            mem.role = "member";
            mem.banned_at = ts;
          } else if (action === "promote_moderator") {
            mem.role = "moderator";
          } else {
            mem.role = "member";
          }
          state.actions.push({
            id: nextUuid(),
            circle_id: cid,
            actor_id: uid,
            action_type: action === "remove" ? "remove_member" : action === "ban" ? "ban_member" : action,
            target_type: "circle_member",
            target_id: targetUid,
            report_id: null,
            reason: String(args.p_reason || "Updated by circle manager"),
            created_at: ts,
          });
          return { data: { ok: true }, error: null };
        }

        if (fn === "update_support_circle_settings") {
          const cid = String(args.p_circle_id);
          if (getMemberRole(uid, cid) !== "owner") return { data: null, error: { message: "Forbidden: circle owner role required" } };
          const c = state.circles.find((x) => x.id === cid && !x.archived_at);
          if (!c) return { data: null, error: { message: "Circle not found" } };
          const nextLimit = args.p_member_limit ? Number(args.p_member_limit) : c.member_limit;
          if (nextLimit < activeMemberCount(cid)) return { data: null, error: { message: "Capacity cannot be lower than active members" } };
          if (args.p_guidelines && String(args.p_guidelines).trim() !== c.guidelines) {
            c.guidelines = String(args.p_guidelines).trim();
            c.guidelines_version += 1;
          }
          if (args.p_name) c.name = String(args.p_name);
          if (args.p_description) c.description = String(args.p_description);
          c.member_limit = nextLimit;
          return { data: { ok: true }, error: null };
        }

        if (fn === "transfer_circle_ownership") {
          const cid = String(args.p_circle_id);
          if (getMemberRole(uid, cid) !== "owner") return { data: null, error: { message: "Forbidden: circle owner role required" } };
          const targetUid = resolveUserByHandle(String(args.p_target_handle));
          const targetMem = state.memberships.find((m) => m.circle_id === cid && m.user_id === targetUid && m.status === "active");
          const ownerMem = state.memberships.find((m) => m.circle_id === cid && m.user_id === uid && m.status === "active");
          const c = state.circles.find((x) => x.id === cid && !x.archived_at);
          if (!c || !targetMem || !ownerMem || targetUid === uid) return { data: null, error: { message: "Select another active member" } };
          c.owner_id = targetUid!;
          ownerMem.role = "member";
          targetMem.role = "owner";
          state.notifications.push({
            id: nextUuid(),
            user_id: targetUid!,
            circle_id: cid,
            event_type: "ownership_transferred",
            title: "Circle ownership transferred",
            body: `You are now the owner of ${c.name}.`,
            read_at: null,
            created_at: nowIso(),
          });
          return { data: { ok: true }, error: null };
        }

        if (fn === "archive_support_circle") {
          const cid = String(args.p_circle_id);
          if (getMemberRole(uid, cid) !== "owner") return { data: null, error: { message: "Forbidden: circle owner role required" } };
          const c = state.circles.find((x) => x.id === cid);
          if (!c) return { data: null, error: { message: "Circle not found" } };
          const ts = nowIso();
          c.archived_at = ts;
          for (const m of state.memberships.filter((x) => x.circle_id === cid && x.status === "active" && x.user_id !== uid)) {
            state.notifications.push({
              id: nextUuid(),
              user_id: m.user_id,
              circle_id: cid,
              event_type: "circle_archived",
              title: "Support Circle archived",
              body: `${c.name} has been archived and is now read-only.`,
              read_at: null,
              created_at: ts,
            });
          }
          return { data: true, error: null };
        }

        if (fn === "create_circle_invitation") {
          const cid = String(args.p_circle_id);
          if (!isCircleManager(uid, cid)) return { data: null, error: { message: "Forbidden: circle moderator or owner role required" } };
          const c = state.circles.find((x) => x.id === cid && !x.archived_at);
          if (!c) return { data: null, error: { message: "Circle not found or archived" } };
          if (activeMemberCount(cid) >= c.member_limit) return { data: null, error: { message: "This support circle is currently full." } };
          const targetUid = resolveUserByHandle(String(args.p_invitee_handle));
          if (!targetUid) return { data: null, error: { message: "No active member found with that handle." } };
          if (!isActiveOnboarded(targetUid)) return { data: null, error: { message: "This account cannot be invited right now." } };
          if (targetUid === uid) return { data: null, error: { message: "You cannot invite yourself." } };
          const mem = state.memberships.find((m) => m.circle_id === cid && m.user_id === targetUid);
          if (mem?.status === "active") return { data: null, error: { message: "This member is already in the circle." } };
          if (mem?.status === "banned") return { data: null, error: { message: "This member cannot be invited to this circle." } };
          if (state.invitations.some((i) => i.circle_id === cid && i.invitee_id === targetUid && i.status === "pending")) {
            return { data: null, error: { code: "23505", message: "duplicate key value" } };
          }
          const ts = nowIso();
          const exp = new Date(state.clockMs + 7 * 86400 * 1000).toISOString();
          const inv: StoredInvitation = {
            id: nextUuid(),
            circle_id: cid,
            inviter_id: uid,
            invitee_id: targetUid,
            token_hash: String(args.p_token_hash),
            status: "pending",
            expires_at: exp,
            responded_at: null,
            created_at: ts,
            updated_at: ts,
          };
          state.invitations.push(inv);
          state.notifications.push({
            id: nextUuid(),
            user_id: targetUid,
            circle_id: cid,
            event_type: "invite_received",
            title: "Support Circle invitation",
            body: `${resolveHandle(uid)} invited you to join ${c.name}.`,
            read_at: null,
            created_at: ts,
          });
          return { data: { id: inv.id, inviteeHandle: resolveHandle(targetUid), expiresAt: exp }, error: null };
        }

        if (fn === "revoke_circle_invitation") {
          const cid = String(args.p_circle_id);
          const iid = String(args.p_invitation_id);
          if (!isCircleManager(uid, cid)) return { data: null, error: { message: "Forbidden" } };
          const inv = state.invitations.find((i) => i.id === iid && i.circle_id === cid && i.status === "pending");
          if (!inv) return { data: false, error: null };
          inv.status = "revoked";
          inv.responded_at = nowIso();
          return { data: true, error: null };
        }

        if (fn === "get_my_circle_invitations") {
          if (!isActiveOnboarded(uid)) return { data: null, error: { message: "Forbidden" } };
          return {
            data: state.invitations
              .filter((i) => i.invitee_id === uid)
              .map((i) => {
                const c = state.circles.find((x) => x.id === i.circle_id)!;
                const cnt = activeMemberCount(c.id);
                return {
                  id: i.id,
                  circle_id: i.circle_id,
                  circle_name: c.name,
                  circle_topic: c.topic,
                  circle_visibility: c.visibility,
                  inviter_handle: resolveHandle(i.inviter_id),
                  status: i.status,
                  expires_at: i.expires_at,
                  created_at: i.created_at,
                  is_full: cnt >= c.member_limit,
                };
              }),
            error: null,
          };
        }

        if (fn === "respond_circle_invitation") {
          if (!isActiveOnboarded(uid)) return { data: null, error: { message: "Forbidden" } };
          const decision = String(args.p_decision);
          const inv = state.invitations.find(
            (i) =>
              i.invitee_id === uid &&
              ((args.p_invitation_id && i.id === args.p_invitation_id) || (args.p_token_hash && i.token_hash === args.p_token_hash)),
          );
          if (!inv) return { data: null, error: { message: "Invitation not found" } };
          if (inv.status !== "pending") return { data: null, error: { message: "This invitation has already been responded to or revoked" } };
          if (Date.parse(inv.expires_at) <= state.clockMs) {
            inv.status = "expired";
            return { data: null, error: { message: "This invitation has expired" } };
          }
          const ts = nowIso();
          if (decision === "decline") {
            inv.status = "declined";
            inv.responded_at = ts;
            return { data: { status: "declined" }, error: null };
          }
          if (args.p_accept_guidelines !== true) return { data: null, error: { message: "Please accept the circle guidelines before joining" } };
          const c = state.circles.find((x) => x.id === inv.circle_id && !x.archived_at);
          if (!c) return { data: null, error: { message: "Circle not found or archived" } };
          if (activeMemberCount(c.id) >= c.member_limit) return { data: null, error: { message: "This support circle is currently full." } };
          const existing = state.memberships.find((m) => m.circle_id === c.id && m.user_id === uid);
          if (existing?.status === "banned") return { data: null, error: { message: "You cannot join this circle." } };
          if (existing) {
            existing.status = "active";
            existing.role = "member";
            existing.joined_at = ts;
            existing.guidelines_accepted_at = ts;
            existing.guidelines_accepted_version = c.guidelines_version;
          } else {
            state.memberships.push({
              id: nextUuid(),
              circle_id: c.id,
              user_id: uid,
              role: "member",
              status: "active",
              guidelines_accepted_at: ts,
              guidelines_accepted_version: c.guidelines_version,
              joined_at: ts,
              left_at: null,
              removed_at: null,
              banned_at: null,
              created_at: ts,
              updated_at: ts,
            });
          }
          inv.status = "accepted";
          inv.responded_at = ts;
          return { data: { status: "accepted", circleId: c.id }, error: null };
        }

        if (fn === "get_circle_posts_feed") {
          const cid = String(args.p_circle_id);
          if (!isCircleActiveMember(uid, cid)) return { data: [], error: null };
          const postType = args.p_post_type ? String(args.p_post_type) : null;
          const postId = args.p_post_id ? String(args.p_post_id) : null;
          const limit = Number(args.p_limit ?? 15);
          const offset = Number(args.p_offset ?? 0);
          return {
            data: state.posts
              .filter(
                (p) =>
                  p.circle_id === cid &&
                  p.status === "approved" &&
                  p.deleted_at === null &&
                  !isBlockedBetween(uid, p.author_id) &&
                  (!postType || p.post_type === postType) &&
                  (!postId || p.id === postId),
              )
              .slice(offset, offset + limit)
              .map((p) => ({
                ...p,
                author_handle: resolveHandle(p.author_id),
                author_circle_role: getMemberRole(p.author_id, cid) ?? "member",
                is_own: p.author_id === uid,
                comment_count: state.comments.filter((c) => c.post_id === p.id && c.status === "approved" && !c.deleted_at).length,
              })),
            error: null,
          };
        }

        if (fn === "create_circle_post") {
          const cid = String(args.p_circle_id);
          if (!isCircleActiveMember(uid, cid)) return { data: null, error: { message: "Forbidden: active membership required" } };
          const c = state.circles.find((x) => x.id === cid);
          if (!c || c.archived_at) return { data: null, error: { message: "This circle is archived and read-only" } };
          const mem = state.memberships.find((m) => m.circle_id === cid && m.user_id === uid && m.status === "active")!;
          if (args.p_accept_guidelines === true) {
            mem.guidelines_accepted_at = nowIso();
            mem.guidelines_accepted_version = c.guidelines_version;
          }
          if ((mem.guidelines_accepted_version ?? 0) < c.guidelines_version) {
            return { data: null, error: { message: "Please accept the updated circle guidelines before posting" } };
          }
          const ts = nowIso();
          const post: StoredCirclePost = {
            id: nextUuid(),
            circle_id: cid,
            author_id: uid,
            post_type: String(args.p_post_type) as StoredCirclePost["post_type"],
            content: String(args.p_content),
            content_warning: args.p_content_warning ? String(args.p_content_warning) : null,
            status: "approved",
            created_at: ts,
            updated_at: ts,
            deleted_at: null,
          };
          state.posts.unshift(post);
          return {
            data: [
              {
                ...post,
                author_handle: resolveHandle(uid),
                author_circle_role: mem.role,
                is_own: true,
                comment_count: 0,
              },
            ],
            error: null,
          };
        }

        if (fn === "get_circle_comments_page") {
          const cid = String(args.p_circle_id);
          const pid = String(args.p_post_id);
          if (!isCircleActiveMember(uid, cid)) return { data: [], error: null };
          const parent = state.posts.find((p) => p.id === pid && p.circle_id === cid && p.status === "approved" && !p.deleted_at);
          if (!parent || isBlockedBetween(uid, parent.author_id)) return { data: [], error: null };
          return {
            data: state.comments
              .filter((c) => c.circle_id === cid && c.post_id === pid && c.status === "approved" && !c.deleted_at && !isBlockedBetween(uid, c.author_id))
              .map((c) => ({
                ...c,
                author_handle: resolveHandle(c.author_id),
                author_circle_role: getMemberRole(c.author_id, cid) ?? "member",
                is_own: c.author_id === uid,
              })),
            error: null,
          };
        }

        if (fn === "submit_circle_report") {
          const cid = String(args.p_circle_id);
          if (!isCircleActiveMember(uid, cid)) return { data: null, error: { message: "Forbidden: active circle membership required" } };
          const targetType = String(args.p_target_type) as StoredCircleReport["target_type"];
          const reason = String(args.p_reason);
          let targetId = args.p_target_id ? String(args.p_target_id) : "";
          if (targetType === "circle_post") {
            const p = state.posts.find((x) => x.id === targetId && x.circle_id === cid && !x.deleted_at);
            if (!p) return { data: null, error: { message: "Circle post not found" } };
            if (p.author_id === uid) return { data: null, error: { message: "Cannot report your own post" } };
          } else if (targetType === "circle_member") {
            if (args.p_target_handle) {
              const resolved = resolveUserByHandle(String(args.p_target_handle));
              if (!resolved || !state.memberships.some((m) => m.circle_id === cid && m.user_id === resolved)) {
                return { data: null, error: { message: "Circle member not found" } };
              }
              targetId = resolved;
            } else {
              const memMatch = state.memberships.find((m) => m.circle_id === cid && m.user_id === targetId);
              if (!memMatch) return { data: null, error: { message: "Circle member not found" } };
            }
            if (targetId === uid) return { data: null, error: { message: "Cannot report your own account" } };
          }
          if (state.reports.some((r) => r.reporter_id === uid && r.circle_id === cid && r.target_type === targetType && r.target_id === targetId && (r.status === "pending" || r.status === "under_review"))) {
            return { data: null, error: { code: "23505", message: "duplicate report" } };
          }
          const ts = nowIso();
          const escalated = targetType === "circle" || ["threatening", "harmful-advice", "inappropriate-graphic"].includes(reason);
          const rep: StoredCircleReport = {
            id: nextUuid(),
            circle_id: cid,
            reporter_id: uid,
            target_type: targetType,
            target_id: targetId,
            reason,
            description: args.p_description ? String(args.p_description) : null,
            status: "pending",
            escalated_to_global: escalated,
            reviewed_by: null,
            reviewed_at: null,
            created_at: ts,
            updated_at: ts,
          };
          state.reports.push(rep);
          return { data: [rep], error: null };
        }

        if (fn === "get_circle_moderation_queue") {
          const cid = String(args.p_circle_id);
          if (!isCircleManager(uid, cid)) return { data: null, error: { message: "Forbidden: circle moderator or owner role required" } };
          const status = String(args.p_status ?? "pending");
          return {
            data: state.reports
              .filter((r) => r.circle_id === cid && (status === "all" || r.status === status))
              .map((r) => ({
                id: r.id,
                target_type: r.target_type,
                target_id: r.target_id,
                reason: r.reason,
                description: r.description,
                status: r.status,
                escalated_to_global: r.escalated_to_global,
                created_at: r.created_at,
                reviewed_at: r.reviewed_at,
                reviewed_by_handle: r.reviewed_by ? resolveHandle(r.reviewed_by) : null,
                target_preview: { kind: r.target_type },
              })),
            error: null,
          };
        }

        if (fn === "get_circle_actions_log") {
          const cid = String(args.p_circle_id);
          if (!isCircleManager(uid, cid)) return { data: null, error: { message: "Forbidden: circle moderator or owner role required" } };
          return {
            data: state.actions
              .filter((a) => a.circle_id === cid)
              .map((a) => ({
                ...a,
                actor_handle: resolveHandle(a.actor_id),
                target_handle: a.target_type === "circle_member" ? resolveHandle(a.target_id) : null,
              })),
            error: null,
          };
        }

        if (fn === "perform_circle_moderation_action") {
          const cid = String(args.p_circle_id);
          if (!isCircleManager(uid, cid)) return { data: null, error: { message: "Forbidden: circle moderator or owner role required" } };
          const action = String(args.p_action_type);
          const targetId = String(args.p_target_id);
          const reportId = args.p_report_id ? String(args.p_report_id) : null;
          if (action === "hide_post") {
            if (reportId) {
              const r = state.reports.find((x) => x.id === reportId && x.circle_id === cid);
              if (!r) return { data: null, error: { message: "Circle report not found" } };
              if (r.status !== "pending" && r.status !== "under_review") return { data: null, error: { message: "Circle report already closed" } };
            }
            const p = state.posts.find((x) => x.id === targetId && x.circle_id === cid);
            if (!p) return { data: null, error: { message: "Circle post not found" } };
            p.status = "hidden";
          } else if (action === "escalate_report" || action === "dismiss_report" || action === "mark_under_review") {
            const r = state.reports.find((x) => x.id === (reportId ?? targetId) && x.circle_id === cid);
            if (!r) return { data: null, error: { message: "Circle report not found" } };
            if (r.status !== "pending" && r.status !== "under_review") return { data: null, error: { message: "Circle report already closed" } };
            if (action === "escalate_report") {
              r.escalated_to_global = true;
              r.status = "under_review";
            } else if (action === "dismiss_report") {
              r.status = "dismissed";
            } else {
              r.status = "under_review";
            }
            r.reviewed_by = uid;
            r.reviewed_at = nowIso();
          }
          if (reportId && action === "hide_post") {
            const r = state.reports.find((x) => x.id === reportId && x.circle_id === cid);
            if (r && (r.status === "pending" || r.status === "under_review")) {
              r.status = "actioned";
              r.reviewed_by = uid;
              r.reviewed_at = nowIso();
            }
          }
          state.actions.push({
            id: nextUuid(),
            circle_id: cid,
            actor_id: uid,
            action_type: action,
            target_type: String(args.p_target_type),
            target_id: targetId,
            report_id: reportId,
            reason: String(args.p_reason),
            created_at: nowIso(),
          });
          return { data: { ok: true }, error: null };
        }

        if (fn === "get_moderation_reports_queue" || fn === "get_moderation_actions_log") {
          if (!isModOrAdmin(uid)) return { data: null, error: { message: "Forbidden" } };
          return { data: [], error: null };
        }

        if (fn === "get_moderation_escalated_circle_reports") {
          if (!isModOrAdmin(uid)) return { data: null, error: { message: "Forbidden" } };
          const status = String(args.p_status ?? "pending");
          return {
            data: state.reports
              .filter((r) => r.escalated_to_global && (status === "all" || r.status === status))
              .map((r) => ({
                id: r.id,
                circle_id: r.circle_id,
                circle_name: state.circles.find((c) => c.id === r.circle_id)?.name ?? "Support Circle",
                target_type: r.target_type,
                target_id: r.target_id,
                reason: r.reason,
                description: r.description,
                status: r.status,
                created_at: r.created_at,
                reviewed_at: r.reviewed_at,
                reporter_handle: resolveHandle(r.reporter_id),
                reviewed_by_handle: r.reviewed_by ? resolveHandle(r.reviewed_by) : null,
                target_preview: { kind: r.target_type },
              })),
            error: null,
          };
        }

        if (fn === "perform_global_circle_moderation_action") {
          if (!isModOrAdmin(uid)) return { data: null, error: { message: "Forbidden" } };
          const action = String(args.p_action_type);
          const cid = String(args.p_circle_id);
          const targetId = String(args.p_target_id);
          const reportId = args.p_report_id ? String(args.p_report_id) : null;
          const lookupReportId = action === "dismiss_report" || action === "mark_under_review" ? (reportId ?? targetId) : reportId;
          if (lookupReportId) {
            const r = state.reports.find((x) => x.id === lookupReportId && x.circle_id === cid && x.escalated_to_global);
            if (!r) return { data: null, error: { message: "Escalated circle report not found" } };
            if (r.status !== "pending" && r.status !== "under_review") {
              return { data: null, error: { message: "Escalated circle report already closed" } };
            }
          }
          if (action === "dismiss_report") {
            const r = state.reports.find((x) => x.id === lookupReportId);
            if (r) {
              r.status = "dismissed";
              r.reviewed_by = uid;
              r.reviewed_at = nowIso();
            }
          } else if (action === "mark_under_review") {
            const r = state.reports.find((x) => x.id === lookupReportId);
            if (r) {
              r.status = "under_review";
              r.reviewed_by = uid;
              r.reviewed_at = nowIso();
            }
          } else if (action === "archive_circle") {
            const c = state.circles.find((x) => x.id === cid);
            if (!c) return { data: null, error: { message: "Circle not found" } };
            c.archived_at = nowIso();
          } else if (action === "issue_warning") {
            state.warnings.push({
              id: nextUuid(),
              user_id: USER_BOB,
              policy_reason: String(args.p_reason),
              target_type: String(args.p_target_type),
              target_id: targetId,
            });
          } else if (action === "remove_content") {
            const p = state.posts.find((x) => x.id === targetId && x.circle_id === cid);
            if (p) p.status = "removed";
          }
          if (reportId && action !== "dismiss_report" && action !== "mark_under_review") {
            const r = state.reports.find((x) => x.id === reportId);
            if (r) {
              r.status = "actioned";
              r.reviewed_by = uid;
              r.reviewed_at = nowIso();
            }
          }
          return { data: { actionId: nextUuid() }, error: null };
        }

        if (fn === "get_my_circle_notifications") {
          return {
            data: state.notifications.filter((n) => n.user_id === uid),
            error: null,
          };
        }

        if (fn === "mark_circle_notifications_read") {
          const nid = args.p_notification_id ? String(args.p_notification_id) : null;
          const ts = nowIso();
          for (const n of state.notifications.filter((x) => x.user_id === uid && (!nid || x.id === nid))) {
            n.read_at = n.read_at ?? ts;
          }
          return { data: 1, error: null };
        }

        return { data: null, error: null };
      }),
    };

    return {
      supabase,
      applyCookies: <T,>(response: T) => response,
    };
  }),
}));

import * as circlesRoute from "./route";
import * as circleDetailRoute from "./[circleId]/route";
import * as membershipRoute from "./[circleId]/membership/route";
import * as circleInvitesRoute from "./[circleId]/invitations/route";
import * as myInvitesRoute from "./invitations/route";
import * as postsRoute from "./[circleId]/posts/route";
import * as commentsRoute from "./[circleId]/comments/route";
import * as reportsRoute from "./[circleId]/reports/route";
import * as circleModRoute from "./[circleId]/moderation/route";
import * as globalReportsRoute from "../moderation/reports/route";
import * as globalActionsRoute from "../moderation/actions/route";

function setActor(userId: string | null, opts?: { verified?: boolean }) {
  if (!userId) {
    state.currentUser = null;
    return;
  }
  state.currentUser = {
    id: userId,
    email: `${userId.slice(0, 6)}@example.com`,
    email_confirmed_at: opts?.verified === false ? null : "2026-12-01T00:00:00.000Z",
  };
}

function makeReq(url: string, method = "GET", body?: unknown, headers?: Record<string, string>) {
  return new Request(url, {
    method,
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
  });
}

function seedUsers() {
  state.accessByUser.set(USER_ALICE, { role: "member", account_status: "active" });
  state.accessByUser.set(USER_BOB, { role: "member", account_status: "active" });
  state.accessByUser.set(USER_CAROL, { role: "member", account_status: "active" });
  state.accessByUser.set(USER_MOD, { role: "moderator", account_status: "active" });

  state.profileByUser.set(USER_ALICE, { handle: "alice_calm", normalized_handle: "alice_calm", onboarding_completed: true });
  state.profileByUser.set(USER_BOB, { handle: "bob_steady", normalized_handle: "bob_steady", onboarding_completed: true });
  state.profileByUser.set(USER_CAROL, { handle: "carol_kind", normalized_handle: "carol_kind", onboarding_completed: true });
  state.profileByUser.set(USER_MOD, { handle: "mod_guardian", normalized_handle: "mod_guardian", onboarding_completed: true });
}

beforeEach(() => {
  seq = 1;
  state.hasConfig = true;
  state.currentUser = null;
  state.accessByUser.clear();
  state.profileByUser.clear();
  state.circles = [];
  state.memberships = [];
  state.invitations = [];
  state.posts = [];
  state.comments = [];
  state.reports = [];
  state.actions = [];
  state.notifications = [];
  state.blocks = [];
  state.warnings = [];
  state.rateLimitAllowed = true;
  state.rateLimitStatus = null;
  state.throwDbError = false;
  seedUsers();
});

type TestJson = Record<string, any>;

async function readJson<T = TestJson>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

async function createCircleAs(actorId: string, overrides?: Record<string, unknown>) {
  setActor(actorId);
  const res = await circlesRoute.POST(
    makeReq("http://localhost:3000/api/support-circles", "POST", {
      name: "Evening Grounding Circle",
      description: "A gentle peer circle for winding down and sharing small wins.",
      topic: "anxiety-overthinking",
      visibility: "listed",
      joinPolicy: "open",
      memberLimit: 6,
      ...overrides,
    }),
  );
  const json = await readJson<{ circle?: { id: string } }>(res);
  return { res, json, circleId: json.circle?.id as string };
}

describe("Phase 7 Support Circles API & Security Integration Suite", () => {
  it("1-7: blocks unauthenticated, unverified, suspended, non-onboarded, cross-origin CSRF, unknown keys, and invalid UUIDs", async () => {
    setActor(null);
    expect((await circlesRoute.GET(makeReq("http://localhost:3000/api/support-circles"))).status).toBe(401);

    setActor(USER_ALICE, { verified: false });
    expect((await circlesRoute.GET(makeReq("http://localhost:3000/api/support-circles"))).status).toBe(403);

    setActor(USER_ALICE);
    state.accessByUser.set(USER_ALICE, { role: "member", account_status: "suspended" });
    expect((await circlesRoute.GET(makeReq("http://localhost:3000/api/support-circles"))).status).toBe(403);

    state.accessByUser.set(USER_ALICE, { role: "member", account_status: "active" });
    state.profileByUser.set(USER_ALICE, { handle: "alice_calm", normalized_handle: "alice_calm", onboarding_completed: false });
    expect((await circlesRoute.GET(makeReq("http://localhost:3000/api/support-circles"))).status).toBe(403);

    seedUsers();
    const csrfRes = await circlesRoute.POST(
      makeReq("http://localhost:3000/api/support-circles", "POST", { name: "Test" }, { origin: "https://evil.example" }),
    );
    expect(csrfRes.status).toBe(403);

    const unknownKeyRes = await circlesRoute.POST(
      makeReq("http://localhost:3000/api/support-circles", "POST", {
        name: "Valid Name",
        description: "Valid description long enough for check.",
        topic: "anxiety-overthinking",
        visibility: "listed",
        joinPolicy: "open",
        ownerId: USER_BOB,
      }),
    );
    expect(unknownKeyRes.status).toBe(400);

    const badUuidRes = await circleDetailRoute.GET(
      makeReq("http://localhost:3000/api/support-circles/not-a-uuid"),
      { params: Promise.resolve({ circleId: "not-a-uuid" }) },
    );
    expect(badUuidRes.status).toBe(400);
  });

  it("8-13: enforces 1-active-circle ordinary limit, moderator multi-circle, archived slot release, impersonation block, private=invite_only, and capacity bounds", async () => {
    const first = await createCircleAs(USER_ALICE);
    expect(first.res.status).toBe(201);

    const second = await createCircleAs(USER_ALICE, { name: "Second Circle" });
    expect(second.res.status).toBe(409);

    // Archiving first circle frees ordinary member to create another
    await circleDetailRoute.PATCH(
      makeReq(`http://localhost:3000/api/support-circles/${first.circleId}`, "PATCH", { action: "archive" }),
      { params: Promise.resolve({ circleId: first.circleId }) },
    );
    const afterArchive = await createCircleAs(USER_ALICE, { name: "Fresh Quiet Circle" });
    expect(afterArchive.res.status).toBe(201);

    // Moderator can create multiple active circles
    const mod1 = await createCircleAs(USER_MOD, { name: "Mod Circle One" });
    const mod2 = await createCircleAs(USER_MOD, { name: "Mod Circle Two" });
    expect(mod1.res.status).toBe(201);
    expect(mod2.res.status).toBe(201);

    // Impersonation and clinical name blocking + private visibility policy + capacity bounds
    const impersonate = await createCircleAs(USER_BOB, { name: "Official Kalma Therapist Care" });
    expect(impersonate.res.status).toBe(400);

    const privateOpen = await createCircleAs(USER_BOB, { visibility: "private", joinPolicy: "open" });
    expect(privateOpen.res.status).toBe(400);

    const invalidLimit = await createCircleAs(USER_BOB, { memberLimit: 13 });
    expect(invalidLimit.res.status).toBe(400);
  });

  it("14-18: excludes private/unlisted/archived from directory, enforces unlisted invite-only, and isolates unlisted/private circles from non-members", async () => {
    const listed = await createCircleAs(USER_ALICE, { name: "Listed Calm Circle", topic: "stress-burnout" });
    const unlistedOpenBlocked = await createCircleAs(USER_BOB, {
      name: "Unlisted Open Blocked",
      visibility: "unlisted",
      joinPolicy: "open",
    });
    expect(unlistedOpenBlocked.res.status).toBe(400);

    const unlisted = await createCircleAs(USER_BOB, {
      name: "Unlisted Link Circle",
      visibility: "unlisted",
      joinPolicy: "invite_only",
    });
    expect(unlisted.res.status).toBe(201);
    const priv = await createCircleAs(USER_CAROL, { name: "Secret Private Circle", visibility: "private", joinPolicy: "invite_only" });

    setActor(USER_BOB);
    const dirRes = await circlesRoute.GET(
      makeReq("http://localhost:3000/api/support-circles?topic=stress-burnout&search=Listed"),
    );
    const dirJson = await readJson<{ directory: Array<{ id: string }> }>(dirRes);
    expect(dirRes.status).toBe(200);
    expect(dirJson.directory.map((c) => c.id)).toEqual([listed.circleId]);

    // Non-member cannot view private circle OR unlisted circle details, direct-join unlisted, or read unlisted posts
    const privDetail = await circleDetailRoute.GET(
      makeReq(`http://localhost:3000/api/support-circles/${priv.circleId}`),
      { params: Promise.resolve({ circleId: priv.circleId }) },
    );
    expect(privDetail.status).toBe(404);

    setActor(USER_ALICE);
    const unlistedDetail = await circleDetailRoute.GET(
      makeReq(`http://localhost:3000/api/support-circles/${unlisted.circleId}`),
      { params: Promise.resolve({ circleId: unlisted.circleId }) },
    );
    expect(unlistedDetail.status).toBe(404);

    const unlistedDirectJoin = await membershipRoute.POST(
      makeReq(`http://localhost:3000/api/support-circles/${unlisted.circleId}/membership`, "POST", { acceptGuidelines: true }),
      { params: Promise.resolve({ circleId: unlisted.circleId }) },
    );
    expect(unlistedDirectJoin.status).toBe(403);

    const unlistedPosts = await postsRoute.GET(
      makeReq(`http://localhost:3000/api/support-circles/${unlisted.circleId}/posts`),
      { params: Promise.resolve({ circleId: unlisted.circleId }) },
    );
    expect(unlistedPosts.status).toBe(403);

    // Moderator / invited user can view detail, and invited user joins unlisted circle via explicit invitation
    setActor(USER_MOD);
    const modUnlistedDetail = await circleDetailRoute.GET(
      makeReq(`http://localhost:3000/api/support-circles/${unlisted.circleId}`),
      { params: Promise.resolve({ circleId: unlisted.circleId }) },
    );
    expect(modUnlistedDetail.status).toBe(200);

    setActor(USER_BOB);
    const inviteAlice = await circleInvitesRoute.POST(
      makeReq(`http://localhost:3000/api/support-circles/${unlisted.circleId}/invitations`, "POST", { handle: "alice_calm" }),
      { params: Promise.resolve({ circleId: unlisted.circleId }) },
    );
    expect(inviteAlice.status).toBe(201);

    setActor(USER_ALICE);
    const aliceInvitedDetail = await circleDetailRoute.GET(
      makeReq(`http://localhost:3000/api/support-circles/${unlisted.circleId}`),
      { params: Promise.resolve({ circleId: unlisted.circleId }) },
    );
    expect(aliceInvitedDetail.status).toBe(200);
  });

  it("19-25: enforces open/approval/invite-only join policies, guidelines consent, atomic capacity cap, no waitlist, and banned rejoin block", async () => {
    const approval = await createCircleAs(USER_ALICE, {
      name: "Approval Small Group",
      joinPolicy: "approval",
      memberLimit: 3,
    });

    // Must accept guidelines
    setActor(USER_BOB);
    const noConsent = await membershipRoute.POST(
      makeReq(`http://localhost:3000/api/support-circles/${approval.circleId}/membership`, "POST", { acceptGuidelines: false }),
      { params: Promise.resolve({ circleId: approval.circleId }) },
    );
    expect(noConsent.status).toBe(400);

    const reqJoin = await membershipRoute.POST(
      makeReq(`http://localhost:3000/api/support-circles/${approval.circleId}/membership`, "POST", { acceptGuidelines: true }),
      { params: Promise.resolve({ circleId: approval.circleId }) },
    );
    expect(reqJoin.status).toBe(201);
    expect((await readJson(reqJoin)).status).toBe("pending");

    // Owner gets join request notification & approves
    setActor(USER_ALICE);
    const memListRes = await membershipRoute.GET(
      makeReq(`http://localhost:3000/api/support-circles/${approval.circleId}/membership`),
      { params: Promise.resolve({ circleId: approval.circleId }) },
    );
    const memList = await readJson(memListRes);
    expect(memList.pendingRequests).toHaveLength(1);
    const membershipId = memList.pendingRequests[0].membershipId;

    const approveRes = await membershipRoute.PATCH(
      makeReq(`http://localhost:3000/api/support-circles/${approval.circleId}/membership`, "PATCH", {
        membershipId,
        decision: "approve",
      }),
      { params: Promise.resolve({ circleId: approval.circleId }) },
    );
    expect(approveRes.status).toBe(200);

    // Carol joins (now 3/3 full)
    setActor(USER_CAROL);
    await membershipRoute.POST(
      makeReq(`http://localhost:3000/api/support-circles/${approval.circleId}/membership`, "POST", { acceptGuidelines: true }),
      { params: Promise.resolve({ circleId: approval.circleId }) },
    );
    setActor(USER_ALICE);
    const memList2 = await readJson(
      await membershipRoute.GET(
        makeReq(`http://localhost:3000/api/support-circles/${approval.circleId}/membership`),
        { params: Promise.resolve({ circleId: approval.circleId }) },
      ),
    );
    await membershipRoute.PATCH(
      makeReq(`http://localhost:3000/api/support-circles/${approval.circleId}/membership`, "PATCH", {
        membershipId: memList2.pendingRequests[0].membershipId,
        decision: "approve",
      }),
      { params: Promise.resolve({ circleId: approval.circleId }) },
    );

    // 4th peer blocked when circle is at capacity (3/3)
    setActor(USER_MOD);
    const fullJoin = await membershipRoute.POST(
      makeReq(`http://localhost:3000/api/support-circles/${approval.circleId}/membership`, "POST", { acceptGuidelines: true }),
      { params: Promise.resolve({ circleId: approval.circleId }) },
    );
    expect(fullJoin.status).toBe(409);

    // Ban Bob and ensure he cannot rejoin
    setActor(USER_ALICE);
    const banRes = await membershipRoute.PATCH(
      makeReq(`http://localhost:3000/api/support-circles/${approval.circleId}/membership`, "PATCH", {
        targetHandle: "bob_steady",
        action: "ban",
      }),
      { params: Promise.resolve({ circleId: approval.circleId }) },
    );
    expect(banRes.status).toBe(200);

    setActor(USER_BOB);
    const bannedJoin = await membershipRoute.POST(
      makeReq(`http://localhost:3000/api/support-circles/${approval.circleId}/membership`, "POST", { acceptGuidelines: true }),
      { params: Promise.resolve({ circleId: approval.circleId }) },
    );
    expect(bannedJoin.status).toBe(403);
  });

  it("26-33: handles handle-only invitations, hashed tokens, 7-day expiry, duplicate conflict, revoke, wrong-user guard, and invite acceptance", async () => {
    const priv = await createCircleAs(USER_ALICE, {
      name: "Invite Only Haven",
      visibility: "private",
      joinPolicy: "invite_only",
    });

    setActor(USER_ALICE);
    const invRes = await circleInvitesRoute.POST(
      makeReq(`http://localhost:3000/api/support-circles/${priv.circleId}/invitations`, "POST", { handle: "bob_steady" }),
      { params: Promise.resolve({ circleId: priv.circleId }) },
    );
    expect(invRes.status).toBe(201);
    const invData = await invRes.json();
    expect(JSON.stringify(invData)).not.toContain("@example.com");
    expect(state.invitations[0].token_hash).toHaveLength(64);
    expect(hashInviteToken("sample") !== state.invitations[0].token_hash).toBe(true);

    // Duplicate pending invitation blocked
    const dupRes = await circleInvitesRoute.POST(
      makeReq(`http://localhost:3000/api/support-circles/${priv.circleId}/invitations`, "POST", { handle: "bob_steady" }),
      { params: Promise.resolve({ circleId: priv.circleId }) },
    );
    expect(dupRes.status).toBe(409);

    // Wrong user cannot respond to Bob's invite
    setActor(USER_CAROL);
    const wrongUserResp = await myInvitesRoute.POST(
      makeReq("http://localhost:3000/api/support-circles/invitations", "POST", {
        invitationId: state.invitations[0].id,
        decision: "accept",
        acceptGuidelines: true,
      }),
    );
    expect(wrongUserResp.status).toBe(404);

    // Bob lists & accepts with guidelines consent
    setActor(USER_BOB);
    const bobList = await readJson(await myInvitesRoute.GET(makeReq("http://localhost:3000/api/support-circles/invitations")));
    expect(bobList.invitations).toHaveLength(1);

    const noGuideAccept = await myInvitesRoute.POST(
      makeReq("http://localhost:3000/api/support-circles/invitations", "POST", {
        invitationId: state.invitations[0].id,
        decision: "accept",
        acceptGuidelines: false,
      }),
    );
    expect(noGuideAccept.status).toBe(400);

    const acceptOk = await myInvitesRoute.POST(
      makeReq("http://localhost:3000/api/support-circles/invitations", "POST", {
        invitationId: state.invitations[0].id,
        decision: "accept",
        acceptGuidelines: true,
      }),
    );
    expect(acceptOk.status).toBe(200);

    // Expired invitation rejected
    setActor(USER_ALICE);
    await circleInvitesRoute.POST(
      makeReq(`http://localhost:3000/api/support-circles/${priv.circleId}/invitations`, "POST", { handle: "carol_kind" }),
      { params: Promise.resolve({ circleId: priv.circleId }) },
    );
    state.invitations[1].expires_at = new Date(state.clockMs - 5000).toISOString();
    setActor(USER_CAROL);
    const expiredRes = await myInvitesRoute.POST(
      makeReq("http://localhost:3000/api/support-circles/invitations", "POST", {
        invitationId: state.invitations[1].id,
        decision: "accept",
        acceptGuidelines: true,
      }),
    );
    expect(expiredRes.status).toBe(409);

    // Revoke works for active pending invite
    setActor(USER_ALICE);
    state.invitations[1].status = "pending";
    state.invitations[1].expires_at = new Date(state.clockMs + 50000).toISOString();
    const revokeRes = await circleInvitesRoute.DELETE(
      makeReq(`http://localhost:3000/api/support-circles/${priv.circleId}/invitations?invitationId=${state.invitations[1].id}`, "DELETE"),
      { params: Promise.resolve({ circleId: priv.circleId }) },
    );
    expect(revokeRes.status).toBe(200);
  });

  it("34-41: enforces active-member discussions, edits, deletes, cross-circle isolation, blocks, archived read-only, and guidelines re-acceptance", async () => {
    const circleA = await createCircleAs(USER_ALICE, { name: "Circle Alpha Space", joinPolicy: "open" });
    const circleB = await createCircleAs(USER_CAROL, { name: "Circle Beta Space", joinPolicy: "open" });

    setActor(USER_BOB);
    await membershipRoute.POST(
      makeReq(`http://localhost:3000/api/support-circles/${circleA.circleId}/membership`, "POST", { acceptGuidelines: true }),
      { params: Promise.resolve({ circleId: circleA.circleId }) },
    );

    // Bob shares post & Carol (non-member) cannot read
    const postRes = await postsRoute.POST(
      makeReq(`http://localhost:3000/api/support-circles/${circleA.circleId}/posts`, "POST", {
        postType: "small-win",
        content: "Took a calm 15-minute walk outside today.",
      }),
      { params: Promise.resolve({ circleId: circleA.circleId }) },
    );
    expect(postRes.status).toBe(201);
    const postId = (await readJson(postRes)).post.id as string;

    setActor(USER_CAROL);
    expect(
      (
        await postsRoute.GET(
          makeReq(`http://localhost:3000/api/support-circles/${circleA.circleId}/posts`),
          { params: Promise.resolve({ circleId: circleA.circleId }) },
        )
      ).status,
    ).toBe(403);

    // Alice replies to Bob's post
    setActor(USER_ALICE);
    const replyRes = await commentsRoute.POST(
      makeReq(`http://localhost:3000/api/support-circles/${circleA.circleId}/comments`, "POST", {
        postId,
        content: "Proud of you for taking that quiet step.",
      }),
      { params: Promise.resolve({ circleId: circleA.circleId }) },
    );
    expect(replyRes.status).toBe(201);
    const commentId = (await readJson(replyRes)).comment.id as string;

    // Cross-circle post/comment edit fails
    setActor(USER_BOB);
    const crossEdit = await postsRoute.PATCH(
      makeReq(`http://localhost:3000/api/support-circles/${circleB.circleId}/posts`, "PATCH", {
        id: postId,
        postType: "discussion",
        content: "Cross circle edit",
      }),
      { params: Promise.resolve({ circleId: circleB.circleId }) },
    );
    expect(crossEdit.status).toBe(404);

    // Guidelines bump forces re-acceptance on next post
    setActor(USER_ALICE);
    await circleDetailRoute.PATCH(
      makeReq(`http://localhost:3000/api/support-circles/${circleA.circleId}`, "PATCH", {
        guidelines: "Updated circle guidelines requiring mutual respect and zero medical advice.",
      }),
      { params: Promise.resolve({ circleId: circleA.circleId }) },
    );
    setActor(USER_BOB);
    const blockedByGuide = await postsRoute.POST(
      makeReq(`http://localhost:3000/api/support-circles/${circleA.circleId}/posts`, "POST", {
        postType: "discussion",
        content: "Posting without accepting updated guidelines.",
      }),
      { params: Promise.resolve({ circleId: circleA.circleId }) },
    );
    expect(blockedByGuide.status).toBe(400);

    const acceptedGuidePost = await postsRoute.POST(
      makeReq(`http://localhost:3000/api/support-circles/${circleA.circleId}/posts`, "POST", {
        postType: "discussion",
        content: "Accepted updated guidelines and sharing gently.",
        acceptGuidelines: true,
      }),
      { params: Promise.resolve({ circleId: circleA.circleId }) },
    );
    expect(acceptedGuidePost.status).toBe(201);

    // Block isolation hides Bob's posts from Alice inside the circle
    state.blocks.push({ blocker_id: USER_ALICE, blocked_id: USER_BOB });
    setActor(USER_ALICE);
    const feedAfterBlock = await readJson(
      await postsRoute.GET(
        makeReq(`http://localhost:3000/api/support-circles/${circleA.circleId}/posts`),
        { params: Promise.resolve({ circleId: circleA.circleId }) },
      ),
    );
    expect(feedAfterBlock.posts).toHaveLength(0);

    // Edit & delete own comment works before archiving; archiving freezes edits & posts
    const editReply = await commentsRoute.PATCH(
      makeReq(`http://localhost:3000/api/support-circles/${circleA.circleId}/comments`, "PATCH", {
        id: commentId,
        content: "Updated supportive reply.",
      }),
      { params: Promise.resolve({ circleId: circleA.circleId }) },
    );
    expect(editReply.status).toBe(200);

    await circleDetailRoute.PATCH(
      makeReq(`http://localhost:3000/api/support-circles/${circleA.circleId}`, "PATCH", { action: "archive" }),
      { params: Promise.resolve({ circleId: circleA.circleId }) },
    );
    const archivedPostAttempt = await postsRoute.POST(
      makeReq(`http://localhost:3000/api/support-circles/${circleA.circleId}/posts`, "POST", {
        postType: "discussion",
        content: "Cannot post to archived circle",
      }),
      { params: Promise.resolve({ circleId: circleA.circleId }) },
    );
    expect(archivedPostAttempt.status).toBe(409);
  });

  it("42-50: verifies owner/mod governance, ownership transfer before leaving, anonymous circle reports, global escalation, rate limiting, and zero PII leaks", async () => {
    const circle = await createCircleAs(USER_ALICE, { name: "Moderation Care Circle", joinPolicy: "open" });

    setActor(USER_BOB);
    await membershipRoute.POST(
      makeReq(`http://localhost:3000/api/support-circles/${circle.circleId}/membership`, "POST", { acceptGuidelines: true }),
      { params: Promise.resolve({ circleId: circle.circleId }) },
    );
    const bobPost = await readJson(
      await postsRoute.POST(
        makeReq(`http://localhost:3000/api/support-circles/${circle.circleId}/posts`, "POST", {
          postType: "discussion",
          content: "Test post inside circle",
        }),
        { params: Promise.resolve({ circleId: circle.circleId }) },
      ),
    );

    setActor(USER_CAROL);
    await membershipRoute.POST(
      makeReq(`http://localhost:3000/api/support-circles/${circle.circleId}/membership`, "POST", { acceptGuidelines: true }),
      { params: Promise.resolve({ circleId: circle.circleId }) },
    );

    // Active owner cannot leave without transferring ownership or archiving
    setActor(USER_ALICE);
    const ownerLeaveFail = await membershipRoute.DELETE(
      makeReq(`http://localhost:3000/api/support-circles/${circle.circleId}/membership`, "DELETE"),
      { params: Promise.resolve({ circleId: circle.circleId }) },
    );
    expect(ownerLeaveFail.status).toBe(409);

    // Promote Carol to moderator; Carol cannot demote or remove Alice (owner)
    await membershipRoute.PATCH(
      makeReq(`http://localhost:3000/api/support-circles/${circle.circleId}/membership`, "PATCH", {
        targetHandle: "carol_kind",
        action: "promote_moderator",
      }),
      { params: Promise.resolve({ circleId: circle.circleId }) },
    );
    setActor(USER_CAROL);
    const modRemoveOwner = await membershipRoute.PATCH(
      makeReq(`http://localhost:3000/api/support-circles/${circle.circleId}/membership`, "PATCH", {
        targetHandle: "alice_calm",
        action: "remove",
      }),
      { params: Promise.resolve({ circleId: circle.circleId }) },
    );
    expect(modRemoveOwner.status).toBe(400);

    // Carol reports Bob's post with severe safety reason -> escalates automatically, reporter identity hidden from circle managers
    const repRes = await reportsRoute.POST(
      makeReq(`http://localhost:3000/api/support-circles/${circle.circleId}/reports`, "POST", {
        targetType: "circle_post",
        targetId: bobPost.post.id,
        reason: "harmful-advice",
        description: "Dangerous medical claim",
      }),
      { params: Promise.resolve({ circleId: circle.circleId }) },
    );
    expect(repRes.status).toBe(201);
    const repJson = await readJson(repRes);
    expect(repJson.urgentNotice).toBe(true);
    expect(repJson.report.escalatedToGlobal).toBe(true);

    // Ordinary member (Bob) cannot view circle moderation queue
    setActor(USER_BOB);
    const bobQueueRes = await circleModRoute.GET(
      makeReq(`http://localhost:3000/api/support-circles/${circle.circleId}/moderation`),
      { params: Promise.resolve({ circleId: circle.circleId }) },
    );
    expect(bobQueueRes.status).toBe(403);

    // Owner Alice views circle moderation queue -> reporter_id / reporterHandle strictly omitted!
    setActor(USER_ALICE);
    const aliceQueueRes = await circleModRoute.GET(
      makeReq(`http://localhost:3000/api/support-circles/${circle.circleId}/moderation`),
      { params: Promise.resolve({ circleId: circle.circleId }) },
    );
    expect(aliceQueueRes.status).toBe(200);
    const aliceQueue = await readJson(aliceQueueRes);
    expect(aliceQueue.reports).toHaveLength(1);
    expect(aliceQueue.reports[0].reporterHandle).toBeUndefined();
    expect(aliceQueue.reports[0].reporter_id).toBeUndefined();
    expect(JSON.stringify(aliceQueue.reports)).not.toContain("carol_kind");
    expect(JSON.stringify(aliceQueue.reports)).not.toContain(USER_CAROL);
    expect(JSON.stringify(aliceQueue.actions)).not.toContain(USER_CAROL);

    // Global moderator reviews escalated circle report and removes content
    setActor(USER_MOD);
    const modReportsRes = await globalReportsRoute.GET(makeReq("http://localhost:3000/api/moderation/reports"));
    const modReports = await readJson(modReportsRes);
    expect(modReports.circleReports).toHaveLength(1);

    const globalActionRes = await globalActionsRoute.POST(
      makeReq("http://localhost:3000/api/moderation/actions", "POST", {
        actionType: "remove_content",
        circleId: circle.circleId,
        targetType: "circle_post",
        targetId: bobPost.post.id,
        reportId: modReports.circleReports[0].id,
        reason: "Removed harmful advice following safety escalation",
      }),
    );
    expect(globalActionRes.status).toBe(200);

    // Transfer ownership to Carol allows Alice to leave cleanly
    setActor(USER_ALICE);
    const transferRes = await circleDetailRoute.PATCH(
      makeReq(`http://localhost:3000/api/support-circles/${circle.circleId}`, "PATCH", {
        action: "transfer_ownership",
        targetHandle: "carol_kind",
      }),
      { params: Promise.resolve({ circleId: circle.circleId }) },
    );
    expect(transferRes.status).toBe(200);
    const leaveAfterTransfer = await membershipRoute.DELETE(
      makeReq(`http://localhost:3000/api/support-circles/${circle.circleId}/membership`, "DELETE"),
      { params: Promise.resolve({ circleId: circle.circleId }) },
    );
    expect(leaveAfterTransfer.status).toBe(200);

    // Rate limiting & generic 500 error masking
    state.rateLimitStatus = null;
    state.rateLimitAllowed = false;
    const rateLimited = await circlesRoute.GET(makeReq("http://localhost:3000/api/support-circles"));
    expect(rateLimited.status).toBe(429);

    state.rateLimitStatus = "unavailable";
    const rateUnavailable = await circlesRoute.GET(makeReq("http://localhost:3000/api/support-circles"));
    expect(rateUnavailable.status).toBe(503);

    state.rateLimitStatus = null;
    state.rateLimitAllowed = true;
    state.throwDbError = true;
    const dbErrRes = await circlesRoute.GET(makeReq("http://localhost:3000/api/support-circles"));
    expect(dbErrRes.status).toBe(500);
    const dbErrText = await dbErrRes.text();
    expect(dbErrText).not.toContain("Simulated DB failure");
  });

  it("51-54: blocks cross-circle member ID substitution (404), mismatched circle/global action pairs (400), concurrent closed-report overwrites (409), and capacity overflow on invite accept (409)", async () => {
    const circleA = await createCircleAs(USER_ALICE, {
      name: "Circle Safety One",
      visibility: "private",
      joinPolicy: "invite_only",
      memberLimit: 3,
    });
    const circleB = await createCircleAs(USER_CAROL, {
      name: "Circle Safety Two",
      visibility: "listed",
      joinPolicy: "open",
    });

    // Invite Bob to Circle A and Carol to Circle A (circle A now has Alice + Bob, 1 invite pending for Mod)
    setActor(USER_ALICE);
    await circleInvitesRoute.POST(
      makeReq(`http://localhost:3000/api/support-circles/${circleA.circleId}/invitations`, "POST", { handle: "bob_steady" }),
      { params: Promise.resolve({ circleId: circleA.circleId }) },
    );
    setActor(USER_BOB);
    const bobInv = (await readJson(await myInvitesRoute.GET(makeReq("http://localhost:3000/api/support-circles/invitations")))).invitations[0];
    await myInvitesRoute.POST(
      makeReq("http://localhost:3000/api/support-circles/invitations", "POST", {
        invitationId: bobInv.id,
        decision: "accept",
        acceptGuidelines: true,
      }),
    );

    // Cross-circle member UUID substitution: Bob (in Circle A) cannot report Carol (only in Circle B) via Circle A /reports
    const crossMemberReport = await reportsRoute.POST(
      makeReq(`http://localhost:3000/api/support-circles/${circleA.circleId}/reports`, "POST", {
        targetType: "circle_member",
        targetId: USER_CAROL,
        reason: "harassment",
      }),
      { params: Promise.resolve({ circleId: circleA.circleId }) },
    );
    expect(crossMemberReport.status).toBe(404);

    // Alice posts inside Circle A; Bob reports the post
    setActor(USER_ALICE);
    const alicePost = await readJson(
      await postsRoute.POST(
        makeReq(`http://localhost:3000/api/support-circles/${circleA.circleId}/posts`, "POST", {
          postType: "discussion",
          content: "Gentle check-in inside Circle Safety One.",
        }),
        { params: Promise.resolve({ circleId: circleA.circleId }) },
      ),
    );
    setActor(USER_BOB);
    const repRes = await reportsRoute.POST(
      makeReq(`http://localhost:3000/api/support-circles/${circleA.circleId}/reports`, "POST", {
        targetType: "circle_post",
        targetId: alicePost.post.id,
        reason: "threatening",
      }),
      { params: Promise.resolve({ circleId: circleA.circleId }) },
    );
    expect(repRes.status).toBe(201);
    const reportId = (await readJson(repRes)).report.id as string;

    // Wrong action/target pair in local circle moderation returns 400
    setActor(USER_ALICE);
    const wrongLocalPair = await circleModRoute.POST(
      makeReq(`http://localhost:3000/api/support-circles/${circleA.circleId}/moderation`, "POST", {
        actionType: "hide_post",
        targetType: "circle_comment",
        targetId: alicePost.post.id,
        reportId,
        reason: "Invalid target pairing",
      }),
      { params: Promise.resolve({ circleId: circleA.circleId }) },
    );
    expect(wrongLocalPair.status).toBe(400);

    // Wrong archive targetId in global moderation returns 400
    setActor(USER_MOD);
    const wrongArchiveTarget = await globalActionsRoute.POST(
      makeReq("http://localhost:3000/api/moderation/actions", "POST", {
        actionType: "archive_circle",
        circleId: circleA.circleId,
        targetType: "circle",
        targetId: circleB.circleId,
        reportId,
        reason: "Cross-circle target mismatch",
      }),
    );
    expect(wrongArchiveTarget.status).toBe(400);

    // Global moderator closes escalated report; concurrent local circle mod trying to dismiss returns 409
    const globalDismiss = await globalActionsRoute.POST(
      makeReq("http://localhost:3000/api/moderation/actions", "POST", {
        actionType: "dismiss_report",
        circleId: circleA.circleId,
        targetType: "circle_report",
        targetId: reportId,
        reportId,
        reason: "Reviewed and cleared",
      }),
    );
    expect(globalDismiss.status).toBe(200);

    const globalSecondTry = await globalActionsRoute.POST(
      makeReq("http://localhost:3000/api/moderation/actions", "POST", {
        actionType: "dismiss_report",
        circleId: circleA.circleId,
        targetType: "circle_report",
        targetId: reportId,
        reportId,
        reason: "Duplicate close race",
      }),
    );
    expect(globalSecondTry.status).toBe(409);

    setActor(USER_ALICE);
    const localConcurrentDismiss = await circleModRoute.POST(
      makeReq(`http://localhost:3000/api/support-circles/${circleA.circleId}/moderation`, "POST", {
        actionType: "dismiss_report",
        targetType: "circle_report",
        targetId: reportId,
        reportId,
        reason: "Local mod race after global close",
      }),
      { params: Promise.resolve({ circleId: circleA.circleId }) },
    );
    expect(localConcurrentDismiss.status).toBe(409);

    // Pending invite cannot exceed member_limit (3) when circle fills before acceptance
    await circleInvitesRoute.POST(
      makeReq(`http://localhost:3000/api/support-circles/${circleA.circleId}/invitations`, "POST", { handle: "mod_guardian" }),
      { params: Promise.resolve({ circleId: circleA.circleId }) },
    );
    await circleInvitesRoute.POST(
      makeReq(`http://localhost:3000/api/support-circles/${circleA.circleId}/invitations`, "POST", { handle: "carol_kind" }),
      { params: Promise.resolve({ circleId: circleA.circleId }) },
    );

    setActor(USER_CAROL);
    const carolInv = (await readJson(await myInvitesRoute.GET(makeReq("http://localhost:3000/api/support-circles/invitations")))).invitations[0];
    expect(
      (
        await myInvitesRoute.POST(
          makeReq("http://localhost:3000/api/support-circles/invitations", "POST", {
            invitationId: carolInv.id,
            decision: "accept",
            acceptGuidelines: true,
          }),
        )
      ).status,
    ).toBe(200);

    setActor(USER_MOD);
    const modInv = (await readJson(await myInvitesRoute.GET(makeReq("http://localhost:3000/api/support-circles/invitations")))).invitations[0];
    const modFullAccept = await myInvitesRoute.POST(
      makeReq("http://localhost:3000/api/support-circles/invitations", "POST", {
        invitationId: modInv.id,
        decision: "accept",
        acceptGuidelines: true,
      }),
    );
    expect(modFullAccept.status).toBe(409);
  });
});
