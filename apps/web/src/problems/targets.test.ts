import { PROBLEMS } from "@sdi/content";
import { describe, expect, it } from "vitest";
import { checkDescription, formatLimit, formatTargetValue } from "./targets";

describe("formatTargetValue", () => {
  it("shows each metric with its unit", () => {
    expect(formatTargetValue("latencyP99Ms", 8.34)).toBe("8.3 ms");
    expect(formatTargetValue("latencyP99Ms", 1420.4)).toBe("1,420 ms");
    expect(formatTargetValue("errorRate", 0.001)).toBe("0.10%");
    expect(formatTargetValue("errorRate", 0.166)).toBe("16.6%");
    expect(formatTargetValue("monthlyCost", 260)).toBe("$260/mo");
  });

  it("writes a target as a limit", () => {
    expect(formatLimit({ metric: "latencyP99Ms", max: 20 })).toBe("< 20 ms");
  });
});

describe("checkDescription", () => {
  it("names every scenario the check runs and the number of seeds", () => {
    expect(checkDescription(PROBLEMS[0]!)).toEqual({
      scenarios: ["Today's traffic", "10% more traffic"],
      rule: "Each runs with 3 different random seeds. A design passes only if every run meets every target.",
    });
  });
});
