import { describe, expect, it } from "vitest";
import {
  CIRCLE_DEFAULT_CAPACITY,
  CIRCLE_MAX_CAPACITY,
  CIRCLE_MIN_CAPACITY,
  CIRCLE_TOPICS,
  DEFAULT_CIRCLE_GUIDELINES,
  getCircleRetentionDisclosure,
  validateCircleCommentInput,
  validateCircleInput,
  validateCircleName,
  validateCirclePostInput,
} from "./constants";

describe("Support Circles constants & validators", () => {
  it("exposes 8 non-clinical topic categories and bounds capacity between 3 and 12", () => {
    expect(CIRCLE_TOPICS).toHaveLength(8);
    expect(CIRCLE_MIN_CAPACITY).toBe(3);
    expect(CIRCLE_MAX_CAPACITY).toBe(12);
    expect(CIRCLE_DEFAULT_CAPACITY).toBe(12);
  });

  it("rejects impersonation and clinical role claims in circle names", () => {
    const blocked = [
      "Calma Official Care",
      "Official Calma Support",
      "Kalma Official Care",
      "Official Kalma Support",
      "Therapist Guided Room",
      "Clinical Team Group",
      "Dr. Smith Mental Care",
      "Crisis Hotline Chat",
    ];

    for (const name of blocked) {
      const result = validateCircleName(name);
      expect(result.ok).toBe(false);
    }

    const ok = validateCircleName("Quiet Evening Check-Ins");
    expect(ok).toEqual({ ok: true, name: "Quiet Evening Check-Ins" });
  });

  it("enforces visibility/join policy rules and defaults guidelines cleanly", () => {
    const privateOpen = validateCircleInput({
      name: "Quiet Peers",
      description: "A gentle space for weekly life transitions and steady support.",
      topic: "starting-over-growth",
      visibility: "private",
      joinPolicy: "open",
      memberLimit: 8,
    });
    expect(privateOpen.ok).toBe(false);

    const validPrivate = validateCircleInput({
      name: "Quiet Peers",
      description: "A gentle space for weekly life transitions and steady support.",
      topic: "starting-over-growth",
      visibility: "private",
      joinPolicy: "invite_only",
      memberLimit: 8,
    });
    expect(validPrivate.ok).toBe(true);
    if (validPrivate.ok) {
      expect(validPrivate.data.guidelines).toBe(DEFAULT_CIRCLE_GUIDELINES);
      expect(validPrivate.data.memberLimit).toBe(8);
    }
  });

  it("rejects out-of-range member capacity limits", () => {
    const tooSmall = validateCircleInput({
      name: "Small Circle",
      description: "A calm peer circle for everyday encouragement.",
      topic: "daily-life-small-wins",
      visibility: "listed",
      joinPolicy: "open",
      memberLimit: 2,
    });
    expect(tooSmall.ok).toBe(false);

    const tooLarge = validateCircleInput({
      name: "Large Circle",
      description: "A calm peer circle for everyday encouragement.",
      topic: "daily-life-small-wins",
      visibility: "listed",
      joinPolicy: "open",
      memberLimit: 13,
    });
    expect(tooLarge.ok).toBe(false);
  });

  it("normalizes plain text for circle posts and comments and provides honest retention disclosure", () => {
    const post = validateCirclePostInput({
      postType: "encouragement",
      content: "  Taking it one breath at a time.\r\nYou are not alone.\u0007 ",
      contentWarning: "  Heavy   day  ",
    });
    expect(post).toEqual({
      ok: true,
      postType: "encouragement",
      content: "Taking it one breath at a time.\nYou are not alone.",
      contentWarning: "Heavy day",
    });

    const comment = validateCircleCommentInput("  Rooting for you today.\r\n ");
    expect(comment).toEqual({
      ok: true,
      content: "Rooting for you today.",
    });

    const disclosure = getCircleRetentionDisclosure();
    expect(disclosure).toMatch(/not end-to-end encrypted/i);
  });
});
