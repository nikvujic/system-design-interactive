import { type Node, NodeSchema } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { designCost, formatMonthly, nodeCost, PRICES } from "./cost";

const server = (id: string, cores: number): Node => ({
  id,
  type: "server",
  maxInProgress: 0,
  location: "none",
  dnsWeight: 1,
  zone: "none",
  cores,
  queueCapacity: 100,
  serviceTime: { kind: "constant", ms: 2 },
});

const database = (readReplicas: number): Node => ({
  id: "db",
  type: "database",
  cores: 4,
  maxConnections: 200,
  readReplicas,
  shards: 1,
  readTime: { kind: "constant", ms: 1 },
  writeTime: { kind: "constant", ms: 2 },
  searchTime: { kind: "constant", ms: 40 },
  location: "none",
  replication: "asynchronous",
  takeOverAfterSeconds: 0,
  rowLockMs: 0,
  rowsPerItem: 1,
});

describe("cost", () => {
  it("prices a worker like a server, per core, and a queue at a flat rate", () => {
    expect(
      nodeCost({
        id: "w",
        type: "worker",
        cores: 3,
        serviceTime: { kind: "constant", ms: 20 },
        windowSeconds: 0,
        waitForLateSeconds: 0,
        runEverySeconds: 0,
        startupSeconds: 30,
      }).monthly,
    ).toBe(3 * PRICES.serverPerCore);
    expect(
      nodeCost({ id: "q", type: "queue", maxDepth: 1000, retries: 0, retryDelayMs: 1000 }),
    ).toMatchObject({
      monthly: PRICES.queue,
      explanation: expect.stringContaining("flat"),
    });
  });

  it("prices servers by their cores", () => {
    expect(nodeCost(server("api", 4))).toEqual({ id: "api", monthly: 120, explanation: "4 cores × $30" });
  });

  it("makes one big server cost the same as two half-size ones", () => {
    const big = designCost({ nodes: [server("big", 8)] }).monthly;
    const two = designCost({ nodes: [server("a", 4), server("b", 4)] }).monthly;
    expect(big).toBe(two);
  });

  it("charges each read replica like the primary", () => {
    expect(nodeCost(database(0)).monthly).toBe(4 * PRICES.databasePerCore);
    expect(nodeCost(database(2))).toEqual({
      id: "db",
      monthly: 3 * 4 * PRICES.databasePerCore,
      explanation: "(primary + 2 replicas) × 4 cores × $60",
    });
  });

  it("prices a cache by its memory, estimated from its size in items", () => {
    const cache: Node = {
      id: "cache",
      type: "cache",
      capacityItems: 100_000,
      maxConnections: 10_000,
      lookupTime: { kind: "constant", ms: 0.01 },
      ttlSeconds: 0,
      onMiss: "every_request_fetches",
      location: "none",
    };
    // 100,000 items x 10 KB = 1 GB.
    expect(nodeCost(cache)).toEqual({
      id: "cache",
      monthly: PRICES.cacheBase + PRICES.cachePerGb,
      explanation: "$25 + 1 GB × $15 (about 10 KB per item)",
    });
  });

  it("adds up the whole design, with clients free", () => {
    const cost = designCost({
      nodes: [
        {
          id: "users",
          type: "clients",
          requestsPerSecond: 100,
          dataItems: 10,
          popularitySkew: 1,
          writeShare: 0,
          searchShare: 0,
          retries: 0,
          retryDelayMs: 100,
          retryBackoff: "fixed",
          networkRoundTripMs: 0,
          timeoutMs: 0,
          location: "none",
          lateShare: 0,
          lateBySeconds: 10,
        },
        {
          id: "lb",
          type: "load_balancer",
          algorithm: "round_robin",
          healthCheckIntervalMs: 0,
          unhealthyAfter: 2,
          ejectAfterErrors: 0,
          ejectForSeconds: 10,
          location: "none",
          dnsWeight: 1,
        },
        server("api-1", 4),
        server("api-2", 4),
      ],
    });
    expect(cost.monthly).toBe(PRICES.loadBalancer + 2 * 4 * PRICES.serverPerCore);
    expect(cost.nodes[0]!.monthly).toBe(0);
    expect(cost.pricesVersion).toBe(PRICES.version);
  });

  it("formats monthly prices for display", () => {
    expect([formatMonthly(260), formatMonthly(1250), formatMonthly(27.5), formatMonthly(126.6)]).toEqual([
      "$260/month",
      "$1,250/month",
      "$27.50/month",
      "$127/month",
    ]);
  });
});

describe("flat and per-partition prices", () => {
  // The catalog's price table (docs/03-component-catalog.md §3.9), initial estimates.
  it.each([
    [{ id: "lb", type: "load_balancer" }, 20],
    [{ id: "dns", type: "dns" }, 5],
    [{ id: "jobs", type: "queue", maxDepth: 100 }, 10],
    [{ id: "gateway", type: "api_gateway", rateLimitPerSecond: 0, burst: 100, overheadMs: 1 }, 25],
    [
      { id: "edge", type: "cdn", edgeRoundTripMs: 15, cacheableShare: 1, capacityItems: 100, ttlSeconds: 60 },
      20,
    ],
    [{ id: "files", type: "object_storage", responseTime: { kind: "constant", ms: 30 } }, 25],
    [{ id: "events", type: "stream", partitions: 6 }, 90],
    [{ id: "payments", type: "external_service", responseTime: { kind: "constant", ms: 50 } }, 0],
    [{ id: "fn", type: "function", serviceTime: { kind: "constant", ms: 20 }, alwaysWarm: 2 }, 22],
  ])("prices %o at $%i a month", (input, monthly) => {
    const parsed = NodeSchema.parse(input);
    expect(nodeCost(parsed).monthly).toBe(monthly);
    expect(nodeCost(parsed).explanation).not.toBe("");
  });
});
