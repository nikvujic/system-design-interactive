import { describe, expect, it } from "vitest";
import { chunk, edited, ORIGINAL, sync } from "./chunking";

describe("chunking for file sync", () => {
  it("cuts a text into chunks that join back into it", () => {
    for (const method of ["fixed", "content"] as const)
      expect(chunk(ORIGINAL, method).join("")).toBe(ORIGINAL);
  });

  it("uploads nothing when nothing changed", () => {
    expect(sync("fixed", "none").uploaded).toBe(0);
    expect(sync("content", "none").uploaded).toBe(0);
  });

  it("uploads one or two chunks for a changed word, with either method", () => {
    expect(sync("fixed", "changeWord").uploaded).toBeLessThanOrEqual(2);
    expect(sync("content", "changeWord").uploaded).toBeLessThanOrEqual(2);
    expect(sync("content", "changeWord").uploaded).toBeGreaterThan(0);
  });

  it("re-uploads almost every fixed chunk after an insert at the start, but few content-defined ones", () => {
    const fixed = sync("fixed", "insertAtStart");
    const content = sync("content", "insertAtStart");
    expect(fixed.uploaded).toBeGreaterThanOrEqual(fixed.chunks.length - 1);
    expect(content.uploaded).toBeLessThanOrEqual(2);
  });

  it("uploads only the new tail after an append, with either method", () => {
    for (const method of ["fixed", "content"] as const) {
      const result = sync(method, "appendAtEnd");
      expect(result.uploadedChars).toBeLessThan(edited("appendAtEnd").length / 3);
    }
  });
});
