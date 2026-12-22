import { checkDesign } from "@sdi/engine";
import { describe, expect, it } from "vitest";
import { PROBLEMS } from "./index";

/** Answers that look right but leave out part of what each problem asks for must not pass. */
describe("found-29-survive-a-region-outage", () => {
  const problem = PROBLEMS.find((p) => p.id === "found-29-survive-a-region-outage")!;
  const solution = problem.referenceSolutions[0]!;
  const passes = (dns: object, westServers = 4) => {
    const west = (id: string) => Number(id.slice(5)) <= westServers;
    const nodes = solution.nodes
      .filter((node) => !node.id.startsWith("west-") || west(node.id))
      .map((node) => (node.type === "dns" ? { ...node, ...dns } : node));
    const edges = solution.edges.filter((edge) => nodes.some((node) => node.id === edge.to));
    return checkDesign(
      { ...solution, nodes, edges },
      {
        scenarios: [problem.visibleScenario, ...problem.hiddenScenarios],
        seeds: problem.seeds,
        targets: problem.targets,
      },
    ).passed;
  };

  // Noticing late, keeping users on the old answer, or a backup without room each fail on their own.
  it.each([
    ["checks every 10 s", { healthCheckIntervalMs: 10_000 }, 4],
    ["a 60 s time to live", { ttlSeconds: 60 }, 4],
    ["three servers in west", {}, 3],
  ])("is not passed with %s", (_, dns, westServers) => {
    expect(passes(dns as object, westServers as number)).toBe(false);
  });
});

describe("found-30-users-on-two-continents", () => {
  const problem = PROBLEMS.find((p) => p.id === "found-30-users-on-two-continents")!;
  const solution = problem.referenceSolutions[0]!;
  const passes = (change: { routing?: "failover"; location?: "none"; europeServers?: number }) => {
    const europe = (id: string) => Number(id.slice(3)) <= (change.europeServers ?? 3);
    const nodes = solution.nodes
      .filter((node) => !node.id.startsWith("eu-") || europe(node.id))
      .map((node) => {
        if (node.type === "dns" && change.routing) return { ...node, routing: change.routing };
        if (node.id === "lb-eu" && change.location) return { ...node, location: change.location };
        return node;
      });
    const edges = solution.edges.filter((edge) => nodes.some((node) => node.id === edge.to));
    if ((change.europeServers ?? 3) > 3) {
      nodes.push({ ...nodes.find((node) => node.id === "eu-3")!, id: "eu-4" });
      edges.push({ from: "lb-eu", to: "eu-4" });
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

  // Each part of the answer is needed: nearest routing, the new region's place, and room for its evening.
  it.each([
    ["failover routing", { routing: "failover" as const }],
    ["a European region whose place is not set", { location: "none" as const }],
    ["two servers in Europe", { europeServers: 2 }],
    ["four servers in Europe", { europeServers: 4 }],
  ])("is not passed with %s", (_, change) => {
    expect(passes(change)).toBe(false);
  });
});
