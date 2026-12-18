import type { JournalAutosaveState, JournalSaveStatus } from "@/components/app/journal-autosave";

export type LeaveDestination =
  | { kind: "editor"; mode: "list" | "view" }
  | { kind: "route"; href: string }
  | { kind: "new-entry" }
  | { kind: "open-entry"; id: string };

export function hasUnsavedJournalWork(input: {
  mode: "list" | "view" | "edit";
  dirty: boolean;
  status: JournalSaveStatus;
}): boolean {
  if (input.mode !== "edit") return false;
  if (input.dirty) return true;
  return input.status !== "idle" && input.status !== "saved";
}

export function normalizePathnameFromHref(href: string): string | null {
  if (!href || typeof href !== "string") return null;
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith("#")) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) || trimmed.startsWith("//")) {
    return null;
  }
  const normalized = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  const pathOnly = normalized.split(/[?#]/, 1)[0] || "/";
  return pathOnly.length > 1 && pathOnly.endsWith("/") ? pathOnly.slice(0, -1) : pathOnly;
}

export function shouldInterceptNavigationClick(input: {
  hasUnsavedChanges: boolean;
  bypassGuard?: boolean;
  currentPathname: string;
  href: string;
  target?: string;
  download?: string | boolean;
  defaultPrevented: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  button: number;
}): boolean {
  if (!input.hasUnsavedChanges || input.bypassGuard || input.defaultPrevented) {
    return false;
  }
  if (input.metaKey || input.ctrlKey || input.shiftKey || input.altKey || input.button !== 0) {
    return false;
  }
  if (input.target === "_blank" || Boolean(input.download)) {
    return false;
  }

  const targetPath = normalizePathnameFromHref(input.href);
  if (!targetPath) return false;

  const currentPath =
    input.currentPathname.length > 1 && input.currentPathname.endsWith("/")
      ? input.currentPathname.slice(0, -1)
      : input.currentPathname;

  return targetPath !== currentPath;
}

export type LeaveDialogCopy = {
  title: string;
  description: string;
  blocksSaveAndLeave: boolean;
  saveBlockReason?: string;
};

export function getLeaveDialogCopy(
  state: Pick<JournalAutosaveState, "status" | "title" | "content">,
): LeaveDialogCopy {
  if (state.status === "conflict") {
    return {
      title: "Review conflict before leaving",
      description:
        "A newer saved version of this entry was found. Stay to compare versions, or discard your local changes.",
      blocksSaveAndLeave: true,
      saveBlockReason:
        "Stay in the editor to choose between the newer saved version and your draft—Save and leave cannot overwrite a conflict automatically.",
    };
  }

  if (state.status === "needs-content" || state.content.trim().length === 0) {
    const hasTitle = state.title.trim().length > 0;
    return {
      title: hasTitle ? "Add entry text before saving" : "Add a few words before saving",
      description: hasTitle
        ? "Your draft has a title without journal text yet. Stay to add a few words so it can save, or discard this draft to leave."
        : "Write a few words in the entry body before saving, or discard to leave the editor.",
      blocksSaveAndLeave: true,
      saveBlockReason: hasTitle
        ? "Write at least a few words in the entry body before saving—your title is still preserved—or choose Discard to leave without saving."
        : "Write at least a few words in the entry body before saving, or choose Discard to leave.",
    };
  }

  if (state.status === "saving") {
    return {
      title: "Save is still in progress",
      description:
        "Your writing is currently saving. Stay to keep editing, wait to save and leave, or discard local changes (a request already sent to the server may still finish).",
      blocksSaveAndLeave: false,
    };
  }

  if (state.status === "error") {
    return {
      title: "Your latest changes aren't saved yet",
      description:
        "The last save couldn't be confirmed. Stay to keep editing, try Save and leave again, or discard local changes (any earlier request already received by the server may still exist).",
      blocksSaveAndLeave: false,
    };
  }

  return {
    title: "You have unsaved changes",
    description:
      "Save your latest writing before leaving the editor, stay to keep writing, or discard your changes.",
    blocksSaveAndLeave: false,
  };
}
