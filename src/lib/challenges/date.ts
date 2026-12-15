import { DAILY_CHALLENGES, type DailyChallenge } from "@/lib/relax/catalog";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIanaTimeZone(timeZone: unknown): timeZone is string {
  if (typeof timeZone !== "string") return false;
  const trimmed = timeZone.trim();
  if (trimmed.length < 1 || trimmed.length > 64 || !/^[A-Za-z0-9_/+.-]+$/.test(trimmed)) {
    return false;
  }
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: trimmed }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function resolveLocalDateString(timeZone: string, now: Date = new Date()): string {
  if (!isValidIanaTimeZone(timeZone)) {
    throw new Error("Invalid timezone identifier.");
  }

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timeZone.trim(),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  const iso = `${year}-${month}-${day}`;
  if (!DATE_RE.test(iso)) {
    throw new Error("Could not compute local calendar date.");
  }
  return iso;
}

export function hashDateString(dateStr: string): number {
  let hash = 2166136261;
  for (let i = 0; i < dateStr.length; i += 1) {
    hash ^= dateStr.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function getFeaturedChallengeForDate(dateStr: string): DailyChallenge {
  const index = hashDateString(dateStr) % DAILY_CHALLENGES.length;
  return DAILY_CHALLENGES[index];
}

export function getGentleAlternativeChallenges(featuredId: string): DailyChallenge[] {
  return DAILY_CHALLENGES.filter((c) => c.id !== featuredId);
}
