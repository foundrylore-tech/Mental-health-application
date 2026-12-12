"use client";

import * as ToastPrimitive from "@radix-ui/react-toast";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

type ToastTone = "info" | "success" | "error";

export type ToastOptions = {
  title: string;
  description?: string;
  tone?: ToastTone;
  /** Milliseconds. Defaults to 6000 so slower readers have time. */
  duration?: number;
};

type ToastItem = ToastOptions & { id: number };

const ToastContext = createContext<{ toast: (options: ToastOptions) => void } | null>(null);

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast must be used inside <ToastProvider>");
  return context;
}

const toneStyles: Record<ToastTone, { icon: typeof Info; className: string }> = {
  info: { icon: Info, className: "text-sky" },
  success: { icon: CheckCircle2, className: "text-success" },
  error: { icon: AlertCircle, className: "text-error" },
};

let nextId = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const toast = useCallback((options: ToastOptions) => {
    nextId += 1;
    const id = nextId;
    setItems((current) => [...current.slice(-2), { ...options, id }]);
  }, []);

  const value = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      <ToastPrimitive.Provider swipeDirection="down" label="Notifications">
        {children}
        {items.map((item) => {
          const tone = item.tone ?? "info";
          const { icon: Icon, className } = toneStyles[tone];
          return (
            <ToastPrimitive.Root
              key={item.id}
              type={tone === "error" ? "foreground" : "background"}
              duration={item.duration ?? 6000}
              onOpenChange={(open) => {
                if (!open) setItems((current) => current.filter((entry) => entry.id !== item.id));
              }}
              className={cn(
                "flex items-start gap-3 rounded-card border border-line bg-raised p-4 pr-2 text-ink shadow-lift",
                "data-[state=open]:animate-toast-in data-[state=closed]:animate-toast-out",
              )}
            >
              <Icon className={cn("mt-0.5 size-5 shrink-0", className)} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <ToastPrimitive.Title className="font-semibold">{item.title}</ToastPrimitive.Title>
                {item.description ? (
                  <ToastPrimitive.Description className="mt-0.5 text-sm text-ink-soft">
                    {item.description}
                  </ToastPrimitive.Description>
                ) : null}
              </div>
              <ToastPrimitive.Close
                aria-label="Dismiss notification"
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-ink-soft hover:bg-sunken hover:text-ink"
              >
                <X className="size-4" aria-hidden="true" />
              </ToastPrimitive.Close>
            </ToastPrimitive.Root>
          );
        })}
        {/* Sits above the mobile bottom navigation + safe area. */}
        <ToastPrimitive.Viewport className="fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-[60] mx-auto flex w-full max-w-md flex-col gap-2 px-4 outline-none lg:bottom-6" />
      </ToastPrimitive.Provider>
    </ToastContext.Provider>
  );
}
