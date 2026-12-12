import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold leading-5 whitespace-nowrap",
  {
    variants: {
      tone: {
        neutral: "bg-sunken text-ink-soft",
        primary: "bg-primary-soft text-primary-ink",
        lavender: "bg-lavender-soft text-lavender-ink",
        apricot: "bg-apricot-soft text-apricot-ink",
        sky: "bg-sky-soft text-sky-ink",
        moss: "bg-moss-soft text-moss-ink",
        success: "bg-success-soft text-success-ink",
        warning: "bg-warning-soft text-warning-ink",
        error: "bg-error-soft text-error-ink",
        /** Reserved for urgent-help contexts. */
        urgent: "bg-urgent-soft text-urgent-ink",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

export type BadgeProps = HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>;

export function Badge({ tone, className, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}
