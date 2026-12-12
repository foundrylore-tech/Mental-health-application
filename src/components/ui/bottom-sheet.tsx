"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";

export const BottomSheet = DialogPrimitive.Root;
export const BottomSheetTrigger = DialogPrimitive.Trigger;
export const BottomSheetClose = DialogPrimitive.Close;

export type BottomSheetContentProps = Omit<ComponentProps<typeof DialogPrimitive.Content>, "title"> & {
  title: ReactNode;
  description?: ReactNode;
};

/**
 * Sheet anchored to the bottom edge: full width on phones, a centered
 * panel on larger screens. Scrolls internally, respects the safe area,
 * and is a real modal dialog (focus trap, Esc, overlay click to close).
 */
export function BottomSheetContent({ title, description, className, children, ...props }: BottomSheetContentProps) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-overlay data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in" />
      <DialogPrimitive.Content
        {...(description ? {} : { "aria-describedby": undefined })}
        className={cn(
          "fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92dvh] w-full max-w-xl flex-col",
          "rounded-t-sheet border border-b-0 border-line bg-raised text-ink shadow-sheet",
          "data-[state=closed]:animate-sheet-out data-[state=open]:animate-sheet-in",
          className,
        )}
        {...props}
      >
        <div className="relative shrink-0 px-5 pb-3 pt-3 sm:px-6">
          <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-line-strong/50" aria-hidden="true" />
          <DialogPrimitive.Title className="pr-12 font-display text-h2 font-medium">{title}</DialogPrimitive.Title>
          {description ? (
            <DialogPrimitive.Description className="mt-1.5 text-ink-soft">{description}</DialogPrimitive.Description>
          ) : null}
          <DialogPrimitive.Close
            aria-label="Close"
            className="absolute right-3 top-4 inline-flex size-11 items-center justify-center rounded-full text-ink-soft transition-colors hover:bg-sunken hover:text-ink"
          >
            <X className="size-5" aria-hidden="true" />
          </DialogPrimitive.Close>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6 pb-safe sm:px-6">{children}</div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
