import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { LiveRun } from "./live-run";
import { seconds } from "./time";

const design = (input: unknown): Design => {
  const result = parseDesign(input);
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
};

/** Users -> one server with a fixed 2 ms service time: `cores` cores finish 500 requests a second each. */
const single = (cores: number, rate = 3000) =>
  design({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: rate, writeShare: 0 },
      { id: "api", type: "server", cores, queueCapacity: 50, serviceTime: { kind: "constant", ms: 2 } },
    ],
    edges: [{ from: "users", to: "api" }],
  });

const api = (run: LiveRun) => run.metrics(2).nodes.find((n) => n.id === "api")!;

describe("LiveRun.retune", () => {
  it("applies new settings to the running simulation without starting over", () => {
    // 4 cores finish 2,000 a second of the 3,000 sent: about a third fail.
    const run = new LiveRun(single(4), { seed: 1 });
    run.advance(seconds(5));
    expect(run.metrics(2).errorRate).toBeGreaterThan(0.25);
    const completedBefore = api(run).completedPerSecond!;

    expect(run.retune(single(8))).toBe(true);
    run.advance(seconds(3));
    // The clock kept going, and 8 cores (4,000 a second) serve everything.
    expect(run.now).toBe(seconds(8));
    expect(run.metrics(2).errorRate).toBe(0);
    expect(api(run).completedPerSecond!).toBeGreaterThan(completedBefore * 1.4);
  });

  it("never works on more requests than the new number of cores once running work has finished", () => {
    const run = new LiveRun(single(8, 5000), { seed: 1 });
    run.advance(seconds(2));
    run.retune(single(2, 5000));
    // The window of the last two seconds starts after the work already running had finished.
    run.advance(seconds(3));
    expect(api(run).inService!).toBeLessThanOrEqual(2);
    expect(api(run).utilization).toBeLessThanOrEqual(1);
  });

  it("refuses a change to the design's structure, which needs a new run", () => {
    const run = new LiveRun(single(4), { seed: 1 });
    const twoServers = design({
      schemaVersion: 2,
      nodes: [
        { id: "users", type: "clients", requestsPerSecond: 3000, writeShare: 0 },
        { id: "lb", type: "load_balancer" },
        { id: "api", type: "server", cores: 4, queueCapacity: 50, serviceTime: { kind: "constant", ms: 2 } },
        {
          id: "api-2",
          type: "server",
          cores: 4,
          queueCapacity: 50,
          serviceTime: { kind: "constant", ms: 2 },
        },
      ],
      edges: [
        { from: "users", to: "lb" },
        { from: "lb", to: "api" },
        { from: "lb", to: "api-2" },
      ],
    });
    expect(run.retune(twoServers)).toBe(false);
  });

  it("shrinks a running cache, so fewer lookups hit", () => {
    const cached = (capacityItems: number) =>
      design({
        schemaVersion: 2,
        nodes: [
          {
            id: "users",
            type: "clients",
            requestsPerSecond: 2000,
            dataItems: 10_000,
            popularitySkew: 1,
            writeShare: 0,
          },
          {
            id: "api",
            type: "server",
            cores: 16,
            queueCapacity: 100,
            serviceTime: { kind: "constant", ms: 1 },
          },
          {
            id: "cache",
            type: "cache",
            capacityItems,
            maxConnections: 10_000,
            lookupTime: { kind: "constant", ms: 0.01 },
          },
          {
            id: "db",
            type: "database",
            cores: 16,
            maxConnections: 1000,
            readTime: { kind: "constant", ms: 1 },
            writeTime: { kind: "constant", ms: 1 },
          },
        ],
        edges: [
          { from: "users", to: "api" },
          { from: "api", to: "cache" },
          { from: "api", to: "db" },
        ],
      });
    const run = new LiveRun(cached(10_000), { seed: 1 });
    run.advance(seconds(10));
    const before = run.metrics(2).nodes.find((n) => n.id === "cache")!;
    run.retune(cached(100));
    run.advance(seconds(4));
    const after = run.metrics(2).nodes.find((n) => n.id === "cache")!;
    expect(after.storedItems).toBeLessThanOrEqual(100);
    expect(after.hitRate!).toBeLessThan(before.hitRate! - 0.2);
  });
});
