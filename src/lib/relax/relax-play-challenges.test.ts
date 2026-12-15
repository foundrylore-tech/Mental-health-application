import { describe, expect, it } from "vitest";
import { bottomNav } from "@/lib/navigation";
import {
  advanceBreathingSession,
  createBreathingSession,
  getBreathingPattern,
  getBreathingPhaseProgress,
  pauseBreathingSession,
  resetBreathingSession,
  startBreathingSession,
} from "@/lib/relax/breathing";
import {
  CATALOG_ACTIVITIES,
  DAILY_CHALLENGES,
  GROUNDING_EXERCISES,
  HOBBY_PROMPTS,
  MINDFULNESS_SESSIONS,
} from "@/lib/relax/catalog";
import { SOUNDSCAPES } from "@/lib/relax/sound-engine";
import {
  applyColorFill,
  COLORING_PALETTE,
  COLORING_TEMPLATES,
  createColoringState,
  createMemoryGame,
  evaluatePatternAnswer,
  flipMemoryCard,
  getPuzzlesByDifficulty,
  resetColoring,
  resolveMemoryMismatch,
  serializeColoringSvg,
  undoColorFill,
} from "@/lib/play/games";
import {
  getFeaturedChallengeForDate,
  getGentleAlternativeChallenges,
  isValidIanaTimeZone,
  resolveLocalDateString,
} from "@/lib/challenges/date";

describe("Phase 8 Pure Logic: Relaxation, Play, Coloring, Challenges & Navigation", () => {
  it("keeps mobile bottom navigation strictly at 5 destinations", () => {
    expect(bottomNav).toHaveLength(5);
    expect(bottomNav.map((item) => item.href)).toEqual([
      "/home",
      "/community",
      "/relax",
      "/journal",
      "/more",
    ]);
  });

  it("supports breathing patterns without breath holds, pause/resume, reset, and completion", () => {
    const gentle = getBreathingPattern("gentle-4-6");
    expect(gentle.inhaleSeconds).toBe(4);
    expect(gentle.exhaleSeconds).toBe(6);

    let session = createBreathingSession({ patternId: "balanced-4-4", durationSeconds: 60 });
    expect(session.status).toBe("idle");
    session = startBreathingSession(session);
    session = advanceBreathingSession(session, 4200);
    expect(session.phase).toBe("exhale");

    const paused = pauseBreathingSession(session);
    expect(paused.status).toBe("paused");
    expect(advanceBreathingSession(paused, 10000).totalElapsedMs).toBe(4200);

    const resumed = startBreathingSession(paused);
    const next = advanceBreathingSession(resumed, 4000);
    expect(next.completedCycles).toBe(1);
    expect(getBreathingPhaseProgress(next).scale).toBeGreaterThanOrEqual(0.72);

    const finished = advanceBreathingSession(next, 60000);
    expect(finished.status).toBe("completed");
    expect(resetBreathingSession(finished).status).toBe("idle");
  });

  it("provides grounding steps, mindfulness sessions, 6 soundscapes, and hobby prompts without pressure", () => {
    expect(GROUNDING_EXERCISES).toHaveLength(3);
    expect(MINDFULNESS_SESSIONS).toHaveLength(5);
    expect(SOUNDSCAPES).toHaveLength(6);
    expect(HOBBY_PROMPTS.length).toBeGreaterThanOrEqual(6);
    expect(new Set(CATALOG_ACTIVITIES.map((a) => a.id)).size).toBe(CATALOG_ACTIVITIES.length);
  });

  it("handles calm memory match, pattern puzzles across difficulties, and digital coloring undo/reset", () => {
    let mem = createMemoryGame("calm", () => 0.35);
    expect(mem.cards).toHaveLength(16);

    const c1 = mem.cards[0];
    const c2 = mem.cards.find((x) => x.symbol !== c1.symbol)!;
    mem = flipMemoryCard(mem, c1.id).nextState;
    const mismatchTurn = flipMemoryCard(mem, c2.id);
    expect(mismatchTurn.needsMismatchReset).toBe(true);
    mem = resolveMemoryMismatch(mismatchTurn.nextState);
    expect(mem.openCardIds).toHaveLength(0);

    for (const diff of ["gentle", "steady"] as const) {
      const list = getPuzzlesByDifficulty(diff);
      expect(list.length).toBeGreaterThanOrEqual(2);
      expect(evaluatePatternAnswer(list[0], list[0].correctIndex).isCorrect).toBe(true);
    }

    let color = createColoringState("quiet-lotus");
    const region = COLORING_TEMPLATES[2].regions[1].id;
    color = applyColorFill(color, region, COLORING_PALETTE[2].hex);
    expect(serializeColoringSvg(COLORING_TEMPLATES[2], color.fills)).toContain(COLORING_PALETTE[2].hex);
    color = undoColorFill(color);
    expect(color.fills[region]).toBeUndefined();
    color = applyColorFill(color, region, COLORING_PALETTE[3].hex);
    expect(resetColoring(color).fills).toEqual({});
  });

  it("validates IANA timezones strictly and computes deterministic daily challenge rotation", () => {
    expect(isValidIanaTimeZone("Asia/Manila")).toBe(true);
    expect(isValidIanaTimeZone("Not/Real")).toBe(false);
    expect(() => resolveLocalDateString("Not/Real")).toThrow();

    const dateA = resolveLocalDateString("UTC", new Date("2026-12-14T22:00:00Z"));
    const dateB = resolveLocalDateString("Asia/Manila", new Date("2026-12-14T22:00:00Z"));
    expect(dateA).toBe("2026-12-14");
    expect(dateB).toBe("2026-12-15");

    const featured = getFeaturedChallengeForDate(dateA);
    expect(DAILY_CHALLENGES.some((c) => c.id === featured.id)).toBe(true);
    expect(getGentleAlternativeChallenges(featured.id)).toHaveLength(DAILY_CHALLENGES.length - 1);
  });
});
