"use client";

import { Eye, EyeOff, ShieldAlert } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

export type ContentWarningProps = {
  /** Plain-language description of what the content contains, e.g. "Mentions of self-harm". */
  label: string;
  children: ReactNode;
  className?: string;
};

/**
 * Hides sensitive content behind an explicit choice. While hidden, the content
 * is not rendered at all, so screen readers and search never expose it by accident.
 */
export function ContentWarning({ label, children, className }: ContentWarningProps) {
  const [revealed, setRevealed] = useState(false);
  const regionId = useId();

  return (
    <div className={cn("rounded-card border border-line bg-sunken p-4", className)}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-warning-soft text-warning-ink">
          <ShieldAlert className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-ink">Content warning</p>
          <p className="text-sm text-ink-soft">{label}</p>
        </div>
        <button
          type="button"
          aria-expanded={revealed}
          aria-controls={regionId}
          onClick={() => setRevealed((value) => !value)}
          className="inline-flex min-h-11 items-center gap-2 rounded-control border border-line-strong/60 bg-surface px-4 text-sm font-medium text-ink hover:bg-sunken"
        >
          {revealed ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
          {revealed ? "Hide again" : "Show anyway"}
        </button>
      </div>
      <div id={regionId} className={cn(revealed && "mt-4 border-t border-line pt-4 text-ink")}>
        {revealed ? children : null}
      </div>
    </div>
  );
}
