"use client";

import { Cloud, Coffee, Flame, Flower2, Leaf, Moon, RotateCcw, Sun, Waves } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import {
  createMemoryGame,
  flipMemoryCard,
  resolveMemoryMismatch,
  type MemoryBoardSize,
  type MemoryGameState,
  type MemorySymbolId,
} from "@/lib/play/games";

const SYMBOL_ICONS: Record<MemorySymbolId, typeof Flame> = {
  lantern: Flame,
  leaf: Leaf,
  wave: Waves,
  moon: Moon,
  cloud: Cloud,
  blossom: Flower2,
  tea: Coffee,
  sunbeam: Sun,
};

export function MemoryMatchGame() {
  const [boardSize, setBoardSize] = useState<MemoryBoardSize>("gentle");
  const [game, setGame] = useState<MemoryGameState>(() => createMemoryGame("gentle"));
  const mismatchTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (mismatchTimerRef.current !== null) {
        window.clearTimeout(mismatchTimerRef.current);
      }
    };
  }, []);

  function clearPendingMismatch() {
    if (mismatchTimerRef.current !== null) {
      window.clearTimeout(mismatchTimerRef.current);
      mismatchTimerRef.current = null;
    }
  }

  function startFresh(nextSize: MemoryBoardSize) {
    clearPendingMismatch();
    setBoardSize(nextSize);
    setGame(createMemoryGame(nextSize));
  }

  function handleCardClick(cardId: string) {
    if (mismatchTimerRef.current !== null) return;
    const { nextState, needsMismatchReset } = flipMemoryCard(game, cardId);
    setGame(nextState);

    if (needsMismatchReset) {
      mismatchTimerRef.current = window.setTimeout(() => {
        mismatchTimerRef.current = null;
        setGame((curr) => resolveMemoryMismatch(curr));
      }, 850);
    }
  }

  const matchedPairs = game.cards.filter((c) => c.matched).length / 2;
  const totalPairs = game.cards.length / 2;

  return (
    <Card as="section" aria-labelledby="memory-match-heading">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
        <div>
          <CardTitle as="h2" id="memory-match-heading">
            Gentle Memory Match
          </CardTitle>
          <CardDescription className="mt-1">
            Flip two cards at a time to pair calm Warm Lantern symbols. No timers, no scores, and no rush.
          </CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1.5" role="group" aria-label="Memory board size">
            {(
              [
                { value: "gentle", label: "Gentle (6 pairs)" },
                { value: "calm", label: "Calm (8 pairs)" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={boardSize === opt.value}
                onClick={() => startFresh(opt.value)}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-control border px-3 text-xs font-medium whitespace-nowrap transition-colors",
                  boardSize === opt.value
                    ? "border-apricot/45 bg-apricot-soft text-apricot-ink"
                    : "border-line bg-surface text-ink-soft hover:bg-sunken hover:text-ink",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <Button size="sm" variant="secondary" onClick={() => startFresh(boardSize)}>
            <RotateCcw className="size-4" aria-hidden="true" />
            New board
          </Button>
        </div>
      </div>

      <p className="mt-4 text-xs font-medium tabular-nums text-ink-faint" aria-live="polite">
        Pairs found: {matchedPairs} / {totalPairs} · Turns taken: {game.turns}
      </p>

      {game.completed ? (
        <Alert tone="info" className="mt-4" title="All pairs found">
          <p>
            Nicely done—you matched all {totalPairs} pairs at your own pace. Take a quiet breath or shuffle another board whenever you like.
          </p>
          <Button size="sm" className="mt-3" onClick={() => startFresh(boardSize)}>
            Play another gentle board
          </Button>
        </Alert>
      ) : null}

      <div
        className={cn(
          "mt-4 grid gap-2.5 sm:gap-3",
          boardSize === "calm" ? "grid-cols-4" : "grid-cols-3 sm:grid-cols-4",
        )}
      >
        {game.cards.map((card, index) => {
          const Icon = SYMBOL_ICONS[card.symbol];
          const isFaceUp = card.revealed || card.matched;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => handleCardClick(card.id)}
              disabled={isFaceUp}
              aria-label={
                card.matched
                  ? `Card ${index + 1}, ${card.label}, matched`
                  : card.revealed
                    ? `Card ${index + 1}, ${card.label}, revealed`
                    : `Card ${index + 1}, face down`
              }
              className={cn(
                "flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-card border p-2.5 transition-colors sm:min-h-24",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                card.matched
                  ? "border-primary/40 bg-primary-soft text-primary-ink"
                  : isFaceUp
                    ? "border-apricot/45 bg-apricot-soft text-apricot-ink"
                    : "border-line bg-sunken text-ink-faint hover:border-line-strong hover:bg-surface",
              )}
            >
              {isFaceUp ? (
                <>
                  <Icon className="size-6 shrink-0" aria-hidden="true" />
                  <span className="text-[0.7rem] font-medium leading-tight text-center">
                    {card.label}
                  </span>
                </>
              ) : (
                <span className="font-display text-lg text-ink-faint" aria-hidden="true">
                  ·
                </span>
              )}
            </button>
          );
        })}
      </div>
    </Card>
  );
}
