import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { LiveRun } from "./live-run";
import { runDesign } from "./run-design";
import { seconds } from "./time";

type Settings = Record<string, unknown>;
const external = (settings: Settings) => ({
  id: "payments",
  type: "external_service",
  responseTime: { kind: "constant", ms: 50 },
  ...settings,
});

function parse(nodes: object[], edges: [string, string][]): Design {
  const result = parseDesign({
    schemaVersion: 2,
    nodes,
    edges: edges.map(([from, to]) => ({ from, to })),
  });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
}

/** Users -> a roomy server with a fixed 2 ms service time -> an external service. */
const checkout = (rate: number, payments: Settings, server: Settings = {}): Design =>
  parse(
    [
      { id: "users", type: "clients", requestsPerSecond: rate, writeShare: 0 },
      {
        id: "api",
        type: "server",
        cores: 64,
        queueCapacity: 100,
        serviceTime: { kind: "constant", ms: 2 },
        ...server,
      },
      external(payments),
    ],
    [
      ["users", "api"],
      ["api", "payments"],
    ],
  );

const run = (design: Design) => runDesign(design, { durationSeconds: 60, warmupSeconds: 5, seed: 4 });
const payments = (design: Design) => run(design).nodes.find((node) => node.id === "payments")!;

describe("External service", () => {
  it("adds its response time to every request, without keeping the server's cores busy", () => {
    const result = run(checkout(1000, {}));
    expect(result.errorRate).toBe(0);
    expect(result.latency!.p50Ms).toBeCloseTo(52, 0);
    // 1,000 requests a second at 2 ms each on 64 cores.
    expect(result.nodes.find((node) => node.id === "api")!.utilization).toBeCloseTo(2 / 64, 2);
  });

  it("refuses calls over its rate limit, failing the requests that made them", () => {
    const result = run(checkout(300, { rateLimitPerSecond: 100 }));
    expect(result.errorRate).toBeCloseTo(2 / 3, 1);
  });

  it("fails the share of calls it is set to", () => {
    expect(run(checkout(500, { failureShare: 0.2 })).errorRate).toBeCloseTo(0.2, 1);
    expect(payments(checkout(500, { failureShare: 1 })).completed).toBe(0);
  });

  it("is given up on after the timeout, however long it would have taken", () => {
    const slow = { responseTime: { kind: "constant", ms: 5000 }, timeoutMs: 100 };
    const live = new LiveRun(checkout(100, slow), { seed: 1 });
    live.advance(seconds(10));
    expect(live.metrics(5).errorRate).toBe(1);
    // 100 calls a second, each waited on for 0.1 s.
    expect(live.metrics(5).nodes.find((n) => n.id === "api")!.waitingOnCalls).toBeLessThan(25);
  });

  it("fails a worker's job, which users do not see", () => {
    const design = parse(
      [
        { id: "users", type: "clients", requestsPerSecond: 50, writeShare: 0 },
        { id: "api", type: "server", cores: 8, queueCapacity: 100, serviceTime: { kind: "constant", ms: 2 } },
        { id: "jobs", type: "queue", maxDepth: 1000 },
        { id: "worker", type: "worker", cores: 16, serviceTime: { kind: "constant", ms: 1 } },
        external({ failureShare: 0.5 }),
      ],
      [
        ["users", "api"],
        ["api", "jobs"],
        ["jobs", "worker"],
        ["worker", "payments"],
      ],
    );
    const result = run(design);
    expect(result.errorRate).toBe(0);
    expect(result.jobErrorRate).toBeCloseTo(0.5, 1);
    // A worker's core waits for the answer: 50 jobs a second x 51 ms on 16 cores.
    expect(result.nodes.find((node) => node.id === "worker")!.utilization).toBeCloseTo(2.55 / 16, 1);
  });

  it("is called before the database saves the result, so a refused payment saves nothing", () => {
    const design = parse(
      [
        { id: "users", type: "clients", requestsPerSecond: 100, writeShare: 1 },
        { id: "api", type: "server", cores: 8, queueCapacity: 100, serviceTime: { kind: "constant", ms: 2 } },
        external({ failureShare: 1 }),
        {
          id: "db",
          type: "database",
          cores: 4,
          maxConnections: 100,
          readReplicas: 0,
          readTime: { kind: "constant", ms: 1 },
          writeTime: { kind: "constant", ms: 1 },
        },
      ],
      [
        ["users", "api"],
        ["api", "payments"],
        ["api", "db"],
      ],
    );
    expect(run(design).nodes.find((node) => node.id === "db")!.completed).toBe(0);
  });

  it("takes new settings while running", () => {
    const live = new LiveRun(checkout(200, {}), { seed: 1 });
    live.advance(seconds(5));
    expect(live.metrics(3).errorRate).toBe(0);
    live.retune(checkout(200, { failureShare: 1 }));
    live.advance(seconds(5));
    expect(live.metrics(3).errorRate).toBe(1);
    live.retune(checkout(200, {}));
    live.advance(seconds(5));
    expect(live.metrics(3).errorRate).toBe(0);
  });
});

describe("a server's limit on requests in progress", () => {
  it("fills up when a service it calls hangs, and then refuses requests with its cores idle", () => {
    const hung = { responseTime: { kind: "constant", ms: 10_000 } };
    const result = run(checkout(100, hung, { maxInProgress: 50, queueCapacity: 10 }));
    expect(result.errorRate).toBeGreaterThan(0.9);
    const api = result.nodes.find((node) => node.id === "api")!;
    expect(api.utilization).toBeLessThan(0.01);
    expect(api.rejected).toBeGreaterThan(4000);
    // Without a limit nothing is refused; requests only pile up waiting.
    expect(run(checkout(100, hung)).nodes.find((node) => node.id === "api")!.rejected).toBe(0);
  });

  it("lets waiting requests in as others finish, and more of them once it is raised", () => {
    // 10 at a time, 52 ms each: about 192 a second.
    const limited = (maxInProgress: number) => checkout(400, {}, { maxInProgress });
    expect(run(limited(10)).throughputPerSecond).toBeCloseTo(10 / 0.052, -1);
    const live = new LiveRun(limited(10), { seed: 2 });
    live.advance(seconds(5));
    expect(live.metrics(3).errorRate).toBeGreaterThan(0.3);
    live.retune(limited(0));
    live.advance(seconds(8));
    expect(live.metrics(3).errorRate).toBe(0);
  });
});
