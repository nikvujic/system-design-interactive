import { describe, expect, it } from "vitest";
import { countVisitors, HyperLogLog } from "./hyperloglog";

describe("HyperLogLog", () => {
  it("estimates within a few standard errors (1.04 / sqrt(m))", () => {
    for (const bits of [8, 10, 12]) {
      const standardError = 1.04 / Math.sqrt(2 ** bits);
      for (const visitors of [10_000, 200_000])
        expect(countVisitors(visitors, bits).error).toBeLessThan(3 * standardError);
    }
  });

  it("shows an error near the typical one for every choice in the widget", () => {
    for (const visitors of [1_000, 100_000, 1_000_000])
      for (const bits of [4, 6, 8, 10, 12])
        expect(countVisitors(visitors, bits, 1).error).toBeLessThan((1.2 * 1.04) / Math.sqrt(2 ** bits));
  });

  it("ignores visitors seen again", () => {
    expect(countVisitors(50_000, 10, 1).estimate).toBe(countVisitors(50_000, 10, 5).estimate);
  });

  it("counts the union when two sketches merge", () => {
    const monday = new HyperLogLog(12);
    const tuesday = new HyperLogLog(12);
    for (let v = 0; v < 60_000; v++) monday.add(v);
    for (let v = 40_000; v < 100_000; v++) tuesday.add(v);
    monday.merge(tuesday);
    // 100,000 different visitors over the two days, 20,000 of them on both.
    expect(Math.abs(monday.estimate() - 100_000) / 100_000).toBeLessThan(0.05);
  });

  it("uses a few kilobytes where an exact list needs megabytes", () => {
    const result = countVisitors(1_000_000, 12, 1);
    expect(result.sketchBytes).toBe(3_072);
    expect(result.exactBytes).toBe(8_000_000);
  });
});
