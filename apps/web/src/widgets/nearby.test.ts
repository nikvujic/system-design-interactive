import { describe, expect, it } from "vitest";
import { searchNearby } from "./nearby";

// A 6 by 6 km map with 1 km cells.
const MAP = { cells: 6, cellKm: 1 };

describe("searchNearby", () => {
  const acrossTheEdge = { x: 3.1, y: 2.6 }; // cell (3, 2), 0.22 km from the rider below
  const sameCell = { x: 2.2, y: 2.1 }; // cell (2, 2), 0.8 km away
  const rider = { x: 2.9, y: 2.5 }; // cell (2, 2), close to its right edge

  it("misses a closer driver across the cell edge when only the rider's cell is searched", () => {
    const result = searchNearby(MAP, [acrossTheEdge, sameCell], rider, false);
    expect(result.found).toBe(1);
    expect(result.nearest).toBe(0);
    expect(result.searchedCells).toEqual([{ col: 2, row: 2 }]);
    expect(result.checked).toEqual([1]);
  });

  it("finds it when the eight neighbouring cells are searched too", () => {
    const result = searchNearby(MAP, [acrossTheEdge, sameCell], rider, true);
    expect(result.found).toBe(0);
    expect(result.searchedCells).toHaveLength(9);
    expect(result.checked).toEqual([0, 1]);
  });

  it("finds nobody when the searched cells are empty", () => {
    const result = searchNearby(MAP, [{ x: 5.5, y: 5.5 }], { x: 0.5, y: 0.5 }, true);
    expect(result.found).toBeUndefined();
    expect(result.nearest).toBe(0);
    expect(result.checked).toEqual([]);
  });

  it("leaves out neighbours that would be off the map", () => {
    const result = searchNearby(MAP, [], { x: 0.5, y: 0.5 }, true);
    expect(result.searchedCells).toEqual([
      { col: 0, row: 0 },
      { col: 1, row: 0 },
      { col: 0, row: 1 },
      { col: 1, row: 1 },
    ]);
  });

  it("counts a point on the far edge of the map as being in the last cell", () => {
    const result = searchNearby(MAP, [], { x: 6, y: 6 }, false);
    expect(result.searchedCells).toEqual([{ col: 5, row: 5 }]);
  });
});
