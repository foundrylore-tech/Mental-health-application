import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

type Tone = "primary" | "lavender" | "apricot" | "sky" | "moss";

const toneClasses: Record<Tone, string> = {
  primary: "bg-primary-soft text-primary-ink",
  lavender: "bg-lavender-soft text-lavender-ink",
  apricot: "bg-apricot-soft text-apricot-ink",
  sky: "bg-sky-soft text-sky-ink",
  moss: "bg-moss-soft text-moss-ink",
};

export type EmptyStateProps = {
  icon: ReactNode;
  title: string;
  description?: ReactNode;
  /** Optional status chip, e.g. "Coming in a future phase". */
  badge?: ReactNode;
  action?: ReactNode;
  tone?: Tone;
  headingLevel?: "h2" | "h3";
  className?: string;
};

export function EmptyState({
  icon,
  title,
  description,
  badge,
  action,
  tone = "primary",
  headingLevel: Heading = "h2",
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center rounded-card border border-dashed border-line-strong/50 bg-surface px-6 py-10 text-center sm:py-12",
        className,
      )}
    >
      <span
        className={cn("mb-5 inline-flex size-16 items-center justify-center rounded-full [&_svg]:size-7", toneClasses[tone])}
        aria-hidden="true"
      >
        {icon}
      </span>
      {badge ? <div className="mb-3">{badge}</div> : null}
      <Heading className="font-display text-h2 font-medium text-ink">{title}</Heading>
      {description ? <p className="mt-2 max-w-md text-ink-soft">{description}</p> : null}
      {action ? <div className="mt-6 flex flex-wrap justify-center gap-3">{action}</div> : null}
    </div>
  );
}
