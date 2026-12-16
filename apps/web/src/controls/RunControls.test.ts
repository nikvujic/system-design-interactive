import { describe, expect, it } from "vitest";
import { runShortcut, simClock, sliderMax } from "./RunControls";

describe("sliderMax", () => {
  it("leaves room for several times the design's traffic", () => {
    expect(sliderMax(2_000)).toBe(10_000);
    expect(sliderMax(3_000)).toBe(15_000);
    expect(sliderMax(4_100)).toBe(21_000);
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
