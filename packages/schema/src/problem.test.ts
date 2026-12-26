import { describe, expect, it } from "vitest";
import type { Design } from "./design";
import {
  type Problem,
  ProblemSchema,
  parseProblem,
  phaseTitle,
  problemPhase,
  ruleViolations,
  unreachedNodes,
} from "./problem";

const startingDesign = {
  schemaVersion: 2,
  nodes: [
    { id: "users", type: "clients", requestsPerSecond: 2000, writeShare: 0.1 },
    { id: "api", type: "server", cores: 4, queueCapacity: 100, serviceTime: { kind: "constant", ms: 2 } },
    {
      id: "db",
      type: "database",
      cores: 2,
      maxConnections: 100,
      readTime: { kind: "constant", ms: 1 },
      writeTime: { kind: "constant", ms: 2 },
    },
  ],
  edges: [
    { from: "users", to: "api" },
    { from: "api", to: "db" },
  ],
};

const problem: Problem = ProblemSchema.parse({
  id: "db-01-example",
  version: 1,
  title: "Example",
  track: "foundations",
  difficulty: 2,
  concepts: ["read-replicas"],
  unlockedComponents: ["server", "load_balancer"],
  story: "The database is busy.",
  startingDesign,
  locks: [{ node: "users" }, { node: "db", fields: ["cores"] }],
  visibleScenario: { name: "Steady", durationSeconds: 30, warmupSeconds: 5 },
  targets: [{ metric: "errorRate", max: 0.001 }],
  referenceSolutions: [startingDesign],
  debrief: "Replicas share the reads.",
});

// Each change builds new objects, so the starting design itself stays as it was.
const edit = (change: (design: Design) => Design) => change(problem.startingDesign);

describe("parseProblem", () => {
  it("reads back a problem written as JSON", () => {
    expect(parseProblem(JSON.parse(JSON.stringify(problem)))).toEqual({ ok: true, problem });
  });

  it("upgrades designs saved in an older format, wherever the problem holds them", () => {
    const old = {
      schemaVersion: 1,
      nodes: [
        { id: "users", type: "clients", requestsPerSecond: 100 },
        { id: "db", type: "database", cores: 2, maxConnections: 100, queryTime: { kind: "constant", ms: 3 } },
      ],
      edges: [{ from: "users", to: "db" }],
    };
    const result = parseProblem({
      ...problem,
      locks: [],
      startingDesign: old,
      guide: [{ title: "Look", body: "At it.", design: old }],
    });
    if (!result.ok) throw new Error(result.errors.join("\n"));
    for (const design of [result.problem.startingDesign, result.problem.guide[0]!.design!]) {
      expect(design.nodes[1]).toMatchObject({ writeTime: { kind: "constant", ms: 3 } });
    }
  });

  it("says where a file is wrong", () => {
    expect(parseProblem({ ...problem, title: "" })).toMatchObject({
      ok: false,
      errors: [expect.stringMatching(/^title: /)],
    });
    expect(parseProblem("text").ok).toBe(false);
  });
});

describe("ProblemSchema", () => {
  it("fills in the default seeds and an empty hint list", () => {
    expect(problem.seeds).toEqual([1, 2, 3]);
    expect(problem.hints).toEqual([]);
  });

  it("refuses locks on nodes or settings the starting design does not have", () => {
    const result = ProblemSchema.safeParse({
      ...problem,
      locks: [{ node: "cache" }, { node: "db", fields: ["replicas"] }],
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.message)).toEqual([
      '"cache" is not in the starting design',
      'db has no setting "replicas"',
    ]);
  });
});

describe("ProblemSchema targets for some users alone", () => {
  const withTarget = (target: object) => ProblemSchema.safeParse({ ...problem, targets: [target] });

  it("accepts a job wait for a clients node of the starting design", () => {
    expect(withTarget({ metric: "jobWaitMs", max: 1000, clients: "users" }).success).toBe(true);
  });

  it("refuses one for a node that is missing or not a clients node", () => {
    for (const clients of ["nobody", "api"])
      expect(withTarget({ metric: "jobWaitMs", max: 1000, clients }).error?.issues[0]?.message).toBe(
        `"${clients}" is not a clients node of the starting design`,
      );
  });

  it("refuses any other metric, which is measured for all users together", () => {
    expect(withTarget({ metric: "errorRate", max: 0.01, clients: "users" }).success).toBe(false);
  });
});

describe("ProblemSchema starting designs", () => {
  it("accepts an incomplete starting design, for a problem built from scratch", () => {
    const fromScratch = {
      ...startingDesign,
      nodes: startingDesign.nodes.filter((node) => node.id !== "api"),
      edges: [],
    };
    const parsed = ProblemSchema.safeParse({ ...problem, startingDesign: fromScratch });
    expect(parsed.success).toBe(true);
  });
});

describe("unreachedNodes", () => {
  it("accepts a design whose requests reach every component the problem sets", () => {
    expect(unreachedNodes(problem, problem.startingDesign)).toEqual([]);
  });

  it("names a component the problem sets that requests never reach", () => {
    const cutOff = edit((design) => ({ ...design, edges: design.edges.filter((edge) => edge.to !== "db") }));
    expect(unreachedNodes(problem, cutOff)).toEqual([
      "db: is set by the problem, so requests must reach it; connect it into the design",
    ]);
  });

  it("names a server that takes requests without using what the problem sets", () => {
    const halfConnected = edit((design) => {
      const api = design.nodes.find((node) => node.id === "api")!;
      return {
        ...design,
        nodes: [
          ...design.nodes,
          { id: "lb", type: "load_balancer" as const, algorithm: "round_robin" as const },
          { ...api, id: "api-2" },
          // Not reached by any request, so it is left alone.
          { ...api, id: "spare" },
        ],
        edges: [
          { from: "users", to: "lb" },
          { from: "lb", to: "api" },
          { from: "lb", to: "api-2" },
          { from: "api", to: "db" },
        ],
      } as typeof design;
    });
    expect(unreachedNodes(problem, halfConnected)).toEqual([
      "api-2: answers without using db; connect it, so it does the same work",
    ]);
  });

  it("ignores a component that was removed, which the rules already report", () => {
    const removed = edit((design) => ({
      ...design,
      nodes: design.nodes.filter((node) => node.id !== "db"),
      edges: design.edges.filter((edge) => edge.to !== "db"),
    }));
    expect(unreachedNodes(problem, removed)).toEqual([]);
  });
});

describe("unreachedNodes for a store the design adds", () => {
  // Readers -> feed -> feeds, and writers -> post -> db: nothing leads from the writers to the store that is read.
  const api = problem.startingDesign.nodes.find((node) => node.id === "api")!;
  const users = problem.startingDesign.nodes.find((node) => node.id === "users")!;
  const db = problem.startingDesign.nodes.find((node) => node.id === "db")!;
  const feeds = { ...db, id: "feeds" };
  const withStore = (edges: [string, string][], readersWrite = 0) =>
    ({
      ...problem.startingDesign,
      nodes: [
        users,
        { ...users, id: "readers", writeShare: readersWrite },
        api,
        { ...api, id: "feed" },
        db,
        feeds,
      ],
      edges: [["users", "api"], ["api", "db"], ["readers", "feed"], ["feed", "feeds"], ...edges].map(
        ([from, to]) => ({ from, to }),
      ),
    }) as Design;

  const open: Problem = { ...problem, locks: [{ node: "users" }] };

  it("names one that is only read, since it would stay empty", () => {
    expect(unreachedNodes(open, withStore([]))).toEqual([
      "feeds: is read, but nothing is ever written to it; connect what fills it",
    ]);
  });

  it("accepts one that writes reach, from its readers or as a copy of another database", () => {
    for (const design of [withStore([], 0.1), withStore([["db", "feeds"]])])
      expect(unreachedNodes(open, design)).toEqual([]);
  });
});

describe("ruleViolations", () => {
  it("keeps the order of a DNS's regions, which is its order of preference", () => {
    const server = (id: string) => ({
      id,
      type: "server",
      cores: 2,
      queueCapacity: 10,
      serviceTime: { kind: "constant", ms: 1 },
    });
    const regions = {
      schemaVersion: 2,
      nodes: [
        { id: "users", type: "clients", requestsPerSecond: 10, writeShare: 0 },
        { id: "dns", type: "dns" },
        server("east"),
        server("west"),
        server("south"),
      ],
      edges: [
        { from: "users", to: "dns" },
        { from: "dns", to: "east" },
        { from: "dns", to: "west" },
      ],
    };
    const failover = ProblemSchema.parse({
      ...problem,
      id: "dns-01-example",
      startingDesign: regions,
      locks: [],
      referenceSolutions: [regions],
    });
    const start = failover.startingDesign;
    const withEdges = (edges: { from: string; to: string }[]) => ({ ...start, edges });
    // Adding a region after the others is allowed.
    expect(ruleViolations(failover, withEdges([...start.edges, { from: "dns", to: "south" }]))).toEqual([]);
    // Removing east and drawing it again puts it last.
    const redrawn = withEdges([
      ...start.edges.filter((edge) => edge.to !== "east"),
      { from: "dns", to: "east" },
    ]);
    expect(ruleViolations(failover, redrawn)).toEqual([
      "dns: the order of the regions it sends users to is set by the problem: east, then west",
    ]);
  });

  it("accepts the starting design, moved nodes and changes to unlocked settings", () => {
    const changed = edit((design) => ({
      ...design,
      nodes: design.nodes.map((node) =>
        node.type === "database"
          ? { ...node, readReplicas: 2, position: { x: 5, y: 5 } }
          : node.type === "server"
            ? { ...node, cores: 8 }
            : node,
      ),
    }));
    expect(ruleViolations(problem, problem.startingDesign)).toEqual([]);
    expect(ruleViolations(problem, changed)).toEqual([]);
  });

  it("names a locked setting that changed and a locked node that was removed", () => {
    const changed = edit((design) => ({
      ...design,
      nodes: design.nodes
        .filter((node) => node.id !== "users")
        .map((node) => (node.type === "database" ? { ...node, cores: 4 } : node)),
    }));
    expect(ruleViolations(problem, changed)).toEqual([
      "users: is set by the problem and cannot be removed",
      "db: cores is set by the problem",
    ]);
  });

  it("names a server that was made to do its work faster, whether it came with the problem or was added", () => {
    const faster = { kind: "constant" as const, ms: 0.01 };
    const changed = edit((design) => {
      const server = design.nodes.find((node) => node.type === "server")!;
      const quick = { ...server, serviceTime: faster };
      return {
        ...design,
        nodes: [...design.nodes.map((node) => (node === server ? quick : node)), { ...quick, id: "extra" }],
      } as typeof design;
    });
    const server = problem.startingDesign.nodes.find((node) => node.type === "server")!;
    expect(ruleViolations(problem, changed)).toEqual([
      `${server.id}: serviceTime is set by the problem`,
      "extra: serviceTime is set by the problem",
    ]);
  });

  it("accepts an added server that does the same work as the problem's own", () => {
    const changed = edit((design) => {
      const server = design.nodes.find((node) => node.type === "server")!;
      return { ...design, nodes: [...design.nodes, { ...server, id: "extra", cores: 8 }] } as typeof design;
    });
    expect(ruleViolations(problem, changed)).toEqual([]);
  });

  it("names any setting changed on a fully locked node", () => {
    const changed = edit((design) => ({
      ...design,
      nodes: design.nodes.map((node) =>
        node.type === "clients" ? { ...node, requestsPerSecond: 100 } : node,
      ),
    }));
    expect(ruleViolations(problem, changed)).toEqual(["users: requestsPerSecond is set by the problem"]);
  });

  it("names a new node that reuses a starting node's id with a kind the problem has not unlocked", () => {
    const changed = edit((design) => ({
      ...design,
      nodes: design.nodes.map((node) =>
        node.id === "db"
          ? {
              id: "db",
              type: "cache",
              capacityItems: 1000,
              maxConnections: 1000,
              lookupTime: { kind: "constant", ms: 0.01 },
              ttlSeconds: 0,
              onMiss: "every_request_fetches",
              location: "none",
            }
          : node,
      ),
    }));
    expect(ruleViolations(problem, changed)).toContain("db: this problem does not use the cache component");
  });

  it("names components the problem has not unlocked", () => {
    const changed = edit((design) => ({
      ...design,
      nodes: [
        ...design.nodes,
        {
          id: "cache-1",
          type: "cache",
          capacityItems: 1000,
          maxConnections: 1000,
          lookupTime: { kind: "constant", ms: 0.01 },
          ttlSeconds: 0,
          onMiss: "every_request_fetches" as const,
          location: "none" as const,
        },
      ],
    }));
    expect(ruleViolations(problem, changed)).toEqual([
      "cache-1: this problem does not use the cache component",
    ]);
  });
});

describe("problemPhase", () => {
  const phased = ProblemSchema.parse({
    ...problem,
    phaseTitle: "Launch",
    phases: [
      {
        title: "Growth",
        story: "Traffic doubled.",
        traffic: { users: 4000 },
        visibleScenario: { name: "Doubled", durationSeconds: 30, warmupSeconds: 5 },
        targets: [{ metric: "latencyP99Ms", max: 50 }],
        referenceSolutions: [startingDesign],
      },
      {
        title: "Peak",
        story: "A big event.",
        visibleScenario: { name: "Event", durationSeconds: 30, warmupSeconds: 5 },
        targets: [{ metric: "errorRate", max: 0.01 }],
        referenceSolutions: [startingDesign],
      },
    ],
  });
  const users = (p: Problem) => p.startingDesign.nodes.find((n) => n.id === "users");

  it("is the problem itself in the first phase", () => {
    const first = problemPhase(phased, 0);
    expect(first).toMatchObject({ phaseIndex: 0, phaseCount: 3, story: "The database is busy." });
    expect(phaseTitle(phased, 0)).toBe("Launch");
  });

  it("takes a later phase's story, targets and traffic", () => {
    const growth = problemPhase(phased, 1);
    expect(growth.story).toBe("Traffic doubled.");
    expect(growth.targets).toEqual([{ metric: "latencyP99Ms", max: 50 }]);
    expect(users(growth)).toMatchObject({ requestsPerSecond: 4000 });
    expect(phaseTitle(phased, 1)).toBe("Growth");
  });

  it("keeps the traffic an earlier phase set when a later one sets none", () => {
    expect(users(problemPhase(phased, 2))).toMatchObject({ requestsPerSecond: 4000 });
  });

  it("checks locked traffic against the phase's own rate", () => {
    const growth = problemPhase(phased, 1);
    const atLaunchRate = problem.startingDesign;
    expect(ruleViolations(growth, growth.startingDesign as Design)).toEqual([]);
    expect(ruleViolations(growth, atLaunchRate as Design)).toEqual([
      expect.stringContaining("users: requestsPerSecond"),
    ]);
  });

  it("refuses phase traffic for nodes that are not clients", () => {
    const result = ProblemSchema.safeParse({
      ...phased,
      phases: [{ ...phased.phases[0], traffic: { db: 10 } }],
    });
    expect(result.success).toBe(false);
  });

  it("has a single phase without later ones", () => {
    expect(problemPhase(problem, 0)).toMatchObject({ phaseIndex: 0, phaseCount: 1 });
    expect(problemPhase(problem, 3).phaseIndex).toBe(0);
  });
});
