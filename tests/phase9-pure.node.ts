import assert from "node:assert/strict";
import test from "node:test";
import {
  ACCOUNT_DELETE_PHRASE,
  buildPersonalDataExport,
  sanitizeExportFilename,
  validateAccountDeletionInput,
} from "../src/lib/account/privacy-tools";
import { getModerationActionLabel, isValidUuid } from "../src/lib/community/constants";
import {
  createStaticKeyProvider,
  decryptJournalEntryPayload,
  encryptJournalEntryPayload,
} from "../src/lib/crypto/journal-encryption";
import { createMemoryGame, evaluatePatternAnswer, flipMemoryCard, PATTERN_PUZZLES } from "../src/lib/play/games";
import { getRequestOrigin, safeRedirectPath, verifySameOrigin } from "../src/lib/supabase/origin";

test("safeRedirectPath blocks open redirects, backslashes, and control characters", () => {
  assert.equal(safeRedirectPath("/home"), "/home");
  assert.equal(safeRedirectPath("/onboarding?step=1#top"), "/onboarding?step=1#top");
  assert.equal(safeRedirectPath("//evil.example/steal"), "/home");
  assert.equal(safeRedirectPath("https://evil.example/steal"), "/home");
  assert.equal(safeRedirectPath("/\\evil.example"), "/home");
  assert.equal(safeRedirectPath("/home\r\nLocation: https://evil.example"), "/home");
  assert.equal(safeRedirectPath(""), "/home");
  assert.equal(safeRedirectPath(undefined, "/onboarding"), "/onboarding");
});

test("getRequestOrigin & verifySameOrigin defend against host spoofing and cross-site mutations", () => {
  const spoofedReq = new Request("https://kalma.example/api/account/delete", {
    method: "POST",
    headers: {
      host: "kalma.example@evil.example",
      "x-forwarded-host": "evil.example/bad",
      origin: "https://kalma.example",
    },
  });
  assert.equal(getRequestOrigin(spoofedReq), "https://kalma.example");

  const crossSiteReq = new Request("https://kalma.example/api/account/delete", {
    method: "POST",
    headers: {
      host: "kalma.example",
      origin: "https://kalma.example",
      "sec-fetch-site": "cross-site",
    },
  });
  assert.equal(verifySameOrigin(crossSiteReq), false);

  const sameOriginReq = new Request("https://kalma.example/api/account/delete", {
    method: "POST",
    headers: {
      host: "kalma.example",
      "x-forwarded-proto": "https",
      origin: "https://kalma.example",
      "sec-fetch-site": "same-origin",
    },
  });
  assert.equal(verifySameOrigin(sameOriginReq), true);
});

test("validateAccountDeletionInput enforces password, exact phrase, acknowledgement, and strict keys", () => {
  assert.equal(validateAccountDeletionInput(null).ok, false);
  assert.equal(
    validateAccountDeletionInput({
      password: "",
      confirmPhrase: ACCOUNT_DELETE_PHRASE,
      acknowledgeIrreversible: true,
    }).ok,
    false,
  );
  assert.equal(
    validateAccountDeletionInput({
      password: "a".repeat(513),
      confirmPhrase: ACCOUNT_DELETE_PHRASE,
      acknowledgeIrreversible: true,
    }).ok,
    false,
  );
  assert.equal(
    validateAccountDeletionInput({
      password: "correct horse battery staple",
      confirmPhrase: "delete my account",
      acknowledgeIrreversible: true,
    }).ok,
    false,
  );
  assert.equal(
    validateAccountDeletionInput({
      password: "correct horse battery staple",
      confirmPhrase: ACCOUNT_DELETE_PHRASE,
      acknowledgeIrreversible: false,
    }).ok,
    false,
  );
  assert.equal(
    validateAccountDeletionInput({
      password: "correct horse battery staple",
      confirmPhrase: ACCOUNT_DELETE_PHRASE,
      acknowledgeIrreversible: true,
      extraField: "unexpected",
    }).ok,
    false,
  );

  const ok = validateAccountDeletionInput({
    password: "correct horse battery staple",
    confirmPhrase: `  ${ACCOUNT_DELETE_PHRASE}  `,
    acknowledgeIrreversible: true,
  });
  assert.deepEqual(ok, { ok: true, password: "correct horse battery staple" });
});

test("buildPersonalDataExport & sanitizeExportFilename structure portable RA 10173 JSON safely", () => {
  assert.equal(sanitizeExportFilename("2026-12-15T10:30:00.000Z"), "kalma-personal-data-2026-12-15.json");
  const bundle = buildPersonalDataExport({
    exportedAt: "2026-12-15T10:30:00.000Z",
    account: {
      email: "member@example.com",
      emailConfirmedAt: "2026-12-01T00:00:00.000Z",
      role: "member",
      accountStatus: "active",
      handle: "lantern_peer",
      onboardingCompleted: true,
      profileCreatedAt: "2026-12-01T00:00:00.000Z",
    },
    consents: [],
    moodEntries: [],
    journalEntries: [
      {
        id: "11111111-1111-4111-8111-111111111111",
        title: "Evening reflection",
        content: "Took a calm walk outside.",
        createdAt: "2026-12-14T12:00:00.000Z",
        updatedAt: "2026-12-14T12:00:00.000Z",
        decryptionStatus: "ok",
      },
    ],
    activityPreferences: { favoriteActivityIds: ["box-breathing"], dailyChallengeCompletions: [] },
    communityActivity: {
      posts: [],
      comments: [],
      reactions: [],
      blockedMemberHandles: [],
      reportsSubmitted: [],
      accountWarnings: [],
    },
    supportCirclesActivity: {
      memberships: [],
      invitationsReceived: [],
      notifications: [],
      ownPosts: [],
      ownComments: [],
      reportsSubmitted: [],
    },
  });

  const serialized = JSON.stringify(bundle);
  assert.equal(bundle.schemaVersion, "kalma-export-v1");
  assert.equal(bundle.manifest.complete, true);
  assert.equal(bundle.manifest.counts.journalEntries, 1);
  assert.equal(bundle.manifest.counts.favoriteActivityIds, 1);
  assert.equal(bundle.manifest.totalItems, 2);
  assert.ok(serialized.includes("Evening reflection"));
  assert.equal(serialized.includes('"ciphertext":'), false);
  assert.equal(serialized.includes('"authTag":'), false);
  assert.equal(Object.hasOwn(bundle.journalEntries[0], "ciphertext"), false);
});

test("AES-256-GCM journal encryption isolates entries by userId, entryId, and key version", async () => {
  const provider = createStaticKeyProvider("v2", {
    v1: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    v2: "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210",
  });

  const encrypted = await encryptJournalEntryPayload({
    userId: "user-1",
    entryId: "entry-1",
    payload: { title: "Quiet note", content: "Breathing slowly." },
    keyProvider: provider,
  });
  assert.equal(encrypted.encryptionKeyVersion, "v2");

  const decrypted = await decryptJournalEntryPayload({
    userId: "user-1",
    entryId: "entry-1",
    encrypted,
    keyProvider: provider,
  });
  assert.deepEqual(decrypted, { title: "Quiet note", content: "Breathing slowly." });

  await assert.rejects(() =>
    decryptJournalEntryPayload({
      userId: "user-2",
      entryId: "entry-1",
      encrypted,
      keyProvider: provider,
    }),
  );
  await assert.rejects(() =>
    decryptJournalEntryPayload({
      userId: "user-1",
      entryId: "entry-2",
      encrypted,
      keyProvider: provider,
    }),
  );
});

test("Moderation label lookup, UUID guard, and non-clinical play engines behave deterministically", () => {
  assert.equal(getModerationActionLabel("archive_circle"), "Archive circle");
  assert.equal(isValidUuid("11111111-1111-4111-8111-111111111111"), true);
  assert.equal(isValidUuid("not-a-uuid"), false);

  const puzzle = PATTERN_PUZZLES[0];
  assert.equal(evaluatePatternAnswer(puzzle, puzzle.correctIndex).isCorrect, true);

  const board = createMemoryGame("gentle");
  assert.equal(board.cards.length, 12);
  const first = flipMemoryCard(board, board.cards[0].id);
  assert.equal(first.needsMismatchReset, false);
});
