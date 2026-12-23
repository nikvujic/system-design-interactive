import { type Condition, type Design, parseDraftDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { conditionMet, type LessonMetrics } from "./conditions";

const draft = (input: unknown): Design => {
  const parsed = parseDraftDesign(input);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.design;
};

const server = (id: string, cores = 4) => ({
  id,
  type: "server",
  cores,
  queueCapacity: 100,
  serviceTime: { kind: "constant", ms: 2 },
});

/** Clients -> load balancer -> two servers. */
const balanced = draft({
  schemaVersion: 2,
  nodes: [
    { id: "users", type: "clients", requestsPerSecond: 2000, writeShare: 0 },
    { id: "lb", type: "load_balancer", algorithm: "least_connections" },
    server("api-1"),
    server("api-2", 8),
  ],
  edges: [
    { from: "users", to: "lb" },
    { from: "lb", to: "api-1" },
    { from: "lb", to: "api-2" },
  ],
});

/** A server added but not connected yet: a draft that cannot run. */
const unconnected = draft({
  schemaVersion: 2,
  nodes: [{ id: "users", type: "clients", requestsPerSecond: 2000, writeShare: 0 }, server("api")],
  edges: [],
});

const metrics = (overrides: Partial<LessonMetrics> = {}): LessonMetrics => ({
  timeSeconds: 12,
  errorRate: 0.04,
  requests: { completed: 960, rejected: 40 },
  throughputPerSecond: 1900,
  latency: { p99Ms: 30 },
  nodes: [
    { id: "api-1", type: "server", utilization: 0.95, queueLength: 40 },
    { id: "api-2", type: "server", utilization: 0.4, queueLength: 0 },
  ],
  ...overrides,
});

describe("conditionMet", () => {
  it("sees an outage, of any node or of the type asked for", () => {
    const crashed = metrics({
      nodes: [
        { id: "api-1", type: "server", down: true },
        { id: "api-2", type: "server", down: false },
      ],
    });
    expect(conditionMet({ kind: "outage" }, balanced, crashed)).toBe(true);
    expect(conditionMet({ kind: "outage", type: "server" }, balanced, crashed)).toBe(true);
    expect(conditionMet({ kind: "outage", type: "external_service" }, balanced, crashed)).toBe(false);
    expect(conditionMet({ kind: "outage" }, balanced, metrics())).toBe(false);
    const slowed = metrics({ nodes: [{ id: "api-1", type: "server", slowerBy: 10 }] });
    expect(conditionMet({ kind: "outage", node: "api-1", slow: true }, balanced, slowed)).toBe(true);
    expect(conditionMet({ kind: "outage", node: "api-1" }, balanced, slowed)).toBe(false);
  });

  it("judges what has to stay low in an outage only once the metrics cover nothing but the outage", () => {
    const survives: Condition = {
      kind: "all",
      conditions: [
        { kind: "outage", node: "api-1" },
        { kind: "metric", metric: "errorRate", below: 0.01 },
      ],
    };
    const down = (downForSeconds: number) =>
      metrics({
        errorRate: 0,
        nodes: [{ id: "api-1", type: "server", down: true, downForSeconds }],
      });
    expect(conditionMet(survives, balanced, down(0.25))).toBe(false);
    expect(conditionMet(survives, balanced, down(5))).toBe(true);
    // Time spent slowed says nothing about the crash.
    const slowedBefore = metrics({
      errorRate: 0,
      nodes: [
        { id: "api-1", type: "server", down: true, downForSeconds: 1, slowerBy: 10, slowedForSeconds: 60 },
      ],
    });
    expect(conditionMet(survives, balanced, slowedBefore)).toBe(false);
    // Errors that appear are there to see at once.
    const fails: Condition = {
      kind: "all",
      conditions: [
        { kind: "outage", node: "api-1" },
        { kind: "metric", metric: "errorRate", above: 0.01 },
      ],
    };
    expect(conditionMet(fails, balanced, { ...down(0.25), errorRate: 0.2 })).toBe(true);
  });

  it("counts nodes of a kind", () => {
    expect(conditionMet({ kind: "node", type: "server", min: 2 }, balanced, undefined)).toBe(true);
    expect(conditionMet({ kind: "node", type: "server", min: 3 }, balanced, undefined)).toBe(false);
    expect(conditionMet({ kind: "node", type: "cache" }, balanced, undefined)).toBe(false);
    expect(conditionMet({ kind: "node", type: "server", max: 2 }, balanced, undefined)).toBe(true);
    expect(conditionMet({ kind: "node", type: "server", max: 1 }, balanced, undefined)).toBe(false);
  });

  it("finds connections between kinds", () => {
    expect(
      conditionMet({ kind: "connection", from: "load_balancer", to: "server" }, balanced, undefined),
    ).toBe(true);
    expect(conditionMet({ kind: "connection", from: "clients", to: "server" }, balanced, undefined)).toBe(
      false,
    );
    // Only one of the two servers has a cache; "every" needs both.
    const halfCached = draft({
      ...balanced,
      nodes: [
        ...balanced.nodes,
        {
          id: "cache",
          type: "cache",
          capacityItems: 1000,
          maxConnections: 1000,
          lookupTime: { kind: "constant", ms: 0.01 },
        },
      ],
      edges: [...balanced.edges, { from: "api-1", to: "cache" }],
    });
    const toCache = { kind: "connection", from: "server", to: "cache" } as const;
    // Named nodes must each have the connection, and must exist.
    const cached = halfCached.edges.find((edge) => edge.to === "cache")!.from;
    const other = halfCached.nodes.find((node) => node.type === "server" && node.id !== cached)!.id;
    expect(conditionMet({ ...toCache, nodes: [cached] }, halfCached, undefined)).toBe(true);
    expect(conditionMet({ ...toCache, nodes: [cached, other] }, halfCached, undefined)).toBe(false);
    expect(conditionMet({ ...toCache, nodes: ["missing"] }, halfCached, undefined)).toBe(false);
    expect(conditionMet(toCache, halfCached, undefined)).toBe(true);
    expect(conditionMet({ ...toCache, every: true }, halfCached, undefined)).toBe(false);
  });

  it("checks whether two named nodes are connected", () => {
    const between = (from: string, to: string, exists: boolean) =>
      conditionMet({ kind: "connectionBetween", from, to, exists }, balanced, undefined);
    expect(between("lb", "api-1", true)).toBe(true);
    expect(between("lb", "api-1", false)).toBe(false);
    expect(between("api-1", "lb", false)).toBe(true);
  });

  it("checks settings by value or range", () => {
    const algorithm = { kind: "setting", type: "load_balancer", field: "algorithm" } as const;
    expect(conditionMet({ ...algorithm, equals: "least_connections" }, balanced, undefined)).toBe(true);
    expect(conditionMet({ ...algorithm, equals: "round_robin" }, balanced, undefined)).toBe(false);
    expect(
      conditionMet({ kind: "setting", type: "server", field: "cores", atLeast: 8 }, balanced, undefined),
    ).toBe(true);
    expect(
      conditionMet({ kind: "setting", type: "server", field: "cores", atMost: 2 }, balanced, undefined),
    ).toBe(false);
  });

  it("knows whether the design can run", () => {
    expect(conditionMet({ kind: "runs" }, balanced, undefined)).toBe(true);
    expect(conditionMet({ kind: "runs" }, unconnected, undefined)).toBe(false);
  });

  it("needs the run's metrics for conditions about the run", () => {
    expect(conditionMet({ kind: "runFor", seconds: 10 }, balanced, undefined)).toBe(false);
    expect(conditionMet({ kind: "runFor", seconds: 10 }, balanced, metrics())).toBe(true);
    expect(conditionMet({ kind: "metric", metric: "errorRate", above: 0.01 }, balanced, metrics())).toBe(
      true,
    );
    expect(conditionMet({ kind: "metric", metric: "latencyP99Ms", below: 20 }, balanced, metrics())).toBe(
      false,
    );
  });

  it("does not count an error rate before any request has finished", () => {
    const quiet = metrics({ errorRate: 0, requests: { completed: 0, rejected: 0 } });
    expect(conditionMet({ kind: "metric", metric: "errorRate", below: 0.01 }, balanced, quiet)).toBe(false);
  });

  it("looks for any node of a kind whose metric is in range", () => {
    expect(
      conditionMet(
        { kind: "nodeMetric", type: "server", metric: "utilization", above: 0.9 },
        balanced,
        metrics(),
      ),
    ).toBe(true);
    expect(
      conditionMet({ kind: "nodeMetric", type: "cache", metric: "hitRate", above: 0.5 }, balanced, metrics()),
    ).toBe(false);
  });

  it("combines conditions", () => {
    const both: Condition = {
      kind: "all",
      conditions: [
        { kind: "node", type: "load_balancer" },
        { kind: "runFor", seconds: 5 },
      ],
    };
    expect(conditionMet(both, balanced, metrics())).toBe(true);
    expect(conditionMet(both, balanced, undefined)).toBe(false);
  });
});
