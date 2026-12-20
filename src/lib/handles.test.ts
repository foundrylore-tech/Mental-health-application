import { describe, expect, it } from "vitest";
import { normalizeHandle, validHandle } from "./handles";
describe("pseudonymous handles", () => {
 it("reserves both brand spellings", () => {
   expect(validHandle("Calma")).toBe(false);
   expect(validHandle("KALMA")).toBe(false);
 });
 it("normalizes comparisons case-insensitively", () => expect(normalizeHandle(" QuietWillow ")).toBe("quietwillow"));
 it("enforces character, length, and reserved-name rules", () => { expect(validHandle("QuietWillow")).toBe(true); expect(validHandle("ab")).toBe(false); expect(validHandle("bad-name")).toBe(false); expect(validHandle("admin")).toBe(false); });
});
