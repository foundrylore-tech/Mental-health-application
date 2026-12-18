"use client";

import { useCallback, useEffect, useState } from "react";
import { MoodCheckin, getMoodChoice, moodChoices, type SavedMoodEntry } from "@/components/app/mood-checkin";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import type { MoodValue } from "@/db/modules/mood-entries";
import { cn } from "@/lib/cn";
import { getResponseErrorMessage } from "@/lib/http-error";

const PAGE_SIZE = 25;
const RANGES = [7, 30, 90] as const;

export default function MoodPage() {
  const [days, setDays] = useState<(typeof RANGES)[number]>(7);
  const [entries, setEntries] = useState<SavedMoodEntry[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState("");
  const [deletingId, setDeletingId] = useState("");
  const [editingId, setEditingId] = useState("");
  const [editMood, setEditMood] = useState<MoodValue>("okay");
  const [savingEdit, setSavingEdit] = useState(false);

  const fetchEntries = useCallback(async (offset: number) => {
    const r = await fetch(`/api/mood-entries?days=${days}&limit=${PAGE_SIZE + 1}&offset=${offset}`);
    const d = (await r.json().catch(() => ({}))) as { entries?: SavedMoodEntry[]; error?: string };
    if (!r.ok || !Array.isArray(d.entries)) {
      throw new Error(getResponseErrorMessage(r, d, "Your history could not be loaded. Please try again."));
    }
    const more = d.entries.length > PAGE_SIZE;
    const pageItems = more ? d.entries.slice(0, PAGE_SIZE) : d.entries;
    return { pageItems, more };
  }, [days]);

  const load = useCallback(async (offset = 0, append = false) => {
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError("");
    try {
      const { pageItems, more } = await fetchEntries(offset);
      setHasMore(more);
      setEntries((prev) => (append ? [...prev, ...pageItems] : pageItems));
    } catch (e) {
      setError(e instanceof Error ? e.message : "A connection issue occurred.");
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [fetchEntries]);

  useEffect(() => {
    let cancelled = false;
    fetchEntries(0)
      .then(({ pageItems, more }) => {
        if (cancelled) return;
        setHasMore(more);
        setEntries(pageItems);
        setError("");
      })
      .catch((e) => {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : "A connection issue occurred.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchEntries]);

  async function saveCorrection(id: string) {
    if (savingEdit) return;
    setSavingEdit(true);
    setError("");
    setFeedback("");
    try {
      const r = await fetch("/api/mood-entries", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, mood: editMood }),
      });
      const d = (await r.json().catch(() => ({}))) as { error?: string; entry?: SavedMoodEntry };
      if (!r.ok || !d.entry) {
        throw new Error(getResponseErrorMessage(r, d, "Could not update this check-in."));
      }
      setEntries((prev) => prev.map((item) => (item.id === id ? d.entry! : item)));
      setEditingId("");
      setFeedback("Check-in updated.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update this check-in.");
    } finally {
      setSavingEdit(false);
    }
  }

  async function remove(id: string) {
    if (deletingId) return;
    setDeletingId(id);
    setError("");
    setFeedback("");
    try {
      const r = await fetch(`/api/mood-entries?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const d = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok && r.status !== 404) {
        throw new Error(getResponseErrorMessage(r, d, "Could not delete this check-in."));
      }
      setConfirmDeleteId("");
      setEntries((prev) => prev.filter((item) => item.id !== id));
      setFeedback("Check-in removed.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete this check-in.");
    } finally {
      setDeletingId("");
    }
  }

  // Chronological slice (up to 20 most recent in range) for the gentle visual chart
  const chartEntries = [...entries].slice(0, 20).reverse();

  return (
    <div className="mx-auto w-full max-w-[808px]">
      <PageHeader
        eyebrow="Your personal record"
        title="Mood history"
        description="This is a private view of the moods you chose to record—not a clinical assessment."
      />

      <div className="grid gap-6">
        <MoodCheckin
          onSaved={(entry) => {
            setEntries((prev) => [entry, ...prev]);
            setFeedback("New check-in added to your history.");
          }}
        />

        <Card as="section" aria-labelledby="history-heading">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle as="h2" id="history-heading">
                Your check-ins
              </CardTitle>
              <CardDescription className="mt-1">
                Recorded selections only. No trend here diagnoses or predicts anything.
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="History range">
              {RANGES.map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={days === n}
                  onClick={() => {
                    if (days !== n) {
                      setLoading(true);
                      setError("");
                      setDays(n);
                    }
                  }}
                  className={cn(
                    "min-h-11 rounded-control border px-4 text-sm font-medium transition-colors",
                    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
                    days === n
                      ? "border-primary bg-primary-soft text-primary-ink"
                      : "border-line-strong/50 bg-canvas text-ink-soft hover:bg-sunken",
                  )}
                >
                  {n} days
                </button>
              ))}
            </div>
          </div>

          {feedback && (
            <p role="status" className="mt-4 rounded-control bg-primary-soft px-3.5 py-2.5 text-sm text-primary-ink">
              {feedback}
            </p>
          )}

          {loading ? (
            <p className="py-8 text-ink-soft" role="status">
              Loading your history…
            </p>
          ) : error ? (
            <Alert tone="error" title="Could not load mood history" className="mt-5">
              <p>{error}</p>
              <Button size="sm" variant="secondary" className="mt-3" onClick={() => void load(0, false)}>
                Try again
              </Button>
            </Alert>
          ) : entries.length === 0 ? (
            <div className="py-8 text-ink-soft">
              <p className="font-medium text-ink">No check-ins in the last {days} days.</p>
              <p className="mt-1 text-sm">You can check in above whenever it feels helpful—there is no daily requirement.</p>
            </div>
          ) : (
            <>
              {/* Gentle unobtrusive mood chart */}
              <div className="mt-6 rounded-control border border-line bg-canvas p-4" aria-labelledby="chart-caption">
                <p id="chart-caption" className="text-xs font-medium text-ink-soft">
                  Recent selections ({chartEntries.length} shown, oldest to newest) — self-recorded only
                </p>
                <div
                  role="img"
                  aria-label={`Mood chart showing ${chartEntries.length} recorded selections over the last ${days} days`}
                  className="mt-4 flex h-28 items-end gap-1.5 sm:gap-2"
                >
                  {chartEntries.map((item) => {
                    const meta = getMoodChoice(item.mood);
                    const level = meta?.level ?? 3;
                    const heightPct = level * 18 + 10;
                    return (
                      <div key={`bar-${item.id}`} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
                        <span
                          title={`${meta?.label ?? item.mood} · ${new Date(item.createdAt).toLocaleString()}`}
                          className={cn("w-full max-w-6 rounded-t-md transition-all", meta?.dotClass ?? "bg-primary")}
                          style={{ height: `${heightPct}%` }}
                        />
                      </div>
                    );
                  })}
                </div>
                <div className="mt-2 flex justify-between text-[11px] text-ink-faint" aria-hidden="true">
                  <span>{new Date(chartEntries[0].createdAt).toLocaleDateString()}</span>
                  <span>{new Date(chartEntries[chartEntries.length - 1].createdAt).toLocaleDateString()}</span>
                </div>
              </div>

              {/* Accessible text alternative to the chart */}
              <ol className="sr-only">
                {entries.map((e) => (
                  <li key={`text-${e.id}`}>
                    {getMoodChoice(e.mood)?.label ?? e.mood} recorded {new Date(e.createdAt).toLocaleString()}
                  </li>
                ))}
              </ol>

              {/* Individual entries with edit & delete controls */}
              <div className="mt-6 space-y-3" aria-label="Mood timeline">
                {entries.map((e) => {
                  const meta = getMoodChoice(e.mood);
                  const Icon = meta?.Icon;
                  const isEditing = editingId === e.id;
                  const isConfirmingDelete = confirmDeleteId === e.id;

                  return (
                    <article key={e.id} className="rounded-control border border-line bg-canvas p-4">
                      <div className="flex flex-wrap items-center gap-3">
                        <span
                          className={cn(
                            "inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-surface text-ink-soft",
                          )}
                          aria-hidden="true"
                        >
                          {Icon ? <Icon className="size-4" /> : <span className="size-2.5 rounded-full bg-primary" />}
                        </span>
                        <span className="font-semibold text-ink">{meta?.label ?? e.mood}</span>
                        <time className="text-sm text-ink-faint sm:ml-auto" dateTime={e.createdAt}>
                          {new Date(e.createdAt).toLocaleString()}
                        </time>
                      </div>

                      {isEditing ? (
                        <div className="mt-3 border-t border-line pt-3">
                          <p className="text-sm font-medium text-ink">Update mood selection (original time stays unchanged):</p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {moodChoices.map((choice) => (
                              <button
                                key={choice.value}
                                type="button"
                                aria-pressed={editMood === choice.value}
                                onClick={() => setEditMood(choice.value)}
                                className={cn(
                                  "min-h-11 rounded-control border px-3 text-xs font-medium transition-colors",
                                  editMood === choice.value
                                    ? choice.selectedClass
                                    : "border-line-strong/50 bg-surface text-ink-soft hover:bg-sunken",
                                )}
                              >
                                {choice.label}
                              </button>
                            ))}
                          </div>
                          <div className="mt-3 flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              disabled={savingEdit}
                              onClick={() => void saveCorrection(e.id)}
                            >
                              {savingEdit ? "Saving…" : "Save change"}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={savingEdit}
                              onClick={() => setEditingId("")}
                            >
                              Cancel
                            </Button>
                          </div>
                        </div>
                      ) : isConfirmingDelete ? (
                        <div className="mt-3 border-t border-line pt-3 text-sm">
                          <p className="text-ink">Delete this check-in? This cannot be undone.</p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              variant="urgent"
                              disabled={deletingId === e.id}
                              onClick={() => void remove(e.id)}
                            >
                              {deletingId === e.id ? "Deleting…" : "Delete"}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={deletingId === e.id}
                              onClick={() => setConfirmDeleteId("")}
                            >
                              Keep
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="mt-2 flex flex-wrap gap-4 text-sm">
                          <button
                            type="button"
                            className="inline-flex min-h-11 items-center text-ink-soft underline underline-offset-4 hover:text-ink"
                            onClick={() => {
                              setConfirmDeleteId("");
                              setEditingId(e.id);
                              setEditMood(e.mood);
                            }}
                          >
                            Edit selection
                          </button>
                          <button
                            type="button"
                            className="inline-flex min-h-11 items-center text-ink-soft underline underline-offset-4 hover:text-ink"
                            onClick={() => {
                              setEditingId("");
                              setConfirmDeleteId(e.id);
                            }}
                          >
                            Delete entry
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>

              {hasMore && (
                <div className="mt-5">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={loadingMore}
                    onClick={() => void load(entries.length, true)}
                  >
                    {loadingMore ? "Loading…" : "Show older check-ins"}
                  </Button>
                </div>
              )}
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
