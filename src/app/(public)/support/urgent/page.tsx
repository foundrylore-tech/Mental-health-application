import { Hand, Phone, ShieldAlert, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Container } from "@/components/layout/container";
import { PageHeader } from "@/components/layout/page-header";
import { ResourceCard } from "@/components/support/resource-card";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import { crisisResources, emergencyServices, formatVerifiedDate } from "@/lib/support-resources";

export const metadata: Metadata = {
  title: "Urgent help",
  description: "If you or someone else is in immediate danger, or you need to talk to someone right now.",
};

// Static on purpose: this page must work with no database and no account.
export default function UrgentHelpPage() {
  const sources = emergencyServices.sources[0];

  return (
    <Container narrow className="py-10 sm:py-14">
      <PageHeader
        eyebrow="Urgent help"
        title="You matter, and help is available."
        description="Take a breath. If things feel unsafe or overwhelming right now, here is what to do."
      />

      <div className="grid gap-8">
        <section aria-labelledby="danger-heading" className="rounded-sheet border border-urgent/40 bg-urgent-soft p-6">
          <h2 id="danger-heading" className="flex items-start gap-2.5 text-h3 font-semibold text-urgent-ink">
            <ShieldAlert className="mt-0.5 size-6 shrink-0" aria-hidden="true" />
            <span>If you or someone else is in immediate danger</span>
          </h2>
          <p className="mt-2 text-urgent-ink">
            Contact local emergency services now. If you can, tell someone near you, or move to be with other people.
          </p>
          <a
            href={`tel:${emergencyServices.numbers[0].tel}`}
            className={cn(buttonVariants({ size: "lg", fullWidth: true }), "mt-4 bg-urgent text-on-urgent hover:bg-urgent hover:brightness-95 sm:w-auto")}
          >
            <Phone aria-hidden="true" />
            Call 911 (Philippines)
          </a>
          <p className="mt-3 text-sm text-urgent-ink/90">
            Source:{" "}
            <a href={sources.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
              {sources.name}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
            . Last checked {formatVerifiedDate(emergencyServices.lastVerified)}.
          </p>
        </section>

        <section aria-labelledby="talk-heading" className="grid gap-4">
          <div>
            <h2 id="talk-heading" className="font-display text-h2 font-medium">
              If you need to talk to someone now
            </h2>
            <p className="mt-1 text-ink-soft">You don&apos;t need to be certain it&apos;s “bad enough”. Calling is okay.</p>
          </div>
          {crisisResources.map((resource) => (
            <ResourceCard key={resource.id} resource={resource} />
          ))}
        </section>

        <section aria-labelledby="moment-heading" className="grid gap-3">
          <h2 id="moment-heading" className="font-display text-h2 font-medium">
            For the next few minutes
          </h2>
          <Card variant="flat" className="flex gap-4">
            <Hand className="mt-1 size-6 shrink-0 text-primary" aria-hidden="true" />
            <div>
              <h3 className="font-semibold">Slow your body down</h3>
              <p className="mt-1 text-ink-soft">
                Breathe in gently through your nose, then out slowly, a little longer than the breath in. Feel your feet
                on the floor. Name five things you can see.
              </p>
            </div>
          </Card>
          <Card variant="flat" className="flex gap-4">
            <Users className="mt-1 size-6 shrink-0 text-primary" aria-hidden="true" />
            <div>
              <h3 className="font-semibold">Don&apos;t stay alone with it</h3>
              <p className="mt-1 text-ink-soft">
                Message or call someone you trust, or go where other people are. If it&apos;s hard to explain, “I&apos;m not
                okay and I need you with me” is enough.
              </p>
            </div>
          </Card>
        </section>

        <Alert tone="info" title="What Kalma can and can't do">
          Kalma is a peer-support and wellness app. It is not an emergency or crisis service, no one is monitoring your
          activity here, and we can&apos;t send help to you. Please use the contacts above.
        </Alert>

        <div>
          <Link href="/support" className={cn(buttonVariants({ variant: "secondary" }))}>
            More in the Support Center
          </Link>
        </div>
      </div>
    </Container>
  );
}
