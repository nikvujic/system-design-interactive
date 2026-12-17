import { describe, expect, it } from "vitest";
import { shardLoad } from "./shard-keys";

describe("shardLoad", () => {
  it("splits all of the traffic", () => {
    const { shards } = shardLoad("country", 8);
    expect(shards.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
  });

  it("spreads many similar key values close to evenly", () => {
    // 100,000 users with mild skew over 8 shards: each should be near its fair 12.5%.
    const { hottest } = shardLoad("user", 8);
    expect(hottest).toBeLessThan(0.125 * 1.2);
  });

  it("never puts less than the busiest key value on its shard", () => {
    for (const choice of ["user", "country", "product"] as const) {
      for (const shards of [2, 8, 32]) {
        const { hottest, topValue } = shardLoad(choice, shards);
        expect(hottest).toBeGreaterThanOrEqual(topValue);
      }
    }
  });

  it("stops improving once one key value outweighs a fair share", () => {
    // The busiest country alone is far above 1/32, so 32 shards still leave one far over its share.
    const { hottest, topValue } = shardLoad("country", 32);
    expect(topValue).toBeGreaterThan(1 / 32);
    expect(hottest / (1 / 32)).toBeGreaterThan(4);
  });
});
