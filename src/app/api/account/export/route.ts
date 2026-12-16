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
} from "@/lib/crypto/journal-encryption";
import { allowRateLimit } from "@/lib/rate-limit";
import {
  createSupabaseAdminClient,
  hasSupabaseServiceRoleConfig,
} from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type JournalExportRow = {
  id: string;
  ciphertext: string;
  iv: string;
  auth_tag: string;
  encryption_key_version: string;
  created_at: string;
  updated_at: string;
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

export async function GET(request: Request) {
  try {
    const me = await authorizeCommunityUser(request);
    if (!me.ok) return me.error;

    if (!(await allowRateLimit(`account-export:${me.id}`, 5, 3600))) {
      return me.applyCookies(
        jsonPrivate({ error: "Please wait before requesting another personal data export." }, { status: 429 }),
      );
    }

    const { data: authData } = await me.supabase.auth.getUser();
    const user = authData?.user;
    if (!user) {
      return me.applyCookies(jsonPrivate({ error: "Authentication required." }, { status: 401 }));
    }

    const adminSupabase = hasSupabaseServiceRoleConfig() ? createSupabaseAdminClient() : null;

    const [
      profileRes,
      consentsRes,
      moodsRes,
      journalRes,
      favoritesRes,
      challengesRes,
      postsRes,
      commentsRes,
      reactionsRes,
      blockedRes,
      reportsRes,
      warningsRes,
      circlesRes,
      invitationsRes,
      notificationsRes,
      circlePostsRes,
      circleCommentsRes,
      circleReportsRes,
    ] = await Promise.all([
      me.supabase
        .from("profiles")
        .select("handle, onboarding_completed, created_at")
        .eq("user_id", me.id)
        .maybeSingle(),
      me.supabase
        .from("user_consents")
        .select("policy_type, policy_version, accepted_at")
        .eq("user_id", me.id)
        .order("accepted_at", { ascending: true }),
      me.supabase
        .from("mood_entries")
        .select("id, mood, created_at, updated_at")
        .eq("user_id", me.id)
        .order("created_at", { ascending: false })
        .limit(1000),
      me.supabase
        .from("journal_entries")
        .select("id, ciphertext, iv, auth_tag, encryption_key_version, created_at, updated_at")
        .eq("user_id", me.id)
        .order("created_at", { ascending: false })
        .limit(1000),
      me.supabase
        .from("user_activity_favorites")
        .select("activity_id")
        .eq("user_id", me.id)
        .order("created_at", { ascending: false }),
      me.supabase
        .from("daily_challenge_completions")
        .select("challenge_id, challenge_date, completed_at")
        .eq("user_id", me.id)
        .order("challenge_date", { ascending: false })
        .limit(500),
      adminSupabase
        ? adminSupabase
            .from("community_posts")
            .select("id, topic, post_type, content, content_warning, status, created_at, updated_at, deleted_at")
            .eq("author_id", me.id)
            .order("created_at", { ascending: false })
            .limit(500)
        : me.supabase
            .rpc("get_community_posts_feed", {
              p_topic: null,
              p_post_type: null,
              p_limit: 100,
              p_offset: 0,
              p_post_id: null,
            })
            .then(({ data, error }) => ({
              data: (Array.isArray(data) ? data : [])
                .filter((row: { is_own?: boolean }) => Boolean(row.is_own))
                .map((row: CommunityPostExportRow) => ({
                  id: row.id,
                  topic: row.topic,
                  post_type: row.post_type,
                  content: row.content,
                  content_warning: row.content_warning,
                  status: row.status,
                  created_at: row.created_at,
                  updated_at: row.updated_at,
                  deleted_at: row.deleted_at ?? null,
                })),
              error,
            })),
      adminSupabase
        ? adminSupabase
            .from("community_comments")
            .select("id, post_id, content, status, created_at, updated_at, deleted_at")
            .eq("author_id", me.id)
            .order("created_at", { ascending: false })
            .limit(500)
        : Promise.resolve({ data: [], error: null }),
      adminSupabase
        ? adminSupabase
            .from("community_reactions")
            .select("post_id, reaction_type, created_at")
            .eq("user_id", me.id)
            .order("created_at", { ascending: false })
            .limit(500)
        : Promise.resolve({ data: [], error: null }),
      me.supabase.rpc("get_my_blocked_members"),
      me.supabase.rpc("get_my_community_reports"),
      me.supabase.rpc("get_my_account_warnings"),
      me.supabase.rpc("get_my_support_circles"),
      me.supabase.rpc("get_my_circle_invitations"),
      me.supabase.rpc("get_my_circle_notifications", { p_limit: 200 }),
      adminSupabase
        ? adminSupabase
            .from("support_circle_posts")
            .select("id, circle_id, post_type, content, content_warning, status, created_at, updated_at, deleted_at")
            .eq("author_id", me.id)
            .order("created_at", { ascending: false })
            .limit(500)
        : Promise.resolve({ data: [], error: null }),
      adminSupabase
        ? adminSupabase
            .from("support_circle_comments")
            .select("id, circle_id, post_id, content, status, created_at, updated_at, deleted_at")
            .eq("author_id", me.id)
            .order("created_at", { ascending: false })
            .limit(500)
        : Promise.resolve({ data: [], error: null }),
      adminSupabase
        ? adminSupabase
            .from("support_circle_reports")
            .select("id, circle_id, target_type, reason, description, status, created_at")
            .eq("reporter_id", me.id)
            .order("created_at", { ascending: false })
            .limit(200)
        : Promise.resolve({ data: [], error: null }),
    ]);

    const journalRows = ((journalRes.data ?? []) as JournalExportRow[]);
    const canDecrypt = hasJournalEncryptionConfig();
    const journalEntries = await Promise.all(
      journalRows.map(async (row) => {
        if (!canDecrypt) {
          return {
            id: row.id,
            title: "[Encryption key unavailable in this environment]",
            content: "[Unable to decrypt private journal entry right now]",
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            decryptionStatus: "unavailable" as const,
          };
        }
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
        } catch {
          return {
            id: row.id,
            title: "[Decryption unavailable]",
            content: "[This entry could not be decrypted with the currently configured keys]",
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            decryptionStatus: "unavailable" as const,
          };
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
      consents: ((consentsRes.data ?? []) as Array<{ policy_type: string; policy_version: string; accepted_at: string }>).map(
        (c) => ({
          policyType: c.policy_type,
          policyVersion: c.policy_version,
          acceptedAt: c.accepted_at,
        }),
      ),
      moodEntries: ((moodsRes.data ?? []) as Array<{ id: string; mood: string; created_at: string; updated_at: string }>).map(
        (m) => ({
          id: m.id,
          mood: m.mood,
          createdAt: m.created_at,
          updatedAt: m.updated_at,
        }),
      ),
      journalEntries,
      activityPreferences: {
        favoriteActivityIds: ((favoritesRes.data ?? []) as Array<{ activity_id: string }>).map((f) => f.activity_id),
        dailyChallengeCompletions: (
          (challengesRes.data ?? []) as Array<{ challenge_id: string; challenge_date: string; completed_at: string }>
        ).map((c) => ({
          challengeId: c.challenge_id,
          challengeDate: c.challenge_date,
          completedAt: c.completed_at,
        })),
      },
      communityActivity: {
        posts: ((postsRes.data ?? []) as CommunityPostExportRow[]).map((p) => ({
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
        comments: (
          (commentsRes.data ?? []) as Array<{
            id: string;
            post_id: string;
            content: string;
            status: string;
            created_at: string;
            updated_at: string;
            deleted_at: string | null;
          }>
        ).map((c) => ({
          id: c.id,
          postId: c.post_id,
          content: c.content,
          status: c.status,
          createdAt: c.created_at,
          updatedAt: c.updated_at,
          deletedAt: c.deleted_at,
        })),
        reactions: (
          (reactionsRes.data ?? []) as Array<{ post_id: string; reaction_type: string; created_at: string }>
        ).map((r) => ({
          postId: r.post_id,
          reactionType: r.reaction_type,
          createdAt: r.created_at,
        })),
        blockedMemberHandles: ((blockedRes.data ?? []) as Array<{ handle?: string }>)
          .map((b) => b.handle)
          .filter((h): h is string => typeof h === "string" && h.length > 0),
        reportsSubmitted: (
          (reportsRes.data ?? []) as Array<{
            id: string;
            target_type: string;
            target_id: string;
            reason: string;
            status: string;
            created_at: string;
            reviewed_at: string | null;
          }>
        ).map((r) => ({
          id: r.id,
          targetType: r.target_type,
          targetId: r.target_id,
          reason: r.reason,
          status: r.status,
          createdAt: r.created_at,
          reviewedAt: r.reviewed_at ?? null,
        })),
        accountWarnings: (
          (warningsRes.data ?? []) as Array<{
            id: string;
            target_type: string;
            policy_reason: string;
            created_at: string;
            acknowledged_at: string | null;
          }>
        ).map((w) => ({
          id: w.id,
          targetType: w.target_type,
          policyReason: w.policy_reason,
          createdAt: w.created_at,
          acknowledgedAt: w.acknowledged_at,
        })),
      },
      supportCirclesActivity: {
        memberships: (
          (circlesRes.data ?? []) as Array<{
            id: string;
            name: string;
            topic: string;
            viewer_role: string;
            viewer_status: string;
            created_at?: string | null;
          }>
        )
          .filter((c) => c.viewer_status && c.viewer_status !== "none")
          .map((c) => ({
            circleId: c.id,
            name: c.name,
            topic: c.topic,
            role: c.viewer_role,
            status: c.viewer_status,
            joinedAt: c.created_at ?? null,
          })),
        invitationsReceived: (
          (invitationsRes.data ?? []) as Array<{
            id: string;
            circle_id: string;
            circle_name: string;
            status: string;
            expires_at: string;
            created_at: string;
          }>
        ).map((inv) => ({
          id: inv.id,
          circleId: inv.circle_id,
          circleName: inv.circle_name,
          status: inv.status,
          expiresAt: inv.expires_at,
          createdAt: inv.created_at,
        })),
        notifications: (
          (notificationsRes.data ?? []) as Array<{
            id: string;
            circle_id: string | null;
            event_type: string;
            title: string;
            body: string;
            read_at: string | null;
            created_at: string;
          }>
        ).map((n) => ({
          id: n.id,
          circleId: n.circle_id,
          eventType: n.event_type,
          title: n.title,
          body: n.body,
          readAt: n.read_at,
          createdAt: n.created_at,
        })),
        ownPosts: (
          (circlePostsRes.data ?? []) as Array<{
            id: string;
            circle_id: string;
            post_type: string;
            content: string;
            content_warning: string | null;
            status: string;
            created_at: string;
            updated_at: string;
            deleted_at: string | null;
          }>
        ).map((p) => ({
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
        ownComments: (
          (circleCommentsRes.data ?? []) as Array<{
            id: string;
            circle_id: string;
            post_id: string;
            content: string;
            status: string;
            created_at: string;
            updated_at: string;
            deleted_at: string | null;
          }>
        ).map((c) => ({
          id: c.id,
          circleId: c.circle_id,
          postId: c.post_id,
          content: c.content,
          status: c.status,
          createdAt: c.created_at,
          updatedAt: c.updated_at,
          deletedAt: c.deleted_at,
        })),
        reportsSubmitted: (
          (circleReportsRes.data ?? []) as Array<{
            id: string;
            circle_id: string;
            target_type: string;
            reason: string;
            description: string | null;
            status: string;
            created_at: string;
          }>
        ).map((r) => ({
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
  } catch {
    return failPrivate(500, "Unable to generate your personal data export right now.");
  }
}
