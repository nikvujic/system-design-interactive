import { describe, expect, it } from "vitest";
import { sparkPath } from "./MetricTiles";

describe("sparkPath", () => {
  it("scales the values into the box with 0 at the bottom and the largest value at the top", () => {
    expect(sparkPath([0, 5, 10])).toBe("M0.0 21.0 L36.0 11.0 L72.0 1.0");
  });

  it("breaks the line where a value is missing", () => {
    expect(sparkPath([10, null, 10, 10])).toBe("M0.0 1.0 M48.0 1.0 L72.0 1.0");
  });

  it("draws nothing with fewer than two values", () => {
    expect(sparkPath([])).toBe("");
    expect(sparkPath([null, 3])).toBe("");
  });

  it("keeps a flat line of zeros on the bottom", () => {
    expect(sparkPath([0, 0])).toBe("M0.0 21.0 L72.0 21.0");
  });
});
