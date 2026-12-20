import { ArrowRight, HandHeart, MessageCircleHeart, Stethoscope } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Container } from "@/components/layout/container";
import { PageHeader } from "@/components/layout/page-header";
import { ResourceCard } from "@/components/support/resource-card";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import { crisisResources, professionalDirectory } from "@/lib/support-resources";

export const metadata: Metadata = {
  title: "Support Center",
  description: "Where to find emergency help, crisis resources, professional support, and guidance on asking for help.",
};

const askingSteps = [
  { title: "Start small", body: "You don't have to explain everything. “I'm not doing great and I could use someone to talk to” is enough." },
  { title: "Choose someone you trust", body: "A friend, family member, teacher, coworker, or a doctor or counsellor. If one person isn't able to help, it's okay to try another." },
  { title: "Pick the way that feels easiest", body: "A text, a note, or a walk together can be easier than a phone call or a big conversation." },
  { title: "Say what would help", body: "Sometimes you want advice. Sometimes you only want company or someone to listen. It's fine to tell them which." },
  { title: "Consider professional support", body: "If you've felt this way for a while or it's affecting daily life, a licensed professional can help in ways peers and apps cannot." },
];

export default function SupportCenterPage() {
  return (
    <Container className="py-10 sm:py-14">
      <PageHeader
        eyebrow="Support Center"
        title="Help, when you need it"
        description="Plain-language places to turn, from urgent help to everyday support. Asking for help is a strong thing to do."
      />

      <div className="grid max-w-3xl gap-10">
        <Alert tone="urgent" title="In immediate danger, or thinking about ending your life?">
          <p>
            Contact local emergency services now (in the Philippines, call 911) or go to the nearest emergency room.{" "}
            <Link href="/support/urgent">Open the urgent help page</Link>.
          </p>
        </Alert>

        <section aria-labelledby="crisis-heading" className="grid gap-4">
          <div>
            <h2 id="crisis-heading" className="text-h2 font-display font-medium">
              Crisis resources
            </h2>
            <p className="mt-1 text-ink-soft">
              We only list contacts we can trace to a named source, with the date we last checked them.
            </p>
          </div>
          {crisisResources.map((resource) => (
            <ResourceCard key={resource.id} resource={resource} />
          ))}
        </section>

        <section aria-labelledby="directory-heading" className="grid gap-4">
          <h2 id="directory-heading" className="text-h2 font-display font-medium">
            Professional support directory
          </h2>
          <Card variant="sunken" className="flex gap-4">
            <span className="inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-sky-soft text-sky-ink">
              <Stethoscope className="size-6" aria-hidden="true" />
            </span>
            <div>
              <Badge tone="warning">Pending verification</Badge>
              <p className="mt-2 text-ink-soft">{professionalDirectory.summary}</p>
              <p className="mt-2 text-sm text-ink-faint">
                Until then, your doctor, local health center, or a licensed psychologist or psychiatrist are good
                starting points.
              </p>
            </div>
          </Card>
        </section>

        <section aria-labelledby="asking-heading" className="grid gap-4">
          <div>
            <h2 id="asking-heading" className="text-h2 font-display font-medium">
              How to ask for support
            </h2>
            <p className="mt-1 text-ink-soft">Reaching out can feel hard. A few ideas to make it easier.</p>
          </div>
          <ol className="grid gap-3">
            {askingSteps.map((step, index) => (
              <li key={step.title}>
                <Card variant="flat" padding="sm" className="flex gap-4">
                  <span
                    className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-semibold text-primary-ink"
                    aria-hidden="true"
                  >
                    {index + 1}
                  </span>
                  <div>
                    <h3 className="font-semibold">{step.title}</h3>
                    <p className="mt-0.5 text-[0.9375rem] text-ink-soft">{step.body}</p>
                  </div>
                </Card>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="peer-heading">
          <Card variant="tinted" tone="lavender" className="flex gap-4">
            <span className="inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-surface/70 text-lavender-ink">
              <MessageCircleHeart className="size-6" aria-hidden="true" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle as="h2" id="peer-heading" className="text-lavender-ink">
                  Peer support spaces
                </CardTitle>
                <Badge tone="lavender">Available when signed in</Badge>
              </div>
              <CardDescription className="mt-1.5 text-lavender-ink/90">
                Share reflections in the moderated Community feed or join small topic-based Support Circles (up to 12 peers).
                Peers are not counsellors and cannot respond to emergencies.
              </CardDescription>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link href="/community" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
                  Open Community
                </Link>
                <Link href="/support-circles" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
                  Open Support Circles
                </Link>
              </div>
            </div>
          </Card>
        </section>

        <div className="flex flex-wrap gap-3">
          <Link href="/support/urgent" className={cn(buttonVariants({ variant: "urgent" }))}>
            <HandHeart aria-hidden="true" />
            Urgent help
          </Link>
          <Link href="/" className={cn(buttonVariants({ variant: "secondary" }))}>
            Back to Calma
            <ArrowRight aria-hidden="true" />
          </Link>
        </div>
      </div>
    </Container>
  );
}
