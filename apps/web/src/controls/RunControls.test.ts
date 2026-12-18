import { describe, expect, it } from "vitest";
import { runShortcut, simClock, sliderRange } from "./RunControls";

describe("sliderRange", () => {
  it("leaves room for several times the design's traffic", () => {
    expect(sliderRange(2_000).max).toBe(10_000);
    expect(sliderRange(3_000).max).toBe(15_000);
    expect(sliderRange(4_100).max).toBe(21_000);
  });

  it("can be set back to a small design's own traffic", () => {
    for (const rate of [20, 30, 60, 150, 800, 1500]) {
      const { step, max } = sliderRange(rate);
      expect(rate % step).toBe(0);
      expect(rate).toBeGreaterThanOrEqual(step);
      expect(max).toBeGreaterThanOrEqual(rate * 5);
    }
  });
});

describe("simClock", () => {
  it("shows simulated time as minutes, seconds and tenths", () => {
    expect(simClock(0)).toBe("0:00.0");
    expect(simClock(6.34)).toBe("0:06.3");
    expect(simClock(58.3)).toBe("0:58.3");
    expect(simClock(125.06)).toBe("2:05.1");
  });
});

describe("runShortcut", () => {
  const press = (
    key: string,
    modifiers: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean }> = {},
  ) => ({
    key,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    ...modifiers,
  });

  it("plays or pauses with Space and restarts with R", () => {
    expect(runShortcut(press(" "))).toBe("toggle");
    expect(runShortcut(press("r"))).toBe("restart");
    expect(runShortcut(press("R"))).toBe("restart");
  });

  it("leaves other keys and keys with modifiers alone, such as Ctrl+R for reloading", () => {
    expect(runShortcut(press("x"))).toBeUndefined();
    expect(runShortcut(press("r", { ctrlKey: true }))).toBeUndefined();
    expect(runShortcut(press(" ", { metaKey: true }))).toBeUndefined();
  });
});
