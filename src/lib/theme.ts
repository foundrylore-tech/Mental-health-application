"use client";

/**
 * Tiny theme store.
 * - Preference: "light" | "dark" | "system" (persisted in localStorage).
 * - The pre-paint script in `theme-script.ts` applies the class before React
 *   hydrates, so there is no flash. This module keeps things in sync afterwards.
 */

export type ThemePreference = "light" | "dark" | "system";

export const THEME_STORAGE_KEY = "kalma-theme";

const DARK_QUERY = "(prefers-color-scheme: dark)";
const listeners = new Set<() => void>();

function isPreference(value: unknown): value is ThemePreference {
  return value === "light" || value === "dark" || value === "system";
}

export function getThemePreference(): ThemePreference {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (isPreference(stored)) return stored;
  } catch {
    // Storage can be unavailable (private mode, blocked cookies). Fall back to system.
  }
  return "system";
}

export function getServerThemePreference(): ThemePreference {
  return "system";
}

function applyTheme(preference: ThemePreference) {
  const dark = preference === "dark" || (preference === "system" && window.matchMedia(DARK_QUERY).matches);
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  root.style.colorScheme = dark ? "dark" : "light";
}

function emit() {
  listeners.forEach((listener) => listener());
}

export function setThemePreference(preference: ThemePreference) {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Non-fatal: the choice still applies for this page view.
  }
  applyTheme(preference);
  emit();
}

/** Flip between light and dark based on what is currently displayed. */
export function toggleTheme() {
  const isDark = document.documentElement.classList.contains("dark");
  setThemePreference(isDark ? "light" : "dark");
}

export function subscribeTheme(callback: () => void) {
  listeners.add(callback);
  const media = window.matchMedia(DARK_QUERY);
  const onSystemChange = () => {
    if (getThemePreference() === "system") applyTheme("system");
    callback();
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY) {
      applyTheme(getThemePreference());
      callback();
    }
  };
  media.addEventListener("change", onSystemChange);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(callback);
    media.removeEventListener("change", onSystemChange);
    window.removeEventListener("storage", onStorage);
  };
}
