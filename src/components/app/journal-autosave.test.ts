import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createJournalAutosaveController, type JournalSaveTransport } from "./journal-autosave";

describe("journal-autosave controller", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not create empty entries and autosaves after typing pauses", async () => {
    const create = vi.fn<JournalSaveTransport["create"]>(async ({ title, content }) => ({
      kind: "ok",
      entry: {
        id: "j-1",
        title,
        content,
        createdAt: "2026-12-13T10:00:00.000Z",
        updatedAt: "2026-12-13T10:00:00.000Z",
      },
    }));
    const update = vi.fn<JournalSaveTransport["update"]>();

    const controller = createJournalAutosaveController({
      transport: { create, update },
      debounceMs: 500,
    });

    // Opening editor or typing only whitespace or title does not persist an empty entry
    controller.setDraft({ title: "Draft title", content: "   " });
    await vi.advanceTimersByTimeAsync(1000);
    expect(create).not.toHaveBeenCalled();
    expect(controller.getState().status).toBe("needs-content");

    // Typing meaningful content triggers debounced create once
    controller.setDraft({ content: "First thoughtful sentence." });
    expect(controller.getState().status).toBe("unsaved");
    await vi.advanceTimersByTimeAsync(499);
    expect(create).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(create).toHaveBeenCalledTimes(1);
    expect(controller.getState().status).toBe("saved");
    expect(controller.getState().entryId).toBe("j-1");
    controller.dispose();
  });

  it("prevents duplicate creates and outdated responses when user continues typing during an in-flight save", async () => {
    let resolveCreate!: (val: Awaited<ReturnType<JournalSaveTransport["create"]>>) => void;
    const create = vi.fn<JournalSaveTransport["create"]>(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        }),
    );
    const update = vi.fn<JournalSaveTransport["update"]>(async ({ id, title, content }) => ({
      kind: "ok",
      entry: {
        id,
        title,
        content,
        createdAt: "2026-12-13T10:00:00.000Z",
        updatedAt: "2026-12-13T10:00:05.000Z",
      },
    }));

    const controller = createJournalAutosaveController({
      transport: { create, update },
      debounceMs: 300,
    });

    controller.setDraft({ title: "Evening", content: "Part 1" });
    await vi.advanceTimersByTimeAsync(300);
    expect(create).toHaveBeenCalledTimes(1);
    expect(controller.getState().status).toBe("saving");

    // User keeps typing while initial POST is still in flight
    controller.setDraft({ content: "Part 1 and Part 2" });

    resolveCreate({
      kind: "ok",
      entry: {
        id: "j-99",
        title: "Evening",
        content: "Part 1",
        createdAt: "2026-12-13T10:00:00.000Z",
        updatedAt: "2026-12-13T10:00:01.000Z",
      },
    });

    // Wait for follow-up PATCH flush
    await vi.advanceTimersByTimeAsync(0);
    expect(create).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({
      id: "j-99",
      title: "Evening",
      content: "Part 1 and Part 2",
      expectedUpdatedAt: "2026-12-13T10:00:01.000Z",
    });
    expect(controller.getState().status).toBe("saved");
    expect(controller.getState().content).toBe("Part 1 and Part 2");
    controller.dispose();
  });

  it("preserves unsaved draft across temporary network failures and recovers on retry", async () => {
    let attempt = 0;
    const create = vi.fn<JournalSaveTransport["create"]>(async ({ title, content }) => {
      attempt += 1;
      if (attempt === 1) {
        return {
          kind: "error",
          message: "Unable to save. Please try again.",
          retryable: true,
        };
      }
      return {
        kind: "ok",
        entry: {
          id: "j-net",
          title,
          content,
          createdAt: "2026-12-13T10:00:00.000Z",
          updatedAt: "2026-12-13T10:00:04.000Z",
        },
      };
    });

    const controller = createJournalAutosaveController({
      transport: { create, update: vi.fn() },
      debounceMs: 200,
      retryDelayMs: 1000,
    });

    controller.setDraft({ content: "Draft preserved offline" });
    await vi.advanceTimersByTimeAsync(200);
    expect(controller.getState().status).toBe("error");
    expect(controller.getState().content).toBe("Draft preserved offline");

    await vi.advanceTimersByTimeAsync(1000);
    controller.setDraft({ content: "Still editing" });
    await vi.advanceTimersByTimeAsync(2000);
    expect(attempt).toBe(1);
    expect(controller.getState().errorMessage).toContain("duplicate");
    await controller.saveNow();
    expect(controller.getState().content).toBe("Still editing");
    expect(attempt).toBe(2);
    expect(controller.getState().status).toBe("saved");
    controller.dispose();
  });

  it("supports effect cleanup followed by a fresh subscription", () => {
    const controller = createJournalAutosaveController({
      transport: { create: vi.fn(), update: vi.fn() },
    });
    controller.subscribe(vi.fn())();
    controller.dispose();
    const listener = vi.fn();
    controller.subscribe(listener);
    controller.setDraft({ content: "New draft" });
    expect(listener).toHaveBeenCalled();
    expect(controller.getState().dirty).toBe(true);
    controller.dispose();
  });

  it("handles concurrent save conflicts (409) with explicit accept or overwrite recovery", async () => {
    const update = vi
      .fn<JournalSaveTransport["update"]>()
      .mockResolvedValueOnce({
        kind: "conflict",
        message: "Newer version found.",
        latestEntry: {
          id: "j-1",
          title: "Remote title",
          content: "Remote content",
          createdAt: "2026-12-13T10:00:00.000Z",
          updatedAt: "2026-12-13T10:05:00.000Z",
        },
      })
      .mockResolvedValueOnce({
        kind: "ok",
        entry: {
          id: "j-1",
          title: "Local title",
          content: "Local content",
          createdAt: "2026-12-13T10:00:00.000Z",
          updatedAt: "2026-12-13T10:06:00.000Z",
        },
      });

    const controller = createJournalAutosaveController({
      transport: { create: vi.fn(), update },
      debounceMs: 200,
    });

    controller.loadEntry({
      id: "j-1",
      title: "Initial",
      content: "Initial content",
      createdAt: "2026-12-13T10:00:00.000Z",
      updatedAt: "2026-12-13T10:00:00.000Z",
    });

    controller.setDraft({ title: "Local title", content: "Local content" });
    const saved = await controller.saveNow();
    expect(saved).toBe(false);
    expect(controller.getState().status).toBe("conflict");
    expect(controller.getState().conflictEntry?.content).toBe("Remote content");

    const overwritten = await controller.overwriteConflictWithDraft();
    expect(overwritten).toBe(true);
    expect(controller.getState().status).toBe("saved");
    expect(controller.getState().updatedAt).toBe("2026-12-13T10:06:00.000Z");

    controller.dispose();
  });

  it("ignores stale in-flight save ok and error responses after switching entries", async () => {
    let resolveCreate!: (val: Awaited<ReturnType<JournalSaveTransport["create"]>>) => void;
    let resolveUpdate!: (val: Awaited<ReturnType<JournalSaveTransport["update"]>>) => void;

    const create = vi.fn<JournalSaveTransport["create"]>(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        }),
    );
    const update = vi.fn<JournalSaveTransport["update"]>(
      () =>
        new Promise((resolve) => {
          resolveUpdate = resolve;
        }),
    );
    const onPersisted = vi.fn();

    const controller = createJournalAutosaveController({
      transport: { create, update },
      debounceMs: 200,
      onPersisted,
    });

    controller.setDraft({ title: "Old draft", content: "Old writing" });
    const firstSave = controller.saveNow();

    // User switches to another saved entry before first save resolves
    controller.loadEntry({
      id: "j-next",
      title: "Entry Next",
      content: "Existing body",
      createdAt: "2026-12-13T09:00:00.000Z",
      updatedAt: "2026-12-13T09:00:00.000Z",
    });

    // Resolve stale first request with ok -> must not clobber Entry Next
    resolveCreate({
      kind: "ok",
      entry: {
        id: "j-old",
        title: "Old draft",
        content: "Old writing",
        createdAt: "2026-12-13T10:00:00.000Z",
        updatedAt: "2026-12-13T10:00:00.000Z",
      },
    });
    expect(await firstSave).toBe(false);
    expect(onPersisted).not.toHaveBeenCalled();
    expect(controller.getState().entryId).toBe("j-next");
    expect(controller.getState().status).toBe("saved");

    // Start editing Entry Next and trigger an update, then clear via loadEntry(null)
    controller.setDraft({ content: "Updated body" });
    const secondSave = controller.saveNow();
    controller.loadEntry(null);

    // Resolve stale error -> must not put blank editor into error state
    resolveUpdate({
      kind: "error",
      message: "Network timeout",
      retryable: true,
    });
    expect(await secondSave).toBe(false);
    expect(controller.getState().status).toBe("idle");
    expect(controller.getState().errorMessage).toBe("");

    controller.dispose();
  });
});
