import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

describe("Phase 10 — Static asset hygiene guard", () => {
  it("rejects internal AI Studio prompt Markdown artifacts from public static assets", () => {
    const aistudioDir = path.join(process.cwd(), "public", "assets", "aistudio");
    if (fs.existsSync(aistudioDir)) {
      const entries = fs.readdirSync(aistudioDir, { recursive: true });
      for (const entry of entries) {
        const entryStr = String(entry);
        if (entryStr.endsWith(".md") || entryStr.includes("Prompt") || entryStr.includes("11_")) {
          throw new Error(`Forbidden internal developer asset found in public assets: ${entryStr}`);
        }
      }
    }
    expect(true).toBe(true);
  });
});
