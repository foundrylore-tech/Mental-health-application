import { AlertTriangle, CheckCircle2, Info, LifeBuoy, XCircle } from "lucide-react";
import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/cn";

const alertVariants = cva("flex gap-3 rounded-card border p-4 text-[0.9375rem] leading-relaxed", {
  variants: {
    tone: {
      info: "border-sky/30 bg-sky-soft text-sky-ink",
      success: "border-success/30 bg-success-soft text-success-ink",
      warning: "border-warning/35 bg-warning-soft text-warning-ink",
      error: "border-error/35 bg-error-soft text-error-ink",
      /** Reserved for urgent-help messaging. */
      urgent: "border-urgent/35 bg-urgent-soft text-urgent-ink",
    },
  },
  defaultVariants: { tone: "info" },
});

const icons = { info: Info, success: CheckCircle2, warning: AlertTriangle, error: XCircle, urgent: LifeBuoy } as const;

export type AlertProps = Omit<HTMLAttributes<HTMLDivElement>, "title"> &
  VariantProps<typeof alertVariants> & { title?: ReactNode; icon?: ReactNode };

export function Alert({ tone = "info", title, icon, className, children, role, ...props }: AlertProps) {
  const resolvedTone = tone ?? "info";
  const Icon = icons[resolvedTone];
  // Errors interrupt; everything else is polite.
  const resolvedRole = role ?? (resolvedTone === "error" ? "alert" : "status");
  return (
    <div role={resolvedRole} className={cn(alertVariants({ tone }), className)} {...props}>
      <span className="mt-0.5 shrink-0 [&_svg]:size-5" aria-hidden="true">
        {icon ?? <Icon />}
      </span>
      <div className="min-w-0 flex-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div className={cn(title && "mt-1", "[&_a]:font-semibold [&_a]:underline [&_a]:underline-offset-2")}>{children}</div> : null}
      </div>
    </div>
  );
}
