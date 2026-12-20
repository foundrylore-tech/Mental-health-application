export const ACCOUNT_DELETE_PHRASE = "DELETE MY ACCOUNT" as const;

export const PERSONAL_DATA_EXPORT_SCHEMA_VERSION = "kalma-export-v1" as const;

export const PERSONAL_DATA_EXPORT_CATEGORIES = [
  "account",
  "consents",
  "moodEntries",
  "journalEntries",
  "activityPreferences",
  "communityActivity",
  "supportCirclesActivity",
] as const;

export type ValidatedAccountDeletion =
  | {
      ok: true;
      password: string;
    }
  | {
      ok: false;
      error: string;
    };

export function validateAccountDeletionInput(body: unknown): ValidatedAccountDeletion {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "Invalid account deletion request." };
  }

  const record = body as Record<string, unknown>;
  const allowed = new Set(["password", "confirmPhrase", "acknowledgeIrreversible"]);
  if (Object.keys(record).some((k) => !allowed.has(k))) {
    return { ok: false, error: "Unexpected fields in account deletion request." };
  }

  const password = typeof record.password === "string" ? record.password : "";
  if (password.length < 1 || password.length > 512) {
    return { ok: false, error: "Enter your current password to confirm account deletion." };
  }

  const phrase = typeof record.confirmPhrase === "string" ? record.confirmPhrase.trim() : "";
  if (phrase !== ACCOUNT_DELETE_PHRASE) {
    return { ok: false, error: `Type "${ACCOUNT_DELETE_PHRASE}" exactly to confirm.` };
  }

  if (record.acknowledgeIrreversible !== true) {
    return { ok: false, error: "Confirm that you understand account deletion is permanent." };
  }

  return { ok: true, password };
}

export function sanitizeExportFilename(isoTimestamp = new Date().toISOString()): string {
  const datePart = /^\d{4}-\d{2}-\d{2}/.test(isoTimestamp)
    ? isoTimestamp.slice(0, 10)
    : new Date().toISOString().slice(0, 10);
  return `calma-personal-data-${datePart}.json`;
}

export type PersonalDataExportInput = {
  exportedAt: string;
  account: {
    email: string | null;
    emailConfirmedAt: string | null;
    role: string;
    accountStatus: string;
    handle: string | null;
    onboardingCompleted: boolean;
    profileCreatedAt: string | null;
  };
  consents: Array<{
    policyType: string;
    policyVersion: string;
    acceptedAt: string;
  }>;
  moodEntries: Array<{
    id: string;
    mood: string;
    createdAt: string;
    updatedAt: string;
  }>;
  journalEntries: Array<{
    id: string;
    title: string;
    content: string;
    createdAt: string;
    updatedAt: string;
    decryptionStatus: "ok";
  }>;
  activityPreferences: {
    favoriteActivityIds: string[];
    dailyChallengeCompletions: Array<{
      challengeId: string;
      challengeDate: string;
      completedAt: string;
    }>;
  };
  communityActivity: {
    posts: Array<{
      id: string;
      topic: string;
      postType: string;
      content: string;
      contentWarning: string | null;
      status: string;
      createdAt: string;
      updatedAt: string;
      deletedAt: string | null;
    }>;
    comments: Array<{
      id: string;
      postId: string;
      content: string;
      status: string;
      createdAt: string;
      updatedAt: string;
      deletedAt: string | null;
    }>;
    reactions: Array<{
      postId: string;
      reactionType: string;
      createdAt: string;
    }>;
    blockedMemberHandles: string[];
    reportsSubmitted: Array<{
      id: string;
      targetType: string;
      targetId?: string;
      targetHandle?: string | null;
      reason: string;
      status: string;
      createdAt: string;
      reviewedAt: string | null;
    }>;
    accountWarnings: Array<{
      id: string;
      targetType: string;
      policyReason: string;
      createdAt: string;
      acknowledgedAt: string | null;
    }>;
  };
  supportCirclesActivity: {
    memberships: Array<{
      circleId: string;
      name: string;
      topic: string;
      role: string;
      status: string;
      joinedAt: string | null;
    }>;
    invitationsReceived: Array<{
      id: string;
      circleId: string;
      circleName: string;
      status: string;
      expiresAt: string;
      createdAt: string;
    }>;
    notifications: Array<{
      id: string;
      circleId: string | null;
      eventType: string;
      title: string;
      body: string;
      readAt: string | null;
      createdAt: string;
    }>;
    ownPosts: Array<{
      id: string;
      circleId: string;
      postType: string;
      content: string;
      contentWarning: string | null;
      status: string;
      createdAt: string;
      updatedAt: string;
      deletedAt: string | null;
    }>;
    ownComments: Array<{
      id: string;
      circleId: string;
      postId: string;
      content: string;
      status: string;
      createdAt: string;
      updatedAt: string;
      deletedAt: string | null;
    }>;
    reportsSubmitted: Array<{
      id: string;
      circleId: string;
      targetType: string;
      reason: string;
      description: string | null;
      status: string;
      createdAt: string;
    }>;
  };
};

export function buildPersonalDataExport(input: PersonalDataExportInput) {
  const counts = {
    consents: input.consents.length,
    moodEntries: input.moodEntries.length,
    journalEntries: input.journalEntries.length,
    favoriteActivityIds: input.activityPreferences.favoriteActivityIds.length,
    dailyChallengeCompletions: input.activityPreferences.dailyChallengeCompletions.length,
    communityPosts: input.communityActivity.posts.length,
    communityComments: input.communityActivity.comments.length,
    communityReactions: input.communityActivity.reactions.length,
    blockedMemberHandles: input.communityActivity.blockedMemberHandles.length,
    communityReportsSubmitted: input.communityActivity.reportsSubmitted.length,
    accountWarnings: input.communityActivity.accountWarnings.length,
    supportCircleMemberships: input.supportCirclesActivity.memberships.length,
    supportCircleInvitationsReceived: input.supportCirclesActivity.invitationsReceived.length,
    supportCircleNotifications: input.supportCirclesActivity.notifications.length,
    supportCirclePosts: input.supportCirclesActivity.ownPosts.length,
    supportCircleComments: input.supportCirclesActivity.ownComments.length,
    supportCircleReportsSubmitted: input.supportCirclesActivity.reportsSubmitted.length,
  };

  const totalItems = Object.values(counts).reduce((sum, count) => sum + count, 0);

  return {
    schemaVersion: PERSONAL_DATA_EXPORT_SCHEMA_VERSION,
    exportedAt: input.exportedAt,
    manifest: {
      schemaVersion: PERSONAL_DATA_EXPORT_SCHEMA_VERSION,
      exportedAt: input.exportedAt,
      complete: true as const,
      categories: [...PERSONAL_DATA_EXPORT_CATEGORIES],
      counts,
      totalItems,
    },
    legalNotice:
      "Prepared for personal review and data portability under the Philippine Data Privacy Act (RA 10173). Private journal entries are decrypted server-side into plain text for this export and never include internal encryption ciphertexts, keys, or other members' internal account UUIDs (user-target community reports reference public handles instead of internal account IDs).",
    account: input.account,
    consents: input.consents,
    moodEntries: input.moodEntries,
    journalEntries: input.journalEntries,
    activityPreferences: input.activityPreferences,
    communityActivity: input.communityActivity,
    supportCirclesActivity: input.supportCirclesActivity,
  };
}
