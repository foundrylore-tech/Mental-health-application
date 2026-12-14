import crypto from "node:crypto";
import type { CommunityPostType } from "@/lib/community/constants";
import type {
  CircleContentStatus,
  CircleJoinPolicy,
  CircleMemberRole,
  CircleMembershipStatus,
  CircleThemeTone,
  CircleTopicSlug,
  CircleVisibility,
} from "./constants";

export type SupportCircleSummaryDTO = {
  id: string;
  name: string;
  description: string;
  topic: CircleTopicSlug;
  visibility: CircleVisibility;
  joinPolicy: CircleJoinPolicy;
  themeTone: CircleThemeTone;
  memberCount: number;
  memberLimit: number;
  isFull: boolean;
  viewerStatus: CircleMembershipStatus | null;
  viewerRole: CircleMemberRole | null;
  archivedAt: string | null;
  createdAt: string;
};

export type SupportCircleDetailDTO = SupportCircleSummaryDTO & {
  guidelines: string;
  guidelinesVersion: number;
  viewerGuidelinesAccepted: boolean;
  viewerHasPendingInvite: boolean;
  updatedAt: string;
};

export type CircleMemberDTO = {
  handle: string;
  role: CircleMemberRole;
  joinedAt: string | null;
  isSelf: boolean;
};

export type CirclePendingRequestDTO = {
  membershipId: string;
  handle: string;
  requestedAt: string;
};

export type CircleInvitationManagerDTO = {
  invitationId: string;
  inviteeHandle: string;
  inviterHandle: string;
  status: string;
  expiresAt: string;
  createdAt: string;
};

export type ViewerCircleInvitationDTO = {
  id: string;
  circleId: string;
  circleName: string;
  circleTopic: CircleTopicSlug;
  circleVisibility: CircleVisibility;
  inviterHandle: string;
  status: string;
  expiresAt: string;
  createdAt: string;
  isFull: boolean;
};

export type CircleNotificationDTO = {
  id: string;
  circleId: string | null;
  eventType: string;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
};

export type CirclePostDTO = {
  id: string;
  circleId: string;
  authorHandle: string;
  authorCircleRole: CircleMemberRole;
  isOwn: boolean;
  postType: CommunityPostType;
  content: string;
  contentWarning: string | null;
  status: CircleContentStatus;
  createdAt: string;
  updatedAt: string;
  edited: boolean;
  commentCount: number;
};

export type CircleCommentDTO = {
  id: string;
  circleId: string;
  postId: string;
  authorHandle: string;
  authorCircleRole: CircleMemberRole;
  isOwn: boolean;
  content: string;
  status: CircleContentStatus;
  createdAt: string;
  updatedAt: string;
  edited: boolean;
};

export function createInviteTokenPair(): { rawToken: string; tokenHash: string } {
  const rawToken = crypto.randomBytes(24).toString("base64url");
  const tokenHash = hashInviteToken(rawToken);
  return { rawToken, tokenHash };
}

export function hashInviteToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken.trim()).digest("hex");
}

export function mapDirectoryRow(row: Record<string, unknown>): SupportCircleSummaryDTO {
  return {
    id: String(row.id),
    name: String(row.name),
    description: String(row.description),
    topic: row.topic as CircleTopicSlug,
    visibility: row.visibility as CircleVisibility,
    joinPolicy: row.join_policy as CircleJoinPolicy,
    themeTone: (row.theme_tone as CircleThemeTone) || "lavender",
    memberCount: Number(row.member_count ?? 0),
    memberLimit: Number(row.member_limit ?? 12),
    isFull: Boolean(row.is_full),
    viewerStatus: (row.viewer_status as CircleMembershipStatus | null) ?? null,
    viewerRole: (row.viewer_role as CircleMemberRole | null) ?? null,
    archivedAt: typeof row.archived_at === "string" ? row.archived_at : null,
    createdAt: String(row.created_at),
  };
}

export function mapCircleDetailRow(row: Record<string, unknown>): SupportCircleDetailDTO {
  return {
    ...mapDirectoryRow(row),
    guidelines: String(row.guidelines),
    guidelinesVersion: Number(row.guidelines_version ?? 1),
    viewerGuidelinesAccepted: Boolean(row.viewer_guidelines_accepted),
    viewerHasPendingInvite: Boolean(row.viewer_has_pending_invite),
    updatedAt: String(row.updated_at),
  };
}
