import { describe, expect, it } from "vitest";
import {
  COMMENT_MAX_LENGTH,
  COMMUNITY_POST_TYPES,
  COMMUNITY_REACTIONS,
  COMMUNITY_TOPICS,
  CONTENT_WARNING_MAX_LENGTH,
  MODERATION_ACTION_TYPES,
  POST_MAX_LENGTH,
  REPORT_REASONS,
  getModerationActionLabel,
  isValidUuid,
  normalizePlainText,
  validateCommentInput,
  validatePostInput,
} from "./constants";

describe("Phase 6 Community constants & validation", () => {
  it("defines the expected 8 non-clinical topics, 4 post types, 4 reactions, 8 report reasons, and 8 moderation actions", () => {
    expect(COMMUNITY_TOPICS).toHaveLength(8);
    expect(COMMUNITY_POST_TYPES).toHaveLength(4);
    expect(COMMUNITY_REACTIONS).toHaveLength(4);
    expect(REPORT_REASONS).toHaveLength(8);
    expect(MODERATION_ACTION_TYPES).toHaveLength(8);
    expect(getModerationActionLabel("archive_circle")).toBe("Archive circle");
    expect(REPORT_REASONS.filter((r) => r.urgentNotice).map((r) => r.value)).toEqual([
      "threatening",
      "harmful-advice",
      "inappropriate-graphic",
    ]);
  });

  it("normalizes line endings and strips disallowed control characters while keeping newlines", () => {
    const cleaned = normalizePlainText("Hello\r\nWorld\u0000\u0007\tNext\u001FLine");
    expect(cleaned).toBe("Hello\nWorld\tNextLine");
  });

  it("validates UUID strings strictly", () => {
    expect(isValidUuid("11111111-1111-4111-8111-111111111111")).toBe(true);
    expect(isValidUuid("not-a-uuid")).toBe(false);
    expect(isValidUuid(null)).toBe(false);
  });

  it("validates post inputs and enforces bounds", () => {
    const valid = validatePostInput({
      topic: "small-wins",
      postType: "small-win",
      content: "  Got outside for ten quiet minutes today.  ",
      contentWarning: "  Mentions   exhaustion  ",
    });
    expect(valid).toEqual({
      ok: true,
      topic: "small-wins",
      postType: "small-win",
      content: "Got outside for ten quiet minutes today.",
      contentWarning: "Mentions exhaustion",
    });

    expect(
      validatePostInput({ topic: "invalid", postType: "discussion", content: "hi" }).ok,
    ).toBe(false);
    expect(
      validatePostInput({ topic: "small-wins", postType: "bad", content: "hi" }).ok,
    ).toBe(false);
    expect(
      validatePostInput({ topic: "small-wins", postType: "discussion", content: "   \n  " }).ok,
    ).toBe(false);
    expect(
      validatePostInput({
        topic: "small-wins",
        postType: "discussion",
        content: "a".repeat(POST_MAX_LENGTH + 1),
      }).ok,
    ).toBe(false);
    expect(
      validatePostInput({
        topic: "small-wins",
        postType: "discussion",
        content: "valid",
        contentWarning: "w".repeat(CONTENT_WARNING_MAX_LENGTH + 1),
      }).ok,
    ).toBe(false);
  });

  it("validates comment inputs and enforces 1..1500 char limits", () => {
    expect(validateCommentInput("  Thank you for sharing this.  ")).toEqual({
      ok: true,
      content: "Thank you for sharing this.",
    });
    expect(validateCommentInput("   ")).toMatchObject({ ok: false });
    expect(validateCommentInput(123)).toMatchObject({ ok: false });
    expect(validateCommentInput("x".repeat(COMMENT_MAX_LENGTH + 1))).toMatchObject({ ok: false });
  });
});
