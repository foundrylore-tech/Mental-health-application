import assert from "node:assert/strict";
import test from "node:test";
import { createJournalAutosaveController, type JournalSaveTransport } from "../src/components/app/journal-autosave";
import { getResponseErrorMessage, mapHttpErrorMessage } from "../src/lib/http-error";
import { isActive, isBottomNavItemActive, moreNav } from "../src/lib/navigation";

test("mapHttpErrorMessage and getResponseErrorMessage return calm non-technical copy", () => {
  assert.match(mapHttpErrorMessage(401, "Try again"), /session ended/i);
  assert.match(mapHttpErrorMessage(429, "Try again"), /pause a moment/i);
  assert.equal(mapHttpErrorMessage(503, "Try again", "internal-db-host"), "This service is temporarily paused right now. Please try again shortly.");
  assert.match(mapHttpErrorMessage(502, "Try again", "Raw DB error"), /something went wrong on our side/i);
  assert.equal(getResponseErrorMessage({ status: 400 }, { error: "Invalid entry" }, "Fallback"), "Invalid entry");
});

test("isBottomNavItemActive highlights More for secondary mobile routes without leaking into desktop sidebar matching", () => {
  for (const path of ["/mood", "/support-circles", "/support-circles/123", "/play", "/challenges", "/support", "/moderation"]) {
    assert.equal(isBottomNavItemActive(path, moreNav), true, `Expected More active for ${path}`);
    assert.equal(isActive(path, moreNav), false, `Expected sidebar More inactive for ${path}`);
  }
  assert.equal(isBottomNavItemActive("/home", moreNav), false);
});

test("journal-autosave ignores stale in-flight save results after switching entries", async () => {
  let resolveCreate!: (value: Awaited<ReturnType<JournalSaveTransport["create"]>>) => void;
  const create: JournalSaveTransport["create"] = () =>
    new Promise((resolve) => {
      resolveCreate = resolve;
    });

  let persistedCalls = 0;
  const controller = createJournalAutosaveController({
    transport: {
      create,
      update: async () => ({
        kind: "error",
        message: "unused",
        retryable: false,
      }),
    },
    debounceMs: 50,
    onPersisted: () => {
      persistedCalls += 1;
    },
  });

  controller.setDraft({ title: "Old draft", content: "In-flight text" });
  const pendingSave = controller.saveNow();

  // Switch to another saved entry while POST is still pending
  controller.loadEntry({
    id: "entry-b",
    title: "Entry B",
    content: "Saved B content",
    createdAt: "2026-12-16T08:00:00.000Z",
    updatedAt: "2026-12-16T08:00:00.000Z",
  });

  resolveCreate({
    kind: "ok",
    entry: {
      id: "entry-a",
      title: "Old draft",
      content: "In-flight text",
      createdAt: "2026-12-16T09:00:00.000Z",
      updatedAt: "2026-12-16T09:00:00.000Z",
    },
  });

  const saved = await pendingSave;
  assert.equal(saved, false);
  assert.equal(persistedCalls, 0);
  assert.equal(controller.getState().entryId, "entry-b");
  assert.equal(controller.getState().content, "Saved B content");
  assert.equal(controller.getState().status, "saved");
  controller.dispose();
});
