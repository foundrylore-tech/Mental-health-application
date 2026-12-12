import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/lib/cn";

type Tone = "primary" | "lavender" | "apricot" | "sky" | "moss";

/** Honest placeholder for modules that belong to a later phase. No fake content. */
export function ComingSoon({
  eyebrow,
  title,
  description,
  icon,
  tone,
  emptyTitle,
  emptyDescription,
  planned,
}: {
  eyebrow: string;
  title: string;
  description: string;
  icon: ReactNode;
  tone: Tone;
  emptyTitle: string;
  emptyDescription: string;
  planned: string[];
}) {
  return (
    <div className="mx-auto w-full max-w-[672px]">
      <PageHeader eyebrow={eyebrow} title={title} description={description} tone={tone} />
      <EmptyState
        icon={icon}
        tone={tone}
        badge={<Badge tone={tone}>Coming in a future phase</Badge>}
        title={emptyTitle}
        description={emptyDescription}
        action={
          <Link href="/preview/home" className={cn(buttonVariants({ variant: "secondary" }))}>
            <ArrowLeft aria-hidden="true" />
            Back to home preview
          </Link>
        }
      />
      <Card variant="sunken" className="mt-6" as="section" aria-labelledby={`${title}-planned`}>
        <CardTitle as="h2" id={`${title}-planned`} className="text-lg">
          What we&apos;re planning
        </CardTitle>
        <ul className="mt-3 flex list-disc flex-col gap-1.5 pl-5 text-ink-soft marker:text-ink-faint">
          {planned.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-ink-faint">Plans may change as we learn what people actually need.</p>
      </Card>
    </div>
  );
}
