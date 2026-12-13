import {
  getReportReasonMeta,
  isValidReportReason,
  isValidUuid,
  normalizePlainText,
  REPORT_DESCRIPTION_MAX_LENGTH,
} from "@/lib/community/constants";
import {
  authorizeCommunityUser,
  failPrivate,
  hasOnlyAllowedKeys,
  isRecord,
  jsonPrivate,
} from "@/lib/community/server";
import { validHandle } from "@/lib/handles";
import { allowRateLimit } from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/supabase/origin";

export const dynamic = "force-dynamic";

const ALLOWED_REPORT_TARGET_TYPES = new Set(["post", "comment", "user"]);

export async function GET(request: Request) {
  try {
    const me = await authorizeCommunityUser(request);
    if (!me.ok) return me.error;

    if (!(await allowRateLimit(`community-report-read:${me.id}`, 60, 3600))) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many requests. Please wait a moment." }, { status: 429 }),
      );
    }

    const { data, error } = await me.supabase
      .from("community_reports")
      .select("id, target_type, target_id, reason, status, created_at, reviewed_at")
      .eq("reporter_id", me.id)
      .order("created_at", { ascending: false })
      .limit(30);

    if (error) return me.applyCookies(failPrivate());

    return me.applyCookies(
      jsonPrivate({
        reports: (data ?? []).map((row) => ({
          id: row.id,
          targetType: row.target_type,
          targetId: row.target_id,
          reason: row.reason,
          status: row.status,
          createdAt: row.created_at,
          reviewedAt: row.reviewed_at,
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

    if (!(await allowRateLimit(`community-report:${me.id}`, 15, 3600))) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many reports submitted recently. Please wait before submitting another." }, { status: 429 }),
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
      !hasOnlyAllowedKeys(body, ["targetType", "targetId", "handle", "reason", "description"])
    ) {
      return me.applyCookies(jsonPrivate({ error: "Invalid report payload." }, { status: 400 }));
    }

    if (typeof body.targetType !== "string" || !ALLOWED_REPORT_TARGET_TYPES.has(body.targetType)) {
      return me.applyCookies(jsonPrivate({ error: "Choose a valid report target type." }, { status: 400 }));
    }

    if (!isValidReportReason(body.reason)) {
      return me.applyCookies(jsonPrivate({ error: "Choose a valid report reason." }, { status: 400 }));
    }

    let description: string | null = null;
    if (body.description !== undefined && body.description !== null) {
      if (typeof body.description !== "string") {
        return me.applyCookies(jsonPrivate({ error: "Report details must be plain text." }, { status: 400 }));
      }
      const cleaned = normalizePlainText(body.description).trim();
      if (cleaned.length > REPORT_DESCRIPTION_MAX_LENGTH) {
        return me.applyCookies(
          jsonPrivate(
            { error: `Report details must be ${REPORT_DESCRIPTION_MAX_LENGTH} characters or fewer.` },
            { status: 400 },
          ),
        );
      }
      description = cleaned.length > 0 ? cleaned : null;
    }

    let resolvedTargetId: string | null = null;

    if (body.targetType === "post") {
      if (!isValidUuid(body.targetId)) {
        return me.applyCookies(jsonPrivate({ error: "Valid post id is required." }, { status: 400 }));
      }
      const postId = body.targetId.trim();
      const { data: postRow, error } = await me.supabase
        .from("community_posts")
        .select("id, author_id, deleted_at")
        .eq("id", postId)
        .is("deleted_at", null)
        .maybeSingle();

      if (error) return me.applyCookies(failPrivate());
      if (!postRow) {
        return me.applyCookies(jsonPrivate({ error: "The reported post is no longer available." }, { status: 404 }));
      }
      if (postRow.author_id === me.id) {
        return me.applyCookies(jsonPrivate({ error: "You cannot report your own post." }, { status: 400 }));
      }
      resolvedTargetId = postRow.id as string;
    } else if (body.targetType === "comment") {
      if (!isValidUuid(body.targetId)) {
        return me.applyCookies(jsonPrivate({ error: "Valid comment id is required." }, { status: 400 }));
      }
      const commentId = body.targetId.trim();
      const { data: commentRow, error } = await me.supabase
        .from("community_comments")
        .select("id, author_id, deleted_at")
        .eq("id", commentId)
        .is("deleted_at", null)
        .maybeSingle();

      if (error) return me.applyCookies(failPrivate());
      if (!commentRow) {
        return me.applyCookies(jsonPrivate({ error: "The reported comment is no longer available." }, { status: 404 }));
      }
      if (commentRow.author_id === me.id) {
        return me.applyCookies(jsonPrivate({ error: "You cannot report your own comment." }, { status: 400 }));
      }
      resolvedTargetId = commentRow.id as string;
    } else {
      if (body.handle !== undefined) {
        if (typeof body.handle !== "string" || !validHandle(body.handle.trim())) {
          return me.applyCookies(jsonPrivate({ error: "Valid member handle is required." }, { status: 400 }));
        }
        const { data: userId, error } = await me.supabase.rpc("resolve_user_id_by_handle", {
          target_handle: body.handle.trim(),
        });
        if (error) return me.applyCookies(failPrivate());
        resolvedTargetId = typeof userId === "string" ? userId : null;
      } else if (isValidUuid(body.targetId)) {
        resolvedTargetId = body.targetId.trim();
      } else {
        return me.applyCookies(jsonPrivate({ error: "Valid member reference is required." }, { status: 400 }));
      }

      if (!resolvedTargetId) {
        return me.applyCookies(jsonPrivate({ error: "Member not found." }, { status: 404 }));
      }
      if (resolvedTargetId === me.id) {
        return me.applyCookies(jsonPrivate({ error: "You cannot report your own account." }, { status: 400 }));
      }
    }

    const { data, error } = await me.supabase
      .from("community_reports")
      .insert({
        reporter_id: me.id,
        target_type: body.targetType,
        target_id: resolvedTargetId,
        reason: body.reason,
        description,
        status: "pending",
      })
      .select("id, target_type, target_id, reason, status, created_at")
      .single();

    if (error) {
      if (error.code === "23505") {
        return me.applyCookies(
          jsonPrivate({ error: "You already have an open report for this item." }, { status: 409 }),
        );
      }
      return me.applyCookies(failPrivate());
    }

    const reasonMeta = getReportReasonMeta(body.reason);
    const urgentNotice = Boolean(reasonMeta?.urgentNotice);

    return me.applyCookies(
      jsonPrivate(
        {
          report: {
            id: data.id,
            targetType: data.target_type,
            reason: data.reason,
            status: data.status,
            createdAt: data.created_at,
          },
          urgentNotice,
          supportGuidance: {
            message:
              "Reporting sends this item to Kalma moderators for review, but Kalma is not monitored around the clock and cannot respond to emergencies.",
            urgentPath: "/support/urgent",
            emergencyNumber: "911",
            crisisHotline: "1553",
          },
        },
        { status: 201 },
      ),
    );
  } catch {
    return failPrivate();
  }
}
