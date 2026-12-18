import { describe, expect, it } from "vitest";
import { doubleBooked, playBooking } from "./booking";

describe("playBooking", () => {
  it("promises the seat to both fans when each checks before either inserts", () => {
    const steps = playBooking("checkThenInsert");
    expect(steps.at(-1)!.holders).toEqual(["A", "B"]);
    expect(doubleBooked(steps)).toBe(true);
  });

  it("gives the seat to one fan with a unique constraint or a conditional update", () => {
    for (const approach of ["uniqueConstraint", "conditionalUpdate"] as const) {
      const steps = playBooking(approach);
      expect(steps.at(-1)!.holders).toEqual(["A"]);
      expect(doubleBooked(steps)).toBe(false);
    }
  });
});
