import { checkDesign } from "@sdi/engine";
import type { Design } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { PROBLEMS } from "./index";

/** The usual ways to give a database more room must not pass: none of them lets one row take more orders. */
describe("found-44-the-last-pair", () => {
  const problem = PROBLEMS.find((p) => p.id === "found-44-the-last-pair")!;
  const [split, , cached] = problem.referenceSolutions;
  /** A reference solution with its database changed; the budget, which some of these miss too, is left out. */
  const check = (solution: Design, database: object) =>
    checkDesign(
      {
        ...solution,
        nodes: solution.nodes.map((node) => (node.type === "database" ? { ...node, ...database } : node)),
      },
      {
        scenarios: [problem.visibleScenario, ...problem.hiddenScenarios],
        seeds: [1],
        targets: problem.targets.filter((target) => target.metric !== "monthlyCost"),
      },
    );

  it.each([
    ["16 cores", { cores: 16 }],
    ["5,000 connections", { maxConnections: 5000 }],
    ["four shards", { shards: 4 }],
    ["two read replicas", { readReplicas: 2 }],
    ["two rows, enough on average but not for the rush", { rowsPerItem: 2 }],
  ])("is not passed with %s", (_, database) => {
    expect(check(split!, { rowsPerItem: 1, ...database }).passed).toBe(false);
  });

  it("is not passed by a cache alone, which only takes the shoppers out of the way", () => {
    expect(check(cached!, { rowsPerItem: 1 }).passed).toBe(false);
  });

  it("names the locked row as the cause at the start", () => {
    for (const scenario of check(split!, { rowsPerItem: 1 }).scenarios)
      expect(scenario.bottleneck).toMatchObject({ nodeId: "db", kind: "locked" });
  });
});
