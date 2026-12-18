/**
 * Validation suite: compares simulation results with results from queueing theory for models
 * where the exact answer is known (docs/02-simulation-engine.md §2.10). These checks validate
 * specific cases; they do not prove the engine correct for every topology or workload.
 */
import { parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { LruCache } from "./lru-cache";
import { zipfPicker, zipfShares } from "./popularity";
import { createStream } from "./random";
import { runDesign } from "./run-design";
import { Server } from "./server";
import { Simulation } from "./simulation";
import { startPoissonSource } from "./source";
import { seconds } from "./time";

interface QueueModel {
  seed: number;
  cores: number;
  arrivalsPerSecond: number;
  /** Requests one core finishes per second, on average (exponential service times). */
  servicePerCorePerSecond: number;
  durationSeconds: number;
}

function runQueue(model: QueueModel) {
  const sim = new Simulation();
  let latencySum = 0;
  let latencyCount = 0;
  const meanService = seconds(1) / model.servicePerCorePerSecond;
  const server = new Server(
    sim,
    {
      cores: model.cores,
      queueCapacity: Number.POSITIVE_INFINITY,
      serviceTime: (rng) => Math.round(rng.exponential(meanService)),
    },
    createStream(model.seed, "server"),
    (request) => {
      latencySum += sim.now - request.createdAt;
      latencyCount++;
    },
  );
  let arrivals = 0;
  startPoissonSource(sim, createStream(model.seed, "clients"), model.arrivalsPerSecond, (request) => {
    arrivals++;
    server.receive(request);
  });
  sim.run(seconds(model.durationSeconds));

  return {
    stats: server.stats,
    arrivals,
    /** Mean latency in seconds. */
    meanLatency: latencySum / latencyCount / seconds(1),
  };
}

/**
 * Erlang C: the probability that an arriving request finds all `cores` busy, for an M/M/c queue
 * with offered load `load` = arrival rate / service rate per core.
 */
function erlangC(cores: number, load: number): number {
  let term = 1;
  let sumBelow = 1; // sum of load^k / k! for k = 0 .. cores - 1
  for (let k = 1; k < cores; k++) {
    term *= load / k;
    sumBelow += term;
  }
  const top = ((term * load) / cores) * (cores / (cores - load));
  return top / (sumBelow + top);
}

describe("M/M/c: several cores, Poisson arrivals, exponential service", () => {
  const model: QueueModel = {
    seed: 11,
    cores: 4,
    arrivalsPerSecond: 3_200,
    servicePerCorePerSecond: 1_000,
    durationSeconds: 200,
  };
  const lambda = model.arrivalsPerSecond;
  const mu = model.servicePerCorePerSecond;
  const pWait = erlangC(model.cores, lambda / mu);
  const expectedLatency = pWait / (model.cores * mu - lambda) + 1 / mu;
  const result = runQueue(model);

  it("keeps the cores busy for the expected share of time (80%)", () => {
    expect(result.stats.utilization).toBeGreaterThan(0.8 * 0.99);
    expect(result.stats.utilization).toBeLessThan(0.8 * 1.01);
  });

  it("makes the expected share of requests wait for a free core", () => {
    const measured = result.stats.waited / result.arrivals;
    expect(Math.abs(measured - pWait)).toBeLessThan(0.02);
  });

  it("matches the predicted mean latency", () => {
    expect(result.meanLatency).toBeGreaterThan(expectedLatency * 0.97);
    expect(result.meanLatency).toBeLessThan(expectedLatency * 1.03);
  });
});

describe("Little's Law: requests inside = arrival rate x time inside", () => {
  const cases: QueueModel[] = [
    { seed: 21, cores: 1, arrivalsPerSecond: 500, servicePerCorePerSecond: 1_000, durationSeconds: 200 },
    { seed: 22, cores: 1, arrivalsPerSecond: 900, servicePerCorePerSecond: 1_000, durationSeconds: 200 },
    { seed: 23, cores: 8, arrivalsPerSecond: 7_000, servicePerCorePerSecond: 1_000, durationSeconds: 100 },
  ];

  for (const model of cases) {
    const busy = Math.round((model.arrivalsPerSecond / (model.cores * model.servicePerCorePerSecond)) * 100);
    it(`holds for ${model.cores} core(s) at ${busy}% busy`, () => {
      const { stats, meanLatency } = runQueue(model);
      const throughput = stats.completed / model.durationSeconds;
      const predictedInFlight = throughput * meanLatency;
      expect(Math.abs(stats.averageInFlight - predictedInFlight) / predictedInFlight).toBeLessThan(0.01);
    });
  }
});

describe("Server calling a database: two M/M/c queues in a row", () => {
  // With Poisson arrivals and exponential service, requests leave the first queue as a Poisson
  // stream too (Burke's theorem), so the second behaves like a queue of its own and the mean
  // latencies add up.
  const lambda = 1_500;
  const meanTime = (cores: number, mu: number) =>
    erlangC(cores, lambda / mu) / (cores * mu - lambda) + 1 / mu;
  const serverTime = meanTime(4, 500);
  const databaseTime = meanTime(2, 1_000);

  const parsed = parseDesign({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: lambda, writeShare: 0 },
      {
        id: "api",
        type: "server",
        cores: 4,
        queueCapacity: 1_000_000,
        serviceTime: { kind: "exponential", meanMs: 2 },
      },
      {
        id: "db",
        type: "database",
        cores: 2,
        maxConnections: 1_000_000,
        readTime: { kind: "exponential", meanMs: 1 },
        writeTime: { kind: "exponential", meanMs: 1 },
      },
    ],
    edges: [
      { from: "users", to: "api" },
      { from: "api", to: "db" },
    ],
  });
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  const result = runDesign(parsed.design, { durationSeconds: 300, seed: 31 });
  const node = (id: string) => result.nodes.find((n) => n.id === id)!;

  it("matches the predicted mean latency", () => {
    const expectedMs = (serverTime + databaseTime) * 1_000;
    expect(Math.abs(result.latency!.meanMs - expectedMs) / expectedMs).toBeLessThan(0.03);
  });

  it("keeps the predicted number of requests in each node (Little's Law)", () => {
    // A request stays inside the server while the database works on its query.
    const inServer = lambda * (serverTime + databaseTime);
    const inDatabase = lambda * databaseTime;
    expect(Math.abs(node("api").averageInFlight! - inServer) / inServer).toBeLessThan(0.03);
    expect(Math.abs(node("db").averageInFlight! - inDatabase) / inDatabase).toBeLessThan(0.03);
  });
});

/**
 * Che's approximation of an LRU cache's hit rate. An item stays cached if it is requested again
 * within a "characteristic time" T (measured in requests), the same for all items; T is the value
 * for which the expected number of cached items equals the cache's size.
 */
function cheHitRate(shares: Float64Array, capacity: number): number {
  const expectedItems = (t: number) => shares.reduce((sum, p) => sum + 1 - Math.exp(-p * t), 0);
  let low = 0;
  let high = 1;
  while (expectedItems(high) < capacity) high *= 2;
  for (let i = 0; i < 60; i++) {
    const middle = (low + high) / 2;
    if (expectedItems(middle) < capacity) low = middle;
    else high = middle;
  }
  return shares.reduce((sum, p) => sum + p * (1 - Math.exp(-p * high)), 0);
}

describe("LRU cache with Zipf popularity: Che's approximation", () => {
  const items = 10_000;
  for (const { skew, capacity } of [
    { skew: 0, capacity: 1_000 },
    { skew: 0.8, capacity: 1_000 },
    { skew: 1, capacity: 100 },
    { skew: 1, capacity: 1_000 },
  ]) {
    it(`matches the hit rate with skew ${skew} and room for ${capacity} of ${items} items`, () => {
      const cache = new LruCache(capacity, items);
      const pick = zipfPicker(items, skew);
      const rng = createStream(41, "items");
      const request = () => {
        const item = pick(rng);
        if (!cache.lookup(item)) cache.store(item);
      };
      for (let i = 0; i < 100_000; i++) request(); // fill the cache first
      const before = { hits: cache.hits, misses: cache.misses };
      for (let i = 0; i < 1_000_000; i++) request();
      const hits = cache.hits - before.hits;
      const measured = hits / (hits + cache.misses - before.misses);
      const expected = cheHitRate(zipfShares(items, skew), capacity);
      expect(Math.abs(measured - expected) / expected).toBeLessThan(0.03);
    });
  }
});

describe("CDN with Zipf popularity: Che's approximation at the edge", () => {
  // The edge is an LRU cache in front of the origin, so the share of requests it answers should match
  // Che's approximation like the cache's. A file is kept only once its first fetch returns, so
  // requests that miss the same file at once lower it slightly; with a 1 ms origin that is tiny.
  const items = 10_000;
  const capacity = 1_000;
  const parsed = parseDesign({
    schemaVersion: 2,
    nodes: [
      {
        id: "users",
        type: "clients",
        requestsPerSecond: 2_000,
        dataItems: items,
        popularitySkew: 1,
        writeShare: 0,
      },
      {
        id: "edge",
        type: "cdn",
        edgeRoundTripMs: 10,
        cacheableShare: 1,
        capacityItems: capacity,
        ttlSeconds: 0,
      },
      {
        id: "origin",
        type: "server",
        cores: 64,
        queueCapacity: 1_000,
        serviceTime: { kind: "constant", ms: 1 },
      },
    ],
    edges: [
      { from: "users", to: "edge" },
      { from: "edge", to: "origin" },
    ],
  });
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));

  it("answers the share of requests Che's approximation predicts", () => {
    const result = runDesign(parsed.design, { durationSeconds: 300, seed: 7 });
    const measured = result.nodes.find((n) => n.id === "edge")!.hitRate!;
    const expected = cheHitRate(zipfShares(items, 1), capacity);
    expect(Math.abs(measured - expected) / expected).toBeLessThan(0.03);
  });
});

describe("Rate limit (token bucket): throughput is the smaller of the offered rate and the limit", () => {
  for (const offered of [400, 1_000, 3_000]) {
    it(`lets ${Math.min(offered, 600)} of ${offered} requests a second through a 600 per second limit`, () => {
      const parsed = parseDesign({
        schemaVersion: 2,
        nodes: [
          { id: "users", type: "clients", requestsPerSecond: offered, writeShare: 0 },
          { id: "gateway", type: "api_gateway", rateLimitPerSecond: 600, burst: 200, overheadMs: 0 },
          {
            id: "api",
            type: "server",
            cores: 256,
            queueCapacity: 10_000,
            serviceTime: { kind: "constant", ms: 1 },
          },
        ],
        edges: [
          { from: "users", to: "gateway" },
          { from: "gateway", to: "api" },
        ],
      });
      if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
      const result = runDesign(parsed.design, { durationSeconds: 120, warmupSeconds: 10, seed: 5 });
      const expected = Math.min(offered, 600);
      expect(Math.abs(result.throughputPerSecond - expected) / expected).toBeLessThan(0.01);
    });
  }
});

describe("A server's in-progress limit against the Erlang B formula", () => {
  // Requests that hold one of N places while an outside service answers, with nowhere to wait, are the
  // classic loss system: the share refused is B(N, a) with a = arrival rate x holding time, whatever
  // the distribution of the holding time. Tabulated values: B(10, 10) = 0.2146, B(20, 15) = 0.0456.
  for (const { places, rate, expected } of [
    { places: 10, rate: 100, expected: 0.2146 },
    { places: 20, rate: 150, expected: 0.0456 },
  ]) {
    it(`refuses ${expected} with ${places} places and ${rate / 10} erlangs`, () => {
      const parsed = parseDesign({
        schemaVersion: 2,
        nodes: [
          { id: "users", type: "clients", requestsPerSecond: rate, writeShare: 0 },
          {
            id: "api",
            type: "server",
            cores: 64,
            queueCapacity: 0,
            maxInProgress: places,
            serviceTime: { kind: "constant", ms: 0.001 },
          },
          { id: "provider", type: "external_service", responseTime: { kind: "exponential", meanMs: 100 } },
        ],
        edges: [
          { from: "users", to: "api" },
          { from: "api", to: "provider" },
        ],
      });
      if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
      const result = runDesign(parsed.design, { durationSeconds: 2000, warmupSeconds: 10, seed: 6 });
      expect(Math.abs(result.errorRate - expected)).toBeLessThan(0.005);
    });
  }
});

describe("A caller's timeout on an outside service", () => {
  it("fails exp(-T / mean) of the calls when response times are exponential", () => {
    const parsed = parseDesign({
      schemaVersion: 2,
      nodes: [
        { id: "users", type: "clients", requestsPerSecond: 200, writeShare: 0 },
        {
          id: "api",
          type: "server",
          cores: 8,
          queueCapacity: 100,
          serviceTime: { kind: "constant", ms: 1 },
        },
        {
          id: "provider",
          type: "external_service",
          responseTime: { kind: "exponential", meanMs: 100 },
          timeoutMs: 200,
        },
      ],
      edges: [
        { from: "users", to: "api" },
        { from: "api", to: "provider" },
      ],
    });
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    const result = runDesign(parsed.design, { durationSeconds: 600, warmupSeconds: 5, seed: 6 });
    expect(Math.abs(result.errorRate - Math.exp(-2))).toBeLessThan(0.005);
  });
});

describe("Client timeout on an M/M/1 queue: the share that times out", () => {
  // In an M/M/1 queue served first come, first served, time in the system is exponential with rate
  // mu - lambda. Timed-out requests stay in the queue (the server does not know), so the queue is
  // unchanged, and the share timing out is P(W > T) = exp(-(mu - lambda) T).
  const mu = 1_000;
  for (const { lambda, timeoutMs } of [
    { lambda: 800, timeoutMs: 10 },
    { lambda: 500, timeoutMs: 5 },
  ]) {
    it(`matches exp(-(mu - lambda) T) at lambda = ${lambda}/s with a ${timeoutMs} ms timeout`, () => {
      const parsed = parseDesign({
        schemaVersion: 2,
        nodes: [
          { id: "users", type: "clients", requestsPerSecond: lambda, writeShare: 0, timeoutMs },
          {
            id: "api",
            type: "server",
            cores: 1,
            queueCapacity: 1_000_000,
            serviceTime: { kind: "exponential", meanMs: 1 },
          },
        ],
        edges: [{ from: "users", to: "api" }],
      });
      if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
      // Waits in a busy queue are strongly correlated, so three long runs are averaged.
      const seeds = [11, 12, 13];
      const measured =
        seeds
          .map(
            (seed) => runDesign(parsed.design, { durationSeconds: 600, warmupSeconds: 20, seed }).errorRate,
          )
          .reduce((sum, rate) => sum + rate, 0) / seeds.length;
      const expected = Math.exp(-(mu - lambda) * (timeoutMs / 1000));
      expect(Math.abs(measured - expected) / expected).toBeLessThan(0.05);
    });
  }
});

describe("Read replicas: where the work goes", () => {
  // The primary does every write; each replica does every write too (replication) plus its share
  // of the reads. Expected busy share = work per second / cores.
  const requests = 2_000;
  const writeShare = 0.2;
  const replicas = 2;
  const parsed = parseDesign({
    schemaVersion: 2,
    nodes: [
      {
        id: "users",
        type: "clients",
        requestsPerSecond: requests,
        dataItems: 1_000,
        popularitySkew: 1,
        writeShare,
      },
      {
        id: "api",
        type: "server",
        cores: 64,
        queueCapacity: 1_000_000,
        serviceTime: { kind: "exponential", meanMs: 1 },
      },
      {
        id: "db",
        type: "database",
        cores: 4,
        maxConnections: 1_000_000,
        readReplicas: replicas,
        readTime: { kind: "exponential", meanMs: 1 },
        writeTime: { kind: "exponential", meanMs: 2 },
      },
    ],
    edges: [
      { from: "users", to: "api" },
      { from: "api", to: "db" },
    ],
  });
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  const db = runDesign(parsed.design, { durationSeconds: 200, seed: 51 }).nodes.find((n) => n.id === "db")!;
  const writeWork = requests * writeShare * 0.002;
  const readWork = (requests * (1 - writeShare) * 0.001) / replicas;

  it("keeps the primary busy with the writes only", () => {
    expect(Math.abs(db.utilization! - writeWork / 4) / (writeWork / 4)).toBeLessThan(0.02);
  });

  it("keeps each replica busy with every write plus its share of the reads", () => {
    const expected = (writeWork + readWork) / 4;
    expect(Math.abs(db.replicas!.utilization - expected) / expected).toBeLessThan(0.02);
  });
});

describe("Load balancing two single-core servers: round robin and least connections", () => {
  // Poisson arrivals at 1,600 req/s, exponential service at 1,000 req/s per server: 80% busy.
  const lambda = 1_600;
  const mu = 1_000;
  const run = (algorithm: string, seed: number) => {
    const parsed = parseDesign({
      schemaVersion: 2,
      nodes: [
        { id: "users", type: "clients", requestsPerSecond: lambda, writeShare: 0 },
        { id: "lb", type: "load_balancer", algorithm },
        ...["api-1", "api-2"].map((id) => ({
          id,
          type: "server",
          cores: 1,
          queueCapacity: 1_000_000,
          serviceTime: { kind: "exponential", meanMs: 1 },
        })),
      ],
      edges: [
        { from: "users", to: "lb" },
        { from: "lb", to: "api-1" },
        { from: "lb", to: "api-2" },
      ],
    });
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    return runDesign(parsed.design, { durationSeconds: 300, warmupSeconds: 5, seed }).latency!.meanMs / 1_000;
  };
  const roundRobin = run("round_robin", 61);
  const leastConnections = run("least_connections", 62);

  it("matches the predicted mean latency with round robin (an E2/M/1 queue per server)", () => {
    // Every second arrival goes to a server, so the time between its arrivals is the sum of two
    // exponential gaps (Erlang-2). For such a GI/M/1 queue, the mean time inside is 1 / (mu (1 - s)),
    // where s solves s = (lambda / (lambda + mu (1 - s)))^2.
    let s = 0.5;
    for (let i = 0; i < 200; i++) s = (lambda / (lambda + mu * (1 - s))) ** 2;
    const expected = 1 / (mu * (1 - s));
    expect(Math.abs(roundRobin - expected) / expected).toBeLessThan(0.03);
  });

  it("does better than round robin with least connections, but not better than one shared queue", () => {
    // No load balancer can beat a single queue that both servers take from (M/M/2), because it
    // commits each request to a server on arrival.
    const sharedQueue = erlangC(2, lambda / mu) / (2 * mu - lambda) + 1 / mu;
    expect(leastConnections).toBeLessThan(roundRobin * 0.9);
    expect(leastConnections).toBeGreaterThan(sharedQueue);
  });
});

describe("Retries against a full server: capacity is c / service time", () => {
  // Four cores with a fixed 2 ms service time finish 4 / 0.002 = 2,000 requests a second when they
  // never idle. At 4,000 new requests a second they never idle, so retries cannot change that number.
  const overloaded = (retries: number) => {
    const parsed = parseDesign({
      schemaVersion: 2,
      nodes: [
        { id: "users", type: "clients", requestsPerSecond: 4000, writeShare: 0, retries, retryDelayMs: 50 },
        { id: "api", type: "server", cores: 4, queueCapacity: 20, serviceTime: { kind: "constant", ms: 2 } },
      ],
      edges: [{ from: "users", to: "api" }],
    });
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    return runDesign(parsed.design, { durationSeconds: 30, warmupSeconds: 5, seed: 1 });
  };

  it("answers 2,000 requests a second without retries", () => {
    expect(overloaded(0).throughputPerSecond).toBeGreaterThan(2000 * 0.99);
    expect(overloaded(0).throughputPerSecond).toBeLessThan(2000 * 1.01);
  });

  it("answers the same 2,000 a second with three retries per request", () => {
    expect(overloaded(3).throughputPerSecond).toBeGreaterThan(2000 * 0.99);
    expect(overloaded(3).throughputPerSecond).toBeLessThan(2000 * 1.01);
  });
});

describe("Cache stampede: misses while an expired item is fetched", () => {
  // One item, requested at λ = 1,000 a second (Poisson), cached for T = 5 s, fetched by a constant
  // D = 100 ms query. After each expiry the first miss starts a fetch; Poisson arrivals during the
  // fetch add λD = 100 more misses on average. Each cycle lasts T + D = 5.1 s (the time to live starts
  // when the fetch returns).
  const stampede = (onMiss: "every_request_fetches" | "first_request_fetches") => {
    const parsed = parseDesign({
      schemaVersion: 2,
      nodes: [
        {
          id: "users",
          type: "clients",
          requestsPerSecond: 1000,
          dataItems: 1,
          popularitySkew: 0,
          writeShare: 0,
        },
        {
          id: "api",
          type: "server",
          cores: 256,
          queueCapacity: 10_000,
          serviceTime: { kind: "constant", ms: 0.1 },
        },
        {
          id: "cache",
          type: "cache",
          capacityItems: 1,
          maxConnections: 10_000,
          lookupTime: { kind: "constant", ms: 0.001 },
          ttlSeconds: 5,
          onMiss,
        },
        {
          id: "db",
          type: "database",
          cores: 256,
          maxConnections: 10_000,
          readTime: { kind: "constant", ms: 100 },
          writeTime: { kind: "constant", ms: 100 },
        },
      ],
      edges: [
        { from: "users", to: "api" },
        { from: "api", to: "cache" },
        { from: "api", to: "db" },
      ],
    });
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    const run = runDesign(parsed.design, { durationSeconds: 153, warmupSeconds: 0, seed: 1 });
    return run.nodes.find((node) => node.id === "db")!.completed!;
  };
  // 153 s holds 30 whole cycles of 5.1 s.
  const cycles = 30;

  it("sends about 1 + λD = 101 queries per expiry when every miss fetches", () => {
    const perCycle = stampede("every_request_fetches") / cycles;
    expect(perCycle).toBeGreaterThan(101 * 0.93);
    expect(perCycle).toBeLessThan(101 * 1.07);
  });

  it("sends exactly one query per expiry with request coalescing", () => {
    expect(stampede("first_request_fetches")).toBe(cycles);
  });
});
