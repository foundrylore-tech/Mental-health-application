"use client";

import {
  ArrowRight,
  Compass,
  Gamepad2,
  Heart,
  Leaf,
  ShieldAlert,
  Sparkles,
  Volume2,
  Wind,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FavoriteToggleButton } from "@/components/app/favorite-toggle-button";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/cn";
import {
  ACTIVITY_CATEGORY_LABELS,
  CATALOG_ACTIVITIES,
  getCatalogActivity,
  type ActivityCategory,
  type CatalogActivity,
} from "@/lib/relax/catalog";
import { fetchFavoriteIds, readSessionActivityViews } from "@/lib/relax/favorites-client";

const CATEGORY_TABS: Array<{ value: "all" | ActivityCategory; label: string }> = [
  { value: "all", label: "All calm tools" },
  { value: "breathing", label: "Breathing" },
  { value: "grounding", label: "Grounding" },
  { value: "mindfulness", label: "Mindfulness" },
  { value: "sounds", label: "Sounds" },
  { value: "games", label: "Play & Games" },
];

const QUICK_TOOL_LINKS = [
  {
    href: "/relax/breathing",
    title: "Guided breathing",
    summary: "Gentle 4–6, Balanced 4–4, or your own calm rhythm with zero breath holds.",
    tone: "primary" as const,
    icon: Wind,
  },
  {
    href: "/relax/grounding",
    title: "Grounding exercises",
    summary: "5-4-3-2-1 sensory orientation and present-moment anchors—no text input needed.",
    tone: "lavender" as const,
    icon: Compass,
  },
  {
    href: "/relax/mindfulness",
    title: "Short mindfulness",
    summary: "1 to 5 minute quiet text pauses with an optional calm timer.",
    tone: "moss" as const,
    icon: Leaf,
  },
  {
    href: "/relax/sounds",
    title: "Relaxing sounds",
    summary: "Gentle rain, waves, wind, and soft ambient warmth with volume and fade-out timer.",
    tone: "sky" as const,
    icon: Volume2,
  },
] as const;

export function RelaxHub() {
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const [loadingFavs, setLoadingFavs] = useState(true);
  const [favError, setFavError] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<"all" | ActivityCategory>("all");

  useEffect(() => {
    let active = true;
    fetchFavoriteIds().then((res) => {
      if (!active) return;
      setRecentIds(readSessionActivityViews());
      if (res.ok) {
        setFavoriteIds(res.ids);
        setFavError(null);
      } else {
        setFavError(res.error ?? "Favorites could not be loaded right now.");
      }
      setLoadingFavs(false);
    });

    return () => {
      active = false;
    };
  }, []);

  const handleToggleFavorite = useCallback((activityId: string, nextFavorite: boolean) => {
    setFavoriteIds((prev) =>
      nextFavorite ? [activityId, ...prev.filter((id) => id !== activityId)] : prev.filter((id) => id !== activityId),
    );
  }, []);

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const favoriteActivities = useMemo(
    () =>
      favoriteIds
        .map((id) => getCatalogActivity(id))
        .filter((item): item is CatalogActivity => item !== null),
    [favoriteIds],
  );

  const recentActivities = useMemo(
    () =>
      recentIds
        .map((id) => getCatalogActivity(id))
        .filter((item): item is CatalogActivity => item !== null),
    [recentIds],
  );

  const filteredCatalog = useMemo(() => {
    if (activeFilter === "all") return CATALOG_ACTIVITIES;
    if (activeFilter === "games") {
      return CATALOG_ACTIVITIES.filter((a) => a.category === "games" || a.category === "creative" || a.category === "hobbies");
    }
    return CATALOG_ACTIVITIES.filter((a) => a.category === activeFilter);
  }, [activeFilter]);

  return (
    <div className="mx-auto w-full max-w-[920px]">
      <PageHeader
        eyebrow="Relax & Reset"
        title="Gentle ways to slow down"
        tone="primary"
        description="Optional calm tools for breathing, grounding, soft audio, and quiet breaks. Everything here moves at your own pace—no streaks or scores."
      />

      <div className="mb-6 grid gap-4 md:grid-cols-2">
        <Card as="section" variant="tinted" tone="primary" aria-labelledby="today-suggestion-heading">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-primary-ink">
                Quiet place to start
              </p>
              <CardTitle as="h2" id="today-suggestion-heading" className="mt-1 text-xl text-primary-ink">
                Gentle 4–6 Breathing
              </CardTitle>
            </div>
            <Sparkles className="size-5 shrink-0 text-primary-ink" aria-hidden="true" />
          </div>
          <CardDescription className="mt-2 text-primary-ink/90">
            Four seconds in, six seconds out—a soft visual rhythm to let your shoulders drop for a minute or two.
          </CardDescription>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href="/relax/breathing?pattern=gentle-4-6" className={buttonVariants({ size: "sm" })}>
              Start breathing
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
            <Link href="/relax/grounding" className={buttonVariants({ variant: "secondary", size: "sm" })}>
              Try grounding instead
            </Link>
          </div>
        </Card>

        <Card as="section" variant="tinted" tone="apricot" aria-labelledby="play-challenges-bridge-heading">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-apricot-ink">
                Gentle focus &amp; light breaks
              </p>
              <CardTitle as="h2" id="play-challenges-bridge-heading" className="mt-1 text-xl text-apricot-ink">
                Play, Hobbies &amp; Daily Challenges
              </CardTitle>
            </div>
            <Gamepad2 className="size-5 shrink-0 text-apricot-ink" aria-hidden="true" />
          </div>
          <CardDescription className="mt-2 text-apricot-ink/90">
            Calm memory match, pattern puzzles, digital coloring, offline hobby prompts, or one optional tiny challenge today.
          </CardDescription>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href="/play" className={buttonVariants({ variant: "secondary", size: "sm" })}>
              Open Play
            </Link>
            <Link href="/challenges" className={buttonVariants({ variant: "secondary", size: "sm" })}>
              Daily Challenges
            </Link>
          </div>
        </Card>
      </div>

      <section aria-labelledby="relax-tools-heading" className="mb-8">
        <h2 id="relax-tools-heading" className="mb-3 font-display text-h2 font-medium text-ink">
          Relaxation tools
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {QUICK_TOOL_LINKS.map(({ href, title, summary, tone, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className="group block rounded-card border border-line bg-surface p-5 shadow-card transition-[box-shadow,transform,border-color] duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-lift"
            >
              <div className="flex items-start justify-between gap-3">
                <span
                  className={cn(
                    "inline-flex size-10 shrink-0 items-center justify-center rounded-full",
                    tone === "primary" && "bg-primary-soft text-primary-ink",
                    tone === "lavender" && "bg-lavender-soft text-lavender-ink",
                    tone === "moss" && "bg-moss-soft text-moss-ink",
                    tone === "sky" && "bg-sky-soft text-sky-ink",
                  )}
                >
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <ArrowRight className="size-4 shrink-0 text-ink-faint transition-transform group-hover:translate-x-0.5 group-hover:text-ink" aria-hidden="true" />
              </div>
              <h3 className="mt-3 text-lg font-semibold text-ink">{title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-ink-soft">{summary}</p>
            </Link>
          ))}
        </div>
      </section>

      <section aria-labelledby="favorites-heading" className="mb-8">
        <div className="mb-3 flex items-center gap-2">
          <Heart className="size-5 text-apricot-ink" aria-hidden="true" />
          <h2 id="favorites-heading" className="font-display text-h2 font-medium text-ink">
            Your saved favorites
          </h2>
        </div>

        {favError ? (
          <Alert tone="info">{favError}</Alert>
        ) : loadingFavs ? (
          <div className="grid gap-3 sm:grid-cols-2" role="status" aria-label="Loading saved favorites">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : favoriteActivities.length === 0 ? (
          <EmptyState
            tone="primary"
            icon={<Heart />}
            title="No saved favorites yet"
            description="Tap Save on any breathing, grounding, mindfulness, soundscape, or play card below to keep your favorite calm tools close by."
          />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {favoriteActivities.map((item) => (
              <li key={item.id}>
                <Card variant="flat" padding="sm" className="flex h-full flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <Link href={item.route} className="font-semibold text-ink hover:underline">
                        {item.title}
                      </Link>
                      <FavoriteToggleButton
                        activityId={item.id}
                        activityTitle={item.title}
                        isFavorite={true}
                        onToggle={handleToggleFavorite}
                      />
                    </div>
                    <p className="mt-1 text-xs text-ink-faint">
                      {ACTIVITY_CATEGORY_LABELS[item.category]} · {item.durationLabel}
                    </p>
                    <p className="mt-1.5 text-sm text-ink-soft">{item.summary}</p>
                  </div>
                  <div>
                    <Link href={item.route} className={buttonVariants({ variant: "secondary", size: "sm" })}>
                      Open
                      <ArrowRight className="size-4" aria-hidden="true" />
                    </Link>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      {recentActivities.length > 0 ? (
        <section aria-labelledby="recent-heading" className="mb-8">
          <h2 id="recent-heading" className="mb-2 text-h3 font-semibold text-ink">
            Opened earlier in this browser tab
          </h2>
          <p className="mb-3 text-xs text-ink-faint">
            Remembered only temporarily in this tab—never shared publicly or analyzed.
          </p>
          <div className="flex flex-wrap gap-2">
            {recentActivities.map((item) => (
              <Link
                key={item.id}
                href={item.route}
                className="inline-flex min-h-10 items-center gap-2 rounded-control border border-line bg-surface px-3.5 text-sm font-medium text-ink hover:bg-sunken"
              >
                <span>{item.title}</span>
                <ArrowRight className="size-3.5 text-ink-faint" aria-hidden="true" />
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <section aria-labelledby="catalog-heading" className="mb-8">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 id="catalog-heading" className="font-display text-h2 font-medium text-ink">
            Browse all calm &amp; play activities
          </h2>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter activities by category">
            {CATEGORY_TABS.map((tab) => (
              <button
                key={tab.value}
                type="button"
                aria-pressed={activeFilter === tab.value}
                onClick={() => setActiveFilter(tab.value)}
                className={cn(
                  "inline-flex min-h-10 items-center rounded-control border px-3 text-xs font-medium whitespace-nowrap transition-colors",
                  activeFilter === tab.value
                    ? "border-primary/40 bg-primary-soft text-primary-ink"
                    : "border-line bg-surface text-ink-soft hover:bg-sunken hover:text-ink",
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <ul className="grid gap-3 sm:grid-cols-2">
          {filteredCatalog.map((item) => (
            <li key={item.id}>
              <Card variant="flat" padding="sm" className="flex h-full flex-col justify-between gap-3">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <Link href={item.route} className="text-base font-semibold text-ink hover:underline">
                      {item.title}
                    </Link>
                    <FavoriteToggleButton
                      activityId={item.id}
                      activityTitle={item.title}
                      isFavorite={favoriteSet.has(item.id)}
                      onToggle={handleToggleFavorite}
                    />
                  </div>
                  <p className="mt-1 text-xs font-medium text-ink-faint">
                    {ACTIVITY_CATEGORY_LABELS[item.category]} · {item.durationLabel}
                  </p>
                  <p className="mt-1.5 text-sm text-ink-soft">{item.summary}</p>
                  <p className="mt-2 text-xs text-ink-faint">{item.reviewNote}</p>
                </div>
                <div>
                  <Link href={item.route} className={buttonVariants({ variant: "secondary", size: "sm" })}>
                    Try {item.title}
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      </section>

      <section
        aria-label="Urgent support notice"
        className="flex flex-col gap-3 rounded-card border border-urgent/25 bg-urgent-soft p-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-urgent-ink" aria-hidden="true" />
          <p className="text-sm text-urgent-ink">
            Relaxation tools do not replace professional or emergency support. If you feel overwhelmed or unsafe, help is one click away.
          </p>
        </div>
        <Link href="/support/urgent" className={cn(buttonVariants({ variant: "urgent", size: "sm" }), "shrink-0")}>
          Urgent help
        </Link>
      </section>
    </div>
  );
}
