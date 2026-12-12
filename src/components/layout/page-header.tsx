import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

type Tone = "primary" | "lavender" | "apricot" | "sky" | "moss";

const eyebrowTone: Record<Tone, string> = {
  primary: "text-primary-ink",
  lavender: "text-lavender-ink",
  apricot: "text-apricot-ink",
  sky: "text-sky-ink",
  moss: "text-moss-ink",
};

/** Consistent page title block used across app, support and legal pages. */
export function PageHeader({
  eyebrow,
  title,
  description,
  tone = "primary",
  children,
  className,
}: {
  eyebrow?: string;
  title: string;
  description?: ReactNode;
  tone?: Tone;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("mb-6 max-w-2xl sm:mb-8", className)}>
      {eyebrow ? (
        <p className={cn("mb-2 text-sm font-semibold uppercase tracking-wider", eyebrowTone[tone])}>{eyebrow}</p>
      ) : null}
      <h1 className="font-display text-h1 font-medium text-ink">{title}</h1>
      {description ? <p className="mt-3 text-lg leading-relaxed text-ink-soft">{description}</p> : null}
      {children}
    </header>
  );
}
