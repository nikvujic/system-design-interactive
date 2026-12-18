import { describe, expect, it } from "vitest";
import type { Design } from "./design";
import { type Problem, ProblemSchema, ruleViolations, unreachedNodes } from "./problem";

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

  it("ignores a component that was removed, which the rules already report", () => {
    const removed = edit((design) => ({
      ...design,
      nodes: design.nodes.filter((node) => node.id !== "db"),
      edges: design.edges.filter((edge) => edge.to !== "db"),
    }));
    expect(unreachedNodes(problem, removed)).toEqual([]);
  });
});

describe("ruleViolations", () => {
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
        },
      ],
    }));
    expect(ruleViolations(problem, changed)).toEqual([
      "cache-1: this problem does not use the cache component",
    ]);
  });
});
