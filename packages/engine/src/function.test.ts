import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { runCost } from "./cost";
import { LiveRun } from "./live-run";
import { runDesign } from "./run-design";
import { seconds } from "./time";

/** Clients sending straight to a function whose work takes a fixed 10 ms. */
function serverless(rate: number, settings: Record<string, unknown> = {}, extra: object[] = []): Design {
  const result = parseDesign({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: rate, writeShare: 0 },
      { id: "fn", type: "function", serviceTime: { kind: "constant", ms: 10 }, ...settings },
      ...extra,
    ],
    edges: [{ from: "users", to: "fn" }],
  });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
}

const node = (result: ReturnType<typeof runDesign>, id: string) => result.nodes.find((n) => n.id === id)!;

describe("A serverless function", () => {
  it("starts an instance for the first requests, and reuses warm ones after that", () => {
    // 100 a second at 10 ms keeps about one instance busy. At the beginning, every request that arrives
    // while the first instances are still starting (500 ms, so up to about 50) starts one of its own.
    const result = runDesign(serverless(100, { coldStartMs: 500 }), { durationSeconds: 60, seed: 1 });
    const fn = node(result, "fn");
    expect(fn.coldStarts).toBeGreaterThan(20);
    expect(fn.coldStarts).toBeLessThan(60);
    // After the start, every request runs warm, in 10 ms.
    expect(result.latency!.p50Ms).toBeCloseTo(10, 0);
    expect(result.errorRate).toBe(0);
  });

  it("starts cold again after a quiet spell longer than it keeps instances warm", () => {
    // One request every 2 s on average: with instances kept 1 s, most requests find none warm.
    const shortWarm = runDesign(serverless(0.5, { coldStartMs: 500, keepWarmSeconds: 1 }), {
      durationSeconds: 600,
      seed: 1,
    });
    // P(gap > 1 s) for gaps of mean 2 s is e^-0.5, about 61%.
    const share = node(shortWarm, "fn").coldStarts! / node(shortWarm, "fn").completed!;
    expect(share).toBeGreaterThan(0.5);
    expect(share).toBeLessThan(0.72);
    expect(shortWarm.latency!.p50Ms).toBeCloseTo(510, 0);
    // Kept warm for 60 s, almost no gap is that long.
    const longWarm = runDesign(serverless(0.5, { coldStartMs: 500, keepWarmSeconds: 60 }), {
      durationSeconds: 600,
      seed: 1,
    });
    expect(node(longWarm, "fn").coldStarts).toBeLessThan(5);
  });

  it("skips cold starts with instances kept always warm", () => {
    // About one instance busy on average; more than ten at once is vanishingly rare.
    const result = runDesign(serverless(100, { coldStartMs: 500, alwaysWarm: 10 }), {
      durationSeconds: 30,
      seed: 1,
    });
    expect(node(result, "fn").coldStarts).toBe(0);
    expect(result.latency!.maxMs).toBeLessThan(11);
  });

  it("refuses requests beyond its concurrency limit at once, rather than queueing them", () => {
    // 1,000 a second at 10 ms need about 10 instances; with 5 allowed, about half are refused.
    const result = runDesign(serverless(1000, { coldStartMs: 0, maxConcurrency: 5 }), {
      durationSeconds: 30,
      seed: 1,
    });
    expect(result.errorRate).toBeGreaterThan(0.4);
    expect(result.errorRate).toBeLessThan(0.65);
    expect(result.latency!.maxMs).toBeLessThan(11);
  });

  it("holds an instance while it waits for its database, so a slow database means more instances", () => {
    const withDatabase = (readMs: number) => {
      const result = parseDesign({
        ...serverless(200, { coldStartMs: 0 }),
        nodes: [
          ...serverless(200, { coldStartMs: 0 }).nodes,
          {
            id: "db",
            type: "database",
            cores: 64,
            maxConnections: 1000,
            readTime: { kind: "constant", ms: readMs },
            writeTime: { kind: "constant", ms: readMs },
          },
        ],
        edges: [
          { from: "users", to: "fn" },
          { from: "fn", to: "db" },
        ],
      });
      if (!result.ok) throw new Error(result.errors.join("\n"));
      return result.design;
    };
    // Little's law: 200 a second × (10 ms + the query) instances busy on average.
    const fast = node(runDesign(withDatabase(10), { durationSeconds: 30, seed: 1 }), "fn");
    const slow = node(runDesign(withDatabase(90), { durationSeconds: 30, seed: 1 }), "fn");
    expect(fast.utilization! * 1000).toBeCloseTo(4, 0);
    expect(slow.utilization! * 1000).toBeCloseTo(20, 0);
  });

  it("is billed per request and per second of run time, from what the run used", () => {
    const design = serverless(100, { coldStartMs: 0 });
    const result = runDesign(design, { durationSeconds: 60, seed: 1 });
    // 100 requests a second for a month at $0.20 a million is about $52.56; one instance busy on
    // average (100 a second × 10 ms) at about $0.0000167 a second is about $43.80.
    expect(runCost(design, result)).toBeGreaterThan(93);
    expect(runCost(design, result)).toBeLessThan(100);
  });

  it("leaves the cold starts of the first requests out of the bill, as it does the latency", () => {
    // At 2,000 a second, a 2 s cold start keeps about 4,000 instances starting at the beginning; once
    // they are warm the work is the same, so the measured bill must not depend on the cold start.
    const bill = (coldStartMs: number) => {
      const design = serverless(2000, { coldStartMs, maxConcurrency: 3000 });
      return runCost(design, runDesign(design, { durationSeconds: 30, warmupSeconds: 10, seed: 1 }));
    };
    expect(bill(2000) / bill(0)).toBeCloseTo(1, 1);
  });

  it("shuts down idle instances by a shorter keep-warm time set during a run", () => {
    const live = new LiveRun(serverless(50, { coldStartMs: 0, keepWarmSeconds: 300 }), { seed: 1 });
    live.advance(seconds(5));
    live.retune(serverless(0.1, { coldStartMs: 0, keepWarmSeconds: 1 }));
    live.advance(seconds(5));
    const fn = live.metrics(2).nodes.find((n) => n.id === "fn")!;
    expect(fn.instancesWarm).toBeLessThanOrEqual(1);
  });

  it("keeps shut down the instances a longer keep-warm time set later would have kept, however often it is read", () => {
    const coldStartsAfterRetune = (readInBetween: boolean) => {
      const live = new LiveRun(serverless(20, { coldStartMs: 0, keepWarmSeconds: 1 }), { seed: 1 });
      live.advance(seconds(3));
      live.retune(serverless(0.001, { coldStartMs: 0, keepWarmSeconds: 1 }));
      live.advance(seconds(5));
      if (readInBetween) live.metrics(1);
      live.retune(serverless(20, { coldStartMs: 0, keepWarmSeconds: 300 }));
      live.advance(seconds(3));
      return live.metrics(3).nodes.find((n) => n.id === "fn")!.coldStartsPerSecond;
    };
    // The quiet spell outlasted the old keep-warm time, so the instances were gone before the change.
    expect(coldStartsAfterRetune(false)).toBeGreaterThan(0);
    expect(coldStartsAfterRetune(false)).toBe(coldStartsAfterRetune(true));
  });

  it("reports instances busy and warm, cold starts and throttled requests while running", () => {
    const live = new LiveRun(serverless(100, { coldStartMs: 200 }), { seed: 1 });
    live.advance(seconds(10));
    const fn = live.metrics(5).nodes.find((n) => n.id === "fn")!;
    expect(fn.instancesWarm).toBeGreaterThan(0);
    expect(fn.instancesBusy).toBeGreaterThanOrEqual(0);
    expect(fn.coldStartsPerSecond).toBe(0);
    expect(fn.rejectedPerSecond).toBe(0);
  });

  it("takes new settings during a run", () => {
    const live = new LiveRun(serverless(1000, { coldStartMs: 0, maxConcurrency: 5 }), { seed: 1 });
    live.advance(seconds(3));
    expect(live.metrics(2).errorRate).toBeGreaterThan(0.4);
    live.retune(serverless(1000, { coldStartMs: 0, maxConcurrency: 50 }));
    live.advance(seconds(3));
    expect(live.metrics(2).errorRate).toBe(0);
  });
});
