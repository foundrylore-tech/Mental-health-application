import { cva, type VariantProps } from "class-variance-authority";
import type { ButtonHTMLAttributes, Ref } from "react";
import { cn } from "@/lib/cn";

export const iconButtonVariants = cva(
  [
    "inline-flex shrink-0 items-center justify-center rounded-full transition-colors duration-150",
    "active:scale-95 disabled:pointer-events-none disabled:opacity-55 [&_svg]:size-5",
  ],
  {
    variants: {
      variant: {
        ghost: "text-ink-soft hover:bg-sunken hover:text-ink",
        soft: "bg-sunken text-ink hover:bg-line",
        outline: "border border-line-strong/60 bg-surface text-ink hover:bg-sunken",
      },
      size: {
        md: "size-11", // 44px minimum touch target
        lg: "size-12",
      },
    },
    defaultVariants: { variant: "ghost", size: "md" },
  },
);

export type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label"> &
  VariantProps<typeof iconButtonVariants> & {
    /** Required: icon-only controls need an accessible name. */
    label: string;
    ref?: Ref<HTMLButtonElement>;
  };

export function IconButton({ label, className, variant, size, type = "button", children, ...props }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cn(iconButtonVariants({ variant, size }), className)}
      {...props}
    >
      {children}
    </button>
  );
}
