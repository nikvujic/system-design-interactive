import { describe, expect, it } from "vitest";
import { JOB_SECONDS, JOBS, schedule } from "./jitter";

describe("jitter for scheduled jobs", () => {
  it("starts every job in the first second without jitter", () => {
    const result = schedule(0);
    expect(result.startsPerSecond[0]).toBe(JOBS);
    expect(result.peakRunning).toBe(JOBS);
  });

  it("spreads the jobs over the window, so the peak is near the average", () => {
    const result = schedule(60);
    expect(result.startsPerSecond.reduce((a, b) => a + b, 0)).toBe(JOBS);
    // 1,200 jobs over 60 seconds is 20 a second; random bunching adds a little.
    expect(result.peakStarts).toBeLessThan(40);
    expect(result.peakRunning).toBeLessThan(2 * 40 * JOB_SECONDS);
  });

  it("needs fewer workers the wider the spread", () => {
    expect(schedule(30).peakRunning).toBeLessThan(schedule(10).peakRunning);
  });
});
