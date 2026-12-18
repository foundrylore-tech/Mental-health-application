import { describe, expect, it } from "vitest";
import {
  getLeaveDialogCopy,
  hasUnsavedJournalWork,
  normalizePathnameFromHref,
  shouldInterceptNavigationClick,
} from "./navigation-guard";

describe("Phase 11.2 & 11.3 — Mobile & desktop journal navigation guard", () => {
  it("protects unsaved body, title-only draft, in-flight save, failed save, and conflict in edit mode only", () => {
    expect(hasUnsavedJournalWork({ mode: "list", dirty: true, status: "unsaved" })).toBe(false);
    expect(hasUnsavedJournalWork({ mode: "view", dirty: true, status: "error" })).toBe(false);
    expect(hasUnsavedJournalWork({ mode: "edit", dirty: false, status: "idle" })).toBe(false);
    expect(hasUnsavedJournalWork({ mode: "edit", dirty: false, status: "saved" })).toBe(false);

    expect(hasUnsavedJournalWork({ mode: "edit", dirty: true, status: "needs-content" })).toBe(true);
    expect(hasUnsavedJournalWork({ mode: "edit", dirty: true, status: "unsaved" })).toBe(true);
    expect(hasUnsavedJournalWork({ mode: "edit", dirty: true, status: "saving" })).toBe(true);
    expect(hasUnsavedJournalWork({ mode: "edit", dirty: false, status: "saving" })).toBe(true);
    expect(hasUnsavedJournalWork({ mode: "edit", dirty: true, status: "error" })).toBe(true);
    expect(hasUnsavedJournalWork({ mode: "edit", dirty: true, status: "conflict" })).toBe(true);
  });

  it("intercepts internal route clicks while dirty and preserves modifier-clicks, new tabs, external links, and clean state", () => {
    const base = {
      hasUnsavedChanges: true,
      currentPathname: "/journal",
      href: "/home",
      defaultPrevented: false,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      button: 0,
    };

    expect(shouldInterceptNavigationClick(base)).toBe(true);
    expect(shouldInterceptNavigationClick({ ...base, href: "/more/" })).toBe(true);

    expect(shouldInterceptNavigationClick({ ...base, hasUnsavedChanges: false })).toBe(false);
    expect(shouldInterceptNavigationClick({ ...base, href: "/journal" })).toBe(false);
    expect(shouldInterceptNavigationClick({ ...base, href: "/journal?tab=recent#top" })).toBe(false);

    expect(shouldInterceptNavigationClick({ ...base, metaKey: true })).toBe(false);
    expect(shouldInterceptNavigationClick({ ...base, ctrlKey: true })).toBe(false);
    expect(shouldInterceptNavigationClick({ ...base, shiftKey: true })).toBe(false);
    expect(shouldInterceptNavigationClick({ ...base, altKey: true })).toBe(false);
    expect(shouldInterceptNavigationClick({ ...base, button: 1 })).toBe(false);
    expect(shouldInterceptNavigationClick({ ...base, target: "_blank", href: "/support/urgent" })).toBe(false);
    expect(shouldInterceptNavigationClick({ ...base, download: true })).toBe(false);
    expect(shouldInterceptNavigationClick({ ...base, href: "tel:1553" })).toBe(false);
    expect(shouldInterceptNavigationClick({ ...base, href: "https://example.com" })).toBe(false);
    expect(shouldInterceptNavigationClick({ ...base, bypassGuard: true })).toBe(false);

    expect(normalizePathnameFromHref("/support/urgent?source=journal")).toBe("/support/urgent");
    expect(normalizePathnameFromHref("#urgent-danger")).toBeNull();
  });

  it("produces honest, non-destructive dialog copy across title-only, conflict, saving, and failed states", () => {
    const titleOnly = getLeaveDialogCopy({ status: "needs-content", title: "Draft heading", content: "" });
    expect(titleOnly.blocksSaveAndLeave).toBe(true);
    expect(titleOnly.saveBlockReason).toMatch(/title is still preserved/i);

    const conflict = getLeaveDialogCopy({ status: "conflict", title: "Local", content: "Text" });
    expect(conflict.blocksSaveAndLeave).toBe(true);
    expect(conflict.title).toMatch(/conflict/i);

    const saving = getLeaveDialogCopy({ status: "saving", title: "", content: "Writing" });
    expect(saving.blocksSaveAndLeave).toBe(false);
    expect(saving.description).toMatch(/already sent to the server may still finish/i);

    const failed = getLeaveDialogCopy({ status: "error", title: "", content: "Writing" });
    expect(failed.blocksSaveAndLeave).toBe(false);
    expect(failed.description).toMatch(/already received by the server/i);
  });
});
