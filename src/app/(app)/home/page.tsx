import { ArrowRight, Leaf, ShieldAlert, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AccountWarningsBanner } from "@/components/app/account-warnings-banner";
import { MoodCheckin } from "@/components/app/mood-checkin";
import { LagoonScene } from "@/components/marketing/lantern-art";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { LocalTimestamp } from "@/components/ui/local-timestamp";
import { requireUser } from "@/lib/auth/access";
import { cn } from "@/lib/cn";
import { getMoodChoice } from "@/lib/mood-choices";

export const metadata: Metadata = { title: "Home", robots: { index: false } };

export default async function HomePage() {
  const { user, profile, supabase } = await requireUser();

  let latestEntry: { id: string; mood: string; createdAt: Date } | null = null;
  try {
    const { data } = await supabase
      .from("mood_entries")
      .select("id, mood, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (data && typeof data.created_at === "string") {
      const parsedDate = new Date(data.created_at);
      if (!Number.isNaN(parsedDate.getTime())) {
        latestEntry = {
          id: data.id,
          mood: data.mood,
          createdAt: parsedDate,
        };
      }
    }
  } catch {
    latestEntry = null;
  }

  const latestChoice = latestEntry ? getMoodChoice(latestEntry.mood) : undefined;
  const LatestIcon = latestChoice?.Icon;

  return (
    <div className="mx-auto w-full max-w-[808px]">
      <section aria-labelledby="home-greeting" className="calma-welcome mb-6 flex flex-col overflow-hidden rounded-sheet shadow-card sm:mb-8 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1 p-5 sm:p-7">
          <p className="text-sm font-semibold text-sunlight">A gentle place to begin</p>
          <h1 id="home-greeting" className="mt-1 font-display text-h1 font-medium">
            Welcome, {profile.handle}
          </h1>
          <p className="mt-2 text-sm leading-relaxed">
            Take things one step at a time. Calma is peer support and wellness—not professional or emergency care.
          </p>
        </div>
        <div className="h-24 w-full overflow-hidden sm:h-auto sm:w-[32%] sm:self-stretch">
          <LagoonScene className="size-full" />
        </div>
      </section>

      <AccountWarningsBanner className="mb-5" />

      <div className="grid gap-5 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <MoodCheckin />
        </div>

        <div className="flex flex-col gap-5 lg:col-span-2">
          <Card as="section" aria-labelledby="latest-mood-heading">
            <CardTitle as="h2" id="latest-mood-heading" className="text-lg">
              Latest check-in
            </CardTitle>
            {latestEntry && latestChoice ? (
              <div className="mt-3">
                <div className="flex items-center gap-3 rounded-control bg-sunken px-3.5 py-3">
                  {LatestIcon && <LatestIcon className="size-5 shrink-0 text-primary-ink" aria-hidden="true" />}
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">{latestChoice.label}</p>
                    <p className="text-xs text-ink-faint">
                      Recorded <LocalTimestamp iso={latestEntry.createdAt.toISOString()} />
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <CardDescription className="mt-1.5">
                You haven&apos;t recorded a mood yet. You can check in whenever it feels useful—no streaks or pressure.
              </CardDescription>
            )}
            <Link href="/mood" className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "mt-4")}>
              View mood history
              <ArrowRight aria-hidden="true" />
            </Link>
          </Card>

          <Card as="section" variant="tinted" tone="lavender" aria-labelledby="circles-home-heading">
            <span className="mb-3 inline-flex size-10 items-center justify-center rounded-full bg-lavender text-on-accent">
              <Users className="size-5" aria-hidden="true" />
            </span>
            <CardTitle as="h2" id="circles-home-heading" className="text-lg text-lavender-ink">
              Support Circles
            </CardTitle>
            <CardDescription className="mt-1.5 text-lavender-ink/90">
              Join a small, topic-based group of up to 12 peers when you want calmer, smaller conversations.
            </CardDescription>
            <Link href="/support-circles" className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "mt-4")}>
              Explore circles
              <ArrowRight aria-hidden="true" />
            </Link>
          </Card>

          <Card as="section" variant="tinted" tone="apricot" aria-labelledby="pause-heading">
            <span className="mb-3 inline-flex size-10 items-center justify-center rounded-full bg-apricot text-on-accent">
              <Leaf className="size-5" aria-hidden="true" />
            </span>
            <CardTitle as="h2" id="pause-heading" className="text-lg text-apricot-ink">
              A gentle pause
            </CardTitle>
            <CardDescription className="mt-1.5 text-apricot-ink/90">
              Try slow breathing, calming sounds, quiet play, or one small optional daily challenge whenever you want a breather.
            </CardDescription>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link href="/relax" className={buttonVariants({ variant: "secondary", size: "sm" })}>
                Relax tools
                <ArrowRight aria-hidden="true" />
              </Link>
              <Link href="/play" className={buttonVariants({ variant: "ghost", size: "sm" })}>
                Play
              </Link>
              <Link href="/challenges" className={buttonVariants({ variant: "ghost", size: "sm" })}>
                Daily challenge
              </Link>
            </div>
          </Card>
        </div>
      </div>

      <section
        aria-label="Urgent support notice"
        className="mt-6 flex flex-col gap-3 rounded-card border border-urgent/25 bg-urgent-soft p-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-urgent-ink" aria-hidden="true" />
          <p className="text-sm text-urgent-ink">
            Need immediate help? Calma is not monitored for emergencies.
          </p>
        </div>
        <Link href="/support/urgent" className={cn(buttonVariants({ variant: "urgent", size: "sm" }), "shrink-0")}>
          Urgent help
        </Link>
      </section>
    </div>
  );
}
