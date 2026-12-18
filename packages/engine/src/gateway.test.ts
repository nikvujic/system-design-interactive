import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { LiveRun } from "./live-run";
import { type RunResult, runDesign } from "./run-design";
import { seconds } from "./time";

/** A server with room for far more than the tests send, and a fixed 2 ms service time. */
const api = (id: string) => ({
  id,
  type: "server",
  cores: 64,
  queueCapacity: 1000,
  serviceTime: { kind: "constant", ms: 2 },
});

/** Users -> API gateway -> two servers. */
const design = (
  rate: number,
  gateway: Record<string, unknown>,
  clients: Record<string, unknown> = {},
): Design => {
  const result = parseDesign({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: rate, writeShare: 0, ...clients },
      { id: "gateway", type: "api_gateway", rateLimitPerSecond: 0, burst: 100, overheadMs: 0, ...gateway },
      api("api-1"),
      api("api-2"),
    ],
    edges: [
      { from: "users", to: "gateway" },
      { from: "gateway", to: "api-1" },
      { from: "gateway", to: "api-2" },
    ],
  });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
};

const run = (d: Design, durationSeconds = 30, warmupSeconds = 5): RunResult =>
  runDesign(d, { durationSeconds, warmupSeconds, seed: 3 });
const node = (result: RunResult, id: string) => result.nodes.find((n) => n.id === id)!;

describe("API gateway", () => {
  it("passes everything on, in turns, without a rate limit", () => {
    const result = run(design(1000, {}));
    expect(result.errorRate).toBe(0);
    const [a, b] = [node(result, "api-1").completed!, node(result, "api-2").completed!];
    expect(Math.abs(a - b)).toBeLessThanOrEqual(1);
  });

  it("refuses what goes over the limit, so about the limit gets through", () => {
    const result = run(design(1000, { rateLimitPerSecond: 600 }));
    // Of 1,000 requests a second, the bucket refills with 600 tokens a second.
    expect(result.throughputPerSecond).toBeGreaterThan(590);
    expect(result.throughputPerSecond).toBeLessThan(610);
    expect(result.errorRate).toBeGreaterThan(0.38);
    expect(result.errorRate).toBeLessThan(0.42);
    expect(node(result, "gateway").rejected).toBeGreaterThan(0);
  });

  it("lets traffic under the limit through, random bunching absorbed by the burst", () => {
    expect(run(design(500, { rateLimitPerSecond: 600, burst: 100 })).errorRate).toBe(0);
  });

  it("adds its overhead to every request's latency", () => {
    const result = run(design(500, { overheadMs: 3 }));
    // 3 ms at the gateway, then the server's 2 ms.
    expect(result.latency?.p50Ms).toBeGreaterThan(4.8);
    expect(result.latency?.p50Ms).toBeLessThan(5.2);
  });

  it("counts refused requests that clients send again, so retries meet the limit too", () => {
    const result = run(design(1000, { rateLimitPerSecond: 600 }, { retries: 2, retryDelayMs: 50 }));
    // The limit still caps what gets through; retries only add refused tries.
    expect(result.throughputPerSecond).toBeLessThan(610);
  });

  it("reports what it passed on and refused in a live run, and takes a new limit while running", () => {
    const live = new LiveRun(design(1000, { rateLimitPerSecond: 600 }), { seed: 3 });
    live.advance(seconds(5));
    let gateway = live.metrics(4).nodes.find((n) => n.id === "gateway")!;
    expect(gateway.completedPerSecond).toBeGreaterThan(560);
    expect(gateway.rejectedPerSecond).toBeGreaterThan(360);
    expect(live.retune(design(1000, { rateLimitPerSecond: 2000 }))).toBe(true);
    live.advance(seconds(5));
    gateway = live.metrics(3).nodes.find((n) => n.id === "gateway")!;
    expect(gateway.rejectedPerSecond).toBe(0);
  });
});
