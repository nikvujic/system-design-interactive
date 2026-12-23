import { describe, expect, it } from "vitest";
import { groupPoints, search } from "./vector-search";

/** Two groups on a line, around 1 and 9. The point at 4 is in the left group, the one at 6 in the right. */
const POINTS = [0, 1, 4, 6, 9, 10].map((x) => ({ x, y: 0 }));
const GROUPS = [
  { center: { x: 1, y: 0 }, members: [0, 1, 2] },
  { center: { x: 9, y: 0 }, members: [3, 4, 5] },
];

describe("searching the nearest groups only", () => {
  it("compares with the points of the nearest group and misses a closer one across the border", () => {
    // From 4.9 the left center is nearer (3.9 against 4.1), yet of the two nearest points, 4 and 6, one is right.
    const result = search(POINTS, GROUPS, { x: 4.9, y: 0 }, 1, 2);
    expect(result.compared).toEqual([0, 1, 2]);
    expect(result.found).toEqual([2, 1]);
    expect(result.nearest).toEqual([2, 3]);
    expect(result.missed).toEqual([3]);
  });

  it("finds everything when it searches every group", () => {
    const result = search(POINTS, GROUPS, { x: 4.9, y: 0 }, 2, 2);
    expect(result.compared).toHaveLength(6);
    expect(result.missed).toEqual([]);
  });
});

describe("dividing points into groups", () => {
  it("puts points that lie together in one group, with its center in their middle", () => {
    const apart = [0, 10, 1, 11, 2, 12].map((x) => ({ x, y: 0 }));
    const groups = groupPoints(apart, 2).sort((a, b) => a.center.x - b.center.x);
    expect(groups).toEqual([
      { center: { x: 1, y: 0 }, members: [0, 2, 4] },
      { center: { x: 11, y: 0 }, members: [1, 3, 5] },
    ]);
  });
});
