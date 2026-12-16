export const COMMUNITY_TOPICS = [
  {
    slug: "anxiety-overthinking",
    label: "Anxiety and Overthinking",
    description: "Everyday worry, racing thoughts, and ways people steady themselves.",
  },
  {
    slug: "stress-burnout",
    label: "Stress and Burnout",
    description: "Work, school, caregiving, and feeling stretched thin.",
  },
  {
    slug: "depression-difficult-days",
    label: "Depression and Difficult Days",
    description: "Heavy days, low energy, and moving through things gently.",
  },
  {
    slug: "loneliness-connection",
    label: "Loneliness and Connection",
    description: "Feeling isolated, reaching out, and finding company.",
  },
  {
    slug: "starting-over-growth",
    label: "Starting Over and Personal Growth",
    description: "Changes, routines, boundaries, and taking new steps.",
  },
  {
    slug: "daily-check-ins",
    label: "Daily Check-ins",
    description: "How today feels in plain words.",
  },
  {
    slug: "small-wins",
    label: "Small Wins",
    description: "Little moments, effort, and things that went okay.",
  },
  {
    slug: "general-support",
    label: "General Support",
    description: "Anything on your mind that does not fit one category.",
  },
] as const;

export type CommunityTopicSlug = (typeof COMMUNITY_TOPICS)[number]["slug"];
export const communityTopicSlugs = COMMUNITY_TOPICS.map((t) => t.slug) as [
  CommunityTopicSlug,
  ...CommunityTopicSlug[],
];

export const COMMUNITY_POST_TYPES = [
  { value: "discussion", label: "Discussion", tone: "sky" },
  { value: "question", label: "Question", tone: "lavender" },
  { value: "small-win", label: "Small Win", tone: "moss" },
  { value: "encouragement", label: "Encouragement", tone: "apricot" },
] as const;

export type CommunityPostType = (typeof COMMUNITY_POST_TYPES)[number]["value"];
export const communityPostTypeValues = COMMUNITY_POST_TYPES.map((t) => t.value) as [
  CommunityPostType,
  ...CommunityPostType[],
];

export const COMMUNITY_REACTIONS = [
  { value: "sending-support", label: "Sending Support" },
  { value: "i-understand", label: "I Understand" },
  { value: "thank-you", label: "Thank You" },
  { value: "celebrating-you", label: "Celebrating You" },
] as const;

export type CommunityReactionType = (typeof COMMUNITY_REACTIONS)[number]["value"];
export const communityReactionValues = COMMUNITY_REACTIONS.map((r) => r.value) as [
  CommunityReactionType,
  ...CommunityReactionType[],
];

export const REPORT_REASONS = [
  { value: "harassment", label: "Harassment or bullying", urgentNotice: false },
  { value: "threatening", label: "Threatening behavior or immediate safety concern", urgentNotice: true },
  { value: "harmful-advice", label: "Harmful or dangerous medical/self-harm advice", urgentNotice: true },
  { value: "spam-scam", label: "Spam, solicitation, or scams", urgentNotice: false },
  { value: "impersonation", label: "Impersonation or claiming professional credentials", urgentNotice: false },
  { value: "privacy-violation", label: "Sharing someone's private information", urgentNotice: false },
  { value: "inappropriate-graphic", label: "Graphic or harmful content", urgentNotice: true },
  { value: "other", label: "Other guideline concern", urgentNotice: false },
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number]["value"];
export const reportReasonValues = REPORT_REASONS.map((r) => r.value) as [
  ReportReason,
  ...ReportReason[],
];

export const REPORT_STATUSES = ["pending", "under_review", "actioned", "dismissed"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const CONTENT_STATUSES = ["approved", "hidden", "removed", "deleted"] as const;
export type ContentStatus = (typeof CONTENT_STATUSES)[number];

export const MODERATION_ACTION_TYPES = [
  { value: "mark_under_review", label: "Mark under review" },
  { value: "dismiss_report", label: "Dismiss report" },
  { value: "hide_post", label: "Hide post" },
  { value: "hide_comment", label: "Hide comment" },
  { value: "remove_content", label: "Remove content" },
  { value: "issue_warning", label: "Issue guidelines warning" },
  { value: "suspend_account", label: "Temporarily suspend account" },
  { value: "restore_content", label: "Restore hidden content" },
] as const;

export type ModerationActionType = (typeof MODERATION_ACTION_TYPES)[number]["value"];
export const moderationActionTypeValues = MODERATION_ACTION_TYPES.map((a) => a.value) as [
  ModerationActionType,
  ...ModerationActionType[],
];

export const ALL_AUDIT_ACTION_TYPES = [
  ...MODERATION_ACTION_TYPES,
  { value: "archive_circle", label: "Archive circle" },
] as const;

export function getModerationActionLabel(value: string): string {
  return ALL_AUDIT_ACTION_TYPES.find((a) => a.value === value)?.label ?? value;
}

export const POST_MAX_LENGTH = 5000;
export const COMMENT_MAX_LENGTH = 1500;
export const CONTENT_WARNING_MAX_LENGTH = 160;
export const REPORT_DESCRIPTION_MAX_LENGTH = 500;
export const MODERATION_REASON_MAX_LENGTH = 300;
export const MODERATION_NOTE_MAX_LENGTH = 1000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value.trim());
}

/** Normalize line endings and strip disallowed invisible control chars except newline and tab. */
export function normalizePlainText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
}

export function getTopicMeta(slug: string) {
  return COMMUNITY_TOPICS.find((t) => t.slug === slug);
}

export function getPostTypeMeta(value: string) {
  return COMMUNITY_POST_TYPES.find((t) => t.value === value);
}

export function getReactionMeta(value: string) {
  return COMMUNITY_REACTIONS.find((r) => r.value === value);
}

export function getReportReasonMeta(value: string) {
  return REPORT_REASONS.find((r) => r.value === value);
}

export function isValidTopic(value: unknown): value is CommunityTopicSlug {
  return typeof value === "string" && (communityTopicSlugs as readonly string[]).includes(value);
}

export function isValidPostType(value: unknown): value is CommunityPostType {
  return typeof value === "string" && (communityPostTypeValues as readonly string[]).includes(value);
}

export function isValidReactionType(value: unknown): value is CommunityReactionType {
  return typeof value === "string" && (communityReactionValues as readonly string[]).includes(value);
}

export function isValidReportReason(value: unknown): value is ReportReason {
  return typeof value === "string" && (reportReasonValues as readonly string[]).includes(value);
}

export function isValidReportStatus(value: unknown): value is ReportStatus {
  return typeof value === "string" && (REPORT_STATUSES as readonly string[]).includes(value);
}

export function isValidModerationActionType(value: unknown): value is ModerationActionType {
  return typeof value === "string" && (moderationActionTypeValues as readonly string[]).includes(value);
}

export function validatePostInput(raw: {
  topic?: unknown;
  postType?: unknown;
  content?: unknown;
  contentWarning?: unknown;
}) {
  if (!isValidTopic(raw.topic)) {
    return { ok: false as const, error: "Choose a valid community topic." };
  }
  if (!isValidPostType(raw.postType)) {
    return { ok: false as const, error: "Choose a valid post category." };
  }
  if (typeof raw.content !== "string") {
    return { ok: false as const, error: "Write something to share before posting." };
  }

  const content = normalizePlainText(raw.content).trim();
  if (content.length < 1) {
    return { ok: false as const, error: "Write at least one meaningful character before posting." };
  }
  if (content.length > POST_MAX_LENGTH) {
    return { ok: false as const, error: `Posts must be ${POST_MAX_LENGTH.toLocaleString()} characters or fewer.` };
  }

  let contentWarning: string | null = null;
  if (raw.contentWarning !== undefined && raw.contentWarning !== null) {
    if (typeof raw.contentWarning !== "string") {
      return { ok: false as const, error: "Content warning must be plain text." };
    }
    const cleaned = normalizePlainText(raw.contentWarning).replace(/\s+/g, " ").trim();
    if (cleaned.length > CONTENT_WARNING_MAX_LENGTH) {
      return {
        ok: false as const,
        error: `Content warning must be ${CONTENT_WARNING_MAX_LENGTH} characters or fewer.`,
      };
    }
    contentWarning = cleaned.length > 0 ? cleaned : null;
  }

  return {
    ok: true as const,
    topic: raw.topic,
    postType: raw.postType,
    content,
    contentWarning,
  };
}

export function validateCommentInput(rawContent: unknown) {
  if (typeof rawContent !== "string") {
    return { ok: false as const, error: "Write a reply before posting." };
  }
  const content = normalizePlainText(rawContent).trim();
  if (content.length < 1) {
    return { ok: false as const, error: "Write at least one meaningful character before replying." };
  }
  if (content.length > COMMENT_MAX_LENGTH) {
    return { ok: false as const, error: `Comments must be ${COMMENT_MAX_LENGTH.toLocaleString()} characters or fewer.` };
  }
  return { ok: true as const, content };
}
