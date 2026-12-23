import { describe, expect, it } from "vitest";
import { conceptList, conceptName } from "./concept-name";

describe("concept names", () => {
  it("writes abbreviations and names as people do, and other words in lowercase", () => {
    expect(["cdn", "lsm-trees", "littles-law", "load-balancing"].map(conceptName)).toEqual([
      "CDN",
      "LSM trees",
      "Little's law",
      "load balancing",
    ]);
  });

  it("keeps the dot with the concept before it when a list wraps", () => {
    expect(conceptList(["dns", "failover"])).toBe("DNS\u00a0· failover");
  });
});
