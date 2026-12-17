import { describe, expect, it } from "vitest";
import { fanoutCost } from "./fanout";

describe("fanoutCost", () => {
  // 10 million users × 2 posts a day ÷ 86,400 s ≈ 231 posts a second; × 20 loads ≈ 2,315 loads a second.
  it("copies each post to every follower when pushing", () => {
    const push = fanoutCost("push");
    expect(push.postsPerSecond).toBeCloseTo(231.5, 0);
    expect(push.writesPerSecond).toBeCloseTo(46_296, -1);
    expect(push.readsPerSecond).toBeCloseTo(2_315, 0);
    expect(push.celebrityPostWrites).toBe(5_000_000);
  });

  it("reads every followed account on each feed load when pulling", () => {
    const pull = fanoutCost("pull");
    expect(pull.writesPerSecond).toBeCloseTo(231.5, 0);
    expect(pull.readsPerSecond).toBeCloseTo(462_963, -1);
  });

  it("keeps celebrity posts cheap and reads small with the hybrid", () => {
    const hybrid = fanoutCost("hybrid");
    expect(hybrid.celebrityPostWrites).toBe(1);
    // One feed plus five celebrities per load.
    expect(hybrid.readsPerSecond).toBeCloseTo(2_315 * 6, -1);
    expect(hybrid.readsPerSecond).toBeLessThan(fanoutCost("pull").readsPerSecond / 10);
  });
});
