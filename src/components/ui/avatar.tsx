import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

const avatarVariants = cva("inline-flex shrink-0 items-center justify-center rounded-full font-semibold select-none", {
  variants: {
    size: { sm: "size-8 text-xs", md: "size-10 text-sm", lg: "size-14 text-lg" },
    tone: {
      primary: "bg-primary-soft text-primary-ink",
      lavender: "bg-lavender-soft text-lavender-ink",
      apricot: "bg-apricot-soft text-apricot-ink",
      sky: "bg-sky-soft text-sky-ink",
      moss: "bg-moss-soft text-moss-ink",
    },
  },
  defaultVariants: { size: "md", tone: "primary" },
});

export type AvatarProps = Omit<HTMLAttributes<HTMLSpanElement>, "children"> &
  VariantProps<typeof avatarVariants> & {
    /** Pseudonym or display name. Only initials are rendered — no photos by design. */
    name: string;
    /** Set when the name is already shown beside the avatar, to avoid double announcements. */
    decorative?: boolean;
  };

export function Avatar({ name, size, tone, decorative = false, className, ...props }: AvatarProps) {
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join("") || "?";

  return (
    <span
      className={cn(avatarVariants({ size, tone }), className)}
      {...(decorative ? { "aria-hidden": true } : { role: "img", "aria-label": name })}
      {...props}
    >
      {initials}
    </span>
  );
}
