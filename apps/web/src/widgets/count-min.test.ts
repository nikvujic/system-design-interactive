import { describe, expect, it } from "vitest";
import { SONGS, sketch } from "./count-min";

describe("count-min sketch", () => {
  it("never estimates a song below its real plays", () => {
    for (const [width, depth] of [
      [20, 1],
      [100, 3],
      [1000, 4],
    ] as const)
      for (const t of sketch(width, depth).top) expect(t.estimate).toBeGreaterThanOrEqual(t.plays);
  });

  it("finds the true top songs with a few thousand counters, a fraction of one per song", () => {
    const result = sketch(1000, 4);
    expect(result.sameTop).toBe(true);
    expect(result.counters).toBeLessThan(SONGS);
    expect(result.worstError).toBeLessThan(0.05);
  });

  it("overestimates badly with too few counters", () => {
    expect(sketch(20, 1).worstError).toBeGreaterThan(0.5);
  });

  it("errs less with more rows of the same width", () => {
    expect(sketch(100, 4).worstError).toBeLessThan(sketch(100, 1).worstError);
  });
});
