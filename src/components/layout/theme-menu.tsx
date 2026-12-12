"use client";

import { Check, Laptop, Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import { IconButton } from "@/components/ui/icon-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/cn";
import {
  getServerThemePreference,
  getThemePreference,
  setThemePreference,
  subscribeTheme,
  toggleTheme,
  type ThemePreference,
} from "@/lib/theme";

const options: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "Match my device", icon: Laptop },
];

export function useThemePreference() {
  return useSyncExternalStore(subscribeTheme, getThemePreference, getServerThemePreference);
}

/** Simple light/dark flip. Icons swap with CSS so there is no hydration mismatch. */
export function ThemeToggle({ className }: { className?: string }) {
  return (
    <IconButton label="Switch between light and dark theme" onClick={toggleTheme} className={className}>
      <Moon className="dark:hidden" aria-hidden="true" />
      <Sun className="hidden dark:block" aria-hidden="true" />
    </IconButton>
  );
}

/** Menu with all three choices: light, dark, or follow the device. */
export function ThemeMenu({ className }: { className?: string }) {
  const preference = useThemePreference();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton label="Appearance" className={className}>
          <Moon className="dark:hidden" aria-hidden="true" />
          <Sun className="hidden dark:block" aria-hidden="true" />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuLabel>Appearance</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={preference} onValueChange={(value) => setThemePreference(value as ThemePreference)}>
          {options.map(({ value, label, icon: Icon }) => (
            <DropdownMenuRadioItem key={value} value={value}>
              <Icon aria-hidden="true" />
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Three-option segmented selector for settings pages. Native radios = full keyboard support. */
export function ThemeSelector() {
  const preference = useThemePreference();

  return (
    <fieldset>
      <legend className="sr-only">Theme</legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {options.map(({ value, label, icon: Icon }) => {
          const selected = preference === value;
          return (
            <label
              key={value}
              className={cn(
                "relative flex min-h-14 cursor-pointer items-center gap-3 rounded-control border px-4 text-[0.9375rem] font-medium transition-colors",
                "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus",
                selected ? "border-primary bg-primary-soft text-primary-ink" : "border-line-strong/50 bg-surface text-ink hover:bg-sunken",
              )}
            >
              <input
                type="radio"
                name="theme"
                value={value}
                checked={selected}
                onChange={() => setThemePreference(value)}
                className="sr-only"
              />
              <Icon className="size-5 shrink-0" aria-hidden="true" />
              <span className="flex-1">{label}</span>
              {selected ? <Check className="size-4" aria-hidden="true" /> : null}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
