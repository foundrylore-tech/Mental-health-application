import { LifeBuoy, Lock, ScrollText, ShieldCheck, UserRound } from "lucide-react";
import Link from "next/link";
import { Container } from "@/components/layout/container";
import { Alert } from "@/components/ui/alert";

const principles = [
  {
    icon: UserRound,
    title: "Pseudonymous by design",
    body: "You choose a display name. You never need to share your real name, photo, or location to take part.",
  },
  {
    icon: ScrollText,
    title: "Clear community guidelines",
    body: "Kindness, no diagnosing each other, no medical advice from peers. Read the draft guidelines.",
    href: "/legal/community-guidelines",
    linkLabel: "Community guidelines",
  },
  {
    icon: ShieldCheck,
    title: "Thoughtful moderation",
    body: "Reporting, blocking and moderator review are planned from the start. Moderators keep spaces safe; they are not therapists.",
  },
  {
    icon: Lock,
    title: "Privacy first",
    body: "Journals are private by default and we aim to collect only what's needed. Designed with the Philippine Data Privacy Act of 2012 in mind.",
    href: "/legal/privacy",
    linkLabel: "Privacy draft",
  },
  {
    icon: LifeBuoy,
    title: "Professional & emergency help",
    body: "We point you to qualified professionals and verified crisis resources, and a help button is always one tap away.",
    href: "/support",
    linkLabel: "Support Center",
  },
] as const;

export function SafetyTrust() {
  return (
    <section id="safety" aria-labelledby="safety-heading" className="bg-sunken py-16 sm:py-20">
      <Container>
        <div className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-14">
          <div>
            <p className="mb-2 text-sm font-semibold uppercase tracking-wider text-primary-ink">Safety &amp; trust</p>
            <h2 id="safety-heading" className="font-display text-h1 font-medium">
              Feeling safe comes first.
            </h2>
            <p className="mt-3 text-lg text-ink-soft">
              Being open takes courage. These principles shape every part of Kalma.
            </p>
            <Alert tone="info" title="What Kalma is not" className="mt-6">
              Kalma is peer support and self-care, not therapy, diagnosis, or an emergency service. No one is monitoring
              the app around the clock. In a crisis, use the{" "}
              <Link href="/support/urgent">urgent help page</Link>.
            </Alert>
          </div>
          <ul className="grid gap-4">
            {principles.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.title} className="flex gap-4 rounded-card border border-line bg-surface p-5">
                  <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-ink">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="font-semibold text-ink">{item.title}</h3>
                    <p className="mt-1 text-[0.9375rem] text-ink-soft">{item.body}</p>
                    {"href" in item ? (
                      <Link
                        href={item.href}
                        className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-primary-ink underline underline-offset-4"
                      >
                        {item.linkLabel}
                      </Link>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </Container>
    </section>
  );
}
