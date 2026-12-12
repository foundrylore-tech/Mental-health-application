import { Heart, Users, Wind } from "lucide-react";
import { Container } from "@/components/layout/container";
import { Card } from "@/components/ui/card";

const steps = [
  {
    icon: Heart,
    title: "Check in with yourself",
    body: "A quick, no-pressure look at how you're really doing. No right answers, and no need to explain.",
    tone: "bg-primary-soft text-primary-ink",
  },
  {
    icon: Users,
    title: "Find supportive connections",
    body: "Share in kind, moderated spaces with people who understand what a hard day feels like.",
    tone: "bg-sky-soft text-sky-ink",
  },
  {
    icon: Wind,
    title: "Take a little time to relax",
    body: "Slow your breathing, ground yourself, or lose yourself in something gentle for a few minutes.",
    tone: "bg-apricot-soft text-apricot-ink",
  },
] as const;

export function HowItWorks() {
  return (
    <section id="how-it-works" aria-labelledby="how-heading" className="py-16 sm:py-20">
      <Container>
        <div className="max-w-2xl">
          <p className="mb-2 text-sm font-semibold uppercase tracking-wider text-primary-ink">How it works</p>
          <h2 id="how-heading" className="font-display text-h1 font-medium">
            Three small ideas. No pressure.
          </h2>
          <p className="mt-3 text-lg text-ink-soft">Use as much or as little as feels right today.</p>
        </div>
        <ol className="mt-10 grid gap-5 md:grid-cols-3">
          {steps.map(({ icon: Icon, title, body, tone }, index) => (
            <li key={title}>
              <Card as="div" className="h-full">
                <div className="mb-5 flex items-center justify-between">
                  <span className={`inline-flex size-12 items-center justify-center rounded-full ${tone}`}>
                    <Icon className="size-6" aria-hidden="true" />
                  </span>
                  <span className="font-display text-3xl text-line-strong/70" aria-hidden="true">
                    {index + 1}
                  </span>
                </div>
                <h3 className="text-h3 font-semibold">
                  <span className="sr-only">Step {index + 1}: </span>
                  {title}
                </h3>
                <p className="mt-2 text-ink-soft">{body}</p>
              </Card>
            </li>
          ))}
        </ol>
      </Container>
    </section>
  );
}
