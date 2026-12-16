"use client";

import { ArrowRight, CheckCircle2, RotateCcw } from "lucide-react";
import { useMemo, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import {
  evaluatePatternAnswer,
  getPuzzlesByDifficulty,
  type PatternDifficulty,
  type PatternTile,
} from "@/lib/play/games";

const TONE_HEX: Record<PatternTile["tone"], string> = {
  sage: "#2f6f68",
  apricot: "#c76f39",
  lavender: "#7b6ca8",
  sky: "#4f83a6",
};

function PatternTileGraphic({ tile }: { tile: PatternTile }) {
  const color = TONE_HEX[tile.tone];
  return (
    <svg viewBox="0 0 48 48" className="size-9 shrink-0" aria-hidden="true">
      {tile.shape === "circle" ? <circle cx="24" cy="24" r="13" fill={color} /> : null}
      {tile.shape === "ring" ? (
        <circle cx="24" cy="24" r="12" fill="none" stroke={color} strokeWidth="5" />
      ) : null}
      {tile.shape === "diamond" ? (
        <polygon points="24,8 40,24 24,40 8,24" fill={color} />
      ) : null}
      {tile.shape === "leaf" ? (
        <path d="M12 34 C12 18, 22 10, 36 12 C34 26, 26 36, 12 34 Z" fill={color} />
      ) : null}
      {tile.shape === "wave" ? (
        <path
          d="M8 26 Q 16 14 24 26 T 40 26"
          fill="none"
          stroke={color}
          strokeWidth="5"
          strokeLinecap="round"
        />
      ) : null}
    </svg>
  );
}

export function PatternPuzzleGame() {
  const [difficulty, setDifficulty] = useState<PatternDifficulty>("gentle");
  const [puzzleIndex, setPuzzleIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ isCorrect: boolean; message: string } | null>(null);

  const puzzles = useMemo(() => getPuzzlesByDifficulty(difficulty), [difficulty]);
  const puzzle = puzzles[puzzleIndex % puzzles.length] ?? puzzles[0];

  function handleDifficultyChange(next: PatternDifficulty) {
    setDifficulty(next);
    setPuzzleIndex(0);
    setSelectedOption(null);
    setFeedback(null);
  }

  function handleSelectOption(idx: number) {
    setSelectedOption(idx);
    setFeedback(evaluatePatternAnswer(puzzle, idx));
  }

  function handleNextPuzzle() {
    setPuzzleIndex((i) => (i + 1) % puzzles.length);
    setSelectedOption(null);
    setFeedback(null);
  }

  return (
    <Card as="section" aria-labelledby="pattern-puzzle-heading">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
        <div>
          <CardTitle as="h2" id="pattern-puzzle-heading">
            Quiet Pattern Puzzle
          </CardTitle>
          <CardDescription className="mt-1">
            Look at how shapes and Warm Lantern colors repeat across rows or columns, then tap the tile that completes the grid.
          </CardDescription>
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Puzzle difficulty">
          {(
            [
              { value: "gentle", label: "Gentle" },
              { value: "steady", label: "Steady" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.value}
              type="button"
              aria-pressed={difficulty === opt.value}
              onClick={() => handleDifficultyChange(opt.value)}
              className={cn(
                "inline-flex min-h-11 items-center rounded-control border px-3 text-xs font-medium whitespace-nowrap transition-colors",
                difficulty === opt.value
                  ? "border-sky/45 bg-sky-soft text-sky-ink"
                  : "border-line bg-surface text-ink-soft hover:bg-sunken hover:text-ink",
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-ink">{puzzle.title}</p>
        <p className="text-xs font-medium tabular-nums text-ink-faint">
          Puzzle {(puzzleIndex % puzzles.length) + 1} of {puzzles.length}
        </p>
      </div>

      <div
        className="mx-auto mt-4 grid max-w-[300px] grid-cols-3 gap-2.5 rounded-card bg-sunken p-3.5"
        role="group"
        aria-label={`3 by 3 pattern grid for ${puzzle.title}`}
      >
        {puzzle.grid.map((tile, idx) => {
          const row = Math.floor(idx / 3) + 1;
          const col = (idx % 3) + 1;
          const resolvedTile = tile ?? (feedback?.isCorrect ? puzzle.options[puzzle.correctIndex] : null);
          const slotLabel = resolvedTile
            ? `Row ${row} column ${col}: ${resolvedTile.label}`
            : `Row ${row} column ${col}: missing tile`;
          return (
            <div
              key={`${puzzle.id}-slot-${idx}`}
              aria-label={slotLabel}
              className={cn(
                "flex aspect-square items-center justify-center rounded-control border",
                tile === null
                  ? "border-dashed border-sky bg-sky-soft/40 text-sm font-semibold text-sky-ink"
                  : "border-line bg-surface",
              )}
            >
              {resolvedTile ? <PatternTileGraphic tile={resolvedTile} /> : <span aria-hidden="true">?</span>}
            </div>
          );
        })}
      </div>

      <div className="mt-5">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-faint">
          Choose the missing tile
        </p>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {puzzle.options.map((opt, idx) => {
            const isPicked = selectedOption === idx;
            return (
              <button
                key={`${puzzle.id}-opt-${idx}`}
                type="button"
                aria-pressed={isPicked}
                onClick={() => handleSelectOption(idx)}
                className={cn(
                  "flex min-h-16 flex-col items-center justify-center gap-1 rounded-control border p-2.5 text-xs font-medium transition-colors",
                  isPicked && feedback?.isCorrect
                    ? "border-primary/45 bg-primary-soft text-primary-ink"
                    : isPicked
                      ? "border-apricot/45 bg-apricot-soft text-apricot-ink"
                      : "border-line bg-surface text-ink hover:bg-sunken",
                )}
              >
                <PatternTileGraphic tile={opt} />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {feedback ? (
        <Alert tone={feedback.isCorrect ? "info" : "error"} className="mt-4">
          <div className="flex items-start gap-2">
            {feedback.isCorrect ? (
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary-ink" aria-hidden="true" />
            ) : null}
            <p>{feedback.message}</p>
          </div>
        </Alert>
      ) : null}

      <div className="mt-4 flex flex-wrap justify-between gap-2 border-t border-line pt-4">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setSelectedOption(null);
            setFeedback(null);
          }}
        >
          <RotateCcw className="size-4" aria-hidden="true" />
          Clear selection
        </Button>
        <Button size="sm" variant="secondary" onClick={handleNextPuzzle}>
          Next puzzle
          <ArrowRight className="size-4" aria-hidden="true" />
        </Button>
      </div>
    </Card>
  );
}
