"use client";

import { ArrowLeft, CalendarCheck, CheckCircle2, RefreshCw, ShieldAlert, SkipForward, Sparkles } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/cn";
import type { DailyChallenge } from "@/lib/relax/catalog";

type ChallengeHistoryItem = {
  id: string;
  challengeId: string;
  challengeDate: string;
  completedAt: string;
  title: string;
  category: string;
};

type ChallengePayload = {
  timeZone: string;
  todayDate: string;
  featuredChallenge: DailyChallenge;
  alternatives: DailyChallenge[];
  todayCompletion: ChallengeHistoryItem | null;
  history: ChallengeHistoryItem[];
};

function getBrowserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function DailyChallengesWorkspace() {
  const { toast } = useToast();
  const [timeZone] = useState<string>(() => getBrowserTimeZone());
  const [data, setData] = useState<ChallengePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState<number>(-1); // -1 = featured, >=0 = alternative
  const [submitting, setSubmitting] = useState(false);

  const fetchChallengePayload = useCallback(async () => {
    const res = await fetch(`/api/challenges?tz=${encodeURIComponent(timeZone)}`, {
      cache: "no-store",
    });
    const json = (await res.json().catch(() => ({}))) as Partial<ChallengePayload> & {
      error?: string;
    };
    if (!res.ok || !json.featuredChallenge) {
      throw new Error(json.error || "Unable to load today's gentle challenges right now.");
    }
    return json as ChallengePayload;
  }, [timeZone]);

  const loadChallenges = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const payload = await fetchChallengePayload();
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error while loading challenges.");
    } finally {
      setLoading(false);
    }
  }, [fetchChallengePayload]);

  useEffect(() => {
    let active = true;
    fetchChallengePayload()
      .then((payload) => {
        if (!active) return;
        setData(payload);
        setError(null);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Network error while loading challenges.");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchChallengePayload]);

  const activeChallenge: DailyChallenge | null = data
    ? activeIndex >= 0 && data.alternatives[activeIndex]
      ? data.alternatives[activeIndex]
      : data.featuredChallenge
    : null;

  async function handleCompleteChallenge(challengeId: string) {
    if (submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/challenges", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeId, timeZone }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        completion?: ChallengeHistoryItem;
        error?: string;
      };
      if (!res.ok || !json.completion) {
        toast({
          tone: res.status === 409 ? "info" : "error",
          title: res.status === 409 ? "Already completed today" : "Could not record completion",
          description: json.error,
        });
        setSubmitting(false);
        await loadChallenges();
        return;
      }

      toast({ tone: "success", title: "Gentle challenge noted for today" });
      setSubmitting(false);
      await loadChallenges();
    } catch {
      toast({ tone: "error", title: "Network error while saving completion" });
      setSubmitting(false);
    }
  }

  function handleBrowseOther() {
    if (!data || data.alternatives.length === 0) return;
    setActiveIndex((prev) => {
      if (prev < 0) return 0;
      const next = prev + 1;
      return next >= data.alternatives.length ? -1 : next;
    });
  }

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
        <Link href="/play" className={buttonVariants({ variant: "secondary", size: "sm" })}>
          Open Play &amp; Coloring
        </Link>
      </div>

      <PageHeader
        eyebrow="Optional Daily Challenges"
        title="One small, kind idea at a time"
        tone="primary"
        description="Completely optional everyday suggestions. Skip any day, switch to something gentler, or simply rest—there are no streaks or missed-day penalties."
      />

      {loading ? (
        <Card role="status" aria-label="Loading daily challenges">
          <Skeleton className="h-7 w-48" />
          <div className="mt-4">
            <SkeletonText lines={4} />
          </div>
        </Card>
      ) : error || !data || !activeChallenge ? (
        <Card>
          <Alert tone="error" title="Could not load daily challenges">
            {error || "Please try again in a moment."}
          </Alert>
          <Button variant="secondary" size="sm" className="mt-4" onClick={() => void loadChallenges()}>
            <RefreshCw className="size-4" aria-hidden="true" />
            Try again
          </Button>
        </Card>
      ) : (
        <div className="flex flex-col gap-6">
          <Card as="section" variant="tinted" tone="primary" aria-labelledby="today-challenge-heading">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-primary-ink">
                  {activeIndex < 0 ? "Today's gentle suggestion" : "Alternative gentle option"} ·{" "}
                  {data.todayDate}
                </p>
                <CardTitle as="h2" id="today-challenge-heading" className="mt-1 text-2xl text-primary-ink">
                  {activeChallenge.title}
                </CardTitle>
              </div>
              <Sparkles className="size-5 shrink-0 text-primary-ink" aria-hidden="true" />
            </div>

            <p className="mt-1 text-xs font-medium text-primary-ink/80">
              {activeChallenge.category} · {activeChallenge.durationHint} · {data.timeZone.replace(/_/g, " ")}
            </p>
            <p className="mt-3 text-base leading-relaxed text-primary-ink">
              {activeChallenge.prompt}
            </p>
            <p className="mt-3 rounded-control bg-surface/75 px-3.5 py-2.5 text-sm text-ink-soft">
              Even lighter version: {activeChallenge.gentleOption}
            </p>

            {data.todayCompletion ? (
              <Alert tone="info" className="mt-4" title="Done for today">
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary-ink" aria-hidden="true" />
                  <p>
                    You noted &ldquo;{data.todayCompletion.title}&rdquo; for {data.todayCompletion.challengeDate}. One gentle step is plenty for today.
                  </p>
                </div>
              </Alert>
            ) : (
              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                <Button
                  loading={submitting}
                  onClick={() => void handleCompleteChallenge(activeChallenge.id)}
                >
                  <CheckCircle2 className="size-4" aria-hidden="true" />
                  Mark as done today
                </Button>
                <Button variant="secondary" onClick={handleBrowseOther}>
                  <SkipForward className="size-4" aria-hidden="true" />
                  Skip or browse another
                </Button>
              </div>
            )}
          </Card>

          <section aria-labelledby="challenge-browse-heading">
            <h2 id="challenge-browse-heading" className="mb-3 font-display text-h2 font-medium text-ink">
              Other gentle ideas you can pick instead
            </h2>
            <ul className="grid gap-3 sm:grid-cols-2">
              {data.alternatives.slice(0, 4).map((item) => (
                <li key={item.id}>
                  <Card variant="flat" padding="sm" className="flex h-full flex-col justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-ink-faint">
                        {item.category} · {item.durationHint}
                      </p>
                      <h3 className="mt-1 text-base font-semibold text-ink">{item.title}</h3>
                      <p className="mt-1 text-sm text-ink-soft">{item.prompt}</p>
                    </div>
                    {!data.todayCompletion ? (
                      <div>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={submitting}
                          onClick={() => void handleCompleteChallenge(item.id)}
                        >
                          Choose &amp; mark done
                        </Button>
                      </div>
                    ) : null}
                  </Card>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="challenge-history-heading">
            <div className="mb-3 flex items-center gap-2">
              <CalendarCheck className="size-5 text-primary-ink" aria-hidden="true" />
              <h2 id="challenge-history-heading" className="font-display text-h2 font-medium text-ink">
                Your recent gentle moments
              </h2>
            </div>
            <p className="mb-3 text-xs text-ink-faint">
              Private to your account only—never shared publicly or scored into streaks.
            </p>

            {data.history.length === 0 ? (
              <EmptyState
                tone="primary"
                icon={<CalendarCheck />}
                title="No recorded days yet"
                description="When you feel like trying one small challenge, marking it done records it privately here."
              />
            ) : (
              <Card variant="flat" padding="sm">
                <ul className="divide-y divide-line">
                  {data.history.map((entry) => (
                    <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                      <div>
                        <p className="font-medium text-ink">{entry.title}</p>
                        <p className="text-xs text-ink-faint">{entry.category}</p>
                      </div>
                      <time dateTime={entry.challengeDate} className="text-xs font-medium tabular-nums text-ink-soft">
                        {entry.challengeDate}
                      </time>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </section>
        </div>
      )}

      <section
        aria-label="Urgent support link"
        className="mt-6 flex flex-col gap-3 rounded-card border border-urgent/25 bg-urgent-soft p-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-urgent-ink" aria-hidden="true" />
          <p className="text-sm text-urgent-ink">
            If today feels heavy and even small steps feel too big, reach urgent support anytime.
          </p>
        </div>
        <Link href="/support/urgent" className={cn(buttonVariants({ variant: "urgent", size: "sm" }), "shrink-0")}>
          Urgent help
        </Link>
      </section>
    </div>
  );
}
