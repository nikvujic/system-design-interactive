import { describe, expect, it } from "vitest";
import { METRICS } from "./metrics";

/** Sentences in a short piece of text, counted by their closing punctuation. */
const sentences = (text: string) => text.split(/[.!?](\s|$)/).filter((part) => part.trim().length > 0).length;

describe("metric explanations", () => {
  const entries = Object.entries(METRICS);

  it("explain every metric in one or two sentences per part", () => {
    for (const [id, entry] of entries) {
      for (const part of [entry.definition, entry.consequence]) {
        expect(sentences(part), `${id}: ${part}`).toBeGreaterThanOrEqual(1);
        expect(sentences(part), `${id}: ${part}`).toBeLessThanOrEqual(2);
      }
    }
  });

  it("use sentence case and end each part with a full stop", () => {
    for (const [id, entry] of entries) {
      for (const part of [entry.definition, entry.consequence]) {
        expect(part, id).toMatch(/^[A-Z].*\.$/);
      }
    }
  });

  it("give every metric its own name", () => {
    const terms = entries.map(([, entry]) => entry.term);
    expect(new Set(terms).size).toBe(terms.length);
  });
});
