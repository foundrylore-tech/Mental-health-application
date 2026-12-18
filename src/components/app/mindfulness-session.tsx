"use client";

import { ArrowLeft, CheckCircle2, Pause, Play, RotateCcw, ShieldAlert, Square } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FavoriteToggleButton } from "@/components/app/favorite-toggle-button";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import { MINDFULNESS_SESSIONS } from "@/lib/relax/catalog";
import { fetchFavoriteIds, recordSessionActivityView } from "@/lib/relax/favorites-client";

const DURATIONS = [1, 3, 5] as const;

function formatSeconds(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, "0")}`;
}

export function MindfulnessSessionView({ initialSession }: { initialSession?: string }) {
  const initial =
    MINDFULNESS_SESSIONS.find((s) => s.id === initialSession) ?? MINDFULNESS_SESSIONS[0];

  const [selectedId, setSelectedId] = useState(initial.id);
  const [minutes, setMinutes] = useState<1 | 3 | 5>(initial.defaultMinutes);
  const [{ status, remainingSeconds }, setTimerState] = useState<{
    status: "idle" | "running" | "paused" | "completed";
    remainingSeconds: number;
  }>({
    status: "idle",
    remainingSeconds: initial.defaultMinutes * 60,
  });
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);

  const session = useMemo(
    () => MINDFULNESS_SESSIONS.find((s) => s.id === selectedId) ?? MINDFULNESS_SESSIONS[0],
    [selectedId],
  );

  useEffect(() => {
    recordSessionActivityView(session.id);
  }, [session.id]);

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
    if (status !== "running") return;
    const id = window.setInterval(() => {
      setTimerState((prev) => {
        if (prev.status !== "running") return prev;
        if (prev.remainingSeconds <= 1) {
          return { status: "completed", remainingSeconds: 0 };
        }
        return { status: "running", remainingSeconds: prev.remainingSeconds - 1 };
      });
    }, 1000);
    return () => {
      window.clearInterval(id);
    };
  }, [status]);

  const handleSelectSession = useCallback((nextId: string) => {
    const found = MINDFULNESS_SESSIONS.find((s) => s.id === nextId);
    if (!found) return;
    setSelectedId(found.id);
    setMinutes(found.defaultMinutes);
    setTimerState({ status: "idle", remainingSeconds: found.defaultMinutes * 60 });
  }, []);

  const handleSelectDuration = useCallback((nextMin: 1 | 3 | 5) => {
    setMinutes(nextMin);
    setTimerState({ status: "idle", remainingSeconds: nextMin * 60 });
  }, []);

  const handleToggleFavorite = useCallback((id: string, nextFav: boolean) => {
    setFavoriteIds((prev) =>
      nextFav ? [id, ...prev.filter((x) => x !== id)] : prev.filter((x) => x !== id),
    );
  }, []);

  const totalSeconds = minutes * 60;
  const elapsedFraction = totalSeconds > 0 ? Math.min(1, (totalSeconds - remainingSeconds) / totalSeconds) : 0;

  return (
    <div className="mx-auto w-full max-w-[820px]">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/relax"
          className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-ink"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Back to Relax
        </Link>
        <FavoriteToggleButton
          activityId={session.id}
          activityTitle={session.title}
          isFavorite={favoriteIds.includes(session.id)}
          onToggle={handleToggleFavorite}
        />
      </div>

      <PageHeader
        eyebrow="Short Mindfulness"
        title="Brief, unforced quiet moments"
        tone="moss"
        description="Read softly or rest with an optional calm timer. Pause or leave any session early whenever you want."
      />

      <div className="mb-5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3" role="group" aria-label="Choose a mindfulness session">
        {MINDFULNESS_SESSIONS.map((item) => {
          const active = item.id === session.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              onClick={() => handleSelectSession(item.id)}
              className={cn(
                "flex min-h-16 flex-col items-start rounded-control border p-3.5 text-left transition-colors",
                active
                  ? "border-moss/45 bg-moss-soft text-moss-ink"
                  : "border-line bg-surface text-ink hover:bg-sunken",
              )}
            >
              <span className="text-sm font-semibold">{item.title}</span>
              <span className="mt-1 text-xs opacity-80">{item.defaultMinutes} min suggested</span>
            </button>
          );
        })}
      </div>

      <Card as="section" className="mb-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
          <div>
            <CardTitle as="h2">{session.title}</CardTitle>
            <CardDescription className="mt-1">{session.intro}</CardDescription>
          </div>
          <div className="flex items-center gap-1.5" role="group" aria-label="Session timer length">
            {DURATIONS.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={minutes === m}
                onClick={() => handleSelectDuration(m)}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-control border px-3 text-xs font-medium whitespace-nowrap transition-colors",
                  minutes === m
                    ? "border-moss/45 bg-moss-soft text-moss-ink"
                    : "border-line bg-surface text-ink-soft hover:bg-sunken hover:text-ink",
                )}
              >
                {m} min
              </button>
            ))}
          </div>
        </div>

        <ol className="my-5 flex flex-col gap-3">
          {session.cues.map((cue, idx) => (
            <li key={cue} className="flex items-start gap-3 rounded-control bg-sunken px-4 py-3 text-sm text-ink">
              <span className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-surface text-xs font-semibold tabular-nums text-moss-ink">
                {idx + 1}
              </span>
              <span className="leading-relaxed">{cue}</span>
            </li>
          ))}
        </ol>

        <div className="rounded-card border border-line bg-sunken/70 p-5 text-center">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">
            {status === "running"
              ? "Quiet timer running"
              : status === "paused"
                ? "Timer paused"
                : status === "completed"
                  ? "Session finished"
                  : "Optional quiet timer"}
          </p>
          <p className="mt-1 font-display text-4xl font-medium tabular-nums text-ink" aria-live="off">
            {formatSeconds(remainingSeconds)}
          </p>

          <div className="mx-auto mt-3 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-surface">
            <div
              className="h-full bg-moss transition-[width] duration-300 motion-reduce:transition-none"
              style={{ width: `${Math.round(elapsedFraction * 100)}%` }}
            />
          </div>

          {status === "completed" ? (
            <Alert tone="info" className="mx-auto mt-4 max-w-md text-left" title="Quiet moment complete">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-moss-ink" aria-hidden="true" />
                <p>{session.closingNote}</p>
              </div>
            </Alert>
          ) : null}

          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            {status === "running" ? (
              <Button onClick={() => setTimerState((prev) => ({ ...prev, status: "paused" }))}>
                <Pause className="size-4" aria-hidden="true" />
                Pause
              </Button>
            ) : (
              <Button
                onClick={() => {
                  setTimerState((prev) => ({
                    status: "running",
                    remainingSeconds: prev.status === "completed" ? minutes * 60 : prev.remainingSeconds,
                  }));
                }}
              >
                <Play className="size-4" aria-hidden="true" />
                {status === "paused"
                  ? "Resume"
                  : status === "completed"
                    ? "Start again"
                    : "Start quiet timer"}
              </Button>
            )}

            <Button
              variant="secondary"
              disabled={status === "idle" && remainingSeconds === minutes * 60}
              onClick={() => {
                setTimerState({ status: "idle", remainingSeconds: minutes * 60 });
              }}
            >
              <Square className="size-4" aria-hidden="true" />
              Stop early
            </Button>

            <Button
              variant="ghost"
              onClick={() => {
                setTimerState({ status: "running", remainingSeconds: minutes * 60 });
              }}
            >
              <RotateCcw className="size-4" aria-hidden="true" />
              Restart
            </Button>
          </div>
        </div>
      </Card>

      <Alert tone="info" title="Curated wellness reminder" className="mb-5">
        These short reflections are general non-clinical mindfulness prompts (currently marked as draft wellness copy pending formal clinical/wellness review) and never analyze your feelings or replace care.
      </Alert>

      <section
        aria-label="Urgent support link"
        className="flex flex-col gap-3 rounded-card border border-urgent/25 bg-urgent-soft p-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-urgent-ink" aria-hidden="true" />
          <p className="text-sm text-urgent-ink">
            Need to talk with someone right now? Kalma is not monitored for crises.
          </p>
        </div>
        <Link href="/support/urgent" className={cn(buttonVariants({ variant: "urgent", size: "sm" }), "shrink-0")}>
          Urgent help
        </Link>
      </section>
    </div>
  );
}
