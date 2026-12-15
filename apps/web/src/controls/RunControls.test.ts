import { describe, expect, it } from "vitest";
import { simClock, sliderMax } from "./RunControls";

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
