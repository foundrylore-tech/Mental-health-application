import assert from "node:assert/strict";
import test from "node:test";
import { createJournalAutosaveController, type JournalSaveTransport } from "../src/components/app/journal-autosave";

function createSimulatedJournalServer() {
  type Row = {
    id: string;
    title: string;
    content: string;
    clientRequestId: string | null;
    createdAt: string;
    updatedAt: string;
  };
  const rows: Row[] = [];
  let seq = 0;

  return {
    rows,
    create(input: { title: string; content: string; clientRequestId?: string }) {
      const normalizedKey = input.clientRequestId?.toLowerCase() ?? null;
      if (normalizedKey) {
        const existing = rows.find((r) => r.clientRequestId === normalizedKey);
        if (existing) {
          if (existing.title !== input.title || existing.content !== input.content) {
            return {
              status: 409 as const,
              code: "CREATE_CONFLICT" as const,
              error: "A different reflection has already been saved for this request.",
            };
          }
          return {
            status: 200 as const,
            entry: {
              id: existing.id,
              title: existing.title,
              content: existing.content,
              createdAt: existing.createdAt,
              updatedAt: existing.updatedAt,
            },
          };
        }
      }

      seq += 1;
      const now = new Date(Date.parse("2026-12-17T12:00:00.000Z") + seq * 1000).toISOString();
      const row: Row = {
        id: `entry-${seq}`,
        title: input.title,
        content: input.content,
        clientRequestId: normalizedKey,
        createdAt: now,
        updatedAt: now,
      };
      rows.push(row);
      return {
        status: 201 as const,
        entry: {
          id: row.id,
          title: row.title,
          content: row.content,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        },
      };
    },
    update(input: { id: string; title: string; content: string; expectedUpdatedAt: string }) {
      const row = rows.find((r) => r.id === input.id);
      if (!row) {
        return { status: 404 as const };
      }
      if (row.updatedAt !== input.expectedUpdatedAt) {
        return {
          status: 409 as const,
          latestEntry: {
            id: row.id,
            title: row.title,
            content: row.content,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
          },
        };
      }
      seq += 1;
      row.title = input.title;
      row.content = input.content;
      row.updatedAt = new Date(Date.parse("2026-12-17T12:00:00.000Z") + seq * 1000).toISOString();
      return {
        status: 200 as const,
        entry: {
          id: row.id,
          title: row.title,
          content: row.content,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        },
      };
    },
  };
}

test("lost response + manual Save & view replays original snapshot with same clientRequestId then flushes newer edits via PATCH", async () => {
  const server = createSimulatedJournalServer();
  const seenKeys: string[] = [];
  let dropNextCreateResponse = true;

  const transport: JournalSaveTransport = {
    async create(input) {
      if (input.clientRequestId) seenKeys.push(input.clientRequestId);
      const res = server.create(input);
      if (dropNextCreateResponse) {
        dropNextCreateResponse = false;
        throw new Error("Simulated lost HTTP response after DB commit");
      }
      if (res.status === 409) {
        return { kind: "error", code: res.code, message: res.error, retryable: false };
      }
      return { kind: "ok", entry: res.entry };
    },
    async update(input) {
      const res = server.update(input);
      if (res.status === 200 && res.entry) {
        return { kind: "ok", entry: res.entry };
      }
      return { kind: "error", message: "Update failed", retryable: true };
    },
  };

  const controller = createJournalAutosaveController({
    transport,
    debounceMs: 20,
    retryDelayMs: 50,
  });

  const observedStatuses: string[] = [];
  controller.subscribe((next) => observedStatuses.push(next.status));

  controller.setDraft({ title: "Evening", content: "Snapshot v1" });
  const initialAttempt = await controller.saveNow();
  assert.equal(initialAttempt, false);
  assert.equal(server.rows.length, 1);
  assert.equal(controller.getState().status, "error");

  // Edit after lost response; ensure no automatic background duplicate retry runs
  controller.setDraft({ content: "Snapshot v1 + newer reflection" });
  await new Promise((r) => setTimeout(r, 90));
  assert.equal(seenKeys.length, 1);

  // Save & view / Retry save recovers cleanly: 1 logical row total, latest content saved
  const saveAndViewOk = await controller.saveNow();
  assert.equal(saveAndViewOk, true);
  assert.equal(seenKeys.length, 2);
  assert.equal(seenKeys[0], seenKeys[1]);
  assert.equal(server.rows.length, 1);
  assert.equal(server.rows[0].content, "Snapshot v1 + newer reflection");
  assert.equal(controller.getState().status, "saved");
  // "saved" only emitted after final PATCH finished
  assert.equal(observedStatuses.filter((s) => s === "saved").length, 1);

  controller.dispose();
});

test("delayed create response resolved after discard does not clobber rotated new draft key or UI state", async () => {
  const server = createSimulatedJournalServer();
  const seenKeys: string[] = [];
  let releaseFirstCreate!: () => void;

  const transport: JournalSaveTransport = {
    async create(input) {
      if (input.clientRequestId) seenKeys.push(input.clientRequestId);
      const isFirst = seenKeys.length === 1;
      const res = server.create(input);
      if (isFirst) {
        await new Promise<void>((resolve) => {
          releaseFirstCreate = resolve;
        });
      }
      if (res.status === 409) {
        return { kind: "error", code: res.code, message: res.error, retryable: false };
      }
      return { kind: "ok", entry: res.entry };
    },
    async update() {
      return { kind: "error", message: "unused", retryable: false };
    },
  };

  let persistedCount = 0;
  const controller = createJournalAutosaveController({
    transport,
    onPersisted: () => {
      persistedCount += 1;
    },
  });

  controller.setDraft({ title: "Same text", content: "Identical draft body" });
  const firstPending = controller.saveNow();

  // User discards draft and starts fresh with identical content -> must rotate key
  controller.loadEntry(null);
  assert.equal(controller.getState().title, "");
  assert.equal(controller.getState().content, "");

  controller.setDraft({ title: "Same text", content: "Identical draft body" });
  const secondOk = await controller.saveNow();
  assert.equal(secondOk, true);
  assert.equal(persistedCount, 1);

  // Release delayed first create now -> must be ignored without extra onPersisted or state clobber
  releaseFirstCreate();
  assert.equal(await firstPending, false);
  assert.equal(persistedCount, 1);
  assert.equal(seenKeys.length, 2);
  assert.notEqual(seenKeys[0], seenKeys[1]);
  assert.equal(controller.getState().entryId, "entry-2");

  controller.dispose();
  assert.equal(controller.getState().content, "");
  assert.equal(controller.getState().title, "");
});
