import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { LiveRun } from "./live-run";
import { runDesign } from "./run-design";
import { seconds } from "./time";

/** 1,000 requests a second through a load balancer to two servers of 16 cores with a fixed 2 ms. */
function pair(balancer: Record<string, unknown> = {}): Design {
  const server = (id: string) => ({
    id,
    type: "server",
    cores: 16,
    queueCapacity: 100,
    serviceTime: { kind: "constant", ms: 2 },
  });
  const result = parseDesign({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: 1000, writeShare: 0 },
      { id: "lb", type: "load_balancer", healthCheckIntervalMs: 1000, ...balancer },
      server("api-1"),
      server("api-2"),
    ],
    edges: [
      { from: "users", to: "lb" },
      { from: "lb", to: "api-1" },
      { from: "lb", to: "api-2" },
    ],
  });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
}

describe("A slowed server", () => {
  it("takes the set times longer for each request while slowed, in a scenario", () => {
    const slow = [{ node: "api-1", atSeconds: 10, durationSeconds: 20, slowerBy: 10 }];
    const result = runDesign(pair(), { durationSeconds: 40, warmupSeconds: 12, seed: 1, outages: slow });
    // Measured from 12 s: half the requests take 20 ms until 30 s, the rest 2 ms.
    expect(result.latency!.p99Ms).toBeCloseTo(20, 0);
    expect(result.latency!.p50Ms).toBeCloseTo(2, 0);
    expect(result.errorRate).toBe(0);
  });

  it("still passes its health checks, so round robin keeps sending it half", () => {
    const live = new LiveRun(pair(), { seed: 1 });
    live.advance(seconds(3));
    live.setSlowerBy("api-1", 10);
    live.advance(seconds(5));
    const metrics = live.metrics(2);
    expect(metrics.nodes.find((n) => n.id === "lb")!.outOfRotation).toEqual([]);
    expect(metrics.nodes.find((n) => n.id === "api-1")!.slowerBy).toBe(10);
    expect(metrics.latency!.p50Ms).toBeGreaterThan(2);
  });

  it("gets fewer requests from least connections, since its requests stay open longer", () => {
    const live = new LiveRun(pair({ algorithm: "least_connections" }), { seed: 1 });
    live.setSlowerBy("api-1", 10);
    live.advance(seconds(5));
    const served = (id: string) => live.metrics(2).nodes.find((n) => n.id === id)!.completedPerSecond!;
    expect(served("api-1")).toBeLessThan(served("api-2") / 2);
    live.setSlowerBy("api-1", 1);
    live.advance(seconds(5));
    expect(live.metrics(2).nodes.find((n) => n.id === "api-1")!.slowerBy).toBeUndefined();
  });
});
