import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { LiveRun } from "./live-run";
import { runDesign } from "./run-design";
import { seconds } from "./time";

function design(input: unknown): Design {
  const result = parseDesign(input);
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
}

const server = (id: string, cores = 4) => ({
  id,
  type: "server",
  cores,
  queueCapacity: 100,
  serviceTime: { kind: "lognormal", medianMs: 2, p99Ms: 8 },
});

/** Users -> load balancer -> two servers, at 2,000 requests per second. */
const twoServers = design({
  schemaVersion: 2,
  nodes: [
    { id: "users", type: "clients", requestsPerSecond: 2000, writeShare: 0 },
    { id: "lb", type: "load_balancer" },
    server("api-1"),
    server("api-2"),
  ],
  edges: [
    { from: "users", to: "lb" },
    { from: "lb", to: "api-1" },
    { from: "lb", to: "api-2" },
  ],
});

describe("runDesign", () => {
  const result = runDesign(twoServers, { durationSeconds: 60, seed: 1 });

  it("serves all traffic when there is enough capacity", () => {
    expect(result.throughputPerSecond).toBeGreaterThan(1_950);
    expect(result.throughputPerSecond).toBeLessThan(2_050);
    expect(result.errorRate).toBe(0);
  });

  it("splits traffic evenly with round robin", () => {
    const [api1, api2] = result.nodes.filter((n) => n.type === "server");
    // Each server gets 1,000 req/s; mean service time is about 2.4 ms on 4 cores: about 60% busy.
    for (const node of [api1!, api2!]) {
      expect(node.utilization).toBeGreaterThan(0.55);
      expect(node.utilization).toBeLessThan(0.65);
    }
    expect(Math.abs(api1!.completed! - api2!.completed!)).toBeLessThanOrEqual(1);
  });

  it("reports latency percentiles in milliseconds", () => {
    const latency = result.latency!;
    expect(latency.p50Ms).toBeGreaterThan(1.5);
    expect(latency.p50Ms).toBeLessThan(3);
    expect(latency.p99Ms).toBeGreaterThan(latency.p50Ms * 2);
    expect(latency.p99Ms).toBeLessThan(latency.maxMs + 1e-9);
  });

  it("is deterministic for a seed and varies across seeds", () => {
    expect(runDesign(twoServers, { durationSeconds: 10, seed: 5 })).toEqual(
      runDesign(twoServers, { durationSeconds: 10, seed: 5 }),
    );
    expect(runDesign(twoServers, { durationSeconds: 10, seed: 5 }).latency).not.toEqual(
      runDesign(twoServers, { durationSeconds: 10, seed: 6 }).latency,
    );
  });

  it("rejects about half the traffic when demand is twice the capacity", () => {
    // One core finishing exactly 1,000 req/s, receiving 2,000 req/s, with a short queue.
    const overloaded = design({
      schemaVersion: 2,
      nodes: [
        { id: "users", type: "clients", requestsPerSecond: 2000, writeShare: 0 },
        {
          id: "api",
          type: "server",
          cores: 1,
          queueCapacity: 10,
          serviceTime: { kind: "constant", ms: 1 },
        },
      ],
      edges: [{ from: "users", to: "api" }],
    });
    const run = runDesign(overloaded, { durationSeconds: 30, seed: 1 });
    expect(run.errorRate).toBeGreaterThan(0.45);
    expect(run.errorRate).toBeLessThan(0.55);
    expect(run.throughputPerSecond).toBeGreaterThan(980);
  });

  it("leaves warm-up requests out of the client-side results", () => {
    const full = runDesign(twoServers, { durationSeconds: 60, seed: 1 });
    const warm = runDesign(twoServers, { durationSeconds: 60, seed: 1, warmupSeconds: 15 });
    const ratio = warm.requests.completed / full.requests.completed;
    expect(ratio).toBeGreaterThan(0.73);
    expect(ratio).toBeLessThan(0.77);
  });

  it("refuses a warm-up as long as the run", () => {
    expect(() => runDesign(twoServers, { durationSeconds: 10, seed: 1, warmupSeconds: 10 })).toThrow(
      RangeError,
    );
  });
});

describe("runDesign with least connections", () => {
  /** Users -> load balancer -> a 2-core and a 6-core server, at 2,000 requests per second. */
  const uneven = (algorithm: string) =>
    design({
      schemaVersion: 2,
      nodes: [
        { id: "users", type: "clients", requestsPerSecond: 2000, writeShare: 0 },
        { id: "lb", type: "load_balancer", algorithm },
        server("small", 2),
        server("large", 6),
      ],
      edges: [
        { from: "users", to: "lb" },
        { from: "lb", to: "small" },
        { from: "lb", to: "large" },
      ],
    });
  const completed = (run: ReturnType<typeof runDesign>, id: string) =>
    run.nodes.find((n) => n.id === id)!.completed!;

  it("overloads the smaller server with round robin", () => {
    // Half the traffic needs about 2.4 cores' worth of work, more than the small server has.
    const run = runDesign(uneven("round_robin"), { durationSeconds: 30, seed: 1 });
    expect(run.errorRate).toBeGreaterThan(0.05);
  });

  it("sends the larger server more requests and serves all traffic", () => {
    const run = runDesign(uneven("least_connections"), { durationSeconds: 30, seed: 1 });
    expect(run.errorRate).toBe(0);
    expect(completed(run, "large")).toBeGreaterThan(completed(run, "small") * 1.3);
  });

  it("splits traffic about evenly between equal servers", () => {
    const equal = design({
      ...twoServers,
      nodes: twoServers.nodes.map((n) =>
        n.type === "load_balancer" ? { ...n, algorithm: "least_connections" } : n,
      ),
    });
    const run = runDesign(equal, { durationSeconds: 30, seed: 1 });
    const ratio = completed(run, "api-1") / completed(run, "api-2");
    expect(ratio).toBeGreaterThan(0.98);
    expect(ratio).toBeLessThan(1.02);
  });

  it("counts requests until they finish, including time spent waiting for a database", () => {
    // Only api-1 has a slow database behind it, so its requests stay in progress longer.
    const withDatabase = design({
      schemaVersion: 2,
      nodes: [
        { id: "users", type: "clients", requestsPerSecond: 1000, writeShare: 0 },
        { id: "lb", type: "load_balancer", algorithm: "least_connections" },
        server("api-1"),
        server("api-2"),
        {
          id: "db",
          type: "database",
          cores: 8,
          maxConnections: 1000,
          readTime: { kind: "constant", ms: 20 },
          writeTime: { kind: "constant", ms: 20 },
        },
      ],
      edges: [
        { from: "users", to: "lb" },
        { from: "lb", to: "api-1" },
        { from: "lb", to: "api-2" },
        { from: "api-1", to: "db" },
      ],
    });
    const run = runDesign(withDatabase, { durationSeconds: 30, seed: 1 });
    expect(completed(run, "api-2")).toBeGreaterThan(completed(run, "api-1") * 2);
  });

  it("is deterministic for a seed", () => {
    expect(runDesign(uneven("least_connections"), { durationSeconds: 10, seed: 3 })).toEqual(
      runDesign(uneven("least_connections"), { durationSeconds: 10, seed: 3 }),
    );
  });
});

describe("runDesign with read replicas", () => {
  /** Users -> one large server -> a database with `replicas` copies; 2,000 requests a second, 30% writes. */
  const withReplicas = (replicas: number, cores: number) =>
    design({
      schemaVersion: 2,
      nodes: [
        { id: "users", type: "clients", requestsPerSecond: 2000, dataItems: 1000, writeShare: 0.3 },
        { ...server("api", 64), queueCapacity: 10_000 },
        {
          id: "db",
          type: "database",
          cores,
          maxConnections: 1_000,
          readReplicas: replicas,
          readTime: { kind: "constant", ms: 1 },
          writeTime: { kind: "constant", ms: 2 },
        },
      ],
      edges: [
        { from: "users", to: "api" },
        { from: "api", to: "db" },
      ],
    });
  const options = { durationSeconds: 20, warmupSeconds: 5, seed: 1 };

  it("reports no stale reads without replicas, since the primary answers every read", () => {
    expect(runDesign(withReplicas(0, 8), options).staleReadShare).toBe(0);
    const live = new LiveRun(withReplicas(0, 8), { seed: 1 });
    live.advance(seconds(5));
    expect(live.metrics().staleReadShare).toBe(0);
  });

  it("reports few stale reads when the replicas keep up", () => {
    // Each replica: 600 writes x 2 ms + 700 reads x 1 ms = 1.9 s of work a second on 4 cores.
    const share = runDesign(withReplicas(2, 4), options).staleReadShare;
    expect(share).toBeGreaterThan(0);
    expect(share).toBeLessThan(0.05);
  });

  it("reports many stale reads when one replica is overloaded and falls behind", () => {
    // One replica: 600 writes x 2 ms + 1,400 reads x 1 ms = 2.6 s of work a second on 2 cores.
    const run = runDesign(withReplicas(1, 2), options);
    expect(run.staleReadShare).toBeGreaterThan(0.3);
    expect(run.nodes.find((n) => n.id === "db")?.staleReadShare).toBeGreaterThan(0.3);
  });
});
