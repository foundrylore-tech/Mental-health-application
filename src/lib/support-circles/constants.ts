import {
  normalizePlainText,
  REPORT_REASONS,
  type CommunityPostType,
  type ReportReason,
} from "@/lib/community/constants";

export const CIRCLE_DEFAULT_CAPACITY = 12;
export const CIRCLE_MIN_CAPACITY = 3;
export const CIRCLE_MAX_CAPACITY = 12;
export const CIRCLE_NAME_MIN_LENGTH = 3;
export const CIRCLE_NAME_MAX_LENGTH = 60;
export const CIRCLE_DESCRIPTION_MIN_LENGTH = 20;
export const CIRCLE_DESCRIPTION_MAX_LENGTH = 500;
export const CIRCLE_GUIDELINES_MIN_LENGTH = 20;
export const CIRCLE_GUIDELINES_MAX_LENGTH = 2000;
export const CIRCLE_POST_MAX_LENGTH = 5000;
export const CIRCLE_COMMENT_MAX_LENGTH = 1500;
export const CIRCLE_CONTENT_WARNING_MAX_LENGTH = 120;
export const CIRCLE_INVITE_EXPIRY_DAYS = 7;

export const DEFAULT_CIRCLE_GUIDELINES =
  "Speak from your own lived experience, listen gently without giving medical or diagnostic advice, keep what peers share inside this circle confidential, and use content warnings for sensitive topics.";

export const CIRCLE_TOPICS = [
  {
    slug: "anxiety-overthinking",
    label: "Anxiety and Overthinking",
    description: "Quieting racing thoughts, grounding practices, and gentle peer encouragement.",
  },
  {
    slug: "stress-burnout",
    label: "Stress and Burnout",
    description: "Pacing recovery from work, study, or caregiving exhaustion together.",
  },
  {
    slug: "loneliness-connection",
    label: "Loneliness and Connection",
    description: "Finding steady, low-pressure companionship with peers who get it.",
  },
  {
    slug: "depression-difficult-days",
    label: "Depression and Difficult Days",
    description: "Taking heavy days one small step at a time alongside supportive peers.",
  },
  {
    slug: "starting-over-growth",
    label: "Starting Over and Personal Growth",
    description: "Navigating life transitions, rebuilding routines, and finding steady ground.",
  },
  {
    slug: "daily-life-small-wins",
    label: "Daily Life and Small Wins",
    description: "Checking in on ordinary days and noticing modest, meaningful steps forward.",
  },
  {
    slug: "general-peer-support",
    label: "General Peer Support",
    description: "An open, respectful circle for everyday mutual care and listening.",
  },
  {
    slug: "healthy-habits-self-care",
    label: "Healthy Habits and Self-Care",
    description: "Rest, gentle movement, boundaries, and sustainable self-care rhythms.",
  },
] as const;

export type CircleTopicSlug = (typeof CIRCLE_TOPICS)[number]["slug"];

export const CIRCLE_VISIBILITIES = [
  {
    value: "listed",
    label: "Listed in Directory",
    description: "Appears in the Support Circles directory so peers can find it.",
  },
  {
    value: "unlisted",
    label: "Unlisted (Invite Only)",
    description: "Hidden from directory search; reachable only by valid invitation or active membership.",
  },
  {
    value: "private",
    label: "Private (Invite Only)",
    description: "Hidden from the directory and strictly invite-only.",
  },
] as const;

export type CircleVisibility = (typeof CIRCLE_VISIBILITIES)[number]["value"];

export const CIRCLE_JOIN_POLICIES = [
  {
    value: "open",
    label: "Open (instant join up to capacity)",
    description: "Members can join immediately until the circle reaches capacity.",
  },
  {
    value: "approval",
    label: "Request Approval",
    description: "Peers ask to join and wait for an owner or circle moderator to approve.",
  },
  {
    value: "invite_only",
    label: "Invite Only",
    description: "Only peers invited by handle can join.",
  },
] as const;

export type CircleJoinPolicy = (typeof CIRCLE_JOIN_POLICIES)[number]["value"];

export const CIRCLE_THEME_TONES = ["lavender", "primary", "sky", "moss", "apricot"] as const;
export type CircleThemeTone = (typeof CIRCLE_THEME_TONES)[number];

export const CIRCLE_POST_TYPES: ReadonlyArray<{ value: CommunityPostType; label: string }> = [
  { value: "discussion", label: "Discussion" },
  { value: "question", label: "Question" },
  { value: "small-win", label: "Small Win" },
  { value: "encouragement", label: "Encouragement" },
];

export type CircleMembershipStatus = "pending" | "active" | "declined" | "left" | "removed" | "banned";
export type CircleMemberRole = "owner" | "moderator" | "member";
export type CircleContentStatus = "approved" | "hidden" | "removed" | "deleted";
export type CircleInvitationStatus = "pending" | "accepted" | "declined" | "revoked" | "expired";
export type CircleReportTargetType = "circle" | "circle_post" | "circle_comment" | "circle_member";
export type CircleActionType =
  | "hide_post"
  | "hide_comment"
  | "remove_content"
  | "restore_content"
  | "dismiss_report"
  | "mark_under_review"
  | "escalate_report"
  | "approve_member"
  | "decline_member"
  | "remove_member"
  | "ban_member"
  | "promote_moderator"
  | "demote_moderator"
  | "transfer_ownership"
  | "update_circle"
  | "archive_circle";

const TOPIC_MAP = new Map<string, (typeof CIRCLE_TOPICS)[number]>(
  CIRCLE_TOPICS.map((t) => [t.slug, t]),
);
const VISIBILITY_SET = new Set<string>(CIRCLE_VISIBILITIES.map((v) => v.value));
const JOIN_POLICY_SET = new Set<string>(CIRCLE_JOIN_POLICIES.map((p) => p.value));
const THEME_TONE_SET = new Set<string>(CIRCLE_THEME_TONES);
const POST_TYPE_SET = new Set<string>(CIRCLE_POST_TYPES.map((t) => t.value));
const REPORT_REASON_SET = new Set<string>(REPORT_REASONS.map((r) => r.value));

const RESTRICTED_CIRCLE_NAME_PATTERN =
  /\b(kalma\s*(official|staff|admin|team|mod|moderator|support|care)|official\s*kalma|therapist|psychiatrist|psychologist|counselor|counsellor|psychotherapy|clinician|clinical\s*(team|care|support|group)|medical\s*(advice|team|care)|doctor|dr\.?|crisis\s*(line|hotline|center|centre)|emergency\s*(dispatch|line|support)|suicide\s*hotline)\b/i;

export function isValidCircleTopic(value: unknown): value is CircleTopicSlug {
  return typeof value === "string" && TOPIC_MAP.has(value);
}

export function getCircleTopicMeta(slug: string) {
  return TOPIC_MAP.get(slug) ?? null;
}

export function isValidCircleVisibility(value: unknown): value is CircleVisibility {
  return typeof value === "string" && VISIBILITY_SET.has(value);
}

export function isValidCircleJoinPolicy(value: unknown): value is CircleJoinPolicy {
  return typeof value === "string" && JOIN_POLICY_SET.has(value);
}

export function isValidCircleThemeTone(value: unknown): value is CircleThemeTone {
  return typeof value === "string" && THEME_TONE_SET.has(value);
}

export function isValidCirclePostType(value: unknown): value is CommunityPostType {
  return typeof value === "string" && POST_TYPE_SET.has(value);
}

export function isValidCircleReportReason(value: unknown): value is ReportReason {
  return typeof value === "string" && REPORT_REASON_SET.has(value);
}

export function normalizeSingleLineText(value: string): string {
  return normalizePlainText(value).replace(/\s+/g, " ").trim();
}

export function validateCircleName(rawName: unknown): { ok: true; name: string } | { ok: false; error: string } {
  if (typeof rawName !== "string") {
    return { ok: false, error: "Circle name is required." };
  }
  const name = normalizeSingleLineText(rawName);
  if (name.length < CIRCLE_NAME_MIN_LENGTH || name.length > CIRCLE_NAME_MAX_LENGTH) {
    return {
      ok: false,
      error: `Circle name must be between ${CIRCLE_NAME_MIN_LENGTH} and ${CIRCLE_NAME_MAX_LENGTH} characters.`,
    };
  }
  if (RESTRICTED_CIRCLE_NAME_PATTERN.test(name)) {
    return {
      ok: false,
      error:
        "Circle names cannot claim official Kalma staff status or clinical, medical, or emergency care roles.",
    };
  }
  return { ok: true, name };
}

export function validateCircleInput(
  input: {
    name?: unknown;
    description?: unknown;
    guidelines?: unknown;
    topic?: unknown;
    visibility?: unknown;
    joinPolicy?: unknown;
    themeTone?: unknown;
    memberLimit?: unknown;
  },
  options?: { partial?: boolean },
):
  | {
      ok: true;
      data: {
        name?: string;
        description?: string;
        guidelines?: string;
        topic?: CircleTopicSlug;
        visibility?: CircleVisibility;
        joinPolicy?: CircleJoinPolicy;
        themeTone?: CircleThemeTone;
        memberLimit?: number;
      };
    }
  | { ok: false; error: string } {
  const partial = Boolean(options?.partial);
  const out: {
    name?: string;
    description?: string;
    guidelines?: string;
    topic?: CircleTopicSlug;
    visibility?: CircleVisibility;
    joinPolicy?: CircleJoinPolicy;
    themeTone?: CircleThemeTone;
    memberLimit?: number;
  } = {};

  if (!partial || input.name !== undefined) {
    const validatedName = validateCircleName(input.name);
    if (!validatedName.ok) return validatedName;
    out.name = validatedName.name;
  }

  if (!partial || input.description !== undefined) {
    if (typeof input.description !== "string") {
      return { ok: false, error: "Circle description is required." };
    }
    const desc = normalizePlainText(input.description).trim();
    if (desc.length < CIRCLE_DESCRIPTION_MIN_LENGTH || desc.length > CIRCLE_DESCRIPTION_MAX_LENGTH) {
      return {
        ok: false,
        error: `Circle description must be between ${CIRCLE_DESCRIPTION_MIN_LENGTH} and ${CIRCLE_DESCRIPTION_MAX_LENGTH} characters.`,
      };
    }
    out.description = desc;
  }

  if (!partial || input.guidelines !== undefined) {
    const rawGuidelines =
      input.guidelines === undefined || input.guidelines === null || input.guidelines === ""
        ? DEFAULT_CIRCLE_GUIDELINES
        : input.guidelines;
    if (typeof rawGuidelines !== "string") {
      return { ok: false, error: "Circle guidelines must be plain text." };
    }
    const guidelines = normalizePlainText(rawGuidelines).trim();
    if (
      guidelines.length < CIRCLE_GUIDELINES_MIN_LENGTH ||
      guidelines.length > CIRCLE_GUIDELINES_MAX_LENGTH
    ) {
      return {
        ok: false,
        error: `Circle guidelines must be between ${CIRCLE_GUIDELINES_MIN_LENGTH} and ${CIRCLE_GUIDELINES_MAX_LENGTH} characters.`,
      };
    }
    out.guidelines = guidelines;
  }

  if (!partial || input.topic !== undefined) {
    if (!isValidCircleTopic(input.topic)) {
      return { ok: false, error: "Please choose a valid support circle topic." };
    }
    out.topic = input.topic;
  }

  if (!partial || input.visibility !== undefined) {
    if (!isValidCircleVisibility(input.visibility)) {
      return { ok: false, error: "Please choose a valid circle visibility setting." };
    }
    out.visibility = input.visibility;
  }

  if (!partial || input.joinPolicy !== undefined) {
    if (!isValidCircleJoinPolicy(input.joinPolicy)) {
      return { ok: false, error: "Please choose a valid join policy." };
    }
    out.joinPolicy = input.joinPolicy;
  }

  if (
    (out.visibility === "private" || out.visibility === "unlisted") &&
    out.joinPolicy &&
    out.joinPolicy !== "invite_only"
  ) {
    return {
      ok: false,
      error: "Private and unlisted circles must use the invite-only join policy.",
    };
  }

  if (input.themeTone !== undefined && input.themeTone !== null) {
    if (!isValidCircleThemeTone(input.themeTone)) {
      return { ok: false, error: "Choose a valid Warm Lantern theme tone." };
    }
    out.themeTone = input.themeTone;
  } else if (!partial) {
    out.themeTone = "lavender";
  }

  if (input.memberLimit !== undefined && input.memberLimit !== null) {
    const limit = Number(input.memberLimit);
    if (!Number.isInteger(limit) || limit < CIRCLE_MIN_CAPACITY || limit > CIRCLE_MAX_CAPACITY) {
      return {
        ok: false,
        error: `Circle capacity must be a whole number between ${CIRCLE_MIN_CAPACITY} and ${CIRCLE_MAX_CAPACITY} members.`,
      };
    }
    out.memberLimit = limit;
  } else if (!partial) {
    out.memberLimit = CIRCLE_DEFAULT_CAPACITY;
  }

  return { ok: true, data: out };
}

export function validateCirclePostInput(input: {
  postType?: unknown;
  content?: unknown;
  contentWarning?: unknown;
}):
  | {
      ok: true;
      postType: CommunityPostType;
      content: string;
      contentWarning: string | null;
    }
  | { ok: false; error: string } {
  if (!isValidCirclePostType(input.postType)) {
    return { ok: false, error: "Choose a valid post category." };
  }
  if (typeof input.content !== "string") {
    return { ok: false, error: "Please write something before posting." };
  }
  const content = normalizePlainText(input.content).trim();
  if (content.length < 1 || content.length > CIRCLE_POST_MAX_LENGTH) {
    return {
      ok: false,
      error: `Post content must be between 1 and ${CIRCLE_POST_MAX_LENGTH.toLocaleString()} characters.`,
    };
  }
  let contentWarning: string | null = null;
  if (input.contentWarning !== undefined && input.contentWarning !== null) {
    if (typeof input.contentWarning !== "string") {
      return { ok: false, error: "Content warning must be plain text." };
    }
    const cleaned = normalizeSingleLineText(input.contentWarning);
    if (cleaned.length > CIRCLE_CONTENT_WARNING_MAX_LENGTH) {
      return {
        ok: false,
        error: `Content warning must be ${CIRCLE_CONTENT_WARNING_MAX_LENGTH} characters or fewer.`,
      };
    }
    contentWarning = cleaned.length > 0 ? cleaned : null;
  }

  return { ok: true, postType: input.postType, content, contentWarning };
}

export function validateCircleCommentInput(
  rawContent: unknown,
): { ok: true; content: string } | { ok: false; error: string } {
  if (typeof rawContent !== "string") {
    return { ok: false, error: "Please write a reply before posting." };
  }
  const content = normalizePlainText(rawContent).trim();
  if (content.length < 1 || content.length > CIRCLE_COMMENT_MAX_LENGTH) {
    return {
      ok: false,
      error: `Replies must be between 1 and ${CIRCLE_COMMENT_MAX_LENGTH.toLocaleString()} characters.`,
    };
  }
  return { ok: true, content };
}

export function getCircleRetentionDisclosure(): string {
  return "Circle posts and replies stay inside this circle for its active members unless you delete them or the circle is archived. Circle discussions are not end-to-end encrypted, and reported severe safety concerns may be reviewed by Kalma moderators.";
}
