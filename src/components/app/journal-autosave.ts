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
      code?: "CREATE_CONFLICT";
    };

export type JournalSaveTransport = {
  create(input: {
    title: string;
    content: string;
    clientRequestId?: string;
  }): Promise<JournalSaveTransportResult>;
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

function createClientRequestId(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function isValidPersistedEntry(value: unknown): value is JournalEntryDetail & { preview?: string } {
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

type PendingCreateSnapshot = {
  title: string;
  content: string;
  revision: number;
  clientRequestId: string;
};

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
  let queuedManual = false;
  let activeSavePromise: Promise<boolean> | null = null;
  let disposed = false;
  // POST creates an entry; an ambiguous failure pauses auto-retry and preserves
  // the first submitted snapshot + clientRequestId for idempotent manual retry.
  let createUnconfirmed = false;
  let draftClientRequestId: string | null = null;
  let pendingCreateSnapshot: PendingCreateSnapshot | null = null;
  const uncertain =
    "We couldn't confirm whether your save finished. Retrying will safely check and avoid creating a duplicate.";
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

  async function executeSaveCycle(initialManual: boolean): Promise<boolean> {
    let manual = initialManual;

    while (!disposed) {
      if (state.status === "conflict" || (createUnconfirmed && !manual)) {
        return false;
      }

      if (!hasMeaningfulContent(state.content)) {
        if (manual) {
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
      queuedManual = false;

      const targetSession = sessionVersion;
      const targetEntryId = state.entryId;
      const expectedUpdatedAt = state.updatedAt;
      const isCreate = targetEntryId === null || expectedUpdatedAt === null;

      let targetRevision = currentRevision;
      let payloadTitle = state.title.trim();
      let payloadContent = state.content;
      let createRequestId: string | undefined;

      if (isCreate) {
        if (pendingCreateSnapshot === null) {
          const key = draftClientRequestId ?? createClientRequestId();
          draftClientRequestId = key;
          pendingCreateSnapshot = {
            title: payloadTitle,
            content: payloadContent,
            revision: currentRevision,
            clientRequestId: key,
          };
        }
        // Always replay the first submitted create snapshot + key until create resolves.
        payloadTitle = pendingCreateSnapshot.title;
        payloadContent = pendingCreateSnapshot.content;
        targetRevision = pendingCreateSnapshot.revision;
        createRequestId = pendingCreateSnapshot.clientRequestId;
      }

      state = {
        ...state,
        status: "saving",
        errorMessage: "",
      };
      emit();

      let result: JournalSaveTransportResult;
      try {
        result = isCreate
          ? await options.transport.create({
              title: payloadTitle,
              content: payloadContent,
              clientRequestId: createRequestId,
            })
          : await options.transport.update({
              id: targetEntryId,
              title: payloadTitle,
              content: payloadContent,
              expectedUpdatedAt,
            });

        if (!result || typeof result !== "object" || (result.kind === "ok" && !isValidPersistedEntry(result.entry))) {
          result = {
            kind: "error",
            message: "Unable to confirm the save. Please try again.",
            retryable: true,
          };
        }
      } catch {
        result = {
          kind: "error",
          message: "Unable to save. Please try again.",
          retryable: true,
        };
      }

      if (disposed || sessionVersion !== targetSession) {
        return false;
      }
      inFlight = false;

      if (result.kind === "ok") {
        if (isCreate) {
          createUnconfirmed = false;
          pendingCreateSnapshot = null;
          draftClientRequestId = null;
        }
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
          // Never display "saved" if newer local edits exist beyond the confirmed revision.
          status: hasNewerEdits ? "unsaved" : "saved",
        };
        emit();
        options.onPersisted?.(result.entry, isNew);

        if (hasNewerEdits || queuedFlush) {
          manual = manual || queuedManual;
          queuedFlush = false;
          queuedManual = false;
          continue;
        }
        return true;
      }

      if (result.kind === "conflict") {
        queuedFlush = false;
        queuedManual = false;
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

      if (isCreate) {
        if (result.code === "CREATE_CONFLICT") {
          clearTimers();
          queuedFlush = false;
          queuedManual = false;
          createUnconfirmed = false;
          state = {
            ...state,
            status: "error",
            dirty: true,
            errorMessage:
              result.message ||
              "A different reflection has already been saved for this request. Review your journal or start a new entry.",
          };
          emit();
          return false;
        }

        if (result.retryable) {
          createUnconfirmed = true;
        } else if (!createUnconfirmed) {
          // Definitive pre-insert validation rejection (e.g. 400): allow next save to capture corrected text.
          pendingCreateSnapshot = null;
        }

        if (createUnconfirmed) {
          clearTimers();
          queuedFlush = false;
          queuedManual = false;
          state = {
            ...state,
            status: "error",
            dirty: true,
            // Preserve specific non-retryable notices (such as 401 session ended) when returned on retry.
            errorMessage: !result.retryable && result.message ? result.message : uncertain,
          };
          emit();
          return false;
        }
      }

      state = {
        ...state,
        status: "error",
        dirty: true,
        errorMessage: result.message || "Unable to save. Please try again.",
      };
      emit();

      if (queuedFlush && currentRevision !== targetRevision) {
        manual = manual || queuedManual;
        queuedFlush = false;
        queuedManual = false;
        continue;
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

    return false;
  }

  async function runSave(isManual: boolean): Promise<boolean> {
    if (disposed) return false;
    if (inFlight && activeSavePromise) {
      queuedFlush = true;
      if (isManual) queuedManual = true;
      return activeSavePromise;
    }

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

    const cyclePromise = executeSaveCycle(isManual).finally(() => {
      if (activeSavePromise === cyclePromise) {
        activeSavePromise = null;
        queuedManual = false;
      }
    });
    activeSavePromise = cyclePromise;
    return cyclePromise;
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
      pendingCreateSnapshot = null;
      draftClientRequestId = null;
      activeSavePromise = null;
      clearTimers();
      sessionVersion += 1;
      inFlight = false;
      queuedFlush = false;
      queuedManual = false;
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
      const hasTitle = nextTitle.trim().length > 0;
      const isBlankNewEntry = state.entryId === null && !meaningful && !hasTitle && pendingCreateSnapshot === null;

      if (state.entryId === null) {
        if (meaningful && draftClientRequestId === null) {
          draftClientRequestId = createClientRequestId();
        } else if (!meaningful && pendingCreateSnapshot === null) {
          draftClientRequestId = null;
        }
      }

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
              ? "idle"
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
      createUnconfirmed = false;
      pendingCreateSnapshot = null;
      draftClientRequestId = null;
      activeSavePromise = null;
      clearTimers();
      sessionVersion += 1;
      inFlight = false;
      queuedFlush = false;
      queuedManual = false;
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
      queuedManual = false;
      activeSavePromise = null;
      createUnconfirmed = false;
      pendingCreateSnapshot = null;
      draftClientRequestId = null;
      autoRetriedForRevision = -1;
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
      clearTimers();
      listeners.clear();
    },
  };
}
