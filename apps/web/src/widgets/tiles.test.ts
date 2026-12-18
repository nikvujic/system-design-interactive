import { describe, expect, it } from "vitest";
import { pyramid } from "./tiles";

describe("tile pyramid", () => {
  it("quadruples the tiles at each zoom level", () => {
    expect(pyramid(0).tilesAtLevel).toBe(1);
    expect(pyramid(1).tilesAtLevel).toBe(4);
    expect(pyramid(10).tilesAtLevel).toBe(1_048_576);
  });

  it("counts every level up to the chosen one", () => {
    expect(pyramid(2).tilesUpTo).toBe(1 + 4 + 16);
  });

  it("needs petabytes to draw every street-level tile ahead of time", () => {
    // Zoom 18: about 92 billion tiles in all, at 20 KB each.
    expect(pyramid(18).tilesUpTo).toBeGreaterThan(9e10);
    expect(pyramid(18).bytesUpTo).toBeGreaterThan(1e15);
  });
});
