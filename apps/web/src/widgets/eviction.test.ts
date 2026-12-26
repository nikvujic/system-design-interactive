import { describe, expect, it } from "vitest";
import { type EvictionPolicy, hits, playReads, type ReadPattern } from "./eviction";

const hitsOf = (pattern: ReadPattern) =>
  (["oldest", "leastRecent", "leastFrequent"] as EvictionPolicy[]).map((policy) =>
    hits(playReads(pattern, policy)),
  );

// Counted by hand for a cache with three places that starts empty.
describe("twelve reads through a small cache", () => {
  it("drops a favorite only when it goes by age", () => {
    expect(hitsOf("favorite")).toEqual([4, 5, 5]);
    expect(playReads("favorite", "oldest")[5]).toEqual({
      item: "D",
      hit: false,
      dropped: "A",
      held: ["B", "C", "D"],
    });
    expect(playReads("favorite", "leastRecent")[5]?.dropped).toBe("B");
  });

  it("keeps the favorites through a job that reads everything only when it counts reads", () => {
    expect(hitsOf("scan")).toEqual([4, 4, 6]);
    expect(playReads("scan", "leastRecent").at(-3)?.held).toEqual(["D", "E", "F"]);
    expect(playReads("scan", "leastFrequent").at(-3)?.held).toEqual(["A", "B", "F"]);
  });

  it("never lets newcomers stay beside old favorites when it counts reads", () => {
    expect(hitsOf("moving")).toEqual([8, 8, 4]);
    expect(playReads("moving", "leastFrequent").at(-1)).toMatchObject({ item: "D", dropped: "C" });
  });
});
