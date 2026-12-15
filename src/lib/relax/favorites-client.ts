"use client";

import { isValidActivityId } from "@/lib/relax/catalog";

const RECENT_SESSION_KEY = "kalma-recent-activity-ids-v1";
const MAX_RECENT = 4;

export function recordSessionActivityView(activityId: string): void {
  if (typeof window === "undefined" || !isValidActivityId(activityId)) return;
  try {
    const raw = window.sessionStorage.getItem(RECENT_SESSION_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    const list = Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string" && isValidActivityId(item))
      : [];
    const next = [activityId, ...list.filter((id) => id !== activityId)].slice(0, MAX_RECENT);
    window.sessionStorage.setItem(RECENT_SESSION_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage unavailability
  }
}

export function readSessionActivityViews(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(RECENT_SESSION_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string" && isValidActivityId(item))
      : [];
  } catch {
    return [];
  }
}

export async function fetchFavoriteIds(): Promise<{ ok: boolean; ids: string[]; error?: string }> {
  try {
    const res = await fetch("/api/activities/favorites", { cache: "no-store" });
    const data = (await res.json().catch(() => ({}))) as {
      favoriteIds?: string[];
      error?: string;
    };
    if (!res.ok) {
      return { ok: false, ids: [], error: data.error || "Could not load saved favorites." };
    }
    return {
      ok: true,
      ids: Array.isArray(data.favoriteIds) ? data.favoriteIds : [],
    };
  } catch {
    return { ok: false, ids: [], error: "Could not load saved favorites." };
  }
}

export async function setActivityFavorite(
  activityId: string,
  favorite: boolean,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = favorite
      ? await fetch("/api/activities/favorites", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ activityId }),
        })
      : await fetch(`/api/activities/favorites?activityId=${encodeURIComponent(activityId)}`, {
          method: "DELETE",
        });

    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      return { ok: false, error: data.error || "Unable to update favorite right now." };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Network error while updating favorite." };
  }
}
