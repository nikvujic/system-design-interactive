import { describe, expect, it } from "vitest";
import { rollOut } from "./rollout";

describe("rolling out a version with a bug", () => {
  it("fails fewer requests the fewer servers get it first", () => {
    // 1,000 requests a second, 30% failing, for two minutes, on all, a fifth and a twentieth of the servers.
    expect(rollOut("allAtOnce", 0.3).failedRequests).toBeCloseTo(36_000);
    expect(rollOut("batches", 0.3).failedRequests).toBeCloseTo(7_200);
    expect(rollOut("canary", 0.3).failedRequests).toBeCloseTo(1_800);
  });

  it("takes longer to notice a rare bug on one server", () => {
    // One server gets 50 requests a second; at 1% failing, 100 failures take 200 seconds.
    expect(rollOut("canary", 0.01).secondsToNotice).toBeCloseTo(200);
    expect(rollOut("allAtOnce", 0.01).secondsToNotice).toBe(60);
    expect(rollOut("canary", 0.01).failedRequests).toBeCloseTo(130);
    expect(rollOut("allAtOnce", 0.01).failedRequests).toBeCloseTo(1_200);
  });

  it("notices a bug before the next group of servers gets it", () => {
    for (const share of [0.01, 0.05, 0.3]) {
      expect(rollOut("batches", share).secondsToNotice).toBeLessThanOrEqual(60);
      expect(rollOut("canary", share).secondsToNotice).toBeLessThanOrEqual(5 * 60);
    }
  });
});
