import { checkDesign } from "@sdi/engine";
import type { Design } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { PROBLEMS } from "./index";

/** Answers that look right but leave out part of what each problem asks for must not pass. */
describe("found-26-taken-down-by-an-extra", () => {
  const problem = PROBLEMS.find((p) => p.id === "found-26-taken-down-by-an-extra")!;

  // Waiting less frees the server too, so only the targets together make a breaker necessary.
  it.each([100, 130, 140, 150, 200, 300])(
    "is not passed by a %i ms timeout without a breaker",
    (timeoutMs) => {
      const solution = problem.referenceSolutions[0]!;
      const nodes = solution.nodes.map((node) =>
        node.type === "external_service" ? { ...node, timeoutMs, breakerFailures: 0 } : node,
      );
      const result = checkDesign(
        { ...solution, nodes },
        {
          scenarios: [problem.visibleScenario, ...problem.hiddenScenarios],
          seeds: problem.seeds,
          targets: problem.targets,
        },
      );
      expect(result.passed).toBe(false);
    },
  );
});

describe("found-27-a-server-died-at-3am", () => {
  const problem = PROBLEMS.find((p) => p.id === "found-27-a-server-died-at-3am")!;
  const check = (design: Design) =>
    checkDesign(design, {
      scenarios: [problem.visibleScenario, ...problem.hiddenScenarios],
      seeds: problem.seeds,
      targets: problem.targets,
    }).passed;
  /** The first reference solution with other servers or load balancer settings. */
  const variant = (change: { servers?: number; balancer?: object }) => {
    const solution = problem.referenceSolutions[0]!;
    const servers = change.servers ?? 3;
    const nodes = solution.nodes
      .filter((node) => node.type !== "server" || Number(node.id.slice(4)) <= servers)
      .map((node) => (node.type === "load_balancer" ? { ...node, ...change.balancer } : node));
    return {
      ...solution,
      nodes,
      edges: solution.edges.filter((edge) => nodes.some((n) => n.id === edge.to)),
    };
  };

  // Each part alone is not enough: the checks must be quick, and the servers left must have room.
  it.each([
    ["no health checks", { balancer: { healthCheckIntervalMs: 0 } }],
    ["checks every 2 s", { balancer: { healthCheckIntervalMs: 2000 } }],
    ["three failed checks at 1 s", { balancer: { unhealthyAfter: 3 } }],
    ["two servers with quick checks", { servers: 2, balancer: { healthCheckIntervalMs: 500 } }],
  ])("is not passed with %s", (_, change) => {
    expect(check(variant(change))).toBe(false);
  });
});

describe("found-28-traffic-grows-every-morning", () => {
  const problem = PROBLEMS.find((p) => p.id === "found-28-traffic-grows-every-morning")!;
  const solution = problem.referenceSolutions[0]!;
  const scaled = (settings: object) => ({
    ...solution,
    nodes: solution.nodes.map((node) => (node.type === "server_group" ? { ...node, ...settings } : node)),
  });
  const passes = (settings: object) =>
    checkDesign(scaled(settings), {
      scenarios: [problem.visibleScenario, ...problem.hiddenScenarios],
      seeds: problem.seeds,
      targets: problem.targets,
    }).passed;

  // Too little room for the climb, a cap below the peak, and paying for room it never uses all fail.
  it.each([
    ["a 70% target", { targetUtilization: 0.7, maxServers: 15 }],
    ["at most 10 servers", { targetUtilization: 0.6, maxServers: 10 }],
    ["up to 20 servers at 50%", { targetUtilization: 0.5, maxServers: 20 }],
    ["eleven servers all day", { minServers: 11, maxServers: 11 }],
  ])("is not passed with %s", (_, settings) => {
    expect(passes(settings)).toBe(false);
  });
});
