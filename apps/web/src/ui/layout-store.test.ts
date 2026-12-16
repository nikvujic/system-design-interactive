import { describe, expect, it } from "vitest";
import { clampWidth, PANEL_WIDTH } from "./layout-store";

describe("clampWidth", () => {
  it("keeps a panel within its range and in whole pixels", () => {
    expect(clampWidth("left", 300.6)).toBe(301);
    expect(clampWidth("left", 50)).toBe(PANEL_WIDTH.left.min);
    expect(clampWidth("right", 5000)).toBe(PANEL_WIDTH.right.max);
  });
});
