import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { LiveRun } from "./live-run";
import { runDesign } from "./run-design";
import { seconds } from "./time";

/**
 * Users behind a load balancer in Europe, one server there reading from a copy of the database in Europe;
 * the database it copies is in North America. Fixed times: 2 ms on the server, 1 ms per query.
 */
function europeanCopy(users: Record<string, unknown>, copy: Record<string, unknown> = {}): Design {
  const database = (id: string, location: string) => ({
    id,
    type: "database",
    cores: 8,
    maxConnections: 1000,
    readTime: { kind: "constant", ms: 1 },
    writeTime: { kind: "constant", ms: 1 },
    location,
  });
  const result = parseDesign({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: 200, writeShare: 0, ...users },
      { id: "lb", type: "load_balancer", location: "europe" },
      { id: "app", type: "server", cores: 8, queueCapacity: 100, serviceTime: { kind: "constant", ms: 2 } },
      { ...database("db-eu", "europe"), ...copy },
      database("db-na", "north_america"),
    ],
    edges: [
      { from: "users", to: "lb" },
      { from: "lb", to: "app" },
      { from: "app", to: "db-eu" },
      { from: "db-na", to: "db-eu" },
    ],
  });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
}

const node = (result: ReturnType<typeof runDesign>, id: string) => result.nodes.find((n) => n.id === id)!;

describe("a copy of a database in another region", () => {
  it("answers reads where it is", () => {
    const result = runDesign(europeanCopy({}), { durationSeconds: 10, seed: 1 });
    expect(result.latency!.meanMs).toBeCloseTo(3, 0);
    expect(node(result, "db-na").completed).toBe(0);
  });

  it("passes writes on to the database it copies, across the distance", () => {
    const result = runDesign(europeanCopy({ writeShare: 1 }), { durationSeconds: 10, seed: 1 });
    // 2 ms on the server, 90 ms to North America and back, 1 ms to save.
    expect(result.latency!.meanMs).toBeCloseTo(93, 0);
    expect(node(result, "db-na").completed).toBeGreaterThan(1500);
  });

  it("gets each change after it travels there, so reads in the meantime are out of date", () => {
    // Ten items, each written about ten times a second; a change takes 45 ms to arrive and 1 ms to apply,
    // so a read finds its item out of date about 1 - e^(-10 × 0.046) ≈ 37% of the time.
    const result = runDesign(europeanCopy({ writeShare: 0.5, dataItems: 10, popularitySkew: 0 }), {
      durationSeconds: 30,
      seed: 1,
    });
    expect(node(result, "db-eu").staleReadShare).toBeGreaterThan(0.3);
    expect(node(result, "db-eu").staleReadShare).toBeLessThan(0.45);
  });

  it("with synchronous copying, makes each write wait for the copy too", () => {
    const result = runDesign(europeanCopy({ writeShare: 1 }, { replication: "synchronous" }), {
      durationSeconds: 10,
      seed: 1,
    });
    // As before, plus the change's trip back to Europe, 1 ms to apply it, and the reply to North America.
    expect(result.latency!.meanMs).toBeCloseTo(184, 0);
  });

  it("shows how far behind it is in a live run: at least the change's trip there", () => {
    const run = new LiveRun(europeanCopy({ writeShare: 0.5 }), { seed: 1 });
    run.advance(seconds(5));
    const copy = run.metrics(2).nodes.find((n) => n.id === "db-eu")!;
    // Changes saved in North America take 45 ms to arrive; at 100 writes a second one is nearly always on its way.
    expect(copy.replicationLagMs).toBeGreaterThan(30);
    expect(copy.replicationLagMs).toBeLessThan(47);
    expect(copy.staleReadShare).toBeDefined();
  });
});
