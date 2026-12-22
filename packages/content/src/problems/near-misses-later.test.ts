import { checkDesign } from "@sdi/engine";
import { parseDesign, ruleViolations, type Scenario, type Target, unreachedNodes } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { conditionMet } from "../lessons/conditions";
import { historyLoad, shopWithReports } from "../lessons/designs";
import { PROBLEMS } from "./index";

/** Answers that look right but leave out part of what each problem asks for must not pass. */
describe("found-33-paying-for-what-runs", () => {
  const problem = PROBLEMS.find((p) => p.id === "found-33-paying-for-what-runs")!;
  const phase = problem.phases[0]!;
  const work = { kind: "lognormal" as const, medianMs: 20, p99Ms: 80 };
  const checked = (nodes: object[], spec: { scenarios: Scenario[]; targets: Target[] }): boolean => {
    const result = parseDesign({
      schemaVersion: 2,
      nodes: [{ id: "users", type: "clients", requestsPerSecond: 20, writeShare: 0 }, ...nodes],
      edges: [{ from: "users", to: "tool" }],
    });
    if (!result.ok) throw new Error(result.errors.join("\n"));
    return checkDesign(result.design, { ...spec, seeds: problem.seeds }).passed;
  };
  const first = {
    scenarios: [problem.visibleScenario, ...problem.hiddenScenarios],
    targets: problem.targets,
  };
  const second = { scenarios: [phase.visibleScenario, ...phase.hiddenScenarios], targets: phase.targets };
  const oneServer = { id: "tool", type: "server", cores: 4, queueCapacity: 100, serviceTime: work };
  const fn = { id: "tool", type: "function", serviceTime: work };
  const group = { id: "tool", type: "server_group", cores: 4, queueCapacity: 100, serviceTime: work };

  it("is not passed by a single server, which costs more than the budget", () => {
    expect(checked([oneServer], first)).toBe(false);
  });

  it("in its second phase, is not passed by the function, nor by a group that starts too small", () => {
    expect(checked([fn], second)).toBe(false);
    expect(checked([group], second)).toBe(false);
  });
});

describe("found-34-payments-in-order", () => {
  const problem = PROBLEMS.find((p) => p.id === "found-34-payments-in-order")!;
  const solution = problem.referenceSolutions[0]!;
  const passes = (partitions: number, readers: number) => {
    const reader = solution.nodes.find((node) => node.id === "reader-1")!;
    const ids = Array.from({ length: readers }, (_, i) => `reader-${i + 1}`);
    const nodes = [
      ...solution.nodes
        .filter((node) => node.type !== "worker")
        .map((node) => (node.type === "stream" ? { ...node, partitions } : node)),
      ...ids.map((id) => ({ ...reader, id })),
    ];
    const edges = [
      ...solution.edges.filter((edge) => !edge.to.startsWith("reader-")),
      ...ids.map((id) => ({ from: "payments", to: id })),
    ];
    return checkDesign(
      { ...solution, nodes, edges },
      {
        scenarios: [problem.visibleScenario, ...problem.hiddenScenarios],
        seeds: problem.seeds,
        targets: problem.targets,
      },
    ).passed;
  };

  // Both are needed: partitions for the readers to share, and reader cores for the partitions.
  it.each([
    ["more partitions without more readers", 8, 2],
    ["more readers without more partitions", 2, 6],
    ["more of both than the budget allows", 12, 6],
  ])("is not passed with %s", (_, partitions, readers) => {
    expect(passes(partitions as number, readers as number)).toBe(false);
  });

  it("is not passed without the stream, when no payment is ever recorded", () => {
    const nodes = solution.nodes.filter((node) => node.id === "users" || node.id === "api");
    const check = checkDesign(
      { ...solution, nodes, edges: solution.edges.filter((edge) => edge.to === "api") },
      { scenarios: [problem.visibleScenario], seeds: [1], targets: problem.targets },
    );
    expect(check.passed).toBe(false);
  });
});

describe("found-35-one-slow-server", () => {
  const problem = PROBLEMS.find((p) => p.id === "found-35-one-slow-server")!;
  const solution = problem.referenceSolutions[0]!;
  const passes = (balancer: object) =>
    checkDesign(
      {
        ...solution,
        nodes: solution.nodes.map((node) =>
          node.type === "load_balancer" ? { ...node, ejectAfterErrors: 0, ...balancer } : node,
        ),
      },
      {
        scenarios: [problem.visibleScenario, ...problem.hiddenScenarios],
        seeds: problem.seeds,
        targets: problem.targets,
      },
    ).passed;

  // Health checks pass a slow server; least connections still sends it some; a high count is reset.
  it.each([
    ["faster health checks", { healthCheckIntervalMs: 250, unhealthyAfter: 1 }],
    ["least connections", { algorithm: "least_connections" }],
    ["20 errors in a row", { ejectAfterErrors: 20 }],
  ])("is not passed with %s", (_, balancer) => {
    expect(passes(balancer)).toBe(false);
  });
});

describe("found-36-a-data-center-fails", () => {
  const problem = PROBLEMS.find((p) => p.id === "found-36-a-data-center-fails")!;
  const solution = problem.referenceSolutions[0]!;
  const passes = (zones: ("none" | "a" | "b" | "c")[]) =>
    checkDesign(
      {
        ...solution,
        nodes: solution.nodes.map((node) =>
          node.type === "server" ? { ...node, zone: zones[Number(node.id.slice(4)) - 1]! } : node,
        ),
      },
      {
        scenarios: [problem.visibleScenario, ...problem.hiddenScenarios],
        seeds: problem.seeds,
        targets: problem.targets,
      },
    ).passed;

  // One server per zone survives either zone failing; leaving zones unchosen puts them all in zone a.
  it.each([
    ["two servers in zone a", ["a", "a", "b"] as const],
    ["two servers in zone b", ["a", "b", "b"] as const],
    ["zones left unchosen", ["none", "none", "none"] as const],
  ])("is not passed with %s", (_, zones) => {
    expect(passes([...zones])).toBe(false);
  });
});

/** Whether a problem's starting design passes its check once its NoSQL database has these settings. */
const passesWithStore = (id: string, settings: object) => {
  const problem = PROBLEMS.find((p) => p.id === id)!;
  const start = problem.startingDesign as Parameters<typeof checkDesign>[0];
  const nodes = start.nodes.map((node) => (node.type === "nosql_database" ? { ...node, ...settings } : node));
  return checkDesign(
    { ...start, nodes },
    {
      scenarios: [problem.visibleScenario, ...problem.hiddenScenarios],
      seeds: problem.seeds,
      targets: problem.targets,
    },
  ).passed;
};

describe("found-37-carts-that-survive", () => {
  // Two copies cannot lose one of a quorum; asking one copy reads old carts from the machine that returned;
  // waiting for all stops writes; and with less room, the machine that returns is too busy to catch up.
  it.each([
    ["two copies", { copies: 2, machines: 7 }],
    [
      "one copy asked for reads and writes",
      { copies: 3, machines: 7, readConsistency: "one", writeConsistency: "one" },
    ],
    ["writes that wait for all", { copies: 3, machines: 7, readConsistency: "one", writeConsistency: "all" }],
    ["no room to catch up", { copies: 3, machines: 5 }],
    ["more machines than the budget allows", { copies: 3, machines: 9 }],
  ])("is not passed with %s", (_, settings) => {
    expect(passesWithStore("found-37-carts-that-survive", settings)).toBe(false);
  });
});

describe("found-38-everyone-wants-one-product", () => {
  // The hot item stays on three machines; one copy asked without waiting for all writes reads old prices.
  it.each([
    ["as many machines as the budget allows", { machines: 7 }],
    ["reads that ask one copy, with writes left at a quorum", { readConsistency: "one" }],
    ["only as many machines as copies", { machines: 3, readConsistency: "one", writeConsistency: "all" }],
  ])("is not passed with %s", (_, settings) => {
    expect(passesWithStore("found-38-everyone-wants-one-product", settings)).toBe(false);
  });
});

describe("found-39-search-during-the-import", () => {
  const problem = PROBLEMS.find((p) => p.id === "found-39-search-during-the-import")!;
  const spec = {
    scenarios: [problem.visibleScenario, ...problem.hiddenScenarios],
    seeds: problem.seeds,
    targets: problem.targets,
  };
  const solution = problem.referenceSolutions[0]!;
  const passesWithIndex = (settings: object) =>
    checkDesign(
      {
        ...solution,
        nodes: solution.nodes.map((node) =>
          node.type === "search_index" ? { ...node, shards: 2, copies: 1, cores: 2, ...settings } : node,
        ),
      },
      spec,
    ).passed;

  // Copies repeat every change, so only shards or bigger machines keep up with the import.
  it.each([
    ["the index as it is added", {}],
    ["three copies of two shards", { copies: 3 }],
    ["four shards, too few for the busier import", { shards: 4 }],
    ["more shards than the budget allows", { shards: 7 }],
  ])("is not passed with %s", (_, settings) => {
    expect(passesWithIndex(settings)).toBe(false);
  });

  it("fixes how long searching and indexing take, on an index the learner adds too", () => {
    const quick = { kind: "constant", ms: 0.01 };
    const nodes = solution.nodes.map((node) =>
      node.type === "search_index" ? { ...node, id: "mine", searchTime: quick, indexTime: quick } : node,
    );
    expect(ruleViolations(problem, { ...solution, nodes } as typeof solution)).toEqual([
      "mine: searchTime, indexTime are set by the problem",
    ]);
  });

  it("is not passed by a bigger database or read replicas without an index", () => {
    const start = problem.startingDesign as Parameters<typeof checkDesign>[0];
    const passes = (settings: object) =>
      checkDesign(
        {
          ...start,
          nodes: start.nodes.map((node) => (node.type === "database" ? { ...node, ...settings } : node)),
        },
        spec,
      ).passed;
    expect(passes({ cores: 16 })).toBe(false);
    expect(passes({ readReplicas: 3 })).toBe(false);
  });
});

describe("found-40-ten-years-of-orders", () => {
  const problem = PROBLEMS.find((p) => p.id === "found-40-ten-years-of-orders")!;
  const passes = (loaders: number, cores: number): boolean => {
    const result = parseDesign(historyLoad(loaders, cores));
    if (!result.ok) throw new Error(result.errors.join("\n"));
    return checkDesign(result.design, {
      scenarios: [problem.visibleScenario, ...problem.hiddenScenarios],
      seeds: problem.seeds,
      targets: problem.targets,
    }).passed;
  };

  it.each([
    ["one core, which is gentle but too slow", 1, 1],
    ["two cores, still too slow", 1, 2],
    ["eight cores, which customers notice", 2, 4],
    ["one big loader instead of four", 1, 32],
  ])("is not passed with %s", (_, loaders, cores) => {
    expect(passes(loaders, cores)).toBe(false);
  });

  it("does not call the guide's last step done with loader cores that would fail the check", () => {
    const { done } = problem.guide.at(-1)!.task!;
    const conditions = done.kind === "all" ? done.conditions : [done];
    const design = conditions.filter((c) => c.kind === "node" || c.kind === "setting");
    const accepted = (loaders: number, cores: number) => {
      const result = parseDesign(historyLoad(loaders, cores));
      return result.ok && design.every((c) => conditionMet(c, result.design, undefined));
    };
    expect(accepted(1, 4)).toBe(true);
    for (const [loaders, cores] of [
      [1, 1],
      [1, 2],
      [4, 2],
      [1, 8],
    ] as const)
      expect(accepted(loaders, cores), `${loaders} × ${cores}`).toBe(false);
  });
});

describe("found-41-month-end-reports", () => {
  const problem = PROBLEMS.find((p) => p.id === "found-41-month-end-reports")!;
  const passes = (options: Parameters<typeof shopWithReports>[0]): boolean => {
    const result = parseDesign(shopWithReports(options));
    if (!result.ok) throw new Error(result.errors.join("\n"));
    return checkDesign(result.design, {
      scenarios: [problem.visibleScenario, ...problem.hiddenScenarios],
      seeds: problem.seeds,
      targets: problem.targets,
    }).passed;
  };

  it.each([
    ["a bigger database for both", { cores: 8 }],
    ["read replicas, which take the reports too", { replicas: 2 }],
    ["a copy too small for the end of the month", { copy: 4 }],
    ["a small copy that lets reports pile up", { copy: 4, copySettings: { maxConnections: 10_000 } }],
    ["a copy that orders wait for", { copy: 6, copySettings: { replication: "synchronous" } }],
    ["the copy given to the shop", { copy: 6, shopReadsCopy: true }],
    ["a copy beyond the budget", { copy: 8 }],
  ])("is not passed with %s", (_, options) => {
    expect(passes(options)).toBe(false);
  });

  it("reports a server cut off from its data, which would answer at once without doing its work", () => {
    const cutOff = (id: string) => {
      const { nodes, edges } = shopWithReports({ copy: 6 });
      const result = parseDesign({
        schemaVersion: 2,
        nodes,
        edges: edges.filter((e) => (e as { from: string }).from !== id),
      });
      if (!result.ok) throw new Error(result.errors.join("\n"));
      return unreachedNodes(problem, result.design);
    };
    expect(cutOff("reports")).toEqual([
      "reports: answers without using a database; connect it, so it does the same work",
    ]);
    expect(cutOff("shop")).toEqual([
      "shop: answers without using a database; connect it, so it does the same work",
    ]);
  });

  it("does not call a guide step done while the reports have no data, or with the wrong database resized", () => {
    const accepted = (step: number, options: Parameters<typeof shopWithReports>[0], cut?: string) => {
      const { done } = problem.guide[step]!.task!;
      const { nodes, edges } = shopWithReports(options);
      const result = parseDesign({
        schemaVersion: 2,
        nodes,
        edges: edges.filter((e) => (e as { from: string }).from !== cut),
      });
      const conditions = done.kind === "all" ? done.conditions : [done];
      const design = conditions.filter((c) => c.kind !== "runFor" && c.kind !== "metric");
      return result.ok && design.every((c) => conditionMet(c, result.design, undefined));
    };
    expect(accepted(2, { copy: 4 })).toBe(true);
    expect(accepted(2, { copy: 4 }, "reports")).toBe(false);
    expect(accepted(3, { copy: 6 })).toBe(true);
    expect(accepted(3, { copy: 6 }, "reports")).toBe(false);
    expect(accepted(3, { cores: 6, copy: 4 })).toBe(false);
  });
});
