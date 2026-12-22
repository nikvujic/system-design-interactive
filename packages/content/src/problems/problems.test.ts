import { checkDesign } from "@sdi/engine";
import {
  type Design,
  parseDesign,
  parseScenario,
  problemPhase,
  ruleViolations,
  type Scenario,
  type Target,
  unreachedNodes,
  withTraffic,
} from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { GLOSSARY, termsIn } from "../glossary";
import { LESSONS } from "../lessons";
import { testSteps } from "../steps.testing";
import { PROBLEMS } from "./index";

/**
 * Content validation: every problem must be solvable and must start unsolved. The starting design
 * misses its targets in the visible scenario, and every reference solution keeps to the problem's
 * rules and meets every target in every scenario with every seed.
 */
describe.each(PROBLEMS.map((problem) => [problem.id, problem] as const))("%s", (_id, problem) => {
  const scenarios = [problem.visibleScenario, ...problem.hiddenScenarios];

  it("has scenarios that fit its starting design", () => {
    for (const scenario of scenarios)
      expect(parseScenario(scenario, problem.startingDesign)).toMatchObject({ ok: true });
  });

  it("starts with a design that keeps to the rules but cannot run yet or misses the targets", () => {
    expect(ruleViolations(problem, problem.startingDesign)).toEqual([]);
    if (!parseDesign(problem.startingDesign).ok) return;
    const result = checkDesign(problem.startingDesign, {
      scenarios: [problem.visibleScenario],
      seeds: problem.seeds,
      targets: problem.targets,
    });
    expect(result.passed).toBe(false);
  });

  it.each(problem.referenceSolutions.map((design, i) => [i + 1, design] as const))(
    "is solved by reference solution %i",
    (_n, design) => {
      expect(ruleViolations(problem, design)).toEqual([]);
      expect(unreachedNodes(problem, design)).toEqual([]);
      const result = checkDesign(design, { scenarios, seeds: problem.seeds, targets: problem.targets });
      const missed = result.scenarios.flatMap((s) =>
        s.targets.filter((t) => !t.met).map((t) => `${s.name}: ${t.metric} ${t.value} (max ${t.max})`),
      );
      expect(missed).toEqual([]);
    },
  );
});

/**
 * A problem's later phases: each is checked on the design that passed the phase before, with the new
 * phase's traffic. That design keeps to the rules but misses the new targets, so every phase asks for
 * a change, and the phase's own reference solutions pass.
 */
const laterPhases = PROBLEMS.flatMap((problem) =>
  problem.phases.map((_phase, i) => {
    const phased = problemPhase(problem, i + 1);
    const before = problemPhase(problem, i);
    // What the learner arrives with: the phase before's solution, now with this phase's traffic.
    const arriving = withTraffic(before.referenceSolutions[0]!, problem.phases[i]!.traffic) as Design;
    return [`${problem.id} phase ${i + 2}`, { phased, arriving }] as const;
  }),
);

/** Later phases bring more traffic, so their runs take longer than the default test time. */
const PHASE_TEST_MS = 30_000;

describe.each(laterPhases)("%s", (_name, { phased, arriving }) => {
  const scenarios = [phased.visibleScenario, ...phased.hiddenScenarios];

  it("has scenarios that fit the design it starts from", () => {
    for (const scenario of scenarios) expect(parseScenario(scenario, arriving)).toMatchObject({ ok: true });
  });

  it(
    "is not passed by the previous phase's solution",
    () => {
      expect(ruleViolations(phased, arriving)).toEqual([]);
      const result = checkDesign(arriving, {
        scenarios: [phased.visibleScenario],
        seeds: phased.seeds,
        targets: phased.targets,
      });
      expect(result.passed).toBe(false);
    },
    PHASE_TEST_MS,
  );

  it.each(phased.referenceSolutions.map((design, i) => [i + 1, design] as const))(
    "is solved by reference solution %i",
    (_n, design) => {
      expect(ruleViolations(phased, design)).toEqual([]);
      expect(unreachedNodes(phased, design)).toEqual([]);
      const result = checkDesign(design, { scenarios, seeds: phased.seeds, targets: phased.targets });
      const missed = result.scenarios.flatMap((s) =>
        s.targets.filter((t) => !t.met).map((t) => `${s.name}: ${t.metric} ${t.value} (max ${t.max})`),
      );
      expect(missed).toEqual([]);
    },
    PHASE_TEST_MS,
  );

  if (phased.guide.length > 0) testSteps(arriving, phased.guide, (design) => ruleViolations(phased, design));
});

describe.each(
  PROBLEMS.filter((problem) => problem.guide.length > 0).map((problem) => [problem.id, problem] as const),
)("%s guide", (_id, problem) => {
  testSteps(problem.startingDesign, problem.guide, (design) => ruleViolations(problem, design));
});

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

describe("PROBLEMS", () => {
  it("only refers to glossary terms that exist", () => {
    for (const problem of PROBLEMS) {
      const phaseTexts = problem.phases.flatMap((phase) => [phase.story, ...phase.hints]);
      for (const text of [problem.story, problem.debrief, ...problem.hints, ...phaseTexts]) {
        for (const id of termsIn(text)) expect(GLOSSARY, `${problem.id}: [[${id}]]`).toHaveProperty(id);
      }
    }
  });

  it("names lessons that exist for every problem", () => {
    const lessons = new Set(LESSONS.map((lesson) => lesson.id));
    for (const problem of PROBLEMS) {
      expect(problem.lessons.length, problem.id).toBeGreaterThan(0);
      for (const id of problem.lessons) expect(lessons, `${problem.id}: ${id}`).toContain(id);
    }
  });

  it("gives every problem its own id", () => {
    const ids = PROBLEMS.map((problem) => problem.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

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
