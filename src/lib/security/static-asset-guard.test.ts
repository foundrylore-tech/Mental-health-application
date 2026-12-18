import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

function scanDirectoryForInternalArtifacts(dirPath: string, label: string) {
  if (!fs.existsSync(dirPath)) return;
  const entries = fs.readdirSync(dirPath, { recursive: true });
  for (const entry of entries) {
    const entryStr = String(entry);
    const fullPath = path.join(dirPath, entryStr);
    if (fs.existsSync(fullPath) && fs.statSync(fullPath).isDirectory()) {
      continue;
    }
    const lower = entryStr.toLowerCase();
    if (
      lower.endsWith(".md") ||
      entryStr.includes("Prompt") ||
      lower.includes("aistudio") ||
      /(^|[/\\])11_\d+/.test(entryStr)
    ) {
      throw new Error(`Forbidden internal developer artifact found in ${label}: ${entryStr}`);
    }
  }
}

describe("Phase 10 & Phase 11 — Static and emitted asset hygiene guard", () => {
  it("rejects internal AI Studio prompt Markdown artifacts from public/ and emitted .open-next/assets/", () => {
    scanDirectoryForInternalArtifacts(path.join(process.cwd(), "public"), "public");
    scanDirectoryForInternalArtifacts(path.join(process.cwd(), ".open-next", "assets"), ".open-next/assets");
    expect(true).toBe(true);
  });
});
