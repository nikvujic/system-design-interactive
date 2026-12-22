import { checkDesign } from "@sdi/engine";
import { describe, expect, it } from "vitest";
import { PROBLEMS } from "./index";

/** Answers that look right but leave out part of what each problem asks for must not pass. */
describe("found-31-when-the-database-fails", () => {
  const problem = PROBLEMS.find((p) => p.id === "found-31-when-the-database-fails")!;
  const solution = problem.referenceSolutions[0]!;
  const passes = (copy: { replication?: "synchronous"; takeOverAfterSeconds?: number }) =>
    checkDesign(
      {
        ...solution,
        nodes: solution.nodes.map((node) => (node.id === "db-eu" ? { ...node, ...copy } : node)),
      },
      {
        scenarios: [problem.visibleScenario, ...problem.hiddenScenarios],
        seeds: problem.seeds,
        targets: problem.targets,
      },
    ).passed;

  // A copy must take over, soon enough for the error budget, and stay asynchronous for normal days.
  it.each([
    ["no takeover", { takeOverAfterSeconds: 0 }],
    ["a takeover after 20 s", { takeOverAfterSeconds: 20 }],
    ["a synchronous copy", { replication: "synchronous" as const, takeOverAfterSeconds: 2 }],
  ])("is not passed with %s", (_, copy) => {
    expect(passes(copy)).toBe(false);
  });
});

describe("found-32-regions-of-different-sizes", () => {
  const problem = PROBLEMS.find((p) => p.id === "found-32-regions-of-different-sizes")!;
  const solution = problem.referenceSolutions[0]!;
  const passes = (change: { routing?: "failover"; eastWeight?: number; westServers?: number }) => {
    const nodes = solution.nodes.map((node) => {
      if (node.type === "dns" && change.routing) return { ...node, routing: change.routing };
      if (node.id === "lb-east" && change.eastWeight) return { ...node, dnsWeight: change.eastWeight };
      return node;
    });
    const edges = [...solution.edges];
    if (change.westServers === 2) {
      nodes.push({ ...nodes.find((node) => node.id === "west-1")!, id: "west-2" });
      edges.push({ from: "lb-west", to: "west-2" });
    }
    return checkDesign(
      { ...solution, nodes, edges },
      {
        scenarios: [problem.visibleScenario, ...problem.hiddenScenarios],
        seeds: problem.seeds,
        targets: problem.targets,
      },
    ).passed;
  };

  // The weights must follow the servers; a server more for west is over the budget.
  it.each([
    ["failover routing", { routing: "failover" as const }],
    ["equal weights", { eastWeight: 1 }],
    ["weights of 2 to 1", { eastWeight: 2 }],
    ["a second server in west with equal weights", { eastWeight: 1, westServers: 2 }],
  ])("is not passed with %s", (_, change) => {
    expect(passes(change)).toBe(false);
  });
});
