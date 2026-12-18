"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, BookHeart, Lock, Plus, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import { useNavigationGuard } from "@/components/layout/navigation-guard";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { cn } from "@/lib/cn";
import { getResponseErrorMessage } from "@/lib/http-error";
import { getLeaveDialogCopy, hasUnsavedJournalWork, type LeaveDestination } from "@/lib/navigation-guard";
import {
  createJournalAutosaveController,
  type JournalAutosaveState,
  type JournalEntryDetail,
  type JournalEntrySummary,
  type JournalSaveTransport,
} from "./journal-autosave";

const PAGE_SIZE = 15;

const OPTIONAL_PROMPTS = [
  "What has been on your mind today?",
  "What is something you wish you could tell someone?",
  "What made today a little easier?",
  "What do you need more of right now?",
  "What is one thing you want to let go of?",
] as const;

type WorkspaceMode = "list" | "view" | "edit";

function formatTimestamp(iso: string): string {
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

function wasEdited(createdAt: string, updatedAt: string): boolean {
  const c = new Date(createdAt).getTime();
  const u = new Date(updatedAt).getTime();
  return Number.isFinite(c) && Number.isFinite(u) && u - c > 1500;
}

function displayTitle(title: string): string {
  return title.trim().length > 0 ? title.trim() : "Untitled reflection";
}

function isValidJournalEntryPayload(value: unknown): value is JournalEntryDetail & { preview?: string } {
  if (!value || typeof value !== "object") return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.id === "string" &&
    entry.id.length > 0 &&
    typeof entry.title === "string" &&
    typeof entry.content === "string" &&
    typeof entry.createdAt === "string" &&
    typeof entry.updatedAt === "string"
  );
}

function createApiTransport(): JournalSaveTransport {
  return {
    async create({ title, content, clientRequestId }) {
      const response = await fetch("/api/journal-entries", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title,
          content,
          ...(clientRequestId ? { clientRequestId } : {}),
        }),
      });
      let data: {
        entry?: unknown;
        code?: string;
        error?: string;
      } | null = null;
      try {
        data = (await response.json()) as {
          entry?: unknown;
          code?: string;
          error?: string;
        };
      } catch {
        data = null;
      }

      if (response.ok) {
        if (data && isValidJournalEntryPayload(data.entry)) {
          return { kind: "ok", entry: data.entry };
        }
        return {
          kind: "error",
          message: "Unable to confirm the save right now. Retrying will safely check for duplicates.",
          retryable: true,
        };
      }

      if (response.status === 409 && data?.code === "CREATE_CONFLICT") {
        return {
          kind: "error",
          code: "CREATE_CONFLICT",
          message:
            data.error ||
            "A different reflection has already been saved for this request. Review your journal or start a new entry.",
          retryable: false,
        };
      }

      return {
        kind: "error",
        message: getResponseErrorMessage(response, data, "Unable to save. Please try again."),
        retryable: response.status >= 500 || response.status === 429,
      };
    },
    async update({ id, title, content, expectedUpdatedAt }) {
      const response = await fetch("/api/journal-entries", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, title, content, expectedUpdatedAt }),
      });
      let data: {
        entry?: unknown;
        latestEntry?: unknown;
        code?: string;
        error?: string;
      } | null = null;
      try {
        data = (await response.json()) as {
          entry?: unknown;
          latestEntry?: unknown;
          code?: string;
          error?: string;
        };
      } catch {
        data = null;
      }

      if (response.ok) {
        if (data && isValidJournalEntryPayload(data.entry)) {
          return { kind: "ok", entry: data.entry };
        }
        return {
          kind: "error",
          message: "Unable to confirm the save right now. Please try again.",
          retryable: true,
        };
      }

      if (response.status === 409 && data && isValidJournalEntryPayload(data.latestEntry)) {
        return {
          kind: "conflict",
          message:
            data.error ||
            "This entry was updated in another session. Review the newer saved version before overwriting.",
          latestEntry: data.latestEntry,
        };
      }
      return {
        kind: "error",
        message: getResponseErrorMessage(response, data, "Unable to save. Please try again."),
        retryable: response.status >= 500 || response.status === 429,
      };
    },
  };
}

export function JournalWorkspace({ encryptionConfigured }: { encryptionConfigured: boolean }) {
  const [mode, setMode] = useState<WorkspaceMode>("list");
  const [entries, setEntries] = useState<JournalEntrySummary[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingList, setLoadingList] = useState(encryptionConfigured);
  const [loadingMore, setLoadingMore] = useState(false);
  const [listError, setListError] = useState(
    encryptionConfigured ? "" : "Journal encryption is not configured on the server yet. Please contact support.",
  );
  const [listFeedback, setListFeedback] = useState("");

  const [activeEntry, setActiveEntry] = useState<JournalEntryDetail | null>(null);
  const [loadingEntryId, setLoadingEntryId] = useState<string | null>(null);
  const [entryError, setEntryError] = useState("");

  const [promptsOpen, setPromptsOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const router = useRouter();
  const navigationGuard = useNavigationGuard();

  const [leaveDialogOpen, setLeaveDialogOpen] = useState(false);
  const [pendingLeaveDestination, setPendingLeaveDestination] = useState<LeaveDestination | null>(null);
  const [leavingBusy, setLeavingBusy] = useState(false);
  const [leaveDialogFeedback, setLeaveDialogFeedback] = useState("");

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const returnFocusElRef = useRef<HTMLElement | null>(null);
  const closingActionRef = useRef<"stay" | "leave">("stay");
  const leavingBusyRef = useRef(false);
  const leaveDialogOpenRef = useRef(false);
  const unsavedWorkRef = useRef(false);

  const upsertSummary = useCallback((saved: JournalEntryDetail & { preview?: string }) => {
    const fallbackPreview =
      saved.preview ??
      (saved.content.replace(/\s+/g, " ").trim().length > 160
        ? `${saved.content.replace(/\s+/g, " ").trim().slice(0, 159).trimEnd()}…`
        : saved.content.replace(/\s+/g, " ").trim());

    const summary: JournalEntrySummary = {
      id: saved.id,
      title: saved.title,
      preview: fallbackPreview,
      createdAt: saved.createdAt,
      updatedAt: saved.updatedAt,
    };

    setEntries((prev) => {
      const idx = prev.findIndex((item) => item.id === summary.id);
      if (idx === -1) return [summary, ...prev];
      const next = [...prev];
      next[idx] = summary;
      return next;
    });

    setActiveEntry({
      id: saved.id,
      title: saved.title,
      content: saved.content,
      createdAt: saved.createdAt,
      updatedAt: saved.updatedAt,
    });
  }, []);

  const transport = useMemo(() => createApiTransport(), []);
  const controller = useMemo(
    () =>
      createJournalAutosaveController({
        transport,
        onPersisted: (entry) => {
          upsertSummary(entry);
        },
      }),
    [transport, upsertSummary],
  );

  const [editorState, setEditorState] = useState<JournalAutosaveState>(() => controller.getState());

  const unsavedWork = hasUnsavedJournalWork({
    mode,
    dirty: editorState.dirty,
    status: editorState.status,
  });

  useEffect(() => {
    unsavedWorkRef.current = unsavedWork;
    navigationGuard.setHasUnsavedChanges(unsavedWork);
  }, [navigationGuard, unsavedWork]);

  useEffect(() => {
    leaveDialogOpenRef.current = leaveDialogOpen;
  }, [leaveDialogOpen]);

  useEffect(() => {
    const unsubscribe = controller.subscribe(setEditorState);
    return () => {
      unsubscribe();
      controller.dispose();
    };
  }, [controller]);

  const openLeaveGuard = useCallback((destination: LeaveDestination, triggerElement?: HTMLElement | null) => {
    if (leaveDialogOpenRef.current || leavingBusyRef.current) {
      return;
    }
    const activeEl =
      triggerElement ?? (typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null);
    returnFocusElRef.current = activeEl;
    closingActionRef.current = "stay";
    setPendingLeaveDestination(destination);
    setLeaveDialogFeedback("");
    setLeaveDialogOpen(true);
  }, []);

  useEffect(() => {
    return navigationGuard.registerGuard({
      isDirty: () => unsavedWorkRef.current,
      requestNavigation: (href, triggerEl) => {
        openLeaveGuard({ kind: "route", href }, triggerEl);
      },
      clearPrivateState: () => {
        controller.dispose();
        setEntries([]);
        setActiveEntry(null);
        setDeleteTargetId(null);
        setDeleteDialogOpen(false);
        setLeaveDialogOpen(false);
        setPendingLeaveDestination(null);
        setLeaveDialogFeedback("");
        leavingBusyRef.current = false;
        setLeavingBusy(false);
        setMode("list");
      },
    });
  }, [controller, navigationGuard, openLeaveGuard]);

  // Warn before closing or refreshing browser tab when any protected unsaved writing exists in memory.
  useEffect(() => {
    if (!unsavedWork) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [unsavedWork]);

  // Gently resize textarea height to fit long-form reflections without internal scroll traps.
  useEffect(() => {
    if (mode !== "edit") return;
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(el.scrollHeight, 260)}px`;
  }, [mode, editorState.content]);

  const requestEntriesPage = useCallback(async (offset = 0) => {
    const response = await fetch(`/api/journal-entries?limit=${PAGE_SIZE}&offset=${offset}`);
    const data = (await response.json().catch(() => ({}))) as {
      entries?: JournalEntrySummary[];
      hasMore?: boolean;
      error?: string;
    };
    if (!response.ok || !Array.isArray(data.entries)) {
      throw new Error(getResponseErrorMessage(response, data, "Could not load your journal entries."));
    }
    return { entries: data.entries, hasMore: Boolean(data.hasMore) };
  }, []);

  const fetchEntries = useCallback(
    async (offset = 0, append = false) => {
      if (append) setLoadingMore(true);
      else setLoadingList(true);
      setListError("");

      try {
        const result = await requestEntriesPage(offset);
        setHasMore(result.hasMore);
        setEntries((prev) => (append ? [...prev, ...result.entries] : result.entries));
      } catch (error) {
        setListError(error instanceof Error ? error.message : "Could not load your journal entries.");
      } finally {
        setLoadingList(false);
        setLoadingMore(false);
      }
    },
    [requestEntriesPage],
  );

  useEffect(() => {
    if (!encryptionConfigured) return;
    let cancelled = false;
    requestEntriesPage(0)
      .then((result) => {
        if (cancelled) return;
        setHasMore(result.hasMore);
        setEntries(result.entries);
        setListError("");
      })
      .catch((error) => {
        if (cancelled) return;
        setListError(error instanceof Error ? error.message : "Could not load your journal entries.");
      })
      .finally(() => {
        if (!cancelled) setLoadingList(false);
      });
    return () => {
      cancelled = true;
    };
  }, [encryptionConfigured, requestEntriesPage]);

  async function performOpenEntry(id: string) {
    if (loadingEntryId) return;
    setLoadingEntryId(id);
    setEntryError("");
    setListFeedback("");

    try {
      const response = await fetch(`/api/journal-entries?id=${encodeURIComponent(id)}`);
      const data = (await response.json().catch(() => ({}))) as {
        entry?: JournalEntryDetail;
        error?: string;
      };
      if (response.status === 404) {
        setEntries((prev) => prev.filter((item) => item.id !== id));
        setListFeedback("That entry is no longer in your active journal.");
        return;
      }
      if (!response.ok || !data.entry) {
        throw new Error(getResponseErrorMessage(response, data, "Could not open this entry."));
      }
      setActiveEntry(data.entry);
      setMode("view");
    } catch (error) {
      setEntryError(error instanceof Error ? error.message : "Could not open this entry.");
    } finally {
      setLoadingEntryId(null);
    }
  }

  function openEntry(id: string, triggerElement?: HTMLElement | null) {
    if (unsavedWorkRef.current) {
      openLeaveGuard({ kind: "open-entry", id }, triggerElement);
      return;
    }
    void performOpenEntry(id);
  }

  function performStartNewEntry() {
    setListFeedback("");
    setEntryError("");
    setActiveEntry(null);
    setPromptsOpen(false);
    controller.loadEntry(null);
    setMode("edit");
  }

  function startNewEntry(triggerElement?: HTMLElement | null) {
    if (unsavedWorkRef.current) {
      openLeaveGuard({ kind: "new-entry" }, triggerElement);
      return;
    }
    performStartNewEntry();
  }

  function startEditingEntry(entry: JournalEntryDetail) {
    setListFeedback("");
    setEntryError("");
    setPromptsOpen(false);
    controller.loadEntry(entry);
    setMode("edit");
  }

  function requestLeaveEditor(destination: "list" | "view", triggerElement?: HTMLElement | null) {
    if (unsavedWorkRef.current) {
      openLeaveGuard({ kind: "editor", mode: destination }, triggerElement);
      return;
    }
    if (destination === "view" && editorState.entryId && activeEntry) {
      setMode("view");
    } else {
      setMode("list");
    }
  }

  function executeDestination(destination: LeaveDestination | null, discarded: boolean) {
    const dest = destination ?? { kind: "editor" as const, mode: "list" as const };
    if (discarded) {
      controller.loadEntry(dest.kind === "editor" && dest.mode === "view" ? activeEntry : null);
    }

    if (dest.kind === "route") {
      router.push(dest.href);
      return;
    }
    if (dest.kind === "new-entry") {
      performStartNewEntry();
      return;
    }
    if (dest.kind === "open-entry") {
      void performOpenEntry(dest.id);
      return;
    }
    if (dest.mode === "view" && activeEntry) {
      setMode("view");
    } else {
      setMode("list");
    }
  }

  function cancelLeaveDialog() {
    if (leavingBusyRef.current) return;
    closingActionRef.current = "stay";
    setLeaveDialogOpen(false);
    setPendingLeaveDestination(null);
    setLeaveDialogFeedback("");
  }

  function discardAndLeave() {
    if (leavingBusyRef.current) return;
    const dest = pendingLeaveDestination;
    closingActionRef.current = "leave";
    unsavedWorkRef.current = false;
    navigationGuard.setHasUnsavedChanges(false);
    setLeaveDialogOpen(false);
    setPendingLeaveDestination(null);
    setLeaveDialogFeedback("");
    executeDestination(dest, true);
  }

  async function saveAndLeave() {
    if (leavingBusyRef.current) return;
    const copy = getLeaveDialogCopy(controller.getState());
    if (copy.blocksSaveAndLeave) {
      setLeaveDialogFeedback(copy.saveBlockReason ?? "Stay in the editor to resolve this before leaving.");
      return;
    }

    leavingBusyRef.current = true;
    setLeavingBusy(true);
    setLeaveDialogFeedback("");

    try {
      const ok = await controller.saveNow();
      const latest = controller.getState();
      const confirmedSaved = ok && !latest.dirty && latest.status === "saved";

      if (!confirmedSaved) {
        if (latest.status === "conflict") {
          setLeaveDialogFeedback(
            getLeaveDialogCopy(latest).saveBlockReason ??
              "A newer saved version was found. Stay to compare versions, or discard your local changes.",
          );
        } else if (latest.status === "needs-content" || latest.content.trim().length === 0) {
          setLeaveDialogFeedback(
            getLeaveDialogCopy(latest).saveBlockReason ??
              "Write a few words in the entry body before saving, or choose Discard to leave.",
          );
        } else if (latest.status === "error") {
          setLeaveDialogFeedback(
            "Couldn't confirm that save yet. Stay to keep your writing and retry, or choose Discard to leave.",
          );
        } else {
          setLeaveDialogFeedback(
            "Newer edits arrived while saving. Choose Save and leave again to confirm them, or Stay to keep writing.",
          );
        }
        return;
      }

      const dest = pendingLeaveDestination;
      closingActionRef.current = "leave";
      unsavedWorkRef.current = false;
      navigationGuard.setHasUnsavedChanges(false);
      setLeaveDialogOpen(false);
      setPendingLeaveDestination(null);
      setLeaveDialogFeedback("");
      executeDestination(dest, false);
    } finally {
      leavingBusyRef.current = false;
      setLeavingBusy(false);
    }
  }

  function openDeleteConfirmation(id: string) {
    setDeleteTargetId(id);
    setDeleteError("");
    setDeleteDialogOpen(true);
  }

  async function confirmDelete() {
    if (!deleteTargetId || deleting) return;
    setDeleting(true);
    setDeleteError("");

    try {
      const response = await fetch(`/api/journal-entries?id=${encodeURIComponent(deleteTargetId)}`, {
        method: "DELETE",
      });
      const data = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string };

      if (!response.ok && response.status !== 404) {
        throw new Error(getResponseErrorMessage(response, data, "Could not delete this entry right now."));
      }

      setEntries((prev) => prev.filter((item) => item.id !== deleteTargetId));
      if (activeEntry?.id === deleteTargetId) {
        setActiveEntry(null);
      }
      if (editorState.entryId === deleteTargetId) {
        controller.loadEntry(null);
      }

      setDeleteDialogOpen(false);
      setDeleteTargetId(null);
      setMode("list");
      setListFeedback(
        response.status === 404
          ? "This entry had already been removed."
          : "Entry deleted from your active account.",
      );
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "Could not delete this entry right now.");
    } finally {
      setDeleting(false);
    }
  }

  function applyPrompt(prompt: string) {
    if (editorState.title.trim().length === 0) {
      controller.setDraft({ title: prompt });
    } else if (editorState.content.trim().length === 0) {
      controller.setDraft({ content: `${prompt}\n\n` });
    } else {
      controller.setDraft({ content: `${editorState.content.trimEnd()}\n\n${prompt}\n` });
    }
    setPromptsOpen(false);
    textareaRef.current?.focus();
  }

  function renderSaveStatusText(): { text: string; toneClass: string } {
    switch (editorState.status) {
      case "saving":
        return { text: "Saving…", toneClass: "text-ink-soft" };
      case "saved":
        return { text: "All changes saved.", toneClass: "text-moss-ink" };
      case "unsaved":
        return { text: "You have unsaved changes.", toneClass: "text-ink-soft" };
      case "needs-content":
        return { text: "Write a few words to save this entry.", toneClass: "text-ink-faint" };
      case "error":
        return { text: "Not saved yet — draft kept safe.", toneClass: "text-error-ink" };
      case "conflict":
        return { text: "Save paused due to a newer version.", toneClass: "text-warning-ink" };
      default:
        return { text: "Private draft in memory until you start writing.", toneClass: "text-ink-faint" };
    }
  }

  const leaveDialogCopy = getLeaveDialogCopy(editorState);

  return (
    <div className="mx-auto w-full max-w-[808px]">
      {mode === "list" && (
        <>
          <PageHeader
            eyebrow="Private journal"
            tone="moss"
            title="Your thoughts deserve a place to rest."
            description="Write freely without likes, comments, or anyone watching. Everything here stays private to your account."
          >
            <div className="mt-5">
              <Button
                type="button"
                onClick={(e) => startNewEntry(e.currentTarget)}
                disabled={!encryptionConfigured}
                className="w-full sm:w-auto"
              >
                <Plus className="size-4" aria-hidden="true" />
                New entry
              </Button>
            </div>
          </PageHeader>

          <div className="space-y-6">
            <Card as="section" aria-labelledby="journal-privacy-heading" className="bg-surface">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex items-start gap-3">
                  <span
                    className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-moss-soft text-moss-ink"
                    aria-hidden="true"
                  >
                    <Lock className="size-4" />
                  </span>
                  <div>
                    <h2 id="journal-privacy-heading" className="text-base font-semibold text-ink">
                      Private by design, encrypted before storage
                    </h2>
                    <p className="mt-1 text-sm leading-relaxed text-ink-soft">
                      Entries are encrypted on the server before being saved and are never shown in Community, Circles,
                      or moderation views. Kalma does not monitor journal entries and is not an emergency service.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  aria-expanded={privacyOpen}
                  onClick={() => setPrivacyOpen((open) => !open)}
                  className="min-h-11 shrink-0 self-start rounded-control px-3 text-sm font-medium text-primary-ink underline underline-offset-4 hover:bg-sunken"
                >
                  {privacyOpen ? "Hide details" : "Privacy & safety details"}
                </button>
              </div>

              {privacyOpen && (
                <div className="mt-4 space-y-2 border-t border-line pt-4 text-sm leading-relaxed text-ink-soft">
                  <p>
                    Your title and reflection text are encrypted with authenticated server-side encryption (AES-256-GCM)
                    before reaching PostgreSQL. This protects stored database records against plaintext inspection,
                    though it is server-side encryption rather than end-to-end client-only encryption.
                  </p>
                  <p>
                    Unsaved drafts stay only in browser memory—never in local storage, URLs, logs, or analytics—and
                    entries are never sent to AI or sentiment analysis tools.
                  </p>
                  <p>
                    Deleting an entry permanently removes it from your active account; encrypted database backups
                    expire according to infrastructure backup retention schedules. Need immediate support?{" "}
                    <Link href="/support/urgent" className="font-semibold text-urgent-ink underline underline-offset-4">
                      View urgent help options
                    </Link>
                    .
                  </p>
                </div>
              )}
            </Card>

            {listFeedback && (
              <Alert tone="success" title="Journal updated">
                <p>{listFeedback}</p>
              </Alert>
            )}

            {entryError && (
              <Alert tone="error" title="Could not open entry">
                <p>{entryError}</p>
              </Alert>
            )}

            <section aria-labelledby="journal-history-heading">
              <div className="mb-3 flex items-baseline justify-between gap-4">
                <h2 id="journal-history-heading" className="font-display text-h3 font-medium text-ink">
                  Your reflections
                </h2>
                {entries.length > 0 && (
                  <p className="text-xs text-ink-faint tabular-nums">
                    {entries.length} {entries.length === 1 ? "entry" : "entries"} loaded
                  </p>
                )}
              </div>

              {loadingList ? (
                <Card>
                  <p role="status" className="py-6 text-ink-soft">
                    Decrypting your private journal…
                  </p>
                </Card>
              ) : listError ? (
                <Alert tone="error" title="Could not load your journal">
                  <p>{listError}</p>
                  {encryptionConfigured && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="mt-3"
                      onClick={() => void fetchEntries(0, false)}
                    >
                      <RefreshCw className="size-4" aria-hidden="true" />
                      Try again
                    </Button>
                  )}
                </Alert>
              ) : entries.length === 0 ? (
                <Card className="py-10 text-center">
                  <span
                    className="mx-auto inline-flex size-12 items-center justify-center rounded-full bg-moss-soft text-moss-ink"
                    aria-hidden="true"
                  >
                    <BookHeart className="size-6" />
                  </span>
                  <h3 className="mt-4 font-display text-h3 font-medium text-ink">A quiet page waiting for you</h3>
                  <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-ink-soft">
                    Write a sentence, a paragraph, or whatever feels helpful today. There are no prompts you have to
                    answer and no streaks to keep.
                  </p>
                  <div className="mt-6 flex justify-center">
                    <Button type="button" onClick={(e) => startNewEntry(e.currentTarget)}>
                      <Plus className="size-4" aria-hidden="true" />
                      Write your first entry
                    </Button>
                  </div>
                </Card>
              ) : (
                <div className="space-y-3">
                  {entries.map((entry) => {
                    const edited = wasEdited(entry.createdAt, entry.updatedAt);
                    const opening = loadingEntryId === entry.id;

                    return (
                      <article
                        key={entry.id}
                        className="rounded-card border border-line bg-surface transition-colors hover:border-line-strong/70"
                      >
                        <button
                          type="button"
                          disabled={Boolean(loadingEntryId)}
                          onClick={(e) => openEntry(entry.id, e.currentTarget)}
                          className="block w-full rounded-card p-5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                        >
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <h3 className="font-display text-lg font-medium text-ink">{displayTitle(entry.title)}</h3>
                            {opening && <span className="text-xs text-ink-soft">Opening…</span>}
                          </div>

                          <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-ink-soft">{entry.preview}</p>

                          <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-faint tabular-nums">
                            <time dateTime={entry.createdAt}>{formatTimestamp(entry.createdAt)}</time>
                            {edited && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>
                                  Edited <time dateTime={entry.updatedAt}>{formatTimestamp(entry.updatedAt)}</time>
                                </span>
                              </>
                            )}
                          </p>
                        </button>
                      </article>
                    );
                  })}

                  {hasMore && (
                    <div className="pt-2">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={loadingMore}
                        onClick={() => void fetchEntries(entries.length, true)}
                      >
                        {loadingMore ? "Loading…" : "Show older entries"}
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        </>
      )}

      {mode === "view" && activeEntry && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button type="button" variant="ghost" size="sm" onClick={() => setMode("list")}>
              <ArrowLeft className="size-4" aria-hidden="true" />
              Back to journal
            </Button>

            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={() => startEditingEntry(activeEntry)}>
                Edit
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-urgent-ink hover:bg-urgent-soft"
                onClick={() => openDeleteConfirmation(activeEntry.id)}
              >
                <Trash2 className="size-4" aria-hidden="true" />
                Delete
              </Button>
            </div>
          </div>

          <Card as="article" aria-labelledby="entry-view-title" className="p-6 sm:p-8">
            <div className="mx-auto max-w-[65ch]">
              <h1 id="entry-view-title" className="font-display text-h1 font-medium text-ink">
                {displayTitle(activeEntry.title)}
              </h1>

              <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-faint tabular-nums">
                <span>
                  Written <time dateTime={activeEntry.createdAt}>{formatTimestamp(activeEntry.createdAt)}</time>
                </span>
                {wasEdited(activeEntry.createdAt, activeEntry.updatedAt) && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      Last edited <time dateTime={activeEntry.updatedAt}>{formatTimestamp(activeEntry.updatedAt)}</time>
                    </span>
                  </>
                )}
              </p>

              <div className="mt-6 border-t border-line pt-6 text-base leading-[1.8] text-ink whitespace-pre-wrap break-words sm:text-[1.0625rem]">
                {activeEntry.content}
              </div>
            </div>
          </Card>

          <p className="text-xs leading-relaxed text-ink-faint">
            Private to your account. Kalma does not monitor journal entries.{" "}
            <Link href="/support/urgent" className="font-medium text-urgent-ink underline underline-offset-4">
              Need immediate help?
            </Link>
          </p>
        </div>
      )}

      {mode === "edit" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={(e) => requestLeaveEditor(editorState.entryId ? "view" : "list", e.currentTarget)}
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              {editorState.entryId ? "Back to entry" : "Back to journal"}
            </Button>

            <div className="flex flex-wrap items-center gap-3">
              <p role="status" aria-live="polite" className={cn("text-sm font-medium", renderSaveStatusText().toneClass)}>
                {renderSaveStatusText().text}
              </p>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={editorState.status === "saving"}
                onClick={() => void controller.saveNow()}
              >
                {editorState.status === "saving" ? "Saving…" : "Save now"}
              </Button>
            </div>
          </div>

          {editorState.status === "conflict" && editorState.conflictEntry && (
            <Alert tone="warning" title="Newer saved version found">
              <p>{editorState.errorMessage}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="secondary" onClick={() => controller.acceptConflictLatest()}>
                  Load newer saved version
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void controller.overwriteConflictWithDraft()}
                >
                  Overwrite with my changes
                </Button>
              </div>
            </Alert>
          )}

          {editorState.status === "error" && (
            <Alert tone="error" title="Could not save right now">
              <p>
                {editorState.errorMessage} Your writing is still safely here in the editor—you can try saving again
                without losing what you typed.
              </p>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="mt-3"
                onClick={() => void controller.saveNow()}
              >
                <RefreshCw className="size-4" aria-hidden="true" />
                Retry save
              </Button>
            </Alert>
          )}

          <Card className="p-5 sm:p-8">
            <div className="mx-auto max-w-[65ch] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
                <button
                  type="button"
                  aria-expanded={promptsOpen}
                  onClick={() => setPromptsOpen((open) => !open)}
                  className="inline-flex min-h-11 items-center gap-2 rounded-control px-2 text-sm font-medium text-moss-ink hover:bg-moss-soft/60"
                >
                  <Sparkles className="size-4" aria-hidden="true" />
                  {promptsOpen ? "Hide writing prompts" : "Optional writing prompts"}
                </button>

                {editorState.createdAt && (
                  <p className="text-xs text-ink-faint tabular-nums">
                    Started <time dateTime={editorState.createdAt}>{formatTimestamp(editorState.createdAt)}</time>
                  </p>
                )}
              </div>

              {promptsOpen && (
                <div className="rounded-control border border-line bg-canvas p-4">
                  <p className="text-xs text-ink-soft">
                    Completely optional—pick one if it helps you start, or ignore them and write whatever you need.
                  </p>
                  <div className="mt-3 flex flex-col gap-2">
                    {OPTIONAL_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => applyPrompt(prompt)}
                        className="min-h-11 rounded-control border border-line bg-surface px-3.5 py-2 text-left text-sm text-ink transition-colors hover:border-moss hover:bg-moss-soft/40"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="journal-entry-title" className="sr-only">
                  Entry title (optional)
                </label>
                <input
                  id="journal-entry-title"
                  type="text"
                  maxLength={160}
                  value={editorState.title}
                  onChange={(e) => controller.setDraft({ title: e.target.value })}
                  placeholder="Title (optional)"
                  className="min-h-12 w-full rounded-control border-0 bg-transparent px-1.5 -mx-1.5 font-display text-h2 font-medium text-ink placeholder:text-ink-faint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus/60"
                />
              </div>

              <div>
                <label htmlFor="journal-entry-content" className="sr-only">
                  Journal reflection
                </label>
                <textarea
                  ref={textareaRef}
                  id="journal-entry-content"
                  value={editorState.content}
                  onChange={(e) => controller.setDraft({ content: e.target.value })}
                  placeholder="Write freely. Your thoughts here are private and encrypted before storage…"
                  rows={10}
                  maxLength={50000}
                  className="min-h-[40dvh] w-full resize-none rounded-control border-0 bg-transparent px-1.5 py-1 -mx-1.5 text-base leading-[1.8] text-ink placeholder:text-ink-faint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus/60 sm:text-[1.0625rem]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                <p className="text-xs text-ink-faint tabular-nums">
                  {editorState.content.length > 0 ? `${editorState.content.length.toLocaleString()} characters` : "Plain text · Private to you"}
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  {editorState.entryId && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-urgent-ink hover:bg-urgent-soft"
                      onClick={() => openDeleteConfirmation(editorState.entryId!)}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                      Delete
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    disabled={editorState.status === "saving"}
                    onClick={async () => {
                      const ok = await controller.saveNow();
                      if (ok) {
                        setMode("view");
                      }
                    }}
                  >
                    {editorState.status === "saving" ? "Saving…" : "Save & view"}
                  </Button>
                </div>
              </div>
            </div>
          </Card>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-faint">
            <span>Saved automatically a moment after you pause typing.</span>
            <Link
              href="/support/urgent"
              target={unsavedWork ? "_blank" : undefined}
              rel={unsavedWork ? "noopener noreferrer" : undefined}
              className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "min-h-11 text-urgent-ink")}
            >
              Need help now?
              {unsavedWork && <span className="sr-only"> (opens in a new tab so your writing stays open)</span>}
            </Link>
          </div>
        </div>
      )}

      {/* Permanent deletion confirmation dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent
          title="Delete this journal entry?"
          description="This permanently removes the entry from your active Kalma account and cannot be undone."
        >
          <p className="text-sm leading-relaxed text-ink-soft">
            Existing encrypted database backups expire automatically according to infrastructure backup retention
            schedules.
          </p>
          {deleteError && (
            <Alert tone="error" className="mt-4">
              <p>{deleteError}</p>
            </Alert>
          )}
          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={deleting}
              onClick={() => setDeleteDialogOpen(false)}
            >
              Keep entry
            </Button>
            <Button
              type="button"
              variant="urgent"
              disabled={deleting}
              onClick={() => void confirmDelete()}
            >
              {deleting ? "Deleting…" : "Delete permanently"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Unsaved-changes guard when leaving the editor */}
      <Dialog
        open={leaveDialogOpen}
        onOpenChange={(open) => {
          if (!open && !leavingBusyRef.current) {
            cancelLeaveDialog();
          }
        }}
      >
        <DialogContent
          title={leaveDialogCopy.title}
          description={leaveDialogCopy.description}
          onEscapeKeyDown={(event) => {
            if (leavingBusyRef.current) {
              event.preventDefault();
            }
          }}
          onPointerDownOutside={(event) => {
            if (leavingBusyRef.current) {
              event.preventDefault();
            }
          }}
          onInteractOutside={(event) => {
            if (leavingBusyRef.current) {
              event.preventDefault();
            }
          }}
          onCloseAutoFocus={(event) => {
            if (closingActionRef.current === "stay" && returnFocusElRef.current?.isConnected) {
              event.preventDefault();
              returnFocusElRef.current.focus();
            }
          }}
        >
          {leaveDialogFeedback && (
            <Alert tone={editorState.status === "conflict" ? "warning" : "error"} className="mb-4">
              <p>{leaveDialogFeedback}</p>
            </Alert>
          )}

          <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="ghost"
              disabled={leavingBusy}
              onClick={discardAndLeave}
              className="w-full text-urgent-ink hover:bg-urgent-soft sm:w-auto"
            >
              Discard
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={leavingBusy}
              onClick={cancelLeaveDialog}
              className="w-full sm:w-auto"
            >
              Stay
            </Button>
            <Button
              type="button"
              disabled={leavingBusy}
              onClick={() => void saveAndLeave()}
              className="w-full sm:w-auto"
            >
              {leavingBusy
                ? "Saving…"
                : editorState.status === "saving"
                  ? "Wait, save and leave"
                  : "Save and leave"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
