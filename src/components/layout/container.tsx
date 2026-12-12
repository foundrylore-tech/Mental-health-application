import type { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

/** Max app width ≈1120px; `narrow` is the ≈672px reading column. */
export function Container({
  narrow = false,
  className,
  ...props
}: HTMLAttributes<HTMLDivElement> & { narrow?: boolean }) {
  return (
    <div
      className={cn("mx-auto w-full px-4 sm:px-6 lg:px-8", narrow ? "max-w-[calc(672px+4rem)]" : "max-w-[1120px]", className)}
      {...props}
    />
  );
}
