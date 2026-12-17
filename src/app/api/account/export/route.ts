import { NextResponse } from "next/server";
import { buildPersonalDataExport, sanitizeExportFilename } from "@/lib/account/privacy-tools";
import {
  authorizeCommunityUser,
  failPrivate,
  jsonPrivate,
} from "@/lib/community/server";
import {
  decryptJournalEntryPayload,
  hasJournalEncryptionConfig,
  JournalDecryptionError,
  JournalEncryptionConfigError,
} from "@/lib/crypto/journal-encryption";
import { checkRateLimit, RATE_LIMIT_UNAVAILABLE_MESSAGE } from "@/lib/rate-limit";
import {
  createSupabaseAdminClient,
  hasSupabaseServiceRoleConfig,
} from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export const EXPORT_PAGE_SIZE = 200;
export const EXPORT_MAX_PAGES = 500;

class ExportRouteError extends Error {
  readonly status: number;
  readonly publicMessage: string;

  constructor(status: number, publicMessage: string, internalDetail?: string) {
    super(internalDetail ?? publicMessage);
    this.name = "ExportRouteError";
    this.status = status;
    this.publicMessage = publicMessage;
  }
}

type QueryResult<T> = {
  data: T[] | null;
  error: { message?: string } | null;
};

type JournalExportRow = {
  id: string;
  ciphertext: string;
  iv: string;
  auth_tag: string;
  encryption_key_version: string;
  created_at: string;
  updated_at: string;
};

type ConsentExportRow = {
  id: string;
  policy_type: string;
  policy_version: string;
  accepted_at: string;
};

type MoodExportRow = {
  id: string;
  mood: string;
  created_at: string;
  updated_at: string;
};

type FavoriteExportRow = {
  id: string;
  activity_id: string;
};

type ChallengeExportRow = {
  id: string;
  challenge_id: string;
  challenge_date: string;
  completed_at: string;
};

type CommunityPostExportRow = {
  id: string;
  topic: string;
  post_type: string;
  content: string;
  content_warning: string | null;
  status: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

type CommunityCommentExportRow = {
  id: string;
  post_id: string;
  content: string;
  status: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

type CommunityReactionExportRow = {
  id: string;
  post_id: string;
  reaction_type: string;
  created_at: string;
};

type BlockExportRow = {
  id: string;
  blocked_id: string;
  created_at: string;
};

type CommunityReportExportRow = {
  id: string;
  target_type: string;
  target_id: string;
  reason: string;
  status: string;
  created_at: string;
  reviewed_at: string | null;
};

type AccountWarningExportRow = {
  id: string;
  target_type: string;
  policy_reason: string;
  created_at: string;
  acknowledged_at: string | null;
};

type CircleMembershipExportRow = {
  id: string;
  circle_id: string;
  role: string;
  status: string;
  joined_at: string | null;
  created_at: string;
};

type CircleInvitationExportRow = {
  id: string;
  circle_id: string;
  status: string;
  expires_at: string;
  created_at: string;
};

type CircleNotificationExportRow = {
  id: string;
  circle_id: string | null;
  event_type: string;
  title: string;
  body: string;
  read_at: string | null;
  created_at: string;
};

type CirclePostExportRow = {
  id: string;
  circle_id: string;
  post_type: string;
  content: string;
  content_warning: string | null;
  status: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

type CircleCommentExportRow = {
  id: string;
  circle_id: string;
  post_id: string;
  content: string;
  status: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

type CircleReportExportRow = {
  id: string;
  circle_id: string;
  target_type: string;
  reason: string;
  description: string | null;
  status: string;
  created_at: string;
};

type CircleSummaryRow = {
  id: string;
  name: string;
  topic: string;
};

type ProfileLookupRow = {
  user_id: string;
  handle: string;
  onboarding_completed: boolean;
};

async function fetchAllPaged<T extends { id: string }>(
  collectionName: string,
  fetchPage: (from: number, to: number) => PromiseLike<QueryResult<T>>,
  pageSize = EXPORT_PAGE_SIZE,
  maxPages = EXPORT_MAX_PAGES,
): Promise<T[]> {
  const allRows: T[] = [];
  const seenIds = new Set<string>();

  for (let page = 0; page < maxPages; page += 1) {
    const from = page * pageSize;
    const to = from + pageSize - 1;
    const { data, error } = await fetchPage(from, to);

    if (error || !Array.isArray(data)) {
      throw new ExportRouteError(
        500,
        "Unable to assemble a complete personal data export right now.",
        `query failed for ${collectionName}`,
      );
    }

    for (const row of data) {
      if (!seenIds.has(row.id)) {
        seenIds.add(row.id);
        allRows.push(row);
      }
    }

    if (data.length < pageSize) {
      return allRows;
    }
  }

  throw new ExportRouteError(
    500,
    "Personal data export exceeds the maximum supported collection size.",
    `pagination cap exceeded for ${collectionName}`,
  );
}

function chunkArray<T>(items: T[], size = EXPORT_PAGE_SIZE): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export async function GET(request: Request) {
  try {
    const me = await authorizeCommunityUser(request);
    if (!me.ok) return me.error;

    const rl = await checkRateLimit(`account-export:${me.id}`, 5, 3600);
    if (rl.unavailable) {
      return me.applyCookies(failPrivate(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Please wait before requesting another personal data export." }, { status: 429 }),
      );
    }

    const { data: authData, error: authError } = await me.supabase.auth.getUser();
    const user = authData?.user;
    if (authError || !user || user.id !== me.id) {
      return me.applyCookies(jsonPrivate({ error: "Authentication required." }, { status: 401 }));
    }

    if (!hasSupabaseServiceRoleConfig()) {
      return me.applyCookies(
        failPrivate(503, "Personal data export is temporarily unavailable in this environment."),
      );
    }

    if (!hasJournalEncryptionConfig()) {
      return me.applyCookies(
        failPrivate(503, "Journal decryption is temporarily unavailable in this environment."),
      );
    }

    const adminSupabase = createSupabaseAdminClient();

    const profileRes = await me.supabase
      .from("profiles")
      .select("handle, onboarding_completed, created_at")
      .eq("user_id", me.id)
      .maybeSingle();

    if (profileRes.error) {
      throw new ExportRouteError(
        500,
        "Unable to assemble a complete personal data export right now.",
        "profile lookup failed",
      );
    }

    const [
      consentRows,
      moodRows,
      journalRows,
      favoriteRows,
      challengeRows,
      postRows,
      commentRows,
      reactionRows,
      blockRows,
      reportRows,
      warningRows,
      membershipRows,
      invitationRows,
      notificationRows,
      circlePostRows,
      circleCommentRows,
      circleReportRows,
    ] = await Promise.all([
      fetchAllPaged<ConsentExportRow>("user_consents", (from, to) =>
        me.supabase
          .from("user_consents")
          .select("id, policy_type, policy_version, accepted_at")
          .eq("user_id", me.id)
          .order("accepted_at", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to),
      ),
      fetchAllPaged<MoodExportRow>("mood_entries", (from, to) =>
        me.supabase
          .from("mood_entries")
          .select("id, mood, created_at, updated_at")
          .eq("user_id", me.id)
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to),
      ),
      fetchAllPaged<JournalExportRow>("journal_entries", (from, to) =>
        me.supabase
          .from("journal_entries")
          .select("id, ciphertext, iv, auth_tag, encryption_key_version, created_at, updated_at")
          .eq("user_id", me.id)
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to),
      ),
      fetchAllPaged<FavoriteExportRow>("user_activity_favorites", (from, to) =>
        me.supabase
          .from("user_activity_favorites")
          .select("id, activity_id")
          .eq("user_id", me.id)
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to),
      ),
      fetchAllPaged<ChallengeExportRow>("daily_challenge_completions", (from, to) =>
        me.supabase
          .from("daily_challenge_completions")
          .select("id, challenge_id, challenge_date, completed_at")
          .eq("user_id", me.id)
          .order("challenge_date", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to),
      ),
      fetchAllPaged<CommunityPostExportRow>("community_posts", (from, to) =>
        adminSupabase
          .from("community_posts")
          .select("id, topic, post_type, content, content_warning, status, created_at, updated_at, deleted_at")
          .eq("author_id", me.id)
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to),
      ),
      fetchAllPaged<CommunityCommentExportRow>("community_comments", (from, to) =>
        adminSupabase
          .from("community_comments")
          .select("id, post_id, content, status, created_at, updated_at, deleted_at")
          .eq("author_id", me.id)
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to),
      ),
      fetchAllPaged<CommunityReactionExportRow>("community_reactions", (from, to) =>
        adminSupabase
          .from("community_reactions")
          .select("id, post_id, reaction_type, created_at")
          .eq("user_id", me.id)
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to),
      ),
      fetchAllPaged<BlockExportRow>("user_blocks", (from, to) =>
        adminSupabase
          .from("user_blocks")
          .select("id, blocked_id, created_at")
          .eq("blocker_id", me.id)
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to),
      ),
      fetchAllPaged<CommunityReportExportRow>("community_reports", (from, to) =>
        adminSupabase
          .from("community_reports")
          .select("id, target_type, target_id, reason, status, created_at, reviewed_at")
          .eq("reporter_id", me.id)
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to),
      ),
      fetchAllPaged<AccountWarningExportRow>("account_warnings", (from, to) =>
        adminSupabase
          .from("account_warnings")
          .select("id, target_type, policy_reason, created_at, acknowledged_at")
          .eq("user_id", me.id)
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to),
      ),
      fetchAllPaged<CircleMembershipExportRow>("support_circle_memberships", (from, to) =>
        adminSupabase
          .from("support_circle_memberships")
          .select("id, circle_id, role, status, joined_at, created_at")
          .eq("user_id", me.id)
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to),
      ),
      fetchAllPaged<CircleInvitationExportRow>("support_circle_invitations", (from, to) =>
        adminSupabase
          .from("support_circle_invitations")
          .select("id, circle_id, status, expires_at, created_at")
          .eq("invitee_id", me.id)
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to),
      ),
      fetchAllPaged<CircleNotificationExportRow>("support_circle_notifications", (from, to) =>
        adminSupabase
          .from("support_circle_notifications")
          .select("id, circle_id, event_type, title, body, read_at, created_at")
          .eq("user_id", me.id)
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to),
      ),
      fetchAllPaged<CirclePostExportRow>("support_circle_posts", (from, to) =>
        adminSupabase
          .from("support_circle_posts")
          .select("id, circle_id, post_type, content, content_warning, status, created_at, updated_at, deleted_at")
          .eq("author_id", me.id)
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to),
      ),
      fetchAllPaged<CircleCommentExportRow>("support_circle_comments", (from, to) =>
        adminSupabase
          .from("support_circle_comments")
          .select("id, circle_id, post_id, content, status, created_at, updated_at, deleted_at")
          .eq("author_id", me.id)
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to),
      ),
      fetchAllPaged<CircleReportExportRow>("support_circle_reports", (from, to) =>
        adminSupabase
          .from("support_circle_reports")
          .select("id, circle_id, target_type, reason, description, status, created_at")
          .eq("reporter_id", me.id)
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to),
      ),
    ]);

    const blockedUserIds = [...new Set(blockRows.map((row) => row.blocked_id))];
    const userTargetIds = [
      ...new Set(
        reportRows
          .filter((r) => r.target_type === "user" && typeof r.target_id === "string" && r.target_id.length > 0)
          .map((r) => r.target_id),
      ),
    ];
    const profileLookupUserIds = [...new Set([...blockedUserIds, ...userTargetIds])];
    const profileHandleByUserId = new Map<string, string>();
    for (const batch of chunkArray(profileLookupUserIds)) {
      const { data, error } = await adminSupabase
        .from("profiles")
        .select("user_id, handle, onboarding_completed")
        .in("user_id", batch);

      if (error || !Array.isArray(data)) {
        throw new ExportRouteError(
          500,
          "Unable to assemble a complete personal data export right now.",
          "member profile handle lookup failed",
        );
      }

      for (const row of data as ProfileLookupRow[]) {
        const handle = row.onboarding_completed === false ? "kalma_member" : row.handle || "kalma_member";
        profileHandleByUserId.set(row.user_id, handle);
      }
    }

    const blockedHandleByUserId = profileHandleByUserId;

    const circleIds = [
      ...new Set([
        ...membershipRows.map((row) => row.circle_id),
        ...invitationRows.map((row) => row.circle_id),
      ]),
    ];
    const circleById = new Map<string, CircleSummaryRow>();
    for (const batch of chunkArray(circleIds)) {
      const { data, error } = await adminSupabase
        .from("support_circles")
        .select("id, name, topic")
        .in("id", batch);

      if (error || !Array.isArray(data)) {
        throw new ExportRouteError(
          500,
          "Unable to assemble a complete personal data export right now.",
          "support circle metadata lookup failed",
        );
      }

      for (const circle of data as CircleSummaryRow[]) {
        circleById.set(circle.id, circle);
      }
    }

    const journalEntries = await Promise.all(
      journalRows.map(async (row) => {
        try {
          const plain = await decryptJournalEntryPayload({
            userId: me.id,
            entryId: row.id,
            encrypted: {
              ciphertext: row.ciphertext,
              iv: row.iv,
              authTag: row.auth_tag,
              encryptionKeyVersion: row.encryption_key_version,
            },
          });
          return {
            id: row.id,
            title: plain.title,
            content: plain.content,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            decryptionStatus: "ok" as const,
          };
        } catch (error) {
          if (error instanceof JournalEncryptionConfigError) {
            throw new ExportRouteError(
              503,
              "Journal decryption is temporarily unavailable in this environment.",
              "journal encryption key config error during export",
            );
          }
          if (error instanceof JournalDecryptionError) {
            throw new ExportRouteError(
              500,
              "Unable to decrypt one or more journal entries for this export.",
              "journal entry decryption failed",
            );
          }
          throw new ExportRouteError(
            500,
            "Unable to decrypt one or more journal entries for this export.",
            "unexpected journal decryption error",
          );
        }
      }),
    );

    const exportedAt = new Date().toISOString();
    const bundle = buildPersonalDataExport({
      exportedAt,
      account: {
        email: user.email ?? null,
        emailConfirmedAt: user.email_confirmed_at ?? null,
        role: me.role,
        accountStatus: "active",
        handle: (profileRes.data?.handle as string | null | undefined) ?? me.handle,
        onboardingCompleted: Boolean(profileRes.data?.onboarding_completed),
        profileCreatedAt: (profileRes.data?.created_at as string | null | undefined) ?? null,
      },
      consents: consentRows.map((c) => ({
        policyType: c.policy_type,
        policyVersion: c.policy_version,
        acceptedAt: c.accepted_at,
      })),
      moodEntries: moodRows.map((m) => ({
        id: m.id,
        mood: m.mood,
        createdAt: m.created_at,
        updatedAt: m.updated_at,
      })),
      journalEntries,
      activityPreferences: {
        favoriteActivityIds: favoriteRows.map((f) => f.activity_id),
        dailyChallengeCompletions: challengeRows.map((c) => ({
          challengeId: c.challenge_id,
          challengeDate: c.challenge_date,
          completedAt: c.completed_at,
        })),
      },
      communityActivity: {
        posts: postRows.map((p) => ({
          id: p.id,
          topic: p.topic,
          postType: p.post_type,
          content: p.content,
          contentWarning: p.content_warning,
          status: p.status,
          createdAt: p.created_at,
          updatedAt: p.updated_at,
          deletedAt: p.deleted_at,
        })),
        comments: commentRows.map((c) => ({
          id: c.id,
          postId: c.post_id,
          content: c.content,
          status: c.status,
          createdAt: c.created_at,
          updatedAt: c.updated_at,
          deletedAt: c.deleted_at,
        })),
        reactions: reactionRows.map((r) => ({
          postId: r.post_id,
          reactionType: r.reaction_type,
          createdAt: r.created_at,
        })),
        blockedMemberHandles: blockRows.map((b) => blockedHandleByUserId.get(b.blocked_id) ?? "kalma_member"),
        reportsSubmitted: reportRows.map((r) => {
          const isUserTarget = r.target_type === "user";
          const targetHandle = isUserTarget
            ? (profileHandleByUserId.get(r.target_id) ?? "kalma_member")
            : undefined;
          return {
            id: r.id,
            targetType: r.target_type,
            ...(isUserTarget ? { targetHandle } : { targetId: r.target_id }),
            reason: r.reason,
            status: r.status,
            createdAt: r.created_at,
            reviewedAt: r.reviewed_at ?? null,
          };
        }),
        accountWarnings: warningRows.map((w) => ({
          id: w.id,
          targetType: w.target_type,
          policyReason: w.policy_reason,
          createdAt: w.created_at,
          acknowledgedAt: w.acknowledged_at,
        })),
      },
      supportCirclesActivity: {
        memberships: membershipRows.map((m) => {
          const circle = circleById.get(m.circle_id);
          return {
            circleId: m.circle_id,
            name: circle?.name ?? "Support Circle",
            topic: circle?.topic ?? "general",
            role: m.role,
            status: m.status,
            joinedAt: m.joined_at ?? m.created_at ?? null,
          };
        }),
        invitationsReceived: invitationRows.map((inv) => {
          const circle = circleById.get(inv.circle_id);
          return {
            id: inv.id,
            circleId: inv.circle_id,
            circleName: circle?.name ?? "Support Circle",
            status: inv.status,
            expiresAt: inv.expires_at,
            createdAt: inv.created_at,
          };
        }),
        notifications: notificationRows.map((n) => ({
          id: n.id,
          circleId: n.circle_id,
          eventType: n.event_type,
          title: n.title,
          body: n.body,
          readAt: n.read_at,
          createdAt: n.created_at,
        })),
        ownPosts: circlePostRows.map((p) => ({
          id: p.id,
          circleId: p.circle_id,
          postType: p.post_type,
          content: p.content,
          contentWarning: p.content_warning,
          status: p.status,
          createdAt: p.created_at,
          updatedAt: p.updated_at,
          deletedAt: p.deleted_at,
        })),
        ownComments: circleCommentRows.map((c) => ({
          id: c.id,
          circleId: c.circle_id,
          postId: c.post_id,
          content: c.content,
          status: c.status,
          createdAt: c.created_at,
          updatedAt: c.updated_at,
          deletedAt: c.deleted_at,
        })),
        reportsSubmitted: circleReportRows.map((r) => ({
          id: r.id,
          circleId: r.circle_id,
          targetType: r.target_type,
          reason: r.reason,
          description: r.description,
          status: r.status,
          createdAt: r.created_at,
        })),
      },
    });

    const filename = sanitizeExportFilename(exportedAt);
    const response = new NextResponse(JSON.stringify(bundle, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store, max-age=0",
        Pragma: "no-cache",
        "X-Content-Type-Options": "nosniff",
      },
    });
    return me.applyCookies(response);
  } catch (error) {
    if (error instanceof ExportRouteError) {
      console.error("[account/export] failed:", error.message);
      return failPrivate(error.status, error.publicMessage);
    }
    console.error("[account/export] unexpected export error");
    return failPrivate(500, "Unable to generate your personal data export right now.");
  }
}
