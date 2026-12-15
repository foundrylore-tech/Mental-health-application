import test from "node:test";
import assert from "node:assert/strict";
import {
  advanceBreathingSession,
  clampCustomBreathSeconds,
  createBreathingSession,
  getBreathingPhaseProgress,
  pauseBreathingSession,
  resetBreathingSession,
  startBreathingSession,
} from "./breathing";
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
} from "../play/games";
import {
  getFeaturedChallengeForDate,
  getGentleAlternativeChallenges,
  isValidIanaTimeZone,
  resolveLocalDateString,
} from "../challenges/date";
import { CATALOG_ACTIVITIES, DAILY_CHALLENGES } from "./catalog";

test("breathing state machine starts, pauses, resumes, counts cycles without holds, and completes", () => {
  let state = createBreathingSession({ patternId: "gentle-4-6", durationSeconds: 60 });
  assert.equal(state.status, "idle");
  assert.equal(state.inhaleSeconds, 4);
  assert.equal(state.exhaleSeconds, 6);

  state = startBreathingSession(state);
  assert.equal(state.status, "running");

  state = advanceBreathingSession(state, 4500);
  assert.equal(state.phase, "exhale");
  assert.equal(state.completedCycles, 0);

  state = pauseBreathingSession(state);
  assert.equal(state.status, "paused");
  const unchanged = advanceBreathingSession(state, 5000);
  assert.equal(unchanged.totalElapsedMs, 4500);

  state = startBreathingSession(state);
  state = advanceBreathingSession(state, 6000); // 10.5s elapsed -> 1 full cycle complete
  assert.equal(state.completedCycles, 1);
  assert.equal(state.phase, "inhale");

  const prog = getBreathingPhaseProgress(state);
  assert.ok(prog.scale >= 0.72 && prog.scale <= 1.0);

  state = advanceBreathingSession(state, 50000); // hits 60s total
  assert.equal(state.status, "completed");

  const reset = resetBreathingSession(state);
  assert.equal(reset.status, "idle");
  assert.equal(reset.completedCycles, 0);
});

test("custom user-paced breathing clamps safely within comfortable bounds", () => {
  assert.deepEqual(clampCustomBreathSeconds(1, 20), { inhaleSeconds: 2, exhaleSeconds: 9 });
  assert.deepEqual(clampCustomBreathSeconds(5, 6), { inhaleSeconds: 5, exhaleSeconds: 6 });
});

test("memory match game matches pairs, guards invalid flips, resolves mismatch, and detects completion", () => {
  let game = createMemoryGame("gentle", () => 0.42);
  assert.equal(game.cards.length, 12);

  // Flip first card
  const firstCard = game.cards[0];
  let step = flipMemoryCard(game, firstCard.id);
  game = step.nextState;
  assert.equal(game.openCardIds.length, 1);

  // Guard: flipping same card twice does nothing
  const sameCard = flipMemoryCard(game, firstCard.id);
  assert.equal(sameCard.nextState.openCardIds.length, 1);

  // Find a non-matching card
  const mismatch = game.cards.find((c) => c.symbol !== firstCard.symbol)!;
  step = flipMemoryCard(game, mismatch.id);
  assert.equal(step.needsMismatchReset, true);
  assert.equal(step.nextState.openCardIds.length, 2);

  // Guard: 3rd flip ignored while mismatch open
  const thirdCard = game.cards.find((c) => c.id !== firstCard.id && c.id !== mismatch.id)!;
  const blockedThird = flipMemoryCard(step.nextState, thirdCard.id);
  assert.equal(blockedThird.nextState.openCardIds.length, 2);

  game = resolveMemoryMismatch(step.nextState);
  assert.equal(game.openCardIds.length, 0);
  assert.equal(game.cards.filter((c) => c.revealed).length, 0);

  // Complete all pairs
  const bySymbol = new Map<string, string[]>();
  for (const card of game.cards) {
    const arr = bySymbol.get(card.symbol) ?? [];
    arr.push(card.id);
    bySymbol.set(card.symbol, arr);
  }
  for (const [a, b] of bySymbol.values()) {
    game = flipMemoryCard(game, a).nextState;
    game = flipMemoryCard(game, b).nextState;
  }
  assert.equal(game.completed, true);
});

test("pattern puzzle validates answers across difficulties and digital coloring supports fill, undo, reset, and SVG export", () => {
  const steady = getPuzzlesByDifficulty("steady");
  assert.ok(steady.length >= 1);
  const puzzle = steady[0];
  assert.equal(evaluatePatternAnswer(puzzle, puzzle.correctIndex).isCorrect, true);
  assert.equal(evaluatePatternAnswer(puzzle, (puzzle.correctIndex + 1) % puzzle.options.length).isCorrect, false);

  let coloring = createColoringState(COLORING_TEMPLATES[0].id);
  const firstRegion = COLORING_TEMPLATES[0].regions[0].id;
  coloring = applyColorFill(coloring, firstRegion, COLORING_PALETTE[0].hex);
  assert.equal(coloring.fills[firstRegion], COLORING_PALETTE[0].hex);

  const svg = serializeColoringSvg(COLORING_TEMPLATES[0], coloring.fills);
  assert.ok(svg.startsWith("<svg "));
  assert.ok(svg.includes(COLORING_PALETTE[0].hex));

  coloring = undoColorFill(coloring);
  assert.equal(coloring.fills[firstRegion], undefined);

  coloring = applyColorFill(coloring, firstRegion, COLORING_PALETTE[1].hex);
  coloring = resetColoring(coloring);
  assert.deepEqual(coloring.fills, {});
});

test("daily challenge date & IANA timezone validation selects deterministic non-pressuring challenges", () => {
  assert.equal(isValidIanaTimeZone("Asia/Manila"), true);
  assert.equal(isValidIanaTimeZone("America/Los_Angeles"), true);
  assert.equal(isValidIanaTimeZone("Invalid/NotATimezone"), false);
  assert.equal(isValidIanaTimeZone(""), false);

  // 2026-12-14T20:00:00Z is Dec 15 in Asia/Manila (+8), Dec 14 in UTC
  const sampleInstant = new Date("2026-12-14T20:00:00.000Z");
  assert.equal(resolveLocalDateString("UTC", sampleInstant), "2026-12-14");
  assert.equal(resolveLocalDateString("Asia/Manila", sampleInstant), "2026-12-15");

  const featured = getFeaturedChallengeForDate("2026-12-14");
  assert.ok(DAILY_CHALLENGES.some((c) => c.id === featured.id));
  const alts = getGentleAlternativeChallenges(featured.id);
  assert.equal(alts.length, DAILY_CHALLENGES.length - 1);
  assert.ok(CATALOG_ACTIVITIES.length >= 20);
});
