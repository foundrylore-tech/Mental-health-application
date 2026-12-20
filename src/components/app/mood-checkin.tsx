"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import { getResponseErrorMessage } from "@/lib/http-error";
import { getMoodChoice, moodChoices } from "@/lib/mood-choices";
import type { MoodValue } from "@/db/modules/mood-entries";

export { getMoodChoice, moodChoices };

export type SavedMoodEntry = {
  id: string;
  mood: MoodValue;
  createdAt: string;
  updatedAt?: string;
};

export function MoodCheckin({ onSaved }: { onSaved?: (entry: SavedMoodEntry) => void }) {
  const router = useRouter();
  const [selected, setSelected] = useState<MoodValue | "">("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [savedMood, setSavedMood] = useState<MoodValue | "">("");
  const submittingRef = useRef(false);

  async function submit() {
    if (!selected || busy || submittingRef.current) return;
    submittingRef.current = true;
    setBusy(true);
    setMessage("");
    try {
      const r = await fetch("/api/mood-entries", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mood: selected }),
      });
      const d = (await r.json().catch(() => ({}))) as { error?: string; entry?: SavedMoodEntry };
      if (!r.ok) throw new Error(getResponseErrorMessage(r, d, "Please try again."));
      setSavedMood(selected);
      setMessage("Your check-in has been saved privately.");
      if (d.entry) onSaved?.(d.entry);
      router.refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Connection issue. Please try again.");
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  }

  const saved = moodChoices.find((m) => m.value === savedMood);

  return (
    <Card as="section" aria-labelledby="checkin-heading">
      <CardHeader className="mb-4">
        <CardTitle as="h2" id="checkin-heading">
          How are you feeling right now?
        </CardTitle>
        <CardDescription>No wrong answers, and no need to check in every day.</CardDescription>
      </CardHeader>

      {saved ? (
        <div className="rounded-control bg-primary-soft p-4" role="status">
          <p className="font-semibold text-primary-ink">Check-in saved: {saved.label}</p>
          <p className="mt-1 text-sm text-primary-ink">Thank you for checking in with yourself.</p>
          {savedMood === "really-hard" && (
            <p className="mt-3 text-sm text-primary-ink">
              <Link className="font-medium underline underline-offset-4" href="/support">
                Explore support options
              </Link>{" "}
              if that would feel helpful.
            </p>
          )}
          <Button
            className="mt-3"
            variant="ghost"
            size="sm"
            onClick={() => {
              setSavedMood("");
              setSelected("");
              setMessage("");
            }}
          >
            Check in again
          </Button>
        </div>
      ) : (
        <>
          <fieldset disabled={busy} className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <legend className="sr-only">Choose one mood</legend>
            {moodChoices.map(({ value, label, Icon, selectedClass }) => (
              <button
                key={value}
                type="button"
                aria-pressed={selected === value}
                onClick={() => {
                  setSelected(value);
                  setMessage("");
                }}
                className={cn(
                  "flex min-h-[76px] flex-col items-center justify-center gap-2 rounded-control border px-2 py-2.5 text-center text-xs font-medium transition-colors sm:px-1 sm:text-sm",
                  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
                  selected === value
                    ? cn(selectedClass, "ring-2 ring-current ring-offset-1 ring-offset-surface font-semibold")
                    : "border-line-strong bg-canvas text-ink-soft hover:bg-sunken",
                )}
              >
                <Icon aria-hidden="true" className="size-6 shrink-0" />
                <span>{label}</span>
              </button>
            ))}
          </fieldset>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button disabled={!selected || busy} className="w-full sm:w-auto" onClick={() => void submit()}>
              {busy ? "Saving…" : "Confirm check-in"}
            </Button>
            {message && !saved && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={!selected || busy}
                onClick={() => void submit()}
              >
                Try again
              </Button>
            )}
          </div>

          {message && (
            <p role="alert" className="mt-3 text-sm text-error-ink">
              {message}
            </p>
          )}
        </>
      )}

      <p className="mt-4 text-xs text-ink-faint">
        Your mood is private to you. Calma is not an emergency monitoring service.
      </p>
    </Card>
  );
}
