import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { type RunResult, runDesign } from "./run-design";

/**
 * Users -> one server -> a cache in front of a database, at 3,000 reads a second over 1,000 items
 * where a few are very popular. The cache holds every item, so without a time to live only the
 * first reads of each item miss. A database query takes 100 ms, like an expensive page to build.
 */
const design = (
  ttlSeconds: number,
  onMiss: "every_request_fetches" | "first_request_fetches",
  databaseCores = 64,
): Design => {
  const result = parseDesign({
    schemaVersion: 2,
    nodes: [
      {
        id: "users",
        type: "clients",
        requestsPerSecond: 3000,
        dataItems: 1000,
        popularitySkew: 1.5,
        writeShare: 0,
      },
      {
        id: "api",
        type: "server",
        cores: 64,
        queueCapacity: 10_000,
        serviceTime: { kind: "constant", ms: 1 },
      },
      {
        id: "cache",
        type: "cache",
        capacityItems: 1000,
        maxConnections: 10_000,
        lookupTime: { kind: "constant", ms: 0.01 },
        ttlSeconds,
        onMiss,
      },
      {
        id: "db",
        type: "database",
        cores: databaseCores,
        maxConnections: 1000,
        readReplicas: 0,
        readTime: { kind: "constant", ms: 100 },
        writeTime: { kind: "constant", ms: 1 },
      },
    ],
    edges: [
      { from: "users", to: "api" },
      { from: "api", to: "cache" },
      { from: "api", to: "db" },
    ],
  });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
};

const run = (d: Design) => runDesign(d, { durationSeconds: 40, warmupSeconds: 5, seed: 1 });
const node = (result: RunResult, id: string) => result.nodes.find((n) => n.id === id)!;

describe("cache items with a time to live", () => {
  it("are fetched again after they expire, so fewer lookups hit", () => {
    const forever = node(run(design(0, "every_request_fetches")), "cache").hitRate!;
    const expiring = node(run(design(5, "every_request_fetches")), "cache").hitRate!;
    expect(expiring).toBeLessThan(forever);
  });

  it("cause a burst of identical queries when a popular item expires and every request fetches it", () => {
    // About 38% of reads ask for the most popular item, over 1,100 a second. While its 100 ms query
    // runs, every one of them misses too and sends its own query: over 100 queries for one item.
    const every = node(run(design(5, "every_request_fetches")), "db").completed!;
    const first = node(run(design(5, "first_request_fetches")), "db").completed!;
    // The item expires at least 7 times in the 40 s run, each time costing over 100 extra queries.
    expect(every - first).toBeGreaterThan(7 * 100);
  });

  it("overload a small database in that burst, which request coalescing prevents", () => {
    const every = run(design(5, "every_request_fetches", 8));
    const first = run(design(5, "first_request_fetches", 8));
    expect(every.errorRate).toBeGreaterThan(0.01);
    expect(first.errorRate).toBe(0);
  });

  it("are fetched once by each server with request coalescing, whoever else waits", () => {
    // Every read is answered, and each waiting request finishes when the one query does.
    const first = run(design(5, "first_request_fetches"));
    expect(first.errorRate).toBe(0);
    expect(first.latency!.maxMs).toBeLessThan(110);
  });
});
