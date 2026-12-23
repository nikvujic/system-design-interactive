import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { findBottleneck } from "./bottleneck";
import { LiveRun } from "./live-run";
import { runDesign } from "./run-design";
import { seconds } from "./time";

const constant = (ms: number) => ({ kind: "constant", ms });

/**
 * Buyers who all write to one item, and shoppers who read many, on a database with plenty of cores. A write
 * works for 2 ms and keeps its row 8 ms more, so one row takes at most 100 writes a second.
 */
function shop(
  buyers: number,
  database: Record<string, unknown> = {},
  { shoppers = 0, items = 1 }: { shoppers?: number; items?: number } = {},
): Design {
  const result = parseDesign({
    schemaVersion: 2,
    nodes: [
      {
        id: "buyers",
        type: "clients",
        requestsPerSecond: buyers,
        writeShare: 1,
        dataItems: items,
        popularitySkew: 0,
      },
      ...(shoppers > 0
        ? [{ id: "shoppers", type: "clients", requestsPerSecond: shoppers, writeShare: 0, dataItems: 1000 }]
        : []),
      { id: "api", type: "server", cores: 64, queueCapacity: 1000, serviceTime: constant(0.001) },
      {
        id: "db",
        type: "database",
        cores: 32,
        maxConnections: 10_000,
        readTime: constant(2),
        writeTime: constant(2),
        rowLockMs: 8,
        ...database,
      },
    ],
    edges: [
      { from: "buyers", to: "api" },
      ...(shoppers > 0 ? [{ from: "shoppers", to: "api" }] : []),
      { from: "api", to: "db" },
    ],
  });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
}

const run = (design: Design, durationSeconds = 60) =>
  runDesign(design, { durationSeconds, warmupSeconds: 5, seed: 3 });
const databaseOf = (result: ReturnType<typeof run>) => result.nodes.find((node) => node.id === "db")!;

describe("rows locked by writes", () => {
  it("makes writes to one row take turns, as a queue with one server does", () => {
    // M/D/1 with 10 ms per write and 50 writes a second: half busy, so the mean wait is
    // 0.5 x 10 / (2 x (1 - 0.5)) = 5 ms, and a write takes 15 ms on average.
    expect(run(shop(50), 400).latency!.meanMs).toBeCloseTo(15, 0);
  });

  it("limits one row to one write at a time however many cores there are", () => {
    for (const cores of [4, 64]) {
      const result = run(shop(300, { cores }));
      expect(databaseOf(result).completed! / 60).toBeGreaterThan(98);
      expect(databaseOf(result).completed! / 60).toBeLessThan(101);
      expect(databaseOf(result).utilization).toBeLessThan(0.1);
    }
  });

  it("does not help to split the data into shards, since the row stays on one of them", () => {
    expect(databaseOf(run(shop(300, { shards: 4 }))).completed! / 60).toBeLessThan(101);
  });

  it("does not make writes to different rows wait for each other", () => {
    // 300 writes a second over 10,000 items: each row is busy 0.03% of the time.
    expect(run(shop(300, {}, { items: 10_000 })).latency!.meanMs).toBeCloseTo(10, 0);
  });

  it("shares the writes to an item among its rows", () => {
    // Ten rows for 300 writes a second: 30% busy each, so M/D/1 gives a mean wait of
    // 0.3 x 10 / (2 x 0.7) = 2.1 ms.
    const result = run(shop(300, { rowsPerItem: 10 }), 400);
    expect(result.errorRate).toBe(0);
    expect(result.latency!.meanMs).toBeCloseTo(12.1, 0);
  });

  it("answers reads of a locked row at once", () => {
    const result = run(shop(300, { maxConnections: 1_000_000 }, { shoppers: 1000, items: 1 }));
    // The shoppers' reads, over nine in ten of the answers, take the 2 ms of the read itself.
    expect(result.latency!.p50Ms).toBeLessThan(2.1);
  });

  it("lets writes waiting for a row use up the connections, so that reads are refused too", () => {
    const result = run(shop(300, { maxConnections: 100 }, { shoppers: 1000 }));
    const db = databaseOf(result);
    expect(db.utilization).toBeLessThan(0.1);
    // Buyers are 300 of 1,300 requests. More errors than that means that shoppers are refused.
    expect(result.errorRate).toBeGreaterThan(0.3);
    expect(findBottleneck(result)).toMatchObject({ nodeId: "db", kind: "locked" });
  });

  it("changes nothing with a lock time of 0", () => {
    const without = run(shop(300, { rowLockMs: 0 }, { shoppers: 1000 }));
    expect(without.errorRate).toBe(0);
    expect(without.latency!.maxMs).toBeLessThan(2.1);
    expect(databaseOf(without).waitingForRow).toBeUndefined();
  });

  it("reports the writes waiting for a row while running, within the connections in use", () => {
    const live = new LiveRun(shop(300, { maxConnections: 100 }), { seed: 1 });
    live.advance(seconds(5));
    const db = live.metrics(3).nodes.find((node) => node.id === "db")!;
    // Every connection is taken: one write has the row and the others wait for it.
    expect(db.waitingForRow).toBeGreaterThan(90);
    expect(db.inService! + db.queueLength!).toBeLessThanOrEqual(100);
    expect(db.inService! + db.queueLength!).toBeGreaterThan(90);
    expect(db.completedPerSecond).toBeCloseTo(100, -1);
  });

  it("tells for how long a database has been down and for how long slowed, each until it ends", () => {
    const live = new LiveRun(shop(50), { seed: 1 });
    const db = () => live.metrics().nodes.find((node) => node.id === "db")!;
    live.advance(seconds(5));
    expect(db().downForSeconds).toBeUndefined();
    expect(db().slowedForSeconds).toBeUndefined();
    live.setSlowerBy("db", 10);
    live.advance(seconds(2));
    live.setOutage("db", true);
    expect(db().downForSeconds).toBe(0);
    live.advance(seconds(3));
    expect(db().downForSeconds).toBe(3);
    expect(db().slowedForSeconds).toBe(5);
    // Taking down what is down already changes nothing, and normal speed does not bring it back.
    live.setOutage("db", true);
    live.setSlowerBy("db", 1);
    expect(db().downForSeconds).toBe(3);
    expect(db().slowedForSeconds).toBeUndefined();
    live.setSlowerBy("db", 10);
    live.advance(seconds(1));
    live.setOutage("db", false);
    expect(db().downForSeconds).toBeUndefined();
    expect(db().slowedForSeconds).toBe(1);
  });

  it("fails the writes waiting for a row in an outage and frees the row", () => {
    const result = runDesign(shop(80), {
      durationSeconds: 30,
      seed: 5,
      outages: [{ node: "db", atSeconds: 10, durationSeconds: 5 }],
    });
    const db = databaseOf(result);
    // About 80 a second for the 5 seconds it was down, and nothing left locked after it.
    expect(db.lost).toBeGreaterThan(330);
    expect(db.lost).toBeLessThan(470);
    expect(db.completed! + db.lost!).toBeGreaterThan(80 * 30 * 0.9);
  });

  it("blames the row for late jobs rather than the queue they wait in", () => {
    const parsed = parseDesign({
      schemaVersion: 2,
      nodes: [
        { id: "buyers", type: "clients", requestsPerSecond: 200, writeShare: 1, dataItems: 1 },
        { id: "api", type: "server", cores: 8, queueCapacity: 1000, serviceTime: constant(1) },
        { id: "orders", type: "queue", maxDepth: 100_000 },
        { id: "saver", type: "worker", cores: 16, serviceTime: constant(1) },
        {
          id: "db",
          type: "database",
          cores: 8,
          maxConnections: 100,
          readTime: constant(2),
          writeTime: constant(2),
          rowLockMs: 8,
        },
      ],
      edges: [
        { from: "buyers", to: "api" },
        { from: "api", to: "orders" },
        { from: "orders", to: "saver" },
        { from: "saver", to: "db" },
      ],
    });
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    expect(findBottleneck(run(parsed.design, 40), parsed.design.edges)).toMatchObject({
      nodeId: "db",
      kind: "locked",
    });
  });

  it("does not excuse a full worker that never calls the database with the locked row", () => {
    const nodes = [
      { id: "orders", type: "database" as const, utilization: 0.2, longestRowLine: 5 },
      { id: "thumbnails", type: "worker" as const, utilization: 1 },
    ];
    expect(findBottleneck({ nodes }, [])).toMatchObject({ nodeId: "thumbnails", kind: "saturated" });
    const saving = [{ from: "thumbnails", to: "orders" }];
    expect(findBottleneck({ nodes }, saving)).toMatchObject({ nodeId: "orders", kind: "locked" });
  });

  it("excuses a full worker that writes through a copy of the database with the locked row", () => {
    const nodes = [
      { id: "db-na", type: "database" as const, utilization: 0.2, longestRowLine: 5 },
      { id: "db-eu", type: "database" as const, utilization: 0.1 },
      { id: "saver", type: "worker" as const, utilization: 1 },
    ];
    const edges = [
      { from: "saver", to: "db-eu" },
      { from: "db-na", to: "db-eu" },
    ];
    expect(findBottleneck({ nodes }, edges)).toMatchObject({ nodeId: "db-na", kind: "locked" });
  });

  it("blames a full worker's wait on the locked database it calls, not on one with a longer line", () => {
    const nodes = [
      { id: "stock", type: "database" as const, utilization: 0.2, longestRowLine: 5 },
      { id: "orders", type: "database" as const, utilization: 0.2, longestRowLine: 2 },
      { id: "saver", type: "worker" as const, utilization: 1 },
    ];
    const edges = [{ from: "saver", to: "orders" }];
    expect(findBottleneck({ nodes }, edges)).toMatchObject({ nodeId: "orders", kind: "locked" });
  });

  it("is not held back by many rows with a short line each", () => {
    // Six rows, 47% busy each: M/D/1 has 0.47 x 0.47 / (2 x 0.53) = 0.21 waiting for each, 1.25 for all.
    const result = run(shop(282, { rowsPerItem: 6 }), 400);
    expect(databaseOf(result).waitingForRow).toBeGreaterThan(1);
    expect(databaseOf(result).longestRowLine).toBeLessThan(0.35);
    expect(findBottleneck(result)).toBeUndefined();
  });

  it("shows the connections in use on the fullest shard", () => {
    const live = new LiveRun(shop(300, { maxConnections: 100, shards: 4 }), { seed: 1 });
    live.advance(seconds(5));
    const db = live.metrics(3).nodes.find((node) => node.id === "db")!;
    // The one item is on one shard, whose connections its waiting writes take.
    expect(db.fullestShardConnections).toBeGreaterThan(90);
    expect(db.fullestShardConnections).toBeLessThanOrEqual(100);
    expect(db.utilization).toBeLessThan(0.1);
  });
});
