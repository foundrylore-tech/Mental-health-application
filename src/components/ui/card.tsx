import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export const cardVariants = cva("rounded-card text-ink", {
  variants: {
    variant: {
      default: "border border-line bg-surface shadow-card",
      flat: "border border-line bg-surface",
      sunken: "bg-sunken",
      tinted: "",
    },
    tone: {
      neutral: "",
      primary: "",
      lavender: "",
      apricot: "",
      sky: "",
      moss: "",
    },
    padding: { none: "", sm: "p-4", md: "p-5 sm:p-6", lg: "p-6 sm:p-8" },
    interactive: {
      true: "transition-[box-shadow,transform,border-color] duration-200 hover:-translate-y-0.5 hover:shadow-lift",
      false: "",
    },
  },
  compoundVariants: [
    { variant: "tinted", tone: "neutral", className: "bg-sunken" },
    { variant: "tinted", tone: "primary", className: "bg-primary-soft" },
    { variant: "tinted", tone: "lavender", className: "bg-lavender-soft" },
    { variant: "tinted", tone: "apricot", className: "bg-apricot-soft" },
    { variant: "tinted", tone: "sky", className: "bg-sky-soft" },
    { variant: "tinted", tone: "moss", className: "bg-moss-soft" },
  ],
  defaultVariants: { variant: "default", tone: "neutral", padding: "md", interactive: false },
});

export type CardProps = HTMLAttributes<HTMLElement> &
  VariantProps<typeof cardVariants> & { as?: "div" | "section" | "article" | "li" | "aside" };

export function Card({ as: Tag = "div", className, variant, tone, padding, interactive, ...props }: CardProps) {
  return <Tag className={cn(cardVariants({ variant, tone, padding, interactive }), className)} {...props} />;
}

export function CardHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("mb-4 flex flex-col gap-1", className)} {...props} />;
}

export function CardTitle({
  as: Tag = "h3",
  className,
  ...props
}: HTMLAttributes<HTMLHeadingElement> & { as?: "h2" | "h3" | "h4" }) {
  return <Tag className={cn("text-h3 font-semibold text-ink", className)} {...props} />;
}

export function CardDescription({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn("text-[0.9375rem] leading-relaxed text-ink-soft", className)} {...props} />;
}

export function CardContent({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn(className)} {...props} />;
}

export function CardFooter({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("mt-5 flex flex-wrap items-center gap-3", className)} {...props} />;
}
