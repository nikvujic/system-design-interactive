import { describe, expect, it } from "vitest";
import { allDoneAt, EVENTS, handle, outOfOrder } from "./ordering";

describe("handle", () => {
  it("handles one order's events out of order when they are spread round robin", () => {
    // A's slow payment check (4 units) sits on one partition while its shipping event, on another,
    // is handled first; B's and C's payment and shipping split the same way.
    const handled = handle("roundRobin");
    expect(outOfOrder(handled)).toEqual([
      { order: "A", step: 3, before: 2 },
      { order: "B", step: 3, before: 2 },
      // C's shipping starts on one consumer while its payment is still being handled on another.
      { order: "C", step: 3, before: 2 },
    ]);
  });

  it("keeps each order in sequence when every event of an order goes to the same partition", () => {
    const handled = handle("byOrder");
    expect(outOfOrder(handled)).toEqual([]);
    expect(new Set(handled.filter((e) => e.order === "A").map((e) => e.partition)).size).toBe(1);
  });

  it("keeps everything in sequence on one partition, but one consumer takes the total time of all events", () => {
    const handled = handle("onePartition");
    expect(outOfOrder(handled)).toEqual([]);
    // The consumer is never idle, so it finishes after the sum of all durations.
    expect(allDoneAt(handled)).toBe(EVENTS.reduce((sum, e) => sum + e.duration, 0));
    expect(allDoneAt(handle("byOrder"))).toBeLessThan(allDoneAt(handled));
  });

  it("starts nothing before it was written", () => {
    for (const spread of ["roundRobin", "byOrder", "onePartition"] as const) {
      for (const event of handle(spread)) expect(event.start).toBeGreaterThanOrEqual(event.writtenAt);
    }
  });
});
