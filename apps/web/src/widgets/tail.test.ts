import { describe, expect, it } from "vitest";
import { slowPageShare } from "./tail";

describe("slowPageShare", () => {
  it("is the backend's own slow chance with one backend", () => {
    expect(slowPageShare(1, 0.01, false)).toBeCloseTo(0.01, 10);
  });

  it("makes about 63% of pages slow when they wait on 100 backends that are each slow 1% of the time", () => {
    // 1 - 0.99^100 = 0.634, a well-known result for fan-out.
    expect(slowPageShare(100, 0.01, false)).toBeCloseTo(0.634, 3);
  });

  it("cuts slow pages to about 1% with hedging, since a call is slow only if both copies are", () => {
    // 1 - (1 - 0.0001)^100 = 0.00995.
    expect(slowPageShare(100, 0.01, true)).toBeCloseTo(0.00995, 5);
  });
});
