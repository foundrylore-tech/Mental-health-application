import { Check } from "lucide-react";
import type { ButtonHTMLAttributes, Ref } from "react";
import { cn } from "@/lib/cn";

export type ChipProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-pressed"> & {
  /** Toggle state. A chip is always a real toggle button, so state is announced. */
  selected: boolean;
  ref?: Ref<HTMLButtonElement>;
};

/** Selectable filter / topic chip. Min 44px tall for comfortable touch. */
export function Chip({ selected, className, children, type = "button", ...props }: ChipProps) {
  return (
    <button
      type={type}
      aria-pressed={selected}
      className={cn(
        "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-4 text-sm font-medium transition-colors duration-150",
        "disabled:pointer-events-none disabled:opacity-55",
        selected
          ? "border-primary bg-primary-soft text-primary-ink"
          : "border-line-strong/60 bg-surface text-ink-soft hover:bg-sunken hover:text-ink",
        className,
      )}
      {...props}
    >
      {selected ? <Check className="size-4" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}
