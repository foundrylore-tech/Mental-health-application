"use client";

import { ArrowLeft, Compass, Gamepad2, Palette, Puzzle, ShieldAlert, Sparkles } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { DigitalColoring } from "@/components/app/digital-coloring";
import { FavoriteToggleButton } from "@/components/app/favorite-toggle-button";
import { MemoryMatchGame } from "@/components/app/memory-match-game";
import { PatternPuzzleGame } from "@/components/app/pattern-puzzle-game";
import { PageHeader } from "@/components/layout/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/cn";
import { HOBBY_PROMPTS } from "@/lib/relax/catalog";
import { fetchFavoriteIds, recordSessionActivityView } from "@/lib/relax/favorites-client";

export type PlayTabId = "memory" | "pattern" | "coloring" | "hobbies";

const TAB_TO_ACTIVITY: Record<PlayTabId, { id: string; title: string }> = {
  memory: { id: "play-memory-match", title: "Gentle Memory Match" },
  pattern: { id: "play-pattern-puzzle", title: "Quiet Pattern Puzzle" },
  coloring: { id: "play-digital-coloring", title: "Warm Lantern Coloring" },
  hobbies: { id: "hobby-creative-prompts", title: "Gentle Hobby & Sketch Ideas" },
};

export function PlayHub({ initialTab }: { initialTab?: string }) {
  const normalizedTab: PlayTabId =
    initialTab === "pattern" || initialTab === "coloring" || initialTab === "hobbies"
      ? initialTab
      : "memory";

  const [tab, setTab] = useState<PlayTabId>(normalizedTab);
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);

  const activeMeta = TAB_TO_ACTIVITY[tab];

  useEffect(() => {
    recordSessionActivityView(activeMeta.id);
  }, [activeMeta.id]);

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

  return (
    <div className="mx-auto w-full max-w-[880px]">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/relax"
          className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-ink"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Back to Relax
        </Link>
        <div className="flex items-center gap-2">
          <Link href="/challenges" className={buttonVariants({ variant: "secondary", size: "sm" })}>
            <Sparkles className="size-4" aria-hidden="true" />
            Daily Challenges
          </Link>
          <FavoriteToggleButton
            activityId={activeMeta.id}
            activityTitle={activeMeta.title}
            isFavorite={favoriteIds.includes(activeMeta.id)}
            onToggle={handleToggleFavorite}
          />
        </div>
      </div>

      <PageHeader
        eyebrow="Play & Creative Breaks"
        title="Calm solo play and quiet hobbies"
        tone="apricot"
        description="Low-stimulation mini games, digital coloring, and gentle offline ideas. Zero timers, zero leaderboards, and nothing social or competitive."
      />

      <Tabs value={tab} onValueChange={(v) => setTab(v as PlayTabId)} className="mb-6">
        <TabsList aria-label="Play activity sections">
          <TabsTrigger value="memory">
            <Gamepad2 className="mr-1.5 size-4" aria-hidden="true" />
            Memory Match
          </TabsTrigger>
          <TabsTrigger value="pattern">
            <Puzzle className="mr-1.5 size-4" aria-hidden="true" />
            Pattern Puzzle
          </TabsTrigger>
          <TabsTrigger value="coloring">
            <Palette className="mr-1.5 size-4" aria-hidden="true" />
            Coloring
          </TabsTrigger>
          <TabsTrigger value="hobbies">
            <Compass className="mr-1.5 size-4" aria-hidden="true" />
            Creative Hobbies
          </TabsTrigger>
        </TabsList>

        <TabsContent value="memory">
          <MemoryMatchGame />
        </TabsContent>

        <TabsContent value="pattern">
          <PatternPuzzleGame />
        </TabsContent>

        <TabsContent value="coloring">
          <DigitalColoring />
        </TabsContent>

        <TabsContent value="hobbies">
          <section aria-labelledby="hobbies-heading" className="flex flex-col gap-4">
            <Card variant="flat">
              <CardTitle as="h2" id="hobbies-heading">
                Gentle offline hobby &amp; creative prompts
              </CardTitle>
              <CardDescription className="mt-1">
                Step away from feeds for a few minutes if you feel like it. None of these ideas collect entries or send anything to the server.
              </CardDescription>
            </Card>
            <ul className="grid gap-3 sm:grid-cols-2">
              {HOBBY_PROMPTS.map((item) => (
                <li key={item.id}>
                  <Card variant="flat" padding="sm" className="h-full">
                    <p className="text-xs font-medium text-ink-faint">
                      {item.category} · {item.timeHint}
                    </p>
                    <h3 className="mt-1 text-base font-semibold text-ink">{item.title}</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{item.prompt}</p>
                  </Card>
                </li>
              ))}
            </ul>
          </section>
        </TabsContent>
      </Tabs>

      <section
        aria-label="Urgent support link"
        className="flex flex-col gap-3 rounded-card border border-urgent/25 bg-urgent-soft p-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-urgent-ink" aria-hidden="true" />
          <p className="text-sm text-urgent-ink">
            Need urgent human care instead of a quiet distraction? Support resources are ready anytime.
          </p>
        </div>
        <Link href="/support/urgent" className={cn(buttonVariants({ variant: "urgent", size: "sm" }), "shrink-0")}>
          Urgent help
        </Link>
      </section>
    </div>
  );
}
