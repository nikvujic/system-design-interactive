import { describe, expect, it } from "vitest";
import { spreadLoad } from "./hot-key";

describe("a hot key in a cache spread over nodes", () => {
  it("keeps one node overloaded however many nodes are added", () => {
    // 100,000 lookups a second for the hot key alone, plus a share of the other 400,000.
    expect(spreadLoad(5, 1, false)).toEqual({
      hottest: 180_000,
      others: 80_000,
      holders: 1,
      overloaded: true,
    });
    expect(spreadLoad(20, 1, false)).toMatchObject({ hottest: 120_000, others: 20_000, overloaded: true });
  });

  it("is fixed by copying the key, or by keeping it on the app servers for a second", () => {
    expect(spreadLoad(10, 2, false)).toMatchObject({ hottest: 90_000, overloaded: false });
    expect(spreadLoad(5, 1, true)).toMatchObject({ hottest: 80_050, overloaded: false });
  });

  it("cannot have more copies than nodes", () => {
    expect(spreadLoad(2, 5, false).holders).toBe(2);
  });
});
