import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { nodeCost } from "./cost";
import { LiveRun } from "./live-run";
import { runDesign } from "./run-design";

/**
 * Users -> one large server -> a database whose single core spends 10 ms on every query, so each
 * shard can answer at most 100 queries a second. Users send 300 a second, all writes.
 */
function shardedDesign(shards: number, dataItems = 1000): Design {
  const result = parseDesign({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: 300, writeShare: 1, dataItems, popularitySkew: 0 },
      {
        id: "api",
        type: "server",
        cores: 64,
        queueCapacity: 1000,
        serviceTime: { kind: "constant", ms: 0.1 },
      },
      {
        id: "db",
        type: "database",
        cores: 1,
        maxConnections: 20,
        shards,
        readTime: { kind: "constant", ms: 10 },
        writeTime: { kind: "constant", ms: 10 },
      },
    ],
    edges: [
      { from: "users", to: "api" },
      { from: "api", to: "db" },
    ],
  });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
}

const run = (design: Design) => runDesign(design, { durationSeconds: 40, seed: 7 });

describe("a sharded database", () => {
  it("fails about two thirds of the writes with one shard at three times its capacity", () => {
    expect(run(shardedDesign(1)).errorRate).toBeGreaterThan(0.6);
  });

  it("serves the same writes with four shards, because each gets about a quarter of them", () => {
    const result = run(shardedDesign(4));
    expect(result.errorRate).toBeLessThan(0.01);
    const db = result.nodes.find((node) => node.id === "db")!;
    expect(db.shards).toHaveLength(4);
    for (const shard of db.shards!) {
      // 75 writes a second of 10 ms each keep a single core about 75% busy.
      expect(shard.utilization).toBeGreaterThan(0.6);
      expect(shard.utilization).toBeLessThan(0.9);
    }
  });

  it("cannot share out the load when every request asks for the same item", () => {
    const db = run(shardedDesign(4, 1)).nodes.find((node) => node.id === "db")!;
    const busy = db.shards!.map((shard) => shard.utilization).sort((a, b) => b - a);
    expect(busy[0]).toBeGreaterThan(0.95);
    expect(busy.slice(1)).toEqual([0, 0, 0]);
    expect(run(shardedDesign(4, 1)).errorRate).toBeGreaterThan(0.6);
  });

  it("reports each shard's busy share while running live, and the busiest drives the node", () => {
    const live = new LiveRun(shardedDesign(4, 1), { seed: 3 });
    live.advance(10_000_000);
    const db = live.metrics(5).nodes.find((node) => node.id === "db")!;
    expect(db.shardUtilization).toHaveLength(4);
    expect(Math.max(...db.shardUtilization!)).toBeGreaterThan(0.95);
  });

  it("charges every shard like a whole database", () => {
    const db = shardedDesign(4).nodes.find((node) => node.id === "db")!;
    expect(nodeCost(db)).toMatchObject({ monthly: 4 * nodeCost(shardedDesign(1).nodes[2]!).monthly });
    expect(nodeCost(db).explanation).toContain("4 shards");
  });

  it("refuses read replicas on a sharded database", () => {
    const result = parseDesign({
      schemaVersion: 2,
      nodes: [
        {
          id: "db",
          type: "database",
          cores: 1,
          maxConnections: 20,
          shards: 2,
          readReplicas: 1,
          readTime: { kind: "constant", ms: 1 },
          writeTime: { kind: "constant", ms: 1 },
        },
      ],
      edges: [],
    });
    expect(result.ok).toBe(false);
  });
});
