import { BookHeart, HeartHandshake, Puzzle, Users } from "lucide-react";
import { Container } from "@/components/layout/container";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";

const modules = [
  {
    icon: Users,
    title: "Community",
    body: "Talk about the everyday weight of life with respectful people. Posts are pseudonymous and moderated.",
    tone: "sky",
    iconColor: "bg-sky text-on-accent",
  },
  {
    icon: HeartHandshake,
    title: "Support Circles",
    body: "Smaller, moderated peer groups around anxiety, low mood, burnout, loneliness, and starting over. Peers listen; they aren't clinicians.",
    tone: "lavender",
    iconColor: "bg-lavender text-on-accent",
  },
  {
    icon: Puzzle,
    title: "Relax & Play",
    body: "Breathing, grounding, soft sounds, simple puzzles and coloring. Gentle ways to rest your mind.",
    tone: "apricot",
    iconColor: "bg-apricot text-on-accent",
  },
  {
    icon: BookHeart,
    title: "Private Journal",
    body: "A private place for reflections, gratitude, and noticing how your moods shift over time. Only you can read it.",
    tone: "moss",
    iconColor: "bg-moss text-on-accent",
  },
] as const;

export function CoreExperience() {
  return (
    <section id="community" aria-labelledby="core-heading" className="py-16 sm:py-20">
      <Container>
        <div className="max-w-2xl">
          <p className="mb-2 text-sm font-semibold uppercase tracking-wider text-primary-ink">Our community</p>
          <h2 id="core-heading" className="font-display text-h1 font-medium">
            Room to be honest, and room to breathe.
          </h2>
          <p className="mt-3 text-lg text-ink-soft">
            Calma is being built in stages. Here&apos;s what we&apos;re creating, and what each space is for.
          </p>
        </div>
        <ul className="mt-10 grid gap-5 sm:grid-cols-2">
          {modules.map(({ icon: Icon, title, body, tone, iconColor }) => (
            <li key={title}>
              <Card variant="tinted" tone={tone} className="flex h-full flex-col gap-4 sm:flex-row">
                <span className={`inline-flex size-12 shrink-0 items-center justify-center rounded-2xl ${iconColor}`}>
                  <Icon className="size-6" aria-hidden="true" />
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-h3 font-semibold">{title}</h3>
                    <Badge>In development</Badge>
                  </div>
                  <p className="mt-1.5 text-ink-soft">{body}</p>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}
