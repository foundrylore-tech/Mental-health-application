"use client";

import { GuardedLink } from "./navigation-guard";
import { cn } from "@/lib/cn";

export function LanternMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" className={cn("size-8", className)}>
      <path d="M16 2.75v3" stroke="var(--color-ink-soft)" strokeWidth="1.75" strokeLinecap="round" />
      <rect x="10.5" y="5.5" width="11" height="3.5" rx="1.75" fill="var(--color-primary)" />
      <rect x="7.5" y="8.5" width="17" height="17" rx="8.5" fill="var(--color-apricot-soft)" stroke="var(--color-apricot)" strokeWidth="1.5" />
      <path
        d="M16 12.2c2.1 2.1 3.2 3.7 3.2 5.5a3.2 3.2 0 0 1-6.4 0c0-1.1.5-2 1.2-2.8.2 1 .8 1.5 1.3 1.6-.3-1.6-.2-3 .7-4.3Z"
        fill="var(--color-apricot)"
      />
      <rect x="10.5" y="25" width="11" height="3.25" rx="1.6" fill="var(--color-primary)" />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <LanternMark />
      <span className="font-display text-[1.5rem] font-semibold leading-none tracking-tight text-ink">Kalma</span>
    </span>
  );
}

export function WordmarkLink({ href = "/", className }: { href?: string; className?: string }) {
  return (
    <GuardedLink href={href} aria-label="Kalma — home" className={cn("inline-flex min-h-11 items-center rounded-control", className)}>
      <Wordmark />
    </GuardedLink>
  );
}
