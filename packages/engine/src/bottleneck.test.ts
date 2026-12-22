import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { findBottleneck } from "./bottleneck";
import { runDesign } from "./run-design";

function design(input: unknown): Design {
  const result = parseDesign(input);
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
}

const server = (id: string, cores: number) => ({
  id,
  type: "server",
  cores,
  queueCapacity: 100,
  serviceTime: { kind: "lognormal", medianMs: 2, p99Ms: 8 },
});

/** Clients -> load balancer -> servers, optionally all calling one database. */
const behindBalancer = (rate: number, servers: { id: string; cores: number }[], databaseCores?: number) =>
  design({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: rate, writeShare: 0 },
      { id: "lb", type: "load_balancer" },
      ...servers.map((s) => server(s.id, s.cores)),
      ...(databaseCores === undefined
        ? []
        : [
            {
              id: "db",
              type: "database",
              cores: databaseCores,
              maxConnections: 100,
              readTime: { kind: "lognormal", medianMs: 0.5, p99Ms: 2.5 },
              writeTime: { kind: "lognormal", medianMs: 2, p99Ms: 6 },
            },
          ]),
    ],
    edges: [
      { from: "users", to: "lb" },
      ...servers.map((s) => ({ from: "lb", to: s.id })),
      ...(databaseCores === undefined ? [] : servers.map((s) => ({ from: s.id, to: "db" }))),
    ],
  });

const run = (d: Design) => runDesign(d, { durationSeconds: 30, warmupSeconds: 5, seed: 1 });

// Each server request takes about 2.4 ms on average, so a 4-core server finishes about 1,670 per second.
describe("findBottleneck", () => {
  it("names the shared database when it turns queries away while the servers have room", () => {
    // Three servers with room to spare share a 2-core database that cannot keep up with 4,000 queries/s.
    const three = [1, 2, 3].map((n) => ({ id: `api-${n}`, cores: 4 }));
    const result = findBottleneck(run(behindBalancer(4000, three, 2)));
    expect(result).toMatchObject({ nodeId: "db", kind: "rejecting" });
  });

  it("names a failing outside service, unless a part of the design itself is full", () => {
    const calling = (rate: number) =>
      design({
        schemaVersion: 2,
        nodes: [
          { id: "users", type: "clients", requestsPerSecond: rate, writeShare: 0 },
          server("api", 4),
          {
            id: "payments",
            type: "external_service",
            responseTime: { kind: "constant", ms: 50 },
            failureShare: 0.1,
          },
        ],
        edges: [
          { from: "users", to: "api" },
          { from: "api", to: "payments" },
        ],
      });
    expect(findBottleneck(run(calling(1300)))).toMatchObject({ nodeId: "payments", kind: "failing" });
    expect(findBottleneck(run(calling(1600)))).toMatchObject({ nodeId: "api", kind: "saturated" });
  });

  it("names the single server when it is overloaded", () => {
    expect(findBottleneck(run(behindBalancer(2000, [{ id: "api", cores: 4 }])))).toMatchObject({
      nodeId: "api",
      kind: "rejecting",
    });
  });

  it("names the small server when round robin overloads it", () => {
    const uneven = [
      { id: "small", cores: 2 },
      { id: "large", cores: 6 },
    ];
    expect(findBottleneck(run(behindBalancer(2000, uneven)))).toMatchObject({
      nodeId: "small",
      kind: "rejecting",
    });
  });

  it("names an API gateway whose rate limit refuses requests", () => {
    const limited = design({
      schemaVersion: 2,
      nodes: [
        { id: "users", type: "clients", requestsPerSecond: 2000, writeShare: 0 },
        { id: "gateway", type: "api_gateway", rateLimitPerSecond: 1500, burst: 100, overheadMs: 0 },
        server("api", 8),
      ],
      edges: [
        { from: "users", to: "gateway" },
        { from: "gateway", to: "api" },
      ],
    });
    expect(findBottleneck(run(limited))).toMatchObject({ nodeId: "gateway", kind: "rejecting" });
  });

  it("names a crashed server that keeps getting requests, and the one left when it cannot carry them", () => {
    const pair = behindBalancer(2000, [
      { id: "api-1", cores: 4 },
      { id: "api-2", cores: 4 },
    ]);
    const crash = [{ node: "api-1", atSeconds: 10, durationSeconds: 10 }];
    const crashed = runDesign(pair, { durationSeconds: 30, warmupSeconds: 5, seed: 1, outages: crash });
    expect(findBottleneck(crashed)).toMatchObject({ nodeId: "api-1", kind: "crashed" });
    // With health checks the crashed server soon gets nothing, and api-2 alone turns requests away.
    const checked = {
      ...pair,
      nodes: pair.nodes.map((node) =>
        node.type === "load_balancer" ? { ...node, healthCheckIntervalMs: 500 } : node,
      ),
    };
    const result = runDesign(checked, { durationSeconds: 30, warmupSeconds: 5, seed: 1, outages: crash });
    expect(findBottleneck(result)).toMatchObject({ nodeId: "api-2", kind: "rejecting" });
  });

  it("finds nothing in a design with room to spare", () => {
    // Two servers about 60% busy.
    const two = [
      { id: "api-1", cores: 4 },
      { id: "api-2", cores: 4 },
    ];
    expect(findBottleneck(run(behindBalancer(2000, two)))).toBeUndefined();
  });

  it("points at the busiest component when nothing is turned away yet", () => {
    const nodes = [
      { id: "api", utilization: 0.75, rejected: 0 },
      { id: "db", utilization: 0.93, rejected: 0 },
    ];
    expect(findBottleneck({ nodes })).toEqual({
      nodeId: "db",
      kind: "saturated",
      utilization: 0.93,
      rejected: 0,
    });
    expect(findBottleneck({ nodes: [{ id: "api", utilization: 0.75, rejected: 0 }] })).toMatchObject({
      nodeId: "api",
      kind: "busy",
    });
  });

  it("counts a database's replicas as part of the database", () => {
    const nodes = [
      { id: "api", utilization: 0.5, rejected: 0 },
      {
        id: "db",
        utilization: 0.4,
        rejected: 0,
        replicas: { count: 2, completed: 0, rejected: 300, utilization: 0.99 },
      },
    ];
    expect(findBottleneck({ nodes })).toEqual({
      nodeId: "db",
      kind: "rejecting",
      utilization: 0.99,
      rejected: 300,
    });
  });

  it("names a stream that ends the run behind, though its readers have room", () => {
    // 300 events a second into one partition that gets through about 100: unread events pile up while
    // the reader's other cores wait.
    const stream = design({
      schemaVersion: 2,
      nodes: [
        { id: "users", type: "clients", requestsPerSecond: 300, writeShare: 0 },
        {
          id: "api",
          type: "server",
          cores: 8,
          queueCapacity: 100,
          serviceTime: { kind: "constant", ms: 0.1 },
        },
        { id: "events", type: "stream", partitions: 1 },
        { id: "reader", type: "worker", cores: 4, serviceTime: { kind: "constant", ms: 10 } },
      ],
      edges: [
        { from: "users", to: "api" },
        { from: "api", to: "events" },
        { from: "events", to: "reader" },
      ],
    });
    expect(findBottleneck(run(stream))).toMatchObject({ nodeId: "events", kind: "behind" });
  });

  it("names a queue that fell behind during a burst and caught up, from its longest wait", () => {
    const nodes = [
      { id: "api", utilization: 0.3, rejected: 0 },
      { id: "jobs", oldestJobAgeMs: 0, longestJobWaitMs: 8000 },
    ];
    expect(findBottleneck({ nodes })).toMatchObject({ nodeId: "jobs", kind: "behind" });
    // A wait of 8 s is a backlog, even beside a busy server.
    const busy = { id: "api", utilization: 0.85, rejected: 0 };
    expect(findBottleneck({ nodes: [busy, nodes[1]!] })).toMatchObject({ nodeId: "jobs", kind: "behind" });
    // A wait of 2 s may only be the queue holding work, so the busy server comes first.
    // A search index a second or more behind is always short of room, even next to something busier.
    const busier = { id: "db", utilization: 0.8 };
    const index = { id: "search", utilization: 0.6, searchLagMs: 3000 };
    expect(findBottleneck({ nodes: [busier, index] })).toMatchObject({ nodeId: "search", kind: "behind" });
    expect(findBottleneck({ nodes: [busier, { ...index, searchLagMs: 200 }] })).toMatchObject({
      nodeId: "db",
    });
    const short = { id: "jobs", oldestJobAgeMs: 0, longestJobWaitMs: 2000 };
    // A queue that held work a little longer does not hide the index.
    expect(findBottleneck({ nodes: [busier, short, { ...index, searchLagMs: 1500 }] })).toMatchObject({
      nodeId: "search",
    });
    expect(findBottleneck({ nodes: [busy, short] })).toMatchObject({ nodeId: "api", kind: "busy" });
    expect(findBottleneck({ nodes: [nodes[0]!, short] })).toMatchObject({ nodeId: "jobs", kind: "behind" });
  });
});
