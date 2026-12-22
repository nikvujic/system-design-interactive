import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { nodeCost } from "./cost";
import { LiveRun } from "./live-run";
import { runDesign } from "./run-design";
import { seconds } from "./time";

interface Options {
  rate?: number;
  searchShare?: number;
  writeShare?: number;
  /** Settings of the index, or `null` for a design without one. */
  index?: Record<string, unknown> | null;
  database?: Record<string, unknown>;
}

/** Users -> one large, instant server -> a database, which feeds a search index the server searches. */
function searchDesign({
  rate = 100,
  searchShare = 1,
  writeShare = 0,
  index = {},
  database = {},
}: Options): Design {
  const result = parseDesign({
    schemaVersion: 2,
    nodes: [
      {
        id: "users",
        type: "clients",
        requestsPerSecond: rate,
        writeShare,
        searchShare,
        dataItems: 10_000,
        popularitySkew: 0,
      },
      {
        id: "api",
        type: "server",
        cores: 256,
        queueCapacity: 10_000,
        serviceTime: { kind: "constant", ms: 0.001 },
      },
      {
        id: "db",
        type: "database",
        cores: 16,
        maxConnections: 10_000,
        readTime: { kind: "constant", ms: 1 },
        writeTime: { kind: "constant", ms: 1 },
        searchTime: { kind: "constant", ms: 40 },
        ...database,
      },
      ...(index
        ? [
            {
              id: "search",
              type: "search_index",
              shards: 1,
              copies: 1,
              cores: 16,
              maxConnections: 1000,
              searchTime: { kind: "constant", ms: 10 },
              indexTime: { kind: "constant", ms: 5 },
              ...index,
            },
          ]
        : []),
    ],
    edges: [
      { from: "users", to: "api" },
      { from: "api", to: "db" },
      ...(index
        ? [
            { from: "api", to: "search" },
            { from: "db", to: "search" },
          ]
        : []),
    ],
  });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
}

const run = (options: Options, durationSeconds = 40) => {
  const result = runDesign(searchDesign(options), { durationSeconds, seed: 3 });
  const node = (id: string) => result.nodes.find((n) => n.id === id)!;
  return { ...result, node };
};

describe("searches", () => {
  it("cost the database a search each when there is no index", () => {
    // 100 searches a second of 40 ms keep 4 of its 16 cores busy.
    const { node, latency } = run({ index: null });
    expect(node("db").utilization).toBeCloseTo(0.25, 1);
    expect(latency!.p50Ms).toBeCloseTo(40, 0);
  });

  it("go to the index when there is one, and leave the database alone", () => {
    const { node, latency } = run({});
    expect(node("db").completed).toBe(0);
    expect(node("search").completed).toBeCloseTo(4000, -3);
    expect(latency!.p50Ms).toBeCloseTo(10, 0);
  });

  // Each shard does a tenth of the search, plus its share of the other nine tenths.
  it.each([
    [1, 10],
    [2, 5.5],
    [4, 3.25],
  ])("with %i shards take %f of a 10 ms search", (shards, expected) => {
    const { latency } = run({ index: { shards }, rate: 20 });
    expect(Math.abs(latency!.p50Ms - expected)).toBeLessThan(0.1);
  });

  it("wait for the slowest shard", () => {
    // The median of the larger of two exponential times of mean 5.5 ms: 5.5 × ln(1 / (1 - √½)) = 6.75 ms.
    const { latency } = run({ index: { shards: 2, searchTime: { kind: "exponential", meanMs: 10 } } });
    expect(Math.abs(latency!.p50Ms / 6.75 - 1)).toBeLessThan(0.05);
  });

  it("are shared by the copies of a shard", () => {
    // One core finishes 100 searches of 10 ms a second; 300 are sent.
    const settings = { cores: 1, maxConnections: 5 };
    expect(run({ rate: 300, index: settings }).throughputPerSecond).toBeCloseTo(100, -1);
    expect(run({ rate: 300, index: { ...settings, copies: 2 } }).throughputPerSecond).toBeCloseTo(200, -1);
  });

  it("are only a share of the reads, and writes and other reads go to the database", () => {
    const { node } = run({ rate: 1000, writeShare: 0.2, searchShare: 0.5 });
    expect(node("search").completed! / 40_000).toBeCloseTo(0.4, 1);
    expect(node("db").completed! / 40_000).toBeCloseTo(0.6, 1);
  });
});

describe("changes", () => {
  it("show up in searches once they are worked in", () => {
    // Nothing else to do: a change takes its own 5 ms, a little more when another is there first.
    const { searchLagMs, node } = run({ rate: 20, writeShare: 1 });
    expect(searchLagMs).toBeGreaterThanOrEqual(5);
    expect(searchLagMs).toBeLessThan(11);
    expect(node("search").changesBehind).toBeLessThan(3);
  });

  it("fall further and further behind when there are more than the index keeps up with", () => {
    // 300 changes a second of 5 ms are 1.5 cores of work for one core: a third of them are left waiting, so
    // after 40 s the oldest has waited about 40 / 3 s.
    const { searchLagMs, node } = run({ rate: 300, writeShare: 1, index: { cores: 1 } });
    expect(searchLagMs / 1000).toBeGreaterThan(12);
    expect(searchLagMs / 1000).toBeLessThan(15);
    expect(node("search").changesBehind! / 4000).toBeCloseTo(1, 0);
  });

  it("are split over the shards, but not over copies", () => {
    expect(run({ rate: 300, writeShare: 1, index: { cores: 1, shards: 2 } }).searchLagMs).toBeLessThan(500);
    expect(run({ rate: 300, writeShare: 1, index: { cores: 1, copies: 2 } }).searchLagMs).toBeGreaterThan(
      12_000,
    );
  });

  it("come from a NoSQL database too, once each however many copies it has", () => {
    const design = searchDesign({ rate: 50, writeShare: 1 });
    const parsed = parseDesign({
      ...design,
      nodes: design.nodes.map((node) =>
        node.id === "db"
          ? {
              id: "db",
              type: "nosql_database",
              cores: 4,
              maxConnections: 100,
              readTime: { kind: "constant", ms: 1 },
              writeTime: { kind: "constant", ms: 1 },
            }
          : node,
      ),
    });
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    const live = new LiveRun(parsed.design, { seed: 1 });
    live.advance(seconds(20));
    const search = live.metrics(10).nodes.find((node) => node.id === "search")!;
    expect(Math.abs(search.changesPerSecond! / 50 - 1)).toBeLessThan(0.15);
  });

  it("travel half a round trip to an index in another place", () => {
    // Between North America and Europe, 90 ms there and back.
    const { searchLagMs } = run({
      rate: 20,
      writeShare: 1,
      database: { location: "north_america" },
      index: { location: "europe" },
    });
    expect(searchLagMs).toBeGreaterThanOrEqual(50);
    expect(searchLagMs).toBeLessThan(57);
  });
});

describe("changes on their way", () => {
  it("count as missing from searches from the moment they are saved", () => {
    // 100 changes a second, each travelling 45 ms of the 90 ms there and back: about 5 are always on their way.
    const live = new LiveRun(
      searchDesign({
        rate: 100,
        writeShare: 1,
        database: { location: "north_america" },
        index: { location: "europe" },
      }),
      { seed: 1 },
    );
    let behind = 0;
    for (let i = 0; i < 200; i++) {
      live.advance(seconds(0.1));
      behind += live.metrics(5).nodes.find((node) => node.id === "search")!.changesBehind!;
    }
    expect(Math.abs(behind / 200 - 5)).toBeLessThan(0.6);
  });
});

describe("a search answered by read replicas", () => {
  it("is not a read of one item, so it is neither fresh nor stale", () => {
    const { node, staleReadShare } = run({
      rate: 1000,
      writeShare: 0.5,
      index: null,
      database: {
        readReplicas: 1,
        writeTime: { kind: "constant", ms: 10 },
        searchTime: { kind: "constant", ms: 5 },
      },
    });
    expect(node("db").replicas!.completed).toBeGreaterThan(10_000);
    expect(staleReadShare).toBe(0);
    expect(node("db").staleReadShare).toBeUndefined();
  });
});

describe("a search index", () => {
  it("costs its machines", () => {
    const node = searchDesign({ index: { shards: 3, copies: 2, cores: 2 } }).nodes.find(
      (n) => n.id === "search",
    )!;
    expect(nodeCost(node).monthly).toBe(3 * 2 * 2 * 60);
  });

  it("shows its shards, its lag and the changes on their way live", () => {
    const live = new LiveRun(searchDesign({ rate: 600, writeShare: 0.5, index: { cores: 1, shards: 1 } }), {
      seed: 1,
    });
    live.advance(seconds(30));
    const metrics = live.metrics(10);
    const search = metrics.nodes.find((node) => node.id === "search")!;
    expect(search.shardUtilization).toEqual([expect.closeTo(1, 1)]);
    expect(search.searchLagMs).toBeGreaterThan(5000);
    expect(metrics.searchLagMs).toBe(search.searchLagMs);
    expect(search.changesBehind).toBeGreaterThan(1000);
    const feed = metrics.edges.find((edge) => edge.from === "db")!;
    expect(Math.abs(feed.requestsPerSecond / 300 - 1)).toBeLessThan(0.1);
  });
});
