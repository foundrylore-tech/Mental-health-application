"use client";

import { AlertCircle, Cloud, CloudRain, CloudSun, Sparkles, Sun, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/cn";

type Mood = { value: string; label: string; icon: LucideIcon; reply: string };

const moods: Mood[] = [
  { value: "really-hard", label: "Really hard", icon: CloudRain, reply: "That sounds really heavy, and thank you for being honest. You don't have to carry it alone." },
  { value: "low", label: "Low", icon: Cloud, reply: "Low days are real days. Be gentle with yourself today." },
  { value: "okay", label: "Okay", icon: CloudSun, reply: "Okay is a perfectly good place to be." },
  { value: "good", label: "Good", icon: Sun, reply: "It's nice to hear there's some light today." },
  { value: "great", label: "Great", icon: Sparkles, reply: "Wonderful. Notice what's helping and hold onto it." },
];

/**
 * Mood check-in (PREVIEW). Selection lives in local component state only.
 * Nothing is stored or sent anywhere in Phase 2.
 */
export function MoodCheckin() {
  const [selected, setSelected] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();

  const current = moods.find((mood) => mood.value === selected);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!current) {
      setError("Choose the option that feels closest to how you are right now.");
      return;
    }
    setError(null);
    setSubmitted(true);
    toast({
      title: "Preview only",
      description: "Check-ins will be saved once accounts arrive. Nothing was stored.",
      tone: "info",
    });
  }

  return (
    <Card as="section" aria-labelledby="checkin-heading">
      <CardHeader className="mb-5">
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle as="h2" id="checkin-heading">
            Daily check-in
          </CardTitle>
          <Badge>Preview — not saved</Badge>
        </div>
        <CardDescription>There are no wrong answers. Just notice what&apos;s true right now.</CardDescription>
      </CardHeader>

      {submitted && current ? (
        <div className="flex flex-col gap-4" aria-live="polite">
          <div className="flex items-start gap-3 rounded-card bg-primary-soft p-4 text-primary-ink">
            <current.icon className="mt-0.5 size-6 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">You checked in: {current.label}</p>
              <p className="mt-1">{current.reply}</p>
            </div>
          </div>
          {current.value === "really-hard" ? (
            <Alert tone="info" title="If it feels like too much">
              Reaching out to someone can help. See <Link href="/support">support options</Link>, or use{" "}
              <strong>Need help now?</strong> at the top of the page.
            </Alert>
          ) : null}
          <div>
            <Button variant="ghost" size="sm" onClick={() => setSubmitted(false)}>
              Change my answer
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate>
          <fieldset aria-describedby={error ? "mood-error" : undefined}>
            <legend className="mb-3 text-base font-medium text-ink">How are you feeling right now?</legend>
            <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
              {moods.map(({ value, label, icon: Icon }) => {
                const isSelected = selected === value;
                return (
                  <label
                    key={value}
                    className={cn(
                      "flex min-h-[4.75rem] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-control border px-1 py-2 text-center text-xs font-medium leading-tight transition-colors sm:text-sm",
                      "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus",
                      isSelected
                        ? "border-primary bg-primary-soft text-primary-ink"
                        : "border-line-strong/50 bg-canvas text-ink-soft hover:bg-sunken hover:text-ink",
                    )}
                  >
                    <input
                      type="radio"
                      name="mood"
                      value={value}
                      checked={isSelected}
                      onChange={() => {
                        setSelected(value);
                        setError(null);
                      }}
                      className="sr-only"
                    />
                    <Icon className="size-6" strokeWidth={isSelected ? 2.25 : 1.75} aria-hidden="true" />
                    {label}
                  </label>
                );
              })}
            </div>
          </fieldset>
          {error ? (
            <p id="mood-error" role="alert" className="mt-3 flex items-start gap-1.5 text-sm font-medium text-error-ink">
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {error}
            </p>
          ) : null}
          <div className="mt-5">
            <Button type="submit" className="w-full sm:w-auto">
              Check in
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
