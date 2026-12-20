"use client";

import { GuardedLink } from "./navigation-guard";
import { cn } from "@/lib/cn";

export function CalmaMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" className={cn("size-8 sm:size-9", className)}>
      <path d="M37.5 10.8a18.4 18.4 0 1 0 0 26.4" stroke="var(--color-primary)" strokeWidth="7.5" strokeLinecap="round" />
      <circle cx="26.5" cy="18.5" r="6.25" fill="var(--color-sunrise)" />
      <path d="M8 31c11-17 21 4 37-10-5 14-17 15-25 11-5-2.5-8-3-12-1Z" fill="var(--color-wave)" />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <CalmaMark />
      <span className="font-display text-[1.375rem] sm:text-[1.5rem] font-semibold leading-none tracking-tight text-primary-ink">Calma</span>
    </span>
  );
}

export function WordmarkLink({ href = "/", className }: { href?: string; className?: string }) {
  return (
    <GuardedLink href={href} aria-label="Calma — home" className={cn("inline-flex min-h-11 items-center rounded-control", className)}>
      <Wordmark />
    </GuardedLink>
  );
}
