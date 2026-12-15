"use client";

import { ArrowLeft, Pause, Play, RotateCcw, ShieldAlert, Square } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { FavoriteToggleButton } from "@/components/app/favorite-toggle-button";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import {
  advanceBreathingSession,
  BREATHING_DURATIONS_SECONDS,
  BREATHING_PATTERNS,
  BREATHING_SAFETY_NOTE,
  createBreathingSession,
  getBreathingPattern,
  getBreathingPhaseProgress,
  pauseBreathingSession,
  resetBreathingSession,
  startBreathingSession,
  type BreathingDurationOption,
  type BreathingPatternId,
} from "@/lib/relax/breathing";
import {
  fetchFavoriteIds,
  recordSessionActivityView,
} from "@/lib/relax/favorites-client";

function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function subscribeReducedMotion(cb: () => void) {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

function getReducedMotionSnapshot() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function BreathingExercise({ initialPattern }: { initialPattern?: string }) {
  const startingPattern = getBreathingPattern(initialPattern);
  const [session, setSession] = useState(() =>
    createBreathingSession({ patternId: startingPattern.id, durationSeconds: 180 }),
  );
  const [customInhale, setCustomInhale] = useState(4);
  const [customExhale, setCustomExhale] = useState(5);
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    () => false,
  );

  const currentPattern = useMemo(() => getBreathingPattern(session.patternId), [session.patternId]);

  useEffect(() => {
    recordSessionActivityView(currentPattern.activityId);
  }, [currentPattern.activityId]);

  useEffect(() => {
    let active = true;
    fetchFavoriteIds().then((res) => {
      if (active && res.ok) setFavoriteIds(res.ids);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (session.status !== "running") return;
    let lastTick = Date.now();
    const timer = window.setInterval(() => {
      const now = Date.now();
      const delta = Math.min(400, Math.max(20, now - lastTick));
      lastTick = now;
      setSession((prev) => advanceBreathingSession(prev, delta));
    }, 100);

    return () => {
      window.clearInterval(timer);
    };
  }, [session.status]);

  const handlePatternChange = useCallback(
    (patternId: BreathingPatternId) => {
      setSession((prev) =>
        createBreathingSession({
          patternId,
          durationSeconds: prev.durationSeconds,
          inhaleSeconds: customInhale,
          exhaleSeconds: customExhale,
        }),
      );
    },
    [customExhale, customInhale],
  );

  const handleDurationChange = useCallback((durationSeconds: BreathingDurationOption) => {
    setSession((prev) => ({
      ...resetBreathingSession(prev),
      durationSeconds,
    }));
  }, []);

  const handleCustomTiming = useCallback((nextInhale: number, nextExhale: number) => {
    setCustomInhale(nextInhale);
    setCustomExhale(nextExhale);
    setSession((prev) =>
      createBreathingSession({
        patternId: "user-paced",
        durationSeconds: prev.durationSeconds,
        inhaleSeconds: nextInhale,
        exhaleSeconds: nextExhale,
      }),
    );
  }, []);

  const handleToggleFavorite = useCallback((activityId: string, nextFavorite: boolean) => {
    setFavoriteIds((prev) =>
      nextFavorite ? [activityId, ...prev.filter((id) => id !== activityId)] : prev.filter((id) => id !== activityId),
    );
  }, []);

  const progress = getBreathingPhaseProgress(session);
  const phaseLabel =
    session.status === "idle"
      ? "Ready when you are"
      : session.status === "paused"
        ? "Paused gently"
        : session.status === "completed"
          ? "Session complete"
          : session.phase === "inhale"
            ? "Breathe in gently"
            : "Breathe out slowly";

  return (
    <div className="mx-auto w-full max-w-[780px]">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/relax"
          className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-ink"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Back to Relax
        </Link>
        <FavoriteToggleButton
          activityId={currentPattern.activityId}
          activityTitle={currentPattern.label}
          isFavorite={favoriteIds.includes(currentPattern.activityId)}
          onToggle={handleToggleFavorite}
        />
      </div>

      <PageHeader
        eyebrow="Guided Breathing"
        title="Steady, unhurried breathing"
        tone="primary"
        description="Choose a comfortable rhythm with zero breath holds. Pause, stop, or switch to grounding anytime."
      />

      <Card as="section" aria-label="Breathing controls" className="mb-5">
        <div className="flex flex-col gap-5">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-faint">
              1. Pick a breathing rhythm
            </p>
            <div className="grid gap-2.5 sm:grid-cols-3">
              {BREATHING_PATTERNS.map((pattern) => {
                const selected = session.patternId === pattern.id;
                return (
                  <button
                    key={pattern.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => handlePatternChange(pattern.id)}
                    className={cn(
                      "flex min-h-16 flex-col items-start rounded-control border p-3 text-left transition-colors",
                      selected
                        ? "border-primary/45 bg-primary-soft text-primary-ink"
                        : "border-line bg-surface text-ink hover:bg-sunken",
                    )}
                  >
                    <span className="text-sm font-semibold">{pattern.label}</span>
                    <span className="mt-1 text-xs opacity-85">{pattern.description}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {session.patternId === "user-paced" ? (
            <div className="grid gap-4 rounded-control bg-sunken p-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
                Inhale duration ({customInhale}s)
                <input
                  type="range"
                  min={2}
                  max={7}
                  step={1}
                  value={customInhale}
                  onChange={(e) => handleCustomTiming(Number(e.target.value), customExhale)}
                  className="accent-primary"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
                Exhale duration ({customExhale}s)
                <input
                  type="range"
                  min={3}
                  max={9}
                  step={1}
                  value={customExhale}
                  onChange={(e) => handleCustomTiming(customInhale, Number(e.target.value))}
                  className="accent-primary"
                />
              </label>
            </div>
          ) : null}

          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-faint">
              2. Optional session timer
            </p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Breathing session length">
              {BREATHING_DURATIONS_SECONDS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  aria-pressed={session.durationSeconds === sec}
                  onClick={() => handleDurationChange(sec)}
                  className={cn(
                    "inline-flex min-h-10 items-center rounded-control border px-3.5 text-sm font-medium whitespace-nowrap transition-colors",
                    session.durationSeconds === sec
                      ? "border-primary/45 bg-primary-soft text-primary-ink"
                      : "border-line bg-surface text-ink-soft hover:bg-sunken hover:text-ink",
                  )}
                >
                  {sec / 60} min
                </button>
              ))}
              <button
                type="button"
                aria-pressed={session.durationSeconds === 0}
                onClick={() => handleDurationChange(0)}
                className={cn(
                  "inline-flex min-h-10 items-center rounded-control border px-3.5 text-sm font-medium whitespace-nowrap transition-colors",
                  session.durationSeconds === 0
                    ? "border-primary/45 bg-primary-soft text-primary-ink"
                    : "border-line bg-surface text-ink-soft hover:bg-sunken hover:text-ink",
                )}
              >
                Open-ended
              </button>
            </div>
          </div>

          <div className="flex flex-col items-center rounded-card border border-line bg-sunken/70 px-5 py-8 text-center">
            <div className="relative flex size-52 items-center justify-center sm:size-56">
              <div
                aria-hidden="true"
                className={cn(
                  "flex size-44 items-center justify-center rounded-full border-2 border-primary/40 bg-primary-soft/80 shadow-xs",
                  reducedMotion ? "transition-none" : "transition-transform duration-150 ease-out",
                )}
                style={
                  reducedMotion
                    ? undefined
                    : { transform: `scale(${session.status === "running" ? progress.scale.toFixed(3) : 0.85})` }
                }
              >
                <div className="px-4">
                  <p className="font-display text-xl font-medium text-primary-ink" aria-live="polite">
                    {phaseLabel}
                  </p>
                  {session.status === "running" || session.status === "paused" ? (
                    <p className="mt-1 text-2xl font-semibold tabular-nums text-primary-ink">
                      {progress.phaseRemainingSeconds}s
                    </p>
                  ) : (
                    <p className="mt-1 text-xs text-primary-ink/80">
                      {session.inhaleSeconds}s in · {session.exhaleSeconds}s out
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="mt-4 h-2 w-full max-w-xs overflow-hidden rounded-full bg-surface">
              <div
                className="h-full bg-primary transition-[width] duration-150 motion-reduce:transition-none"
                style={{ width: `${Math.round(progress.phaseFraction * 100)}%` }}
              />
            </div>

            <p className="mt-3 text-xs font-medium tabular-nums text-ink-faint">
              Elapsed: {formatClock(session.totalElapsedMs)}
              {session.durationSeconds > 0 ? ` / ${formatClock(session.durationSeconds * 1000)}` : " · Open pace"}
              {" · "}
              {session.completedCycles} {session.completedCycles === 1 ? "cycle" : "cycles"}
            </p>

            {session.status === "completed" ? (
              <Alert tone="info" className="mt-4 w-full max-w-md text-left" title="Nice quiet pause">
                You completed {session.completedCycles} gentle breathing{" "}
                {session.completedCycles === 1 ? "cycle" : "cycles"}. Rest a moment before standing or moving on.
              </Alert>
            ) : null}

            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              {session.status === "running" ? (
                <Button onClick={() => setSession((prev) => pauseBreathingSession(prev))}>
                  <Pause className="size-4" aria-hidden="true" />
                  Pause
                </Button>
              ) : (
                <Button onClick={() => setSession((prev) => startBreathingSession(prev))}>
                  <Play className="size-4" aria-hidden="true" />
                  {session.status === "paused"
                    ? "Resume"
                    : session.status === "completed"
                      ? "Restart session"
                      : "Start breathing"}
                </Button>
              )}

              <Button
                variant="secondary"
                onClick={() => setSession((prev) => resetBreathingSession(prev))}
                disabled={session.status === "idle" && session.totalElapsedMs === 0}
              >
                <Square className="size-4" aria-hidden="true" />
                Stop &amp; reset
              </Button>

              <Button
                variant="ghost"
                onClick={() =>
                  setSession((prev) =>
                    startBreathingSession(resetBreathingSession(prev)),
                  )
                }
              >
                <RotateCcw className="size-4" aria-hidden="true" />
                Begin fresh
              </Button>
            </div>
          </div>
        </div>
      </Card>

      <Alert tone="info" title="Safety & comfort note" className="mb-5">
        <p>{BREATHING_SAFETY_NOTE}</p>
        <div className="mt-3 flex flex-wrap gap-3 text-xs font-semibold">
          <Link href="/relax/grounding" className="underline underline-offset-2">
            Switch to 5-4-3-2-1 grounding
          </Link>
          <Link href="/relax/sounds" className="underline underline-offset-2">
            Listen to quiet sounds instead
          </Link>
        </div>
      </Alert>

      <section
        aria-label="Urgent support link"
        className="flex flex-col gap-3 rounded-card border border-urgent/25 bg-urgent-soft p-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-urgent-ink" aria-hidden="true" />
          <p className="text-sm text-urgent-ink">
            If your chest feels tight or distress feels unmanageable, you can pause here and view immediate support options.
          </p>
        </div>
        <Link href="/support/urgent" className={cn(buttonVariants({ variant: "urgent", size: "sm" }), "shrink-0")}>
          Urgent help
        </Link>
      </section>
    </div>
  );
}
