import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { findBottleneck } from "./bottleneck";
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

describe("a call the request can go without", () => {
  const extra = { failureShare: 1, onFailure: "go_without" };

  it("leaves the request unharmed when it fails, is refused or takes too long", () => {
    expect(run(checkout(300, extra)).errorRate).toBe(0);
    expect(run(checkout(300, { ...extra, failureShare: 0, rateLimitPerSecond: 50 })).errorRate).toBe(0);
    const slow = { onFailure: "go_without", responseTime: { kind: "constant", ms: 5000 }, timeoutMs: 100 };
    const result = run(checkout(300, slow));
    expect(result.errorRate).toBe(0);
    // It still waits for the timeout: 2 ms of work and 100 ms.
    expect(result.latency!.p50Ms).toBeCloseTo(102, 0);
  });

  it("is counted, but not blamed for holding the design back", () => {
    const without = run(checkout(300, extra));
    expect(without.nodes.find((node) => node.id === "payments")!.failed).toBeGreaterThan(0);
    expect(findBottleneck(without)).toBeUndefined();
    expect(findBottleneck(run(checkout(300, { failureShare: 1 })))).toMatchObject({ nodeId: "payments" });
  });
});

describe("a circuit breaker", () => {
  const breaker = { breakerFailures: 5, breakerOpenMs: 1000 };
  const calls = (design: Design) => {
    const live = new LiveRun(design, { seed: 1 });
    live.advance(seconds(60));
    return live;
  };

  it("makes one call per open period while the service is down, instead of all of them", () => {
    const down = { failureShare: 1, ...breaker };
    const result = runDesign(checkout(100, down), { durationSeconds: 60, seed: 4 });
    expect(result.errorRate).toBe(1);
    // Once open, a try every 1.05 s and the few ms until the next request; the rest fail at once, unmade.
    const failedCalls = calls(checkout(100, down));
    const last = failedCalls.metrics(10).nodes.find((node) => node.id === "payments")!;
    expect(last.breakerOpen).toBe(true);
    expect(last.failedPerSecond).toBeGreaterThan(0.8);
    expect(last.failedPerSecond).toBeLessThan(1);
    expect(last.skippedPerSecond).toBeGreaterThan(90);
    // Skipped calls never travel, so the connection carries only the tries.
    expect(
      failedCalls.metrics(10).edges.find((edge) => edge.to === "payments")!.requestsPerSecond,
    ).toBeLessThan(1);
  });

  it("goes back to calling once the service works again", () => {
    const live = calls(checkout(200, { failureShare: 1, ...breaker }));
    live.retune(checkout(200, breaker));
    // At most one open period and one call later, everything goes through again.
    live.advance(seconds(1.2));
    live.advance(seconds(5));
    const node = live.metrics(4).nodes.find((n) => n.id === "payments")!;
    expect(node.breakerOpen).toBe(false);
    expect(node.skippedPerSecond).toBe(0);
    expect(live.metrics(4).errorRate).toBe(0);
  });

  it("is not opened again by old calls that time out after the service recovered", () => {
    const hanging = { responseTime: { kind: "constant", ms: 60_000 }, timeoutMs: 10_000, ...breaker };
    const live = new LiveRun(checkout(300, hanging), { seed: 1 });
    // It opens at about 10 s, with some 3,000 calls still out that time out over the next 10 s.
    live.advance(seconds(10.5));
    expect(live.metrics(0.25).nodes.find((n) => n.id === "payments")!.breakerOpen).toBe(true);
    live.retune(checkout(300, { ...hanging, responseTime: { kind: "constant", ms: 50 } }));
    live.advance(seconds(2));
    for (let i = 0; i < 12; i++) {
      live.advance(seconds(0.5));
      const node = live.metrics(0.5).nodes.find((n) => n.id === "payments")!;
      expect(node.breakerOpen).toBe(false);
      expect(node.skippedPerSecond).toBe(0);
    }
  });

  it("stays closed for failures that are not in a row", () => {
    // One call in five fails; ten in a row would be one in ten million.
    const flaky = { failureShare: 0.2, breakerFailures: 10 };
    expect(run(checkout(500, flaky)).errorRate).toBeCloseTo(0.2, 1);
  });

  it("keeps a page fast and whole while an extra hangs, where a timeout alone does not", () => {
    const hanging = {
      responseTime: { kind: "constant", ms: 20_000 },
      timeoutMs: 1000,
      onFailure: "go_without",
    };
    const server = { maxInProgress: 100, queueCapacity: 50 };
    // 300 a second, each held for a second, need 300 places and have 100.
    expect(run(checkout(300, hanging, server)).errorRate).toBeGreaterThan(0.6);
    const result = run(checkout(300, { ...hanging, breakerFailures: 20, breakerOpenMs: 5000 }, server));
    expect(result.errorRate).toBe(0);
    expect(result.latency!.p50Ms).toBeLessThan(5);
  });
});

describe("an outage of the service", () => {
  const outage = { node: "payments", atSeconds: 20, durationSeconds: 20 };
  const during = (design: Design, outages = [outage]) =>
    runDesign(design, { durationSeconds: 60, seed: 4, outages });

  it("leaves calls unanswered until the service is back", () => {
    const result = during(checkout(100, {}));
    expect(result.errorRate).toBe(0);
    // The first call of the outage waits all 20 s of it, then 50 ms for its answer.
    expect(result.latency!.maxMs / 20_050).toBeCloseTo(1, 1);
    expect(result.latency!.p50Ms).toBeCloseTo(52, 0);
  });

  it("fails the calls made during it when callers give up first", () => {
    const result = during(checkout(300, { timeoutMs: 100 }));
    // A third of the minute.
    expect(result.errorRate).toBeCloseTo(1 / 3, 1);
    expect(result.latency!.maxMs).toBeLessThan(105);
  });

  it("counts the calls requests went without, leaving out the warm-up", () => {
    const design = checkout(300, { timeoutMs: 100, onFailure: "go_without" });
    const result = runDesign(design, { durationSeconds: 60, warmupSeconds: 20, seed: 4, outages: [outage] });
    // 20 of the 40 seconds after the warm-up.
    expect(result.wentWithoutShare).toBeCloseTo(0.5, 1);
    expect(result.errorRate).toBe(0);
    expect(during(design, []).wentWithoutShare).toBe(0);
    // Requests that fail with their call did not go without anything.
    expect(during(checkout(300, { timeoutMs: 100 })).wentWithoutShare).toBe(0);
  });

  it("goes on through outages that follow each other, in whatever order they are listed", () => {
    const design = checkout(300, { timeoutMs: 100 });
    const back = { node: "payments", atSeconds: 30, durationSeconds: 10 };
    const front = { node: "payments", atSeconds: 20, durationSeconds: 10 };
    // 20 s of the minute in both orders, as with one outage of 20 s.
    expect(during(design, [back, front]).errorRate).toBeCloseTo(1 / 3, 1);
    expect(during(design, [front, back]).errorRate).toBeCloseTo(1 / 3, 1);
  });

  it("does not count calls that failed their request as gone without after the setting changes", () => {
    const live = new LiveRun(checkout(100, { timeoutMs: 100 }), { seed: 1 });
    live.setOutage("payments", true);
    live.advance(seconds(5));
    live.setOutage("payments", false);
    live.retune(checkout(100, { timeoutMs: 100, onFailure: "go_without" }));
    live.advance(seconds(1));
    expect(live.metrics(5).errorRate).toBeGreaterThan(0.5);
    expect(live.metrics(5).wentWithoutShare).toBe(0);
  });

  it("ends for calls already waiting once callers are given a timeout", () => {
    // 100 calls without a timeout fill the server; only giving up on them makes room again.
    const server = { maxInProgress: 100, queueCapacity: 50 };
    const live = new LiveRun(checkout(300, {}, server), { seed: 1 });
    live.setOutage("payments", true);
    live.advance(seconds(5));
    expect(live.metrics(2).errorRate).toBe(1);
    live.retune(checkout(300, { timeoutMs: 100, onFailure: "go_without" }, server));
    live.advance(seconds(5));
    // 300 a second, each open for 0.1 s, need 30 of the 100 places.
    expect(live.metrics(2).errorRate).toBe(0);
    expect(live.metrics(2).latency!.p50Ms).toBeCloseTo(102, 0);
  });

  it("can be started and ended by hand in a live run", () => {
    const live = new LiveRun(checkout(100, { timeoutMs: 100, onFailure: "go_without" }), { seed: 1 });
    const service = () => live.metrics(2).nodes.find((node) => node.id === "payments")!;
    live.advance(seconds(5));
    expect(service().down).toBe(false);
    live.setOutage("payments", true);
    live.advance(seconds(5));
    expect(service()).toMatchObject({ down: true, completedPerSecond: 0 });
    expect(live.metrics(2).wentWithoutShare).toBe(1);
    live.setOutage("payments", false);
    live.advance(seconds(5));
    expect(service()).toMatchObject({ down: false, failedPerSecond: 0 });
    expect(live.metrics(2).wentWithoutShare).toBe(0);
    expect(() => live.setOutage("users", true)).toThrow();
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

describe("retrying failed jobs", () => {
  /** 50 jobs a second, one call each to a service that fails some of them, with plenty of workers. */
  const jobs = (queue: Settings, payments: Settings, rate = 50) =>
    parse(
      [
        { id: "users", type: "clients", requestsPerSecond: rate, writeShare: 0 },
        { id: "api", type: "server", cores: 8, queueCapacity: 100, serviceTime: { kind: "constant", ms: 2 } },
        { id: "jobs", type: "queue", maxDepth: 1000, ...queue },
        { id: "worker", type: "worker", cores: 64, serviceTime: { kind: "constant", ms: 1 } },
        external(payments),
      ],
      [
        ["users", "api"],
        ["api", "jobs"],
        ["jobs", "worker"],
        ["worker", "payments"],
      ],
    );

  it("loses only the jobs that fail every try", () => {
    // A quarter of the calls fail, so a share of 0.25 ^ 3 = 1.6% fails three times in a row.
    const retried = jobs({ retries: 2, retryDelayMs: 10 }, { failureShare: 0.25 });
    const result = runDesign(retried, { durationSeconds: 400, warmupSeconds: 5, seed: 4 });
    expect(Math.abs(result.jobErrorRate - 0.25 ** 3)).toBeLessThan(0.004);
    // Each job needs 1 + 0.25 + 0.25^2 = 1.31 calls on average, instead of 1.
    const calls = result.nodes.find((node) => node.id === "payments")!;
    const sent = result.requests.completed * (400 / 395);
    expect((calls.completed! + calls.failed!) / sent).toBeCloseTo(1.3125, 1);
  });

  it("doubles the wait before each retry, and counts jobs still waiting at the end as failed", () => {
    const outage = { failureShare: 1, responseTime: { kind: "constant", ms: 1 } };
    // 2,000 jobs a second with a first wait of 1 s: retries come 1, 3 and 7 seconds after the first try.
    const live = new LiveRun(jobs({ retries: 3, retryDelayMs: 1000 }, outage, 2000), { seed: 1 });
    const callsPerSecondAt = (time: number) => {
      live.advance(seconds(time) - live.now);
      return live.metrics(0.5).nodes.find((node) => node.id === "payments")!.failedPerSecond!;
    };
    expect(callsPerSecondAt(0.9) / 2000).toBeCloseTo(1, 0.5);
    expect(callsPerSecondAt(2.5) / 2000).toBeCloseTo(2, 0.5);
    expect(callsPerSecondAt(6.5) / 2000).toBeCloseTo(3, 0.5);
    expect(callsPerSecondAt(9) / 2000).toBeCloseTo(4, 0.5);
    const long = runDesign(jobs({ retries: 10, retryDelayMs: 60_000 }, outage), {
      durationSeconds: 20,
      seed: 1,
    });
    expect(long.jobErrorRate).toBe(1);
  });

  it("shows jobs tried again apart from failed ones while running", () => {
    const live = new LiveRun(jobs({ retries: 5, retryDelayMs: 10 }, { failureShare: 0.5 }), { seed: 1 });
    live.advance(seconds(20));
    const metrics = live.metrics(10);
    expect(metrics.jobErrorRate).toBeCloseTo(0.5 ** 6, 1);
    expect(metrics.jobErrorRate).toBeLessThan(0.05);
    // 0.5 + 0.25 + ... + 0.5^5 = 0.97 retries a job, at 50 jobs a second.
    expect(metrics.nodes.find((node) => node.id === "jobs")!.retriesPerSecond).toBeGreaterThan(40);
  });

  it("shows no lost jobs while every failed one is being tried again, also with several workers", () => {
    const design = jobs({ retries: 10, retryDelayMs: 60_000 }, { failureShare: 1 }, 3);
    const worker = design.nodes.find((node) => node.id === "worker")!;
    design.nodes.push({ ...worker, id: "worker-2" });
    design.edges.push({ from: "jobs", to: "worker-2" }, { from: "worker-2", to: "payments" });
    const live = new LiveRun(design, { seed: 1 });
    for (let second = 0; second < 30; second++) {
      live.advance(seconds(1));
      expect(live.metrics(5).jobErrorRate).toBe(0);
    }
  });

  it("does not count earlier retries as lost when retries are switched off", () => {
    const flaky = { failureShare: 0.3 };
    const live = new LiveRun(jobs({ retries: 5, retryDelayMs: 10 }, flaky), { seed: 1 });
    live.advance(seconds(20));
    live.retune(jobs({ retries: 0, retryDelayMs: 10 }, flaky));
    expect(live.metrics(5).jobErrorRate).toBeLessThan(0.02);
  });

  it("measures a job's wait from when it first came, through failed tries and delays", () => {
    // Every try fails; retries come 1, 3 and 7 seconds after the first, so 7 s is the longest wait.
    const outage = jobs({ retries: 3, retryDelayMs: 1000 }, { failureShare: 1 });
    const waited = runDesign(outage, { durationSeconds: 30, seed: 1 }).longestJobWaitMs;
    // Plus the 51 ms each of the three failed tries took.
    expect(Math.abs(waited - 7153)).toBeLessThan(5);
    // The live age agrees, rather than starting again at every retry.
    const live = new LiveRun(outage, { seed: 1 });
    live.advance(seconds(20));
    const age = live.metrics(1).nodes.find((node) => node.id === "jobs")!.oldestJobAgeMs!;
    expect(age).toBeGreaterThan(6800);
    expect(age).toBeLessThanOrEqual(7153);
    // The workers themselves keep up: nothing waits for them, only for the next try.
    const queue = live.metrics(1).nodes.find((node) => node.id === "jobs")!;
    expect(queue.backlogAgeMs).toBe(0);
    // At 50 jobs a second with 7 seconds of delays in all, about 350 are between tries.
    expect(Math.abs(queue.jobsToRetry! - 350)).toBeLessThan(75);
  });

  it("takes a retried job back even when the queue is full", () => {
    const full = jobs({ retries: 10, retryDelayMs: 10, maxDepth: 1 }, { failureShare: 0.3 });
    const worker = full.nodes.find((node) => node.id === "worker")!;
    if (worker.type === "worker") worker.cores = 1;
    const result = runDesign(full, { durationSeconds: 60, seed: 3 });
    expect(result.errorRate).toBeGreaterThan(0.3);
    expect(result.jobErrorRate).toBeLessThan(0.01);
  });
});
