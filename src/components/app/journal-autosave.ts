export type JournalEntrySummary = {
  id: string;
  title: string;
  preview: string;
  createdAt: string;
  updatedAt: string;
};

export type JournalEntryDetail = {
  id: string;
  title: string;
  content: string;
  createdAt: string;
  updatedAt: string;
};

export type JournalSaveStatus =
  | "idle"
  | "needs-content"
  | "unsaved"
  | "saving"
  | "saved"
  | "error"
  | "conflict";

export type JournalAutosaveState = {
  entryId: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  title: string;
  content: string;
  status: JournalSaveStatus;
  errorMessage: string;
  conflictEntry: JournalEntryDetail | null;
  dirty: boolean;
};

export type JournalSaveTransportResult =
  | {
      kind: "ok";
      entry: JournalEntryDetail & { preview?: string };
    }
  | {
      kind: "conflict";
      message: string;
      latestEntry: JournalEntryDetail;
    }
  | {
      kind: "error";
      message: string;
      retryable: boolean;
    };

export type JournalSaveTransport = {
  create(input: { title: string; content: string }): Promise<JournalSaveTransportResult>;
  update(input: {
    id: string;
    title: string;
    content: string;
    expectedUpdatedAt: string;
  }): Promise<JournalSaveTransportResult>;
};

export type JournalAutosaveController = {
  getState(): JournalAutosaveState;
  subscribe(listener: (state: JournalAutosaveState) => void): () => void;
  loadEntry(entry: JournalEntryDetail | null): void;
  setDraft(patch: { title?: string; content?: string }): void;
  saveNow(): Promise<boolean>;
  acceptConflictLatest(): void;
  overwriteConflictWithDraft(): Promise<boolean>;
  dispose(): void;
};

const AUTOSAVE_DEBOUNCE_MS = 1200;
const RETRY_DELAY_MS = 3000;

export function createJournalAutosaveController(options: {
  transport: JournalSaveTransport;
  debounceMs?: number;
  retryDelayMs?: number;
  onPersisted?: (entry: JournalEntryDetail & { preview?: string }, isNew: boolean) => void;
}): JournalAutosaveController {
  const debounceMs = options.debounceMs ?? AUTOSAVE_DEBOUNCE_MS;
  const retryDelayMs = options.retryDelayMs ?? RETRY_DELAY_MS;

  let state: JournalAutosaveState = {
    entryId: null,
    createdAt: null,
    updatedAt: null,
    title: "",
    content: "",
    status: "idle",
    errorMessage: "",
    conflictEntry: null,
    dirty: false,
  };

  let currentRevision = 0;
  let savedRevision = 0;
  let sessionVersion = 0;
  let inFlight = false;
  let queuedFlush = false;
  let disposed = false;
  // POST creates a fresh ID. A lost response does not prove the insert failed.
  let createUnconfirmed = false;
  const uncertain = "We couldn't confirm the save. Check your journal in another tab before retrying to avoid a duplicate.";
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let autoRetriedForRevision = -1;

  const listeners = new Set<(next: JournalAutosaveState) => void>();

  function emit() {
    if (disposed) return;
    const snapshot = { ...state };
    for (const listener of listeners) {
      listener(snapshot);
    }
  }

  function clearTimers() {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  function hasMeaningfulContent(text: string): boolean {
    return text.trim().length > 0;
  }

  function scheduleAutosave() {
    if (disposed) return;
    if (debounceTimer !== null) clearTimeout(debounceTimer);
    if (!hasMeaningfulContent(state.content)) return;
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      void runSave(false);
    }, debounceMs);
  }

  async function runSave(isManual: boolean): Promise<boolean> {
    if (disposed) return false;
    if (state.status === "conflict" || (createUnconfirmed && !isManual)) return false;

    if (!hasMeaningfulContent(state.content)) {
      if (isManual) {
        state = {
          ...state,
          status: "needs-content",
          errorMessage: "Write a few words before saving your entry.",
        };
        emit();
      }
      return false;
    }

    if (currentRevision === savedRevision && state.entryId !== null && !state.dirty) {
      return true;
    }

    if (inFlight) {
      queuedFlush = true;
      return false;
    }

    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }

    inFlight = true;
    queuedFlush = false;

    const targetSession = sessionVersion;
    const targetRevision = currentRevision;
    const payloadTitle = state.title.trim();
    const payloadContent = state.content;
    const targetEntryId = state.entryId;
    const expectedUpdatedAt = state.updatedAt;

    state = {
      ...state,
      status: "saving",
      errorMessage: "",
    };
    emit();

    let result: JournalSaveTransportResult;
    try {
      result =
        targetEntryId === null || expectedUpdatedAt === null
          ? await options.transport.create({ title: payloadTitle, content: payloadContent })
          : await options.transport.update({
              id: targetEntryId,
              title: payloadTitle,
              content: payloadContent,
              expectedUpdatedAt,
            });
    } catch {
      result = {
        kind: "error",
        message: "Unable to save. Please try again.",
        retryable: true,
      };
    }

    if (disposed || sessionVersion !== targetSession) return false;
    inFlight = false;

    if (result.kind === "ok") {
      createUnconfirmed = false;
      const isNew = targetEntryId === null;
      const hasNewerEdits = currentRevision !== targetRevision;

      savedRevision = Math.max(savedRevision, targetRevision);
      state = {
        ...state,
        entryId: result.entry.id,
        createdAt: result.entry.createdAt,
        updatedAt: result.entry.updatedAt,
        dirty: hasNewerEdits,
        conflictEntry: null,
        errorMessage: "",
        // Never display "saved" if newer local edits arrived while this request was in flight.
        status: hasNewerEdits ? "unsaved" : "saved",
      };
      emit();
      options.onPersisted?.(result.entry, isNew);

      if (hasNewerEdits || queuedFlush) {
        queuedFlush = false;
        return runSave(isManual);
      }
      return true;
    }

    if (result.kind === "conflict") {
      queuedFlush = false;
      state = {
        ...state,
        status: "conflict",
        dirty: true,
        errorMessage: result.message,
        conflictEntry: result.latestEntry,
      };
      emit();
      return false;
    }

    if (targetEntryId === null && result.retryable) createUnconfirmed = true;
    if (createUnconfirmed) {
      clearTimers();
      queuedFlush = false;
      state = { ...state, status: "error", dirty: true, errorMessage: uncertain };
      emit();
      return false;
    }

    state = {
      ...state,
      status: "error",
      dirty: true,
      errorMessage: result.message || "Unable to save. Please try again.",
    };
    emit();

    if (queuedFlush && currentRevision !== targetRevision) {
      queuedFlush = false;
      return runSave(isManual);
    }

    if (result.retryable && autoRetriedForRevision !== targetRevision) {
      autoRetriedForRevision = targetRevision;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        if (!disposed && state.status === "error" && state.dirty) {
          void runSave(false);
        }
      }, retryDelayMs);
    }

    return false;
  }

  return {
    getState() {
      return { ...state };
    },

    subscribe(listener) {
      // React Strict Mode runs effect cleanup and setup again on mount.
      disposed = false;
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    loadEntry(entry) {
      createUnconfirmed = false;
      clearTimers();
      sessionVersion += 1;
      inFlight = false;
      queuedFlush = false;
      autoRetriedForRevision = -1;
      currentRevision += 1;
      savedRevision = currentRevision;

      if (!entry) {
        state = {
          entryId: null,
          createdAt: null,
          updatedAt: null,
          title: "",
          content: "",
          status: "idle",
          errorMessage: "",
          conflictEntry: null,
          dirty: false,
        };
      } else {
        state = {
          entryId: entry.id,
          createdAt: entry.createdAt,
          updatedAt: entry.updatedAt,
          title: entry.title,
          content: entry.content,
          status: "saved",
          errorMessage: "",
          conflictEntry: null,
          dirty: false,
        };
      }
      emit();
    },

    setDraft(patch) {
      if (disposed) return;
      const nextTitle = patch.title !== undefined ? patch.title : state.title;
      const nextContent = patch.content !== undefined ? patch.content : state.content;

      if (nextTitle === state.title && nextContent === state.content) return;

      currentRevision += 1;
      const meaningful = hasMeaningfulContent(nextContent);
      const isBlankNewEntry = state.entryId === null && !meaningful;

      state = {
        ...state,
        title: nextTitle,
        content: nextContent,
        dirty: !isBlankNewEntry,
        errorMessage: "",
        conflictEntry: state.status === "conflict" ? state.conflictEntry : null,
        status:
          state.status === "conflict"
            ? "conflict"
            : isBlankNewEntry
              ? nextTitle.trim().length > 0
                ? "needs-content"
                : "idle"
              : meaningful
                ? "unsaved"
                : "needs-content",
      };
      if (createUnconfirmed && meaningful && !inFlight) {
        state = { ...state, status: "error", errorMessage: uncertain };
      }
      emit();

      if (state.status === "unsaved") {
        scheduleAutosave();
      } else if (debounceTimer !== null) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
    },

    async saveNow() {
      return runSave(true);
    },

    acceptConflictLatest() {
      if (!state.conflictEntry) return;
      const latest = state.conflictEntry;
      clearTimers();
      sessionVersion += 1;
      inFlight = false;
      queuedFlush = false;
      currentRevision += 1;
      savedRevision = currentRevision;
      state = {
        entryId: latest.id,
        createdAt: latest.createdAt,
        updatedAt: latest.updatedAt,
        title: latest.title,
        content: latest.content,
        status: "saved",
        errorMessage: "",
        conflictEntry: null,
        dirty: false,
      };
      emit();
    },

    async overwriteConflictWithDraft() {
      if (!state.conflictEntry) return false;
      const latest = state.conflictEntry;
      clearTimers();
      currentRevision += 1;
      state = {
        ...state,
        entryId: latest.id,
        createdAt: latest.createdAt,
        updatedAt: latest.updatedAt,
        status: "unsaved",
        errorMessage: "",
        conflictEntry: null,
        dirty: true,
      };
      emit();
      return runSave(true);
    },

    dispose() {
      disposed = true;
      sessionVersion += 1;
      inFlight = false;
      queuedFlush = false;
      clearTimers();
      listeners.clear();
    },
  };
}
