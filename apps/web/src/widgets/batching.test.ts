import { describe, expect, it } from "vitest";
import { runBatches } from "./batching";

describe("batching answers on a GPU", () => {
  it("makes a fixed batch wait for its longest answer", () => {
    // Batches of 4 take 9, 8 and 7 seconds; 45 seconds of writing in 4 places x 24 seconds.
    const run = runBatches(4, false);
    expect(run.seconds).toBe(24);
    expect(run.used).toBeCloseTo(45 / 96);
    expect(run.answers[4]).toMatchObject({ request: 5, from: 9, to: 17 });
  });

  it("gives a free place to the next request at once with continuous batching", () => {
    // Worked out by hand: request 5 starts when request 1 ends, and the last answer ends at 13 s.
    const run = runBatches(4, true);
    expect(run.answers[4]).toMatchObject({ request: 5, from: 2, to: 10 });
    expect(run.seconds).toBe(13);
    expect(run.averageSeconds).toBeLessThan(runBatches(4, false).averageSeconds / 1.5);
  });

  it("makes no difference with one place, where every answer waits for all before it", () => {
    expect(runBatches(1, true)).toEqual(runBatches(1, false));
    expect(runBatches(1, true).seconds).toBe(45);
  });

  it("never writes two answers in one place at the same time", () => {
    for (const places of [2, 4, 6])
      for (const continuous of [true, false]) {
        const { answers } = runBatches(places, continuous);
        for (const a of answers)
          for (const b of answers)
            if (a !== b && a.place === b.place) expect(a.to <= b.from || b.to <= a.from).toBe(true);
      }
  });
});
