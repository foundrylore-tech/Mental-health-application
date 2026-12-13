import { ArrowRight, HandHeart, Leaf, Wind } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MoodCheckin } from "@/components/app/mood-checkin";
import { Alert } from "@/components/ui/alert";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/cn";

export const metadata: Metadata = {
  title: "Home preview (dev only)",
  robots: { index: false, follow: false },
};

/** MOCK CONTENT ONLY: sample topics, not real posts or users. */
const sampleTopics = [
  { title: "Sleepless nights", note: "A space for the 3 a.m. thoughts.", tone: "sky" as const },
  { title: "Work & burnout", note: "For when you're running on empty.", tone: "lavender" as const },
  { title: "Small wins", note: "Noticing the little things that went okay.", tone: "moss" as const },
];

const topicDot = { sky: "bg-sky", lavender: "bg-lavender", moss: "bg-moss" } as const;

export default function HomePreviewPage() {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }

  return (
    <div className="mx-auto w-full max-w-[808px]">
      <Alert tone="warning" title="Development-only preview" className="mb-6">
        This page uses sample content and a fictional preview name. It is disabled in production; use{" "}
        <Link href="/home" className="underline">
          your Home page
        </Link>{" "}
        for the real experience.
      </Alert>

      {/* Greeting */}
      <section aria-labelledby="greeting" className="mb-6 flex items-center gap-4 sm:mb-8">
        <Avatar name="Quiet Willow" tone="lavender" size="lg" decorative />
        <div>
          <h1 id="greeting" className="font-display text-h1 font-medium">
            Welcome back, Quiet Willow
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-ink-soft">
            There&apos;s no rush today.
            <Badge>Sample name</Badge>
          </p>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <MoodCheckin />
        </div>

        <Card as="section" variant="tinted" tone="apricot" aria-labelledby="gentle-heading" className="flex flex-col lg:col-span-2">
          <span className="mb-4 inline-flex size-11 items-center justify-center rounded-full bg-surface/70 text-apricot-ink">
            <Leaf className="size-5" aria-hidden="true" />
          </span>
          <p className="text-sm font-semibold uppercase tracking-wider text-apricot-ink">A gentle thought</p>
          <CardTitle as="h2" id="gentle-heading" className="mt-1 text-apricot-ink">
            Drink some water and look out a window for a minute.
          </CardTitle>
          <CardDescription className="mt-2 text-apricot-ink/90">
            Tiny pauses count. You don&apos;t need to fix anything right now.
          </CardDescription>
          <Badge tone="neutral" className="mt-auto w-fit bg-surface/70">
            Sample suggestion
          </Badge>
        </Card>

        <section aria-labelledby="highlights-heading" className="lg:col-span-3">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="highlights-heading" className="text-h3 font-semibold">
              Community highlights
            </h2>
            <Badge tone="sky">Sample content</Badge>
          </div>
          <ul className="flex flex-col gap-3">
            {sampleTopics.map((topic) => (
              <li key={topic.title}>
                <Card variant="flat" padding="sm" className="flex items-center gap-4">
                  <span className={cn("size-3 shrink-0 rounded-full", topicDot[topic.tone])} aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="font-semibold">{topic.title}</p>
                    <p className="text-sm text-ink-soft">{topic.note}</p>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
          <Link href="/community" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "mt-3 -ml-2")}>
            About the Community space
            <ArrowRight aria-hidden="true" />
          </Link>
        </section>

        <div className="flex flex-col gap-5 lg:col-span-2">
          <Card as="section" aria-labelledby="relax-heading" variant="tinted" tone="primary">
            <span className="mb-3 inline-flex size-11 items-center justify-center rounded-full bg-surface/70 text-primary-ink">
              <Wind className="size-5" aria-hidden="true" />
            </span>
            <CardTitle as="h2" id="relax-heading" className="text-primary-ink">
              A slow breath
            </CardTitle>
            <CardDescription className="mt-1.5 text-primary-ink/90">
              Breathe in for 4, out for 6, a few times. Guided exercises are coming to Relax.
            </CardDescription>
            <Link href="/relax" className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "mt-4")}>
              Visit Relax
            </Link>
          </Card>

          <Card as="section" aria-labelledby="support-heading">
            <span className="mb-3 inline-flex size-11 items-center justify-center rounded-full bg-lavender-soft text-lavender-ink">
              <HandHeart className="size-5" aria-hidden="true" />
            </span>
            <CardTitle as="h2" id="support-heading">
              Want some support?
            </CardTitle>
            <CardDescription className="mt-1.5">
              Peer support requests open in a later phase. For now, see trusted places to turn.
            </CardDescription>
            <Link href="/support" className={cn(buttonVariants({ size: "sm" }), "mt-4")}>
              Open Support Center
            </Link>
          </Card>
        </div>
      </div>
    </div>
  );
}
