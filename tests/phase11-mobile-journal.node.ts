import assert from "node:assert/strict";
import test from "node:test";
import { createJournalAutosaveController, type JournalSaveTransport } from "../src/components/app/journal-autosave";
import {
  getLeaveDialogCopy,
  hasUnsavedJournalWork,
  normalizePathnameFromHref,
  shouldInterceptNavigationClick,
} from "../src/lib/navigation-guard";

test("hasUnsavedJournalWork protects all active dirty/in-flight/error/conflict edit states and stays clean outside edit", () => {
  assert.equal(hasUnsavedJournalWork({ mode: "list", dirty: true, status: "unsaved" }), false);
  assert.equal(hasUnsavedJournalWork({ mode: "view", dirty: true, status: "error" }), false);
  assert.equal(hasUnsavedJournalWork({ mode: "edit", dirty: false, status: "idle" }), false);
  assert.equal(hasUnsavedJournalWork({ mode: "edit", dirty: false, status: "saved" }), false);

  assert.equal(hasUnsavedJournalWork({ mode: "edit", dirty: true, status: "needs-content" }), true);
  assert.equal(hasUnsavedJournalWork({ mode: "edit", dirty: true, status: "unsaved" }), true);
  assert.equal(hasUnsavedJournalWork({ mode: "edit", dirty: true, status: "saving" }), true);
  assert.equal(hasUnsavedJournalWork({ mode: "edit", dirty: false, status: "saving" }), true);
  assert.equal(hasUnsavedJournalWork({ mode: "edit", dirty: true, status: "error" }), true);
  assert.equal(hasUnsavedJournalWork({ mode: "edit", dirty: true, status: "conflict" }), true);
});

test("shouldInterceptNavigationClick guards internal SPA routes while preserving modifiers, new tabs, urgent links, and clean state", () => {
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

  assert.equal(shouldInterceptNavigationClick(base), true);
  assert.equal(shouldInterceptNavigationClick({ ...base, href: "/circles/" }), true);

  // Clean state or same path never blocks
  assert.equal(shouldInterceptNavigationClick({ ...base, hasUnsavedChanges: false }), false);
  assert.equal(shouldInterceptNavigationClick({ ...base, href: "/journal" }), false);
  assert.equal(shouldInterceptNavigationClick({ ...base, href: "/journal#top" }), false);

  // Browser standard escapes & modifiers remain intact
  assert.equal(shouldInterceptNavigationClick({ ...base, metaKey: true }), false);
  assert.equal(shouldInterceptNavigationClick({ ...base, ctrlKey: true }), false);
  assert.equal(shouldInterceptNavigationClick({ ...base, shiftKey: true }), false);
  assert.equal(shouldInterceptNavigationClick({ ...base, altKey: true }), false);
  assert.equal(shouldInterceptNavigationClick({ ...base, button: 1 }), false);
  assert.equal(shouldInterceptNavigationClick({ ...base, target: "_blank", href: "/support/urgent" }), false);
  assert.equal(shouldInterceptNavigationClick({ ...base, download: true }), false);
  assert.equal(shouldInterceptNavigationClick({ ...base, href: "tel:1553" }), false);
  assert.equal(shouldInterceptNavigationClick({ ...base, href: "https://example.com" }), false);
  assert.equal(shouldInterceptNavigationClick({ ...base, bypassGuard: true }), false);
  assert.equal(shouldInterceptNavigationClick({ ...base, defaultPrevented: true }), false);

  assert.equal(normalizePathnameFromHref("/mood?tab=week"), "/mood");
  assert.equal(normalizePathnameFromHref("#section"), null);
});

test("getLeaveDialogCopy gives honest, non-destructive guidance per state", () => {
  const titleOnly = getLeaveDialogCopy({ status: "needs-content", title: "My heading", content: "" });
  assert.equal(titleOnly.blocksSaveAndLeave, true);
  assert.match(titleOnly.saveBlockReason ?? "", /title is still preserved/i);

  const conflict = getLeaveDialogCopy({ status: "conflict", title: "Local", content: "Text" });
  assert.equal(conflict.blocksSaveAndLeave, true);
  assert.match(conflict.title, /conflict/i);

  const saving = getLeaveDialogCopy({ status: "saving", title: "", content: "Writing" });
  assert.equal(saving.blocksSaveAndLeave, false);
  assert.match(saving.description, /already sent to the server may still finish/i);

  const failed = getLeaveDialogCopy({ status: "error", title: "", content: "Writing" });
  assert.equal(failed.blocksSaveAndLeave, false);
  assert.match(failed.description, /already received by the server/i);
});

test("Save and leave waits for in-flight POST and follow-up PATCH before confirming leave", async () => {
  let resolvePost!: () => void;
  let resolvePatch!: () => void;
  let patchCount = 0;

  const transport: JournalSaveTransport = {
    create: async ({ title, content }) => {
      await new Promise<void>((r) => {
        resolvePost = r;
      });
      return {
        kind: "ok",
        entry: {
          id: "entry-live",
          title,
          content,
          createdAt: "2026-12-17T10:00:00.000Z",
          updatedAt: "2026-12-17T10:00:01.000Z",
        },
      };
    },
    update: async ({ id, title, content }) => {
      patchCount += 1;
      await new Promise<void>((r) => {
        resolvePatch = r;
      });
      return {
        kind: "ok",
        entry: {
          id,
          title,
          content,
          createdAt: "2026-12-17T10:00:00.000Z",
          updatedAt: "2026-12-17T10:00:02.000Z",
        },
      };
    },
  };

  const controller = createJournalAutosaveController({ transport, debounceMs: 5000 });
  controller.setDraft({ title: "Note", content: "First line" });
  const initialSave = controller.saveNow();

  // Edit arrives while POST is in flight; then user clicks Save and leave
  controller.setDraft({ content: "First line + second line" });
  const leaveSave = controller.saveNow();

  let leaveResolved = false;
  void leaveSave.then(() => {
    leaveResolved = true;
  });

  resolvePost();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(leaveResolved, false);
  assert.equal(patchCount, 1);

  resolvePatch();
  assert.equal(await initialSave, true);
  assert.equal(await leaveSave, true);
  assert.equal(controller.getState().status, "saved");
  assert.equal(controller.getState().dirty, false);
  controller.dispose();
});

test("dispose + resubscribe ignores late responses from earlier controller session", async () => {
  let resolveSlow!: () => void;
  const controller = createJournalAutosaveController({
    transport: {
      create: async ({ title, content }) => {
        await new Promise<void>((r) => {
          resolveSlow = r;
        });
        return {
          kind: "ok",
          entry: {
            id: "stale-id",
            title,
            content,
            createdAt: "2026-12-17T10:00:00.000Z",
            updatedAt: "2026-12-17T10:00:01.000Z",
          },
        };
      },
      update: async () => ({ kind: "error", message: "unused", retryable: false }),
    },
  });

  const unsub1 = controller.subscribe(() => {});
  controller.setDraft({ content: "Session 1 text" });
  const slowPromise = controller.saveNow();

  unsub1();
  controller.dispose();

  const states: string[] = [];
  const unsub2 = controller.subscribe((s) => states.push(s.entryId ?? "none"));
  resolveSlow();
  assert.equal(await slowPromise, false);
  assert.equal(controller.getState().entryId, null);
  assert.equal(controller.getState().content, "");
  assert.equal(states.includes("stale-id"), false);

  unsub2();
  controller.dispose();
});
