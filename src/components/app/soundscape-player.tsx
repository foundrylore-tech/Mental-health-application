"use client";

import { ArrowLeft, Pause, Play, ShieldAlert, Square, Volume2, VolumeX } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FavoriteToggleButton } from "@/components/app/favorite-toggle-button";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import { fetchFavoriteIds, recordSessionActivityView } from "@/lib/relax/favorites-client";
import { KalmaSoundEngine, SOUNDSCAPES, type SoundscapeId } from "@/lib/relax/sound-engine";

const TIMER_OPTIONS = [
  { minutes: 5, label: "5 min" },
  { minutes: 10, label: "10 min" },
  { minutes: 20, label: "20 min" },
  { minutes: 30, label: "30 min" },
  { minutes: 0, label: "No timer" },
] as const;

function formatRemaining(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, "0")}`;
}

export function SoundscapePlayer({ initialSound }: { initialSound?: string }) {
  const initialMeta = SOUNDSCAPES.find((s) => s.id === initialSound) ?? SOUNDSCAPES[0];

  const engineRef = useRef<KalmaSoundEngine | null>(null);

  const [selectedId, setSelectedId] = useState<SoundscapeId>(initialMeta.id);
  const [playState, setPlayState] = useState<"stopped" | "playing" | "paused">("stopped");
  const [volume, setVolume] = useState(45);
  const [timerMinutes, setTimerMinutes] = useState<number>(10);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(10 * 60);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [timerNotice, setTimerNotice] = useState<string | null>(null);
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);

  const selectedSound = useMemo(
    () => SOUNDSCAPES.find((s) => s.id === selectedId) ?? SOUNDSCAPES[0],
    [selectedId],
  );

  useEffect(() => {
    recordSessionActivityView(selectedId);
  }, [selectedId]);

  useEffect(() => {
    let active = true;
    fetchFavoriteIds().then((res) => {
      if (active && res.ok) setFavoriteIds(res.ids);
    });
    return () => {
      active = false;
    };
  }, []);

  // Initialize and cleanup AudioContext cleanly on unmount or pagehide
  useEffect(() => {
    const engine = new KalmaSoundEngine();
    engineRef.current = engine;
    const onPageHide = () => {
      engine.stopImmediate();
    };
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const remainingSecondsRef = useRef(remainingSeconds);
  useEffect(() => {
    remainingSecondsRef.current = remainingSeconds;
  }, [remainingSeconds]);

  const handleStop = useCallback(
    async (reason: "manual" | "timer" = "manual") => {
      setPlayState("stopped");
      setRemainingSeconds(timerMinutes > 0 ? timerMinutes * 60 : 0);
      setTimerNotice(reason === "timer" ? "Soft timer finished and faded out gently." : null);
      await engineRef.current?.stop();
    },
    [timerMinutes],
  );

  // Countdown session timer when playing with an active timer
  useEffect(() => {
    if (playState !== "playing" || timerMinutes === 0) return;
    const deadlineMs = Date.now() + Math.max(1, remainingSecondsRef.current) * 1000;
    const id = window.setInterval(() => {
      const nextRemaining = Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000));
      if (nextRemaining <= 0) {
        window.clearInterval(id);
        void handleStop("timer");
      } else {
        setRemainingSeconds(nextRemaining);
      }
    }, 1000);
    return () => {
      window.clearInterval(id);
    };
  }, [handleStop, playState, timerMinutes]);

  const handlePlaySound = useCallback(
    async (soundId: SoundscapeId) => {
      setAudioError(null);
      setTimerNotice(null);
      setSelectedId(soundId);
      if (!engineRef.current) {
        engineRef.current = new KalmaSoundEngine();
      }
      if (!engineRef.current.isSupported()) {
        setAudioError(
          "Gentle synthesized soundscapes are not supported in this browser environment. Try breathing or visual grounding instead.",
        );
        return;
      }

      try {
        await engineRef.current.play(soundId, volume / 100);
        setPlayState("playing");
        if (timerMinutes > 0 && remainingSeconds <= 0) {
          setRemainingSeconds(timerMinutes * 60);
        }
      } catch {
        setPlayState("stopped");
        setAudioError(
          "Your browser blocked audio playback or muted sound output. Check silent/mute mode and tap Play again.",
        );
      }
    },
    [remainingSeconds, timerMinutes, volume],
  );

  const handlePause = useCallback(async () => {
    setPlayState("paused");
    await engineRef.current?.pause();
  }, []);

  const handleResume = useCallback(async () => {
    setAudioError(null);
    try {
      await engineRef.current?.resume();
      setPlayState("playing");
    } catch {
      setAudioError("Could not resume playback—tap Play again to restart softly.");
      setPlayState("stopped");
    }
  }, []);

  function handleVolumeChange(nextPct: number) {
    setVolume(nextPct);
    engineRef.current?.setVolume(nextPct / 100);
  }

  function handleTimerSelect(nextMinutes: number) {
    setTimerMinutes(nextMinutes);
    setRemainingSeconds(nextMinutes > 0 ? nextMinutes * 60 : 0);
  }

  const handleToggleFavorite = useCallback((id: string, nextFav: boolean) => {
    setFavoriteIds((prev) =>
      nextFav ? [id, ...prev.filter((x) => x !== id)] : prev.filter((x) => x !== id),
    );
  }, []);

  return (
    <div className="mx-auto w-full max-w-[840px]">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/relax"
          className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-ink"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Back to Relax
        </Link>
        <FavoriteToggleButton
          activityId={selectedSound.id}
          activityTitle={selectedSound.title}
          isFavorite={favoriteIds.includes(selectedSound.id)}
          onToggle={handleToggleFavorite}
        />
      </div>

      <PageHeader
        eyebrow="Soft Sounds"
        title="Gentle calming soundscapes"
        tone="sky"
        description="Synthesized locally in your browser with soft volume ceilings and zero abrupt alerts. Playback only begins when you press Play."
      />

      {audioError ? (
        <Alert tone="error" className="mb-5" title="Playback paused">
          {audioError}
        </Alert>
      ) : timerNotice ? (
        <Alert tone="info" className="mb-5" title="Session timer complete">
          {timerNotice}
        </Alert>
      ) : null}

      <Card as="section" aria-label="Active sound player" className="mb-6">
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-sky-ink">
                {playState === "playing"
                  ? "Playing softly"
                  : playState === "paused"
                    ? "Paused"
                    : "Selected soundscape"}
              </p>
              <h2 className="mt-1 font-display text-2xl font-medium text-ink">
                {selectedSound.title}
              </h2>
              <p className="mt-1 text-sm text-ink-soft">{selectedSound.subtitle}</p>
            </div>
            {timerMinutes > 0 ? (
              <div className="rounded-control bg-sunken px-3.5 py-2 text-right">
                <p className="text-xs text-ink-faint">Auto fade-out timer</p>
                <p className="text-lg font-semibold tabular-nums text-ink">
                  {formatRemaining(remainingSeconds)}
                </p>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {playState === "playing" ? (
              <Button onClick={() => void handlePause()}>
                <Pause className="size-4" aria-hidden="true" />
                Pause
              </Button>
            ) : playState === "paused" ? (
              <Button onClick={() => void handleResume()}>
                <Play className="size-4" aria-hidden="true" />
                Resume
              </Button>
            ) : (
              <Button onClick={() => void handlePlaySound(selectedSound.id)}>
                <Play className="size-4" aria-hidden="true" />
                Play {selectedSound.title}
              </Button>
            )}

            <Button
              variant="secondary"
              disabled={playState === "stopped"}
              onClick={() => void handleStop()}
            >
              <Square className="size-4" aria-hidden="true" />
              Stop &amp; fade out
            </Button>
          </div>

          <div className="grid gap-4 rounded-control bg-sunken p-4 sm:grid-cols-2">
            <label className="flex flex-col gap-2 text-sm font-medium text-ink">
              <span className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5">
                  {volume === 0 ? (
                    <VolumeX className="size-4 text-ink-faint" aria-hidden="true" />
                  ) : (
                    <Volume2 className="size-4 text-sky-ink" aria-hidden="true" />
                  )}
                  Gentle volume
                </span>
                <span className="tabular-nums text-xs text-ink-faint">{volume}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={volume}
                onChange={(e) => handleVolumeChange(Number(e.target.value))}
                className="accent-primary"
              />
            </label>

            <div>
              <p className="mb-2 text-sm font-medium text-ink">Session timer</p>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Soundscape timer duration">
                {TIMER_OPTIONS.map((opt) => (
                  <button
                    key={opt.minutes}
                    type="button"
                    aria-pressed={timerMinutes === opt.minutes}
                    onClick={() => handleTimerSelect(opt.minutes)}
                    className={cn(
                      "inline-flex min-h-11 items-center rounded-control border px-3 text-xs font-medium whitespace-nowrap transition-colors",
                      timerMinutes === opt.minutes
                        ? "border-sky/45 bg-sky-soft text-sky-ink"
                        : "border-line bg-surface text-ink-soft hover:bg-sunken hover:text-ink",
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </Card>

      <section aria-labelledby="sound-library-heading" className="mb-6">
        <h2 id="sound-library-heading" className="mb-3 font-display text-h2 font-medium text-ink">
          Choose a soundscape
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2">
          {SOUNDSCAPES.map((sound) => {
            const isSelected = sound.id === selectedId;
            const isCurrentlyPlaying = isSelected && playState === "playing";
            return (
              <li key={sound.id}>
                <Card
                  variant={isSelected ? "tinted" : "flat"}
                  tone={isSelected ? "sky" : "neutral"}
                  padding="sm"
                  className="flex h-full flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-base font-semibold text-ink">{sound.title}</h3>
                      <FavoriteToggleButton
                        activityId={sound.id}
                        activityTitle={sound.title}
                        isFavorite={favoriteIds.includes(sound.id)}
                        onToggle={handleToggleFavorite}
                      />
                    </div>
                    <p className="mt-1 text-sm text-ink-soft">{sound.subtitle}</p>
                    <p className="mt-1.5 text-xs text-ink-faint">{sound.safetyNote}</p>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <Button
                      size="sm"
                      variant={isCurrentlyPlaying ? "primary" : "secondary"}
                      onClick={() =>
                        isCurrentlyPlaying ? void handlePause() : void handlePlaySound(sound.id)
                      }
                    >
                      {isCurrentlyPlaying ? (
                        <>
                          <Pause className="size-4" aria-hidden="true" />
                          Pause
                        </>
                      ) : (
                        <>
                          <Play className="size-4" aria-hidden="true" />
                          Play
                        </>
                      )}
                    </Button>
                    <span className="text-xs font-medium text-ink-faint">
                      {isCurrentlyPlaying ? "Active stream" : "Web Audio · Original"}
                    </span>
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      </section>

      <section
        aria-label="Urgent support link"
        className="flex flex-col gap-3 rounded-card border border-urgent/25 bg-urgent-soft p-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-urgent-ink" aria-hidden="true" />
          <p className="text-sm text-urgent-ink">
            Soundscapes are gentle relaxation tools only. For immediate support, reach urgent help anytime.
          </p>
        </div>
        <Link href="/support/urgent" className={cn(buttonVariants({ variant: "urgent", size: "sm" }), "shrink-0")}>
          Urgent help
        </Link>
      </section>
    </div>
  );
}
