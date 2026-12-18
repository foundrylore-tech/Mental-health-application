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

  it("preserves unsaved draft across temporary network failures and recovers on manual retry without duplicate creates", async () => {
    const createRequests: Array<{ title: string; content: string; clientRequestId?: string }> = [];
    const create = vi.fn<JournalSaveTransport["create"]>(async (input) => {
      createRequests.push(input);
      if (createRequests.length === 1) {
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
          title: input.title,
          content: input.content,
          createdAt: "2026-12-13T10:00:00.000Z",
          updatedAt: "2026-12-13T10:00:04.000Z",
        },
      };
    });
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
    expect(createRequests).toHaveLength(1);
    expect(controller.getState().errorMessage).toContain("duplicate");

    const ok = await controller.saveNow();
    expect(ok).toBe(true);
    expect(createRequests).toHaveLength(2);
    expect(createRequests[0].clientRequestId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(createRequests[1].clientRequestId).toBe(createRequests[0].clientRequestId);
    expect(createRequests[1].content).toBe("Draft preserved offline");
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({
      id: "j-net",
      title: "",
      content: "Still editing",
      expectedUpdatedAt: "2026-12-13T10:00:04.000Z",
    });
    expect(controller.getState().content).toBe("Still editing");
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

  it("replays original snapshot after lost server-commit response, stays unsaved until PATCH finishes, and never creates a second entry", async () => {
    const dbRows = new Map<string, { id: string; title: string; content: string; createdAt: string; updatedAt: string }>();
    const byKey = new Map<string, string>();
    const statusesDuringFlow: string[] = [];
    let failFollowUpPatch = true;

    const create = vi.fn<JournalSaveTransport["create"]>(async ({ title, content, clientRequestId }) => {
      const existingId = clientRequestId ? byKey.get(clientRequestId) : undefined;
      if (!existingId) {
        const id = `entry-${dbRows.size + 1}`;
        const row = {
          id,
          title,
          content,
          createdAt: "2026-12-17T10:00:00.000Z",
          updatedAt: "2026-12-17T10:00:01.000Z",
        };
        dbRows.set(id, row);
        if (clientRequestId) byKey.set(clientRequestId, id);
        // Simulate lost response after DB commit!
        throw new Error("Connection reset before response arrived");
      }
      const existing = dbRows.get(existingId)!;
      if (existing.title !== title || existing.content !== content) {
        return { kind: "error", code: "CREATE_CONFLICT", message: "Conflict", retryable: false };
      }
      return { kind: "ok", entry: existing };
    });

    const update = vi.fn<JournalSaveTransport["update"]>(async ({ id, title, content, expectedUpdatedAt }) => {
      const row = dbRows.get(id)!;
      if (failFollowUpPatch) {
        failFollowUpPatch = false;
        return { kind: "error", message: "Temporary blip", retryable: true };
      }
      expect(expectedUpdatedAt).toBe(row.updatedAt);
      const updated = { ...row, title, content, updatedAt: "2026-12-17T10:00:09.000Z" };
      dbRows.set(id, updated);
      return { kind: "ok", entry: updated };
    });

    const controller = createJournalAutosaveController({
      transport: { create, update },
      debounceMs: 200,
    });
    const unsubscribe = controller.subscribe((s) => statusesDuringFlow.push(s.status));

    controller.setDraft({ title: "First", content: "Original v1" });
    await vi.advanceTimersByTimeAsync(200);
    expect(dbRows.size).toBe(1);
    expect(controller.getState().status).toBe("error");
    expect(controller.getState().entryId).toBeNull();

    // User keeps editing after lost response
    controller.setDraft({ content: "Edited v2" });
    expect(create).toHaveBeenCalledTimes(1);

    // User clicks Save now / Retry save / Save & view:
    // Replays Original v1 -> confirms entry -> tries PATCH for Edited v2 -> PATCH fails first!
    const retryOk = await controller.saveNow();
    expect(retryOk).toBe(false);
    expect(dbRows.size).toBe(1);
    expect(controller.getState().entryId).toBe("entry-1");
    expect(controller.getState().status).toBe("error");
    // Must NEVER have emitted "saved" while Edited v2 was unpersisted
    expect(statusesDuringFlow).not.toContain("saved");
    expect(statusesDuringFlow).toContain("unsaved");

    // Next retry uses PATCH (never POST!) and saves Edited v2 cleanly
    const finalOk = await controller.saveNow();
    expect(finalOk).toBe(true);
    expect(create).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenCalledTimes(2);
    expect(dbRows.size).toBe(1);
    expect(dbRows.get("entry-1")?.content).toBe("Edited v2");
    expect(controller.getState().status).toBe("saved");

    unsubscribe();
    controller.dispose();
  });

  it("handles CREATE_CONFLICT without overwriting draft, rotates clientRequestId across drafts, and clears memory on discard and dispose", async () => {
    const keys: string[] = [];
    const create = vi.fn<JournalSaveTransport["create"]>(async ({ clientRequestId }) => {
      if (clientRequestId) keys.push(clientRequestId);
      return {
        kind: "error",
        code: "CREATE_CONFLICT",
        message: "A different reflection has already been saved for this request.",
        retryable: false,
      };
    });
    const onPersisted = vi.fn();

    const controller = createJournalAutosaveController({
      transport: { create, update: vi.fn() },
      debounceMs: 100,
      retryDelayMs: 500,
      onPersisted,
    });

    controller.setDraft({ title: "Private title", content: "Identical text" });
    const saved = await controller.saveNow();
    expect(saved).toBe(false);
    expect(controller.getState().status).toBe("error");
    expect(controller.getState().dirty).toBe(true);
    expect(controller.getState().content).toBe("Identical text");
    expect(onPersisted).not.toHaveBeenCalled();

    // No automatic retry loop on 409 CREATE_CONFLICT
    await vi.advanceTimersByTimeAsync(2000);
    expect(create).toHaveBeenCalledTimes(1);

    // Discard via loadEntry(null) clears previous draft & rotates clientRequestId for a fresh draft with same text
    controller.loadEntry(null);
    expect(controller.getState().content).toBe("");
    expect(controller.getState().dirty).toBe(false);

    controller.setDraft({ title: "Private title", content: "Identical text" });
    await controller.saveNow();
    expect(keys).toHaveLength(2);
    expect(keys[1]).not.toBe(keys[0]);

    // Dispose clears sensitive draft state from memory
    controller.dispose();
    expect(controller.getState().title).toBe("");
    expect(controller.getState().content).toBe("");
    expect(controller.getState().dirty).toBe(false);
  });

  it("treats malformed ok create payload as ambiguous and keeps 401 session error clear on manual retry", async () => {
    let call = 0;
    const create = vi.fn<JournalSaveTransport["create"]>(async () => {
      call += 1;
      if (call === 1) {
        // Malformed entry returned by buggy/truncated 2xx response
        return { kind: "ok", entry: { id: "" } } as unknown as Awaited<ReturnType<JournalSaveTransport["create"]>>;
      }
      return {
        kind: "error",
        message: "Your session ended. Please sign in again to continue.",
        retryable: false,
      };
    });

    const controller = createJournalAutosaveController({
      transport: { create, update: vi.fn() },
      debounceMs: 100,
    });

    controller.setDraft({ content: "Protected thought" });
    await vi.advanceTimersByTimeAsync(100);
    expect(controller.getState().status).toBe("error");
    expect(controller.getState().errorMessage).toContain("duplicate");

    // Auto-retry stays paused
    await vi.advanceTimersByTimeAsync(5000);
    expect(call).toBe(1);

    // Manual retry returns 401 -> displays session ended calmly without replacing with generic uncertain text
    await controller.saveNow();
    expect(call).toBe(2);
    expect(controller.getState().errorMessage).toMatch(/session ended/i);
    expect(controller.getState().content).toBe("Protected thought");
    controller.dispose();
  });

  it("marks title-only new drafts as dirty (needs-content) until cleared or body added", async () => {
    const create = vi.fn<JournalSaveTransport["create"]>();
    const controller = createJournalAutosaveController({
      transport: { create, update: vi.fn() },
      debounceMs: 100,
    });

    controller.setDraft({ title: "Quiet morning" });
    expect(controller.getState().dirty).toBe(true);
    expect(controller.getState().status).toBe("needs-content");

    await vi.advanceTimersByTimeAsync(500);
    expect(create).not.toHaveBeenCalled();

    // Clearing title returns blank new entry to clean idle state
    controller.setDraft({ title: "   " });
    expect(controller.getState().dirty).toBe(false);
    expect(controller.getState().status).toBe("idle");

    // Save now on title-only draft sets needs-content cleanly without discarding title
    controller.setDraft({ title: "Title kept safe" });
    const ok = await controller.saveNow();
    expect(ok).toBe(false);
    expect(controller.getState().status).toBe("needs-content");
    expect(controller.getState().title).toBe("Title kept safe");
    expect(controller.getState().dirty).toBe(true);
    controller.dispose();
  });

  it("waits for in-flight POST and follow-up PATCH confirmation when saveNow is called mid-save", async () => {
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

    const controller = createJournalAutosaveController({
      transport: { create, update },
      debounceMs: 200,
    });

    controller.setDraft({ title: "Evening", content: "v1" });
    await vi.advanceTimersByTimeAsync(200);
    expect(controller.getState().status).toBe("saving");

    // Newer edit arrives while POST is still running, then Save and leave is clicked
    controller.setDraft({ content: "v1 + v2" });
    const leaveSavePromise = controller.saveNow();

    let settled = false;
    void leaveSavePromise.then(() => {
      settled = true;
    });

    resolveCreate({
      kind: "ok",
      entry: {
        id: "j-inflight",
        title: "Evening",
        content: "v1",
        createdAt: "2026-12-17T10:00:00.000Z",
        updatedAt: "2026-12-17T10:00:01.000Z",
      },
    });

    await vi.advanceTimersByTimeAsync(0);
    // Must STILL be pending until follow-up PATCH confirms v1 + v2!
    expect(settled).toBe(false);
    expect(update).toHaveBeenCalledTimes(1);

    resolveUpdate({
      kind: "ok",
      entry: {
        id: "j-inflight",
        title: "Evening",
        content: "v1 + v2",
        createdAt: "2026-12-17T10:00:00.000Z",
        updatedAt: "2026-12-17T10:00:02.000Z",
      },
    });

    expect(await leaveSavePromise).toBe(true);
    expect(controller.getState().status).toBe("saved");
    expect(controller.getState().dirty).toBe(false);
    controller.dispose();
  });

  it("resolves saveNow false when follow-up PATCH during Save and leave fails", async () => {
    let resolveCreate!: (val: Awaited<ReturnType<JournalSaveTransport["create"]>>) => void;

    const create = vi.fn<JournalSaveTransport["create"]>(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        }),
    );
    const update = vi.fn<JournalSaveTransport["update"]>(async () => ({
      kind: "error" as const,
      message: "Patch failed offline",
      retryable: true,
    }));

    const controller = createJournalAutosaveController({
      transport: { create, update },
      debounceMs: 100,
    });

    controller.setDraft({ content: "v1" });
    await vi.advanceTimersByTimeAsync(100);
    controller.setDraft({ content: "v2" });

    const leaveSavePromise = controller.saveNow();
    resolveCreate({
      kind: "ok",
      entry: {
        id: "j-patch-fail",
        title: "",
        content: "v1",
        createdAt: "2026-12-17T10:00:00.000Z",
        updatedAt: "2026-12-17T10:00:01.000Z",
      },
    });

    expect(await leaveSavePromise).toBe(false);
    expect(controller.getState().status).toBe("error");
    expect(controller.getState().dirty).toBe(true);
    expect(controller.getState().content).toBe("v2");
    controller.dispose();
  });

  it("Phase 11.3 acceptance sequence: lost commit + multiple edits + stale callback + retry + conflict + subscription remount/account reset", async () => {
    const serverRows = new Map<string, { id: string; title: string; content: string; createdAt: string; updatedAt: string }>();
    const requestKeys = new Map<string, string>();
    let failFirstCreateResponse = true;
    let triggerConflictOnNextPatch = false;
    let resolveDelayedUpdate!: (val: Awaited<ReturnType<JournalSaveTransport["update"]>>) => void;
    let holdUpdatePromise = false;

    const transport: JournalSaveTransport = {
      create: vi.fn(async ({ title, content, clientRequestId }) => {
        const key = clientRequestId ?? "";
        const existingId = key ? requestKeys.get(key) : undefined;
        if (!existingId) {
          const row = {
            id: `entry-${serverRows.size + 1}`,
            title,
            content,
            createdAt: "2026-12-17T11:00:00.000Z",
            updatedAt: "2026-12-17T11:00:01.000Z",
          };
          serverRows.set(row.id, row);
          if (key) requestKeys.set(key, row.id);
          if (failFirstCreateResponse) {
            failFirstCreateResponse = false;
            throw new Error("Socket closed after commit");
          }
          return { kind: "ok" as const, entry: row };
        }
        const existing = serverRows.get(existingId)!;
        if (existing.title !== title || existing.content !== content) {
          return { kind: "error" as const, code: "CREATE_CONFLICT" as const, message: "Conflict", retryable: false };
        }
        return { kind: "ok" as const, entry: existing };
      }),
      update: vi.fn(async ({ id, title, content, expectedUpdatedAt }) => {
        if (holdUpdatePromise) {
          return await new Promise<Awaited<ReturnType<JournalSaveTransport["update"]>>>((resolve) => {
            resolveDelayedUpdate = resolve;
          });
        }
        const row = serverRows.get(id)!;
        if (triggerConflictOnNextPatch || expectedUpdatedAt !== row.updatedAt) {
          triggerConflictOnNextPatch = false;
          return {
            kind: "conflict" as const,
            message: "Remote newer version",
            latestEntry: { ...row, content: "Remote newer edit", updatedAt: "2026-12-17T11:05:00.000Z" },
          };
        }
        const nextRow = { ...row, title, content, updatedAt: `2026-12-17T11:00:0${serverRows.size + 2}.000Z` };
        serverRows.set(id, nextRow);
        return { kind: "ok" as const, entry: nextRow };
      }),
    };

    const controller = createJournalAutosaveController({ transport, debounceMs: 200 });
    const unsubA = controller.subscribe(vi.fn());

    // 1. Auto-save POST commits on server then loses response
    controller.setDraft({ title: "Phase 11", content: "v1" });
    await vi.advanceTimersByTimeAsync(200);
    expect(serverRows.size).toBe(1);
    expect(controller.getState().status).toBe("error");

    // 2. User makes several more edits while offline/error
    controller.setDraft({ content: "v2" });
    controller.setDraft({ content: "v3 final" });
    await vi.advanceTimersByTimeAsync(2000);
    expect(serverRows.size).toBe(1);

    // 3. Manual retry (e.g., Save and leave) replays v1, then PATCHes v3 final — only 1 creation!
    expect(await controller.saveNow()).toBe(true);
    expect(serverRows.size).toBe(1);
    expect(serverRows.get("entry-1")?.content).toBe("v3 final");
    expect(controller.getState().status).toBe("saved");
    expect(controller.getState().dirty).toBe(false);

    // 4. Subsequent conflict puts controller into conflict (guard stays armed)
    controller.setDraft({ content: "v4 local edit" });
    triggerConflictOnNextPatch = true;
    expect(await controller.saveNow()).toBe(false);
    expect(controller.getState().status).toBe("conflict");
    expect(controller.getState().dirty).toBe(true);

    // 5. Simulate navigating away/clearing or account switch while a delayed update callback is outstanding
    controller.acceptConflictLatest();
    controller.setDraft({ content: "v5 before switch" });
    holdUpdatePromise = true;
    const staleUpdatePromise = controller.saveNow();

    // Dispose / account switch wipes Account A private UI state immediately
    unsubA();
    controller.dispose();
    expect(controller.getState().title).toBe("");
    expect(controller.getState().content).toBe("");
    expect(controller.getState().entryId).toBeNull();
    expect(controller.getState().dirty).toBe(false);

    // Subscription remount for Account B + resolve stale pre-switch response -> zero stale UI!
    const statesB: string[] = [];
    const unsubB = controller.subscribe((s) => statesB.push(s.entryId ?? "none"));
    resolveDelayedUpdate({
      kind: "ok",
      entry: {
        id: "entry-1",
        title: "Phase 11",
        content: "v5 before switch",
        createdAt: "2026-12-17T11:00:00.000Z",
        updatedAt: "2026-12-17T11:09:00.000Z",
      },
    });
    expect(await staleUpdatePromise).toBe(false);
    expect(controller.getState().entryId).toBeNull();
    expect(controller.getState().content).toBe("");
    expect(statesB).not.toContain("entry-1");

    // Account B can start clean writing after remount
    controller.setDraft({ content: "Account B fresh reflection" });
    expect(controller.getState().dirty).toBe(true);
    expect(controller.getState().status).toBe("unsaved");

    unsubB();
    controller.dispose();
  });

  it("keeps draft, paused auto-retry, and stable clientRequestId across 503 missing-schema failures until manual retry succeeds", async () => {
    const createCalls: Array<{ title: string; content: string; clientRequestId?: string }> = [];
    const create = vi.fn<JournalSaveTransport["create"]>(async (input) => {
      createCalls.push(input);
      if (createCalls.length === 1) {
        return {
          kind: "error",
          message: "Journal saving is temporarily paused during a database update. Please try again shortly.",
          retryable: true,
        };
      }
      return {
        kind: "ok",
        entry: {
          id: "entry-migrated",
          title: input.title,
          content: input.content,
          createdAt: "2026-12-18T00:00:00.000Z",
          updatedAt: "2026-12-18T00:00:01.000Z",
        },
      };
    });
    const update = vi.fn<JournalSaveTransport["update"]>();
    const controller = createJournalAutosaveController({
      transport: { create, update },
      debounceMs: 200,
      retryDelayMs: 500,
    });

    controller.setDraft({ title: "Migration check", content: "Held safely in memory" });
    await vi.advanceTimersByTimeAsync(200);
    expect(controller.getState().status).toBe("error");
    expect(controller.getState().dirty).toBe(true);
    expect(controller.getState().content).toBe("Held safely in memory");

    // Auto-retry stays paused so unmigrated server isn't hammered
    await vi.advanceTimersByTimeAsync(5000);
    expect(createCalls).toHaveLength(1);
    expect(createCalls[0].clientRequestId).toBeTruthy();

    // Once migration completes, manual retry sends same clientRequestId cleanly without falling back to unkeyed POST
    expect(await controller.saveNow()).toBe(true);
    expect(createCalls).toHaveLength(2);
    expect(createCalls[1].clientRequestId).toBe(createCalls[0].clientRequestId);
    expect(controller.getState().status).toBe("saved");
    expect(controller.getState().entryId).toBe("entry-migrated");
    controller.dispose();
  });
});



