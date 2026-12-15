"use client";

import { ArrowLeft, ArrowRight, CheckCircle2, Pause, Play, RotateCcw, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FavoriteToggleButton } from "@/components/app/favorite-toggle-button";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import { GROUNDING_EXERCISES } from "@/lib/relax/catalog";
import { fetchFavoriteIds, recordSessionActivityView } from "@/lib/relax/favorites-client";

const EXERCISE_TO_ACTIVITY_ID: Record<string, string> = {
  "sensory-54321": "grounding-5-4-3-2-1",
  "present-moment": "grounding-present-moment",
  "gentle-body": "grounding-gentle-body",
};

export function GroundingExerciseView({ initialExercise }: { initialExercise?: string }) {
  const defaultExercise =
    GROUNDING_EXERCISES.find((ex) => ex.id === initialExercise) ?? GROUNDING_EXERCISES[0];

  const [selectedId, setSelectedId] = useState(defaultExercise.id);
  const [stepIndex, setStepIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);

  const exercise = useMemo(
    () => GROUNDING_EXERCISES.find((ex) => ex.id === selectedId) ?? GROUNDING_EXERCISES[0],
    [selectedId],
  );
  const activityId = EXERCISE_TO_ACTIVITY_ID[exercise.id] ?? "grounding-5-4-3-2-1";

  useEffect(() => {
    recordSessionActivityView(activityId);
  }, [activityId]);

  useEffect(() => {
    let active = true;
    fetchFavoriteIds().then((res) => {
      if (active && res.ok) setFavoriteIds(res.ids);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleToggleFavorite = useCallback((id: string, nextFav: boolean) => {
    setFavoriteIds((prev) =>
      nextFav ? [id, ...prev.filter((x) => x !== id)] : prev.filter((x) => x !== id),
    );
  }, []);

  function selectExercise(nextId: string) {
    setSelectedId(nextId);
    setStepIndex(0);
    setPaused(false);
    setCompleted(false);
  }

  const totalSteps = exercise.steps.length;
  const activeStep = exercise.steps[stepIndex];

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
          activityId={activityId}
          activityTitle={exercise.title}
          isFavorite={favoriteIds.includes(activityId)}
          onToggle={handleToggleFavorite}
        />
      </div>

      <PageHeader
        eyebrow="Grounding Activities"
        title="Return gently to the present room"
        tone="lavender"
        description="Notice what is steady around you at your own speed. Nothing here requires typing or saving answers."
      />

      <div className="mb-5 grid gap-2.5 sm:grid-cols-3" role="group" aria-label="Choose a grounding exercise">
        {GROUNDING_EXERCISES.map((ex) => {
          const active = ex.id === exercise.id;
          return (
            <button
              key={ex.id}
              type="button"
              aria-pressed={active}
              onClick={() => selectExercise(ex.id)}
              className={cn(
                "flex min-h-16 flex-col items-start rounded-control border p-3.5 text-left transition-colors",
                active
                  ? "border-lavender/50 bg-lavender-soft text-lavender-ink"
                  : "border-line bg-surface text-ink hover:bg-sunken",
              )}
            >
              <span className="text-sm font-semibold">{ex.title}</span>
              <span className="mt-1 text-xs opacity-85">{ex.steps.length} gentle steps</span>
            </button>
          );
        })}
      </div>

      <Card as="section" aria-live="polite" className="mb-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
          <div>
            <CardTitle as="h2">{exercise.title}</CardTitle>
            <CardDescription className="mt-1">{exercise.subtitle}</CardDescription>
          </div>
          {!completed ? (
            <p className="text-xs font-semibold tabular-nums text-ink-faint">
              Step {stepIndex + 1} of {totalSteps}
            </p>
          ) : null}
        </div>

        <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-sunken">
          <div
            className="h-full bg-lavender transition-[width] duration-200 motion-reduce:transition-none"
            style={{
              width: `${completed ? 100 : Math.round(((stepIndex + 1) / totalSteps) * 100)}%`,
            }}
          />
        </div>

        {completed ? (
          <div className="py-8 text-center">
            <span className="mx-auto mb-3 inline-flex size-12 items-center justify-center rounded-full bg-lavender-soft text-lavender-ink">
              <CheckCircle2 className="size-6" aria-hidden="true" />
            </span>
            <h3 className="font-display text-xl font-medium text-ink">
              Grounding pause complete
            </h3>
            <p className="mx-auto mt-2 max-w-md text-sm text-ink-soft">
              You took a few quiet moments to check in with your surroundings. Stay seated a moment or move onto whatever feels gentle next.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2.5">
              <Button
                variant="secondary"
                onClick={() => {
                  setStepIndex(0);
                  setPaused(false);
                  setCompleted(false);
                }}
              >
                <RotateCcw className="size-4" aria-hidden="true" />
                Go through steps again
              </Button>
              <Link href="/relax" className={buttonVariants({ size: "md" })}>
                Return to Relax
              </Link>
            </div>
          </div>
        ) : paused ? (
          <div className="my-6 rounded-card bg-sunken p-6 text-center">
            <p className="font-display text-lg font-medium text-ink">Paused safely</p>
            <p className="mt-1 text-sm text-ink-soft">
              Take your time—get water, rest your eyes, or resume at Step {stepIndex + 1} whenever you want.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button onClick={() => setPaused(false)}>
                <Play className="size-4" aria-hidden="true" />
                Resume step
              </Button>
              <Link href="/relax" className={buttonVariants({ variant: "secondary" })}>
                Exit to Relax
              </Link>
            </div>
          </div>
        ) : (
          <div className="py-6">
            <p className="text-xs font-semibold uppercase tracking-wide text-lavender-ink">
              Step {activeStep.stepNumber}
            </p>
            <h3 className="mt-1 font-display text-2xl font-medium text-ink">
              {activeStep.heading}
            </h3>
            <p className="mt-3 text-base leading-relaxed text-ink">{activeStep.prompt}</p>
            <p className="mt-3 rounded-control bg-sunken px-3.5 py-2.5 text-sm text-ink-soft">
              {activeStep.helper}
            </p>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-2.5 border-t border-line pt-4">
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={stepIndex === 0}
                  onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                >
                  <ArrowLeft className="size-4" aria-hidden="true" />
                  Previous
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setPaused(true)}>
                  <Pause className="size-4" aria-hidden="true" />
                  Pause
                </Button>
              </div>

              {stepIndex < totalSteps - 1 ? (
                <Button onClick={() => setStepIndex((i) => Math.min(totalSteps - 1, i + 1))}>
                  Next step
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Button>
              ) : (
                <Button onClick={() => setCompleted(true)}>
                  Finish check-in
                  <CheckCircle2 className="size-4" aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>
        )}
      </Card>

      <Alert tone="info" title="Privacy & physical comfort" className="mb-5">
        {exercise.safetyNote}
      </Alert>

      <section
        aria-label="Urgent support notice"
        className="flex flex-col gap-3 rounded-card border border-urgent/25 bg-urgent-soft p-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-urgent-ink" aria-hidden="true" />
          <p className="text-sm text-urgent-ink">
            If grounding feels distressing or you are in acute danger, please stop and reach immediate support.
          </p>
        </div>
        <Link href="/support/urgent" className={cn(buttonVariants({ variant: "urgent", size: "sm" }), "shrink-0")}>
          Urgent help
        </Link>
      </section>
    </div>
  );
}
