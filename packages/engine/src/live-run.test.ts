import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { LiveRun } from "./live-run";
import { ms, seconds } from "./time";

function design(input: unknown): Design {
  const result = parseDesign(input);
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
}

const server = (id: string) => ({
  id,
  type: "server",
  cores: 4,
  queueCapacity: 100,
  serviceTime: { kind: "lognormal", medianMs: 2, p99Ms: 8 },
});

/**
 * Users -> load balancer -> two 4-core servers. At 2,000 requests per second each server is
 * about 60% busy; the pair can handle roughly 3,300 requests per second.
 */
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

const node = (run: LiveRun, id: string) => run.metrics().nodes.find((n) => n.id === id)!;

describe("LiveRun", () => {
  it("gives the same results however simulated time is sliced", () => {
    const oneStep = new LiveRun(twoServers, { seed: 7 });
    oneStep.advance(seconds(12));

    const manySteps = new LiveRun(twoServers, { seed: 7 });
    for (let i = 0; i < 120; i++) manySteps.advance(ms(100));

    expect(manySteps.now).toBe(oneStep.now);
    expect(manySteps.metrics()).toEqual(oneStep.metrics());
  });

  it("reports throughput, latency and utilization for the recent window", () => {
    const run = new LiveRun(twoServers, { seed: 1 });
    run.advance(seconds(20));
    const metrics = run.metrics(5);

    expect(metrics.timeSeconds).toBe(20);
    expect(metrics.windowSeconds).toBeGreaterThan(4.75);
    expect(metrics.windowSeconds).toBeLessThanOrEqual(5);
    expect(metrics.throughputPerSecond).toBeGreaterThan(1_900);
    expect(metrics.throughputPerSecond).toBeLessThan(2_100);
    expect(metrics.errorRate).toBe(0);
    expect(metrics.latency!.p50Ms).toBeGreaterThan(1.5);
    expect(metrics.latency!.p99Ms).toBeLessThan(15);
    expect(node(run, "users").requestsPerSecond).toBe(2000);
    expect(node(run, "api-1").utilization).toBeGreaterThan(0.5);
    expect(node(run, "api-1").utilization).toBeLessThan(0.7);
  });

  it("covers only the time simulated so far at the start of a run", () => {
    const run = new LiveRun(twoServers, { seed: 1 });
    run.advance(seconds(2));
    expect(run.metrics(5).windowSeconds).toBe(2);
  });

  it("shows an overload while it happens and recovery after it ends", () => {
    const run = new LiveRun(twoServers, { seed: 1 });
    run.advance(seconds(10));
    expect(run.metrics().errorRate).toBe(0);

    // About twice what the servers can handle: queues fill and requests are turned away.
    run.setRequestsPerSecond("users", 6000);
    run.advance(seconds(10));
    const overloaded = run.metrics();
    expect(overloaded.errorRate).toBeGreaterThan(0.3);
    expect(overloaded.latency!.p50Ms).toBeGreaterThan(20);
    expect(node(run, "api-1").utilization).toBeGreaterThan(0.99);
    expect(node(run, "users").requestsPerSecond).toBe(6000);

    // Back to normal: the last five seconds no longer show the overload.
    run.setRequestsPerSecond("users", 2000);
    run.advance(seconds(10));
    const recovered = run.metrics();
    expect(recovered.errorRate).toBe(0);
    expect(recovered.latency!.p99Ms).toBeLessThan(15);
  });

  it("stops traffic at a rate of 0 and resumes when it is raised", () => {
    const run = new LiveRun(twoServers, { seed: 1 });
    run.advance(seconds(5));
    run.setRequestsPerSecond("users", 0);
    run.advance(seconds(6));
    expect(run.metrics().throughputPerSecond).toBe(0);
    expect(node(run, "api-1").inService).toBe(0);

    run.setRequestsPerSecond("users", 1000);
    run.advance(seconds(5));
    expect(run.metrics().throughputPerSecond).toBeGreaterThan(900);
  });

  it("is deterministic with traffic changes", () => {
    const script = () => {
      const run = new LiveRun(twoServers, { seed: 3 });
      run.advance(seconds(3));
      run.setRequestsPerSecond("users", 5000);
      run.advance(seconds(3));
      return run.metrics();
    };
    expect(script()).toEqual(script());
  });

  it("refuses changes that do not fit the design", () => {
    const run = new LiveRun(twoServers, { seed: 1 });
    expect(() => run.setRequestsPerSecond("api-1", 100)).toThrow(/not a clients node/);
    expect(() => run.setRequestsPerSecond("users", -1)).toThrow(RangeError);
    expect(() => run.metrics(11)).toThrow(RangeError);
  });

  it("reports the traffic on each connection", () => {
    const run = new LiveRun(twoServers, { seed: 1 });
    run.advance(seconds(10));
    const edges = run.metrics().edges;
    expect(edges.map((e) => `${e.from}->${e.to}`)).toEqual(["users->lb", "lb->api-1", "lb->api-2"]);
    const [toLb, toApi1, toApi2] = edges;
    expect(toLb!.requestsPerSecond).toBeGreaterThan(1_900);
    expect(toLb!.requestsPerSecond).toBeLessThan(2_100);
    // Round robin splits the load balancer's traffic in half.
    expect(toApi1!.requestsPerSecond).toBeCloseTo(toLb!.requestsPerSecond / 2, -1);
    expect(toApi2!.requestsPerSecond).toBeCloseTo(toLb!.requestsPerSecond / 2, -1);
    expect(edges.every((e) => e.rejectedPerSecond === 0)).toBe(true);
  });

  it("counts rejections on every connection the rejected requests travelled", () => {
    const run = new LiveRun(twoServers, { seed: 1 });
    run.setRequestsPerSecond("users", 6000);
    run.advance(seconds(10));
    const metrics = run.metrics();
    const [toLb, toApi1, toApi2] = metrics.edges;
    const share = (e: typeof toLb) => e!.rejectedPerSecond / e!.requestsPerSecond;
    // Each server is overloaded the same way, so each connection fails about as often as the whole.
    expect(share(toLb)).toBeCloseTo(metrics.errorRate, 1);
    expect(share(toApi1)).toBeGreaterThan(0.3);
    expect(share(toApi2)).toBeGreaterThan(0.3);
    // Rejections on the load balancer's connections add up to those on the way in.
    expect(toApi1!.rejectedPerSecond + toApi2!.rejectedPerSecond).toBeCloseTo(toLb!.rejectedPerSecond, 0);
  });
});

describe("LiveRun with a database", () => {
  /** Two servers with plenty of capacity sharing a database that finishes 1,000 queries a second. */
  const sharedDatabase = design({
    ...twoServers,
    nodes: [
      ...twoServers.nodes,
      {
        id: "db",
        type: "database",
        cores: 1,
        maxConnections: 20,
        readTime: { kind: "constant", ms: 1 },
        writeTime: { kind: "constant", ms: 1 },
      },
    ],
    edges: [...twoServers.edges, { from: "api-1", to: "db" }, { from: "api-2", to: "db" }],
  });

  it("limits the whole design to what the database can handle", () => {
    const run = new LiveRun(sharedDatabase, { seed: 1 });
    run.advance(seconds(20));
    const metrics = run.metrics();
    expect(metrics.throughputPerSecond).toBeGreaterThan(980);
    expect(metrics.throughputPerSecond).toBeLessThan(1_020);
    expect(metrics.errorRate).toBeGreaterThan(0.45);
    expect(metrics.errorRate).toBeLessThan(0.55);

    // The servers are not the bottleneck: they turn nothing away, but half their requests fail.
    const [api1, api2, db] = ["api-1", "api-2", "db"].map((id) => node(run, id));
    expect(db!.utilization).toBeGreaterThan(0.99);
    for (const api of [api1!, api2!]) {
      expect(api.utilization).toBeLessThan(0.7);
      expect(api.rejectedPerSecond).toBe(0);
      expect(api.failedPerSecond).toBeGreaterThan(400);
    }
    // Every query in the database is a request waiting in one of the servers.
    expect(api1!.waitingOnCalls! + api2!.waitingOnCalls!).toBe(db!.inService! + db!.queueLength!);
    expect(api1!.failedPerSecond! + api2!.failedPerSecond!).toBeCloseTo(db!.rejectedPerSecond!, 6);
  });

  it("shows the failures on the connections that lead to the database", () => {
    const run = new LiveRun(sharedDatabase, { seed: 1 });
    run.advance(seconds(10));
    const edges = run.metrics().edges;
    expect(edges).toHaveLength(5);
    for (const edge of edges) expect(edge.rejectedPerSecond / edge.requestsPerSecond).toBeCloseTo(0.5, 1);
  });
});

describe("LiveRun with a cache", () => {
  const withCache = (cache: { capacityItems?: number; lookupMs?: number; maxConnections?: number } = {}) =>
    design({
      schemaVersion: 2,
      nodes: [
        {
          id: "users",
          type: "clients",
          requestsPerSecond: 2000,
          writeShare: 0,
          dataItems: 10_000,
          popularitySkew: 1,
        },
        server("api"),
        {
          id: "cache",
          type: "cache",
          capacityItems: cache.capacityItems ?? 1_000,
          maxConnections: cache.maxConnections ?? 10_000,
          lookupTime: { kind: "constant", ms: cache.lookupMs ?? 0.01 },
        },
        {
          id: "db",
          type: "database",
          cores: 4,
          maxConnections: 200,
          readTime: { kind: "constant", ms: 1 },
          writeTime: { kind: "constant", ms: 1 },
        },
      ].map((n) => (n.id === "api" ? { ...n, cores: 16 } : n)),
      edges: [
        { from: "users", to: "api" },
        { from: "api", to: "cache" },
        { from: "api", to: "db" },
      ],
    });

  it("queries the database only for items missing from the cache", () => {
    const run = new LiveRun(withCache(), { seed: 1 });
    run.advance(seconds(20));
    const [toApi, toCache, toDb] = run.metrics().edges;
    const { hitRate, storedItems } = node(run, "cache");
    expect(storedItems).toBe(1_000);
    expect(hitRate).toBeGreaterThan(0.6);
    expect(hitRate).toBeLessThan(0.8);
    // Every request is looked up, and the misses go on to the database.
    expect(toCache!.requestsPerSecond / toApi!.requestsPerSecond).toBeCloseTo(1, 1);
    expect(toDb!.requestsPerSecond / toCache!.requestsPerSecond).toBeCloseTo(1 - hitRate!, 2);
    expect(run.metrics().errorRate).toBe(0);
  });

  it("starts empty and gets better as it fills", () => {
    const run = new LiveRun(withCache({ capacityItems: 10_000 }), { seed: 1 });
    expect(node(run, "cache").hitRate).toBeUndefined();
    run.advance(ms(500));
    const cold = node(run, "cache").hitRate!;
    run.advance(seconds(30));
    expect(node(run, "cache").hitRate! - cold).toBeGreaterThan(0.2);
  });

  it("fails requests the cache refuses, without asking the database", () => {
    // The cache finishes 1,000 lookups a second and receives 2,000.
    const run = new LiveRun(withCache({ lookupMs: 1, maxConnections: 10 }), { seed: 1 });
    run.advance(seconds(10));
    expect(run.metrics().errorRate).toBeCloseTo(0.5, 1);
    expect(node(run, "api").failedPerSecond).toBeCloseTo(node(run, "cache").rejectedPerSecond!, 6);
    expect(node(run, "db").completedPerSecond).toBeLessThan(500);
  });

  it("gives the same results however simulated time is sliced", () => {
    const oneStep = new LiveRun(withCache(), { seed: 7 });
    oneStep.advance(seconds(6));
    const manySteps = new LiveRun(withCache(), { seed: 7 });
    for (let i = 0; i < 60; i++) manySteps.advance(ms(100));
    expect(manySteps.metrics()).toEqual(oneStep.metrics());
  });
});

describe("LiveRun with writes", () => {
  const withWrites = (writeShare: number, cache: boolean) =>
    design({
      schemaVersion: 2,
      nodes: [
        {
          id: "users",
          type: "clients",
          requestsPerSecond: 2000,
          dataItems: 10_000,
          popularitySkew: 1,
          writeShare,
        },
        { ...server("api"), cores: 16 },
        {
          id: "cache",
          type: "cache",
          capacityItems: 1_000,
          maxConnections: 10_000,
          lookupTime: { kind: "constant", ms: 0.01 },
        },
        {
          id: "db",
          type: "database",
          cores: 4,
          maxConnections: 200,
          readTime: { kind: "constant", ms: 0.5 },
          writeTime: { kind: "constant", ms: 2 },
        },
      ],
      edges: [
        { from: "users", to: "api" },
        ...(cache ? [{ from: "api", to: "cache" }] : []),
        { from: "api", to: "db" },
      ],
    });

  it("spends the write time on writes", () => {
    const run = new LiveRun(withWrites(0.25, false), { seed: 1 });
    run.advance(seconds(20));
    // 2,000 queries a second: 75% take 0.5 ms and 25% take 2 ms, on 4 cores.
    const expected = (2000 * (0.75 * 0.5 + 0.25 * 2)) / 1000 / 4;
    expect(node(run, "db").utilization).toBeCloseTo(expected, 1);
  });

  it("sends writes past the cache and removes the items they change", () => {
    const readsOnly = new LiveRun(withWrites(0, true), { seed: 1 });
    const someWrites = new LiveRun(withWrites(0.2, true), { seed: 1 });
    readsOnly.advance(seconds(20));
    someWrites.advance(seconds(20));
    const [toApi, toCache, toDb] = someWrites.metrics().edges;
    // Only reads are looked up; writes and read misses go to the database.
    expect(toCache!.requestsPerSecond / toApi!.requestsPerSecond).toBeCloseTo(0.8, 1);
    const hitRate = node(someWrites, "cache").hitRate!;
    expect(toDb!.requestsPerSecond).toBeCloseTo(
      toApi!.requestsPerSecond - toCache!.requestsPerSecond * hitRate,
      -1,
    );
    // Popular items are also written most, so removing them costs hits.
    expect(hitRate).toBeLessThan(node(readsOnly, "cache").hitRate! - 0.05);
  });
});

describe("LiveRun with read replicas", () => {
  const withReplicas = (readReplicas: number, cores: number) =>
    design({
      schemaVersion: 2,
      nodes: [
        {
          id: "users",
          type: "clients",
          requestsPerSecond: 2000,
          dataItems: 1_000,
          popularitySkew: 1,
          writeShare: 0.3,
        },
        { ...server("api"), cores: 64, queueCapacity: 10_000 },
        {
          id: "db",
          type: "database",
          cores,
          maxConnections: 1_000,
          readReplicas,
          readTime: { kind: "constant", ms: 1 },
          writeTime: { kind: "constant", ms: 2 },
        },
      ],
      edges: [
        { from: "users", to: "api" },
        { from: "api", to: "db" },
      ],
    });

  it("keeps replicas close behind when they have room", () => {
    // Each replica: 600 writes x 2 ms + 700 reads x 1 ms = 1.9 s of work per second, on 4 cores.
    const run = new LiveRun(withReplicas(2, 4), { seed: 1 });
    run.advance(seconds(20));
    const db = node(run, "db");
    expect(run.metrics().errorRate).toBe(0);
    expect(db.utilization).toBeCloseTo(0.3, 1); // 600 writes x 2 ms on 4 cores
    expect(db.replicaUtilization).toBeCloseTo(0.475, 1);
    expect(db.replicationLagMs).toBeLessThan(20);
    expect(db.staleReadShare).toBeLessThan(0.05);
    expect(run.metrics().staleReadShare).toBe(db.staleReadShare);
    expect(db.completedPerSecond).toBeCloseTo(2000, -2);
  });

  it("falls far behind, with many stale reads, when reads overload the replica", () => {
    // One replica: 600 writes x 2 ms + 1,400 reads x 1 ms = 2.6 s of work per second, on 2 cores.
    // The primary copes (60% busy), so writes succeed. Replicated changes wait in the replica's
    // queue behind the reads, so the lag is about as long as that queue takes to clear.
    const run = new LiveRun(withReplicas(1, 2), { seed: 1 });
    run.advance(seconds(20));
    const db = node(run, "db");
    expect(db.utilization).toBeCloseTo(0.6, 1);
    expect(db.replicaUtilization).toBeGreaterThan(0.99);
    expect(db.replicationLagMs).toBeGreaterThan(300);
    expect(db.staleReadShare).toBeGreaterThan(0.3);
    expect(run.metrics().staleReadShare).toBe(db.staleReadShare);
    // The replica refuses reads it has no room for; replicated changes are never refused, and as
    // they cost the replica what they cost the primary, they always fit.
    expect(db.rejectedPerSecond).toBeGreaterThan(100);
  });

  it("gives the same results however simulated time is sliced", () => {
    const oneStep = new LiveRun(withReplicas(2, 4), { seed: 7 });
    oneStep.advance(seconds(6));
    const manySteps = new LiveRun(withReplicas(2, 4), { seed: 7 });
    for (let i = 0; i < 60; i++) manySteps.advance(ms(100));
    expect(manySteps.metrics()).toEqual(oneStep.metrics());
  });
});
