"use client";

import { useSyncExternalStore } from "react";

const subscribeNoop = () => () => {};

function formatUtcFallback(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatClientLocal(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function LocalTimestamp({ iso, className }: { iso: string; className?: string }) {
  const formatted = useSyncExternalStore(
    subscribeNoop,
    () => formatClientLocal(iso),
    () => formatUtcFallback(iso),
  );

  return (
    <time dateTime={iso} className={className}>
      {formatted}
    </time>
  );
}
