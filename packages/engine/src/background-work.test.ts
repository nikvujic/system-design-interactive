import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { checkDesign } from "./check";
import { LiveRun } from "./live-run";
import { runDesign } from "./run-design";
import { seconds } from "./time";

function design(input: unknown): Design {
  const result = parseDesign(input);
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
}

/**
 * Users -> a fast server, which hands each request's slow part to a queue. Workers take the jobs:
 * each worker core does one 20 ms job at a time, so one 2-core worker finishes at most 100 jobs per
 * second. The server itself needs 1 ms per request, far below its limit at these rates.
 */
function backgroundWork(options: {
  requestsPerSecond: number;
  maxDepth?: number;
  workers?: number;
  database?: boolean;
}): Design {
  const workers = Array.from({ length: options.workers ?? 1 }, (_, i) => `worker-${i + 1}`);
  return design({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: options.requestsPerSecond, writeShare: 0 },
      {
        id: "api",
        type: "server",
        cores: 4,
        queueCapacity: 100,
        serviceTime: { kind: "constant", ms: 1 },
      },
      { id: "jobs", type: "queue", maxDepth: options.maxDepth ?? 1_000_000 },
      ...workers.map((id) => ({ id, type: "worker", cores: 2, serviceTime: { kind: "constant", ms: 20 } })),
      ...(options.database
        ? [
            {
              id: "db",
              type: "database",
              cores: 4,
              maxConnections: 100,
              readTime: { kind: "constant", ms: 1 },
              writeTime: { kind: "constant", ms: 10 },
            },
          ]
        : []),
    ],
    edges: [
      { from: "users", to: "api" },
      { from: "api", to: "jobs" },
      ...workers.map((id) => ({ from: "jobs", to: id })),
      ...(options.database ? workers.map((id) => ({ from: id, to: "db" })) : []),
    ],
  });
}

function run(input: Design, runSeconds: number) {
  const live = new LiveRun(input, { seed: 1 });
  live.advance(seconds(runSeconds));
  const metrics = live.metrics(5);
  const node = (id: string) => metrics.nodes.find((n) => n.id === id)!;
  return { metrics, node };
}

describe("background work through a queue", () => {
  it("answers clients without waiting for the job", () => {
    const { metrics, node } = run(backgroundWork({ requestsPerSecond: 50 }), 10);
    // The server's 1 ms is all a client waits for; the 20 ms job happens afterwards.
    expect(metrics.latency?.p99Ms).toBeLessThan(3);
    expect(metrics.errorRate).toBe(0);
    expect(node("worker-1").completedPerSecond).toBeCloseTo(50, -1);
  });

  it("keeps the queue short while workers keep up", () => {
    const { node } = run(backgroundWork({ requestsPerSecond: 50 }), 10);
    expect(node("worker-1").utilization).toBeCloseTo(0.5, 1);
    expect(node("jobs").queueLength).toBeLessThan(10);
    expect(node("jobs").oldestJobAgeMs).toBeLessThan(100);
  });

  it("lets the queue grow by the difference when jobs arrive faster than workers finish them", () => {
    const { metrics, node } = run(backgroundWork({ requestsPerSecond: 150 }), 20);
    // 150 jobs a second in, 100 out: about 50 more wait every second, about 1,000 after 20 seconds.
    expect(node("jobs").queueLength).toBeGreaterThan(800);
    expect(node("jobs").queueLength).toBeLessThan(1200);
    // The oldest job has waited about a third of the run: 1,000 jobs ahead at 100 a second.
    expect(node("jobs").oldestJobAgeMs).toBeGreaterThan(5000);
    expect(node("worker-1").utilization).toBeCloseTo(1, 1);
    // Clients still get fast answers: the backlog is hidden from them.
    expect(metrics.errorRate).toBe(0);
    expect(metrics.latency?.p99Ms).toBeLessThan(3);
  });

  it("fails the requests whose jobs a full queue refuses", () => {
    const { metrics, node } = run(backgroundWork({ requestsPerSecond: 150, maxDepth: 100 }), 20);
    // Workers take 100 jobs a second and the queue stays full, so about 50 of 150 are refused.
    expect(metrics.errorRate).toBeCloseTo(1 / 3, 1);
    expect(node("jobs").rejectedPerSecond).toBeCloseTo(50, -1);
    expect(node("jobs").queueLength).toBeLessThanOrEqual(100);
  });

  it("shows refused jobs on the connection to the queue, where they fail", () => {
    const { metrics } = run(backgroundWork({ requestsPerSecond: 150, maxDepth: 100 }), 20);
    const toQueue = metrics.edges.find((edge) => edge.from === "api" && edge.to === "jobs")!;
    expect(toQueue.rejectedPerSecond).toBeCloseTo(50, -1);
  });

  it("shares one queue's jobs between several workers", () => {
    const { node } = run(backgroundWork({ requestsPerSecond: 150, workers: 2 }), 20);
    // Two workers finish up to 200 jobs a second, so 150 leaves each about 75% busy.
    expect(node("worker-1").completedPerSecond).toBeCloseTo(75, -1);
    expect(node("worker-2").completedPerSecond).toBeCloseTo(75, -1);
    expect(node("jobs").queueLength).toBeLessThan(20);
  });

  it("keeps a job's core while it writes to the database", () => {
    const { node } = run(backgroundWork({ requestsPerSecond: 50, database: true }), 10);
    // 20 ms of work plus a 10 ms write hold a core for 30 ms: 50 jobs a second keep 1.5 of 2 cores busy.
    expect(node("worker-1").utilization).toBeCloseTo(0.75, 1);
    expect(node("db").completedPerSecond).toBeCloseTo(50, -1);
  });

  it("reports the backlog left at the end of a scenario run", () => {
    const result = runDesign(backgroundWork({ requestsPerSecond: 150 }), { durationSeconds: 20, seed: 1 });
    const queue = result.nodes.find((n) => n.id === "jobs");
    expect(queue?.jobsWaitingAtEnd).toBeGreaterThan(800);
    expect(queue?.oldestJobAgeMs).toBeGreaterThan(5000);
    expect(result.errorRate).toBe(0);
  });

  it("reports how long jobs waited for a worker after the warm-up", () => {
    // Keeping up, a job rarely waits more than a few job times; falling behind, the wait grows all run.
    const keepingUp = runDesign(backgroundWork({ requestsPerSecond: 50 }), {
      durationSeconds: 20,
      warmupSeconds: 5,
      seed: 1,
    });
    const behind = runDesign(backgroundWork({ requestsPerSecond: 150 }), {
      durationSeconds: 20,
      warmupSeconds: 5,
      seed: 1,
    });
    expect(keepingUp.longestJobWaitMs).toBeLessThan(200);
    expect(behind.longestJobWaitMs).toBeGreaterThan(5000);
  });

  it("checks a target on how long jobs wait", () => {
    const scenario = {
      name: "Steady",
      durationSeconds: 20,
      warmupSeconds: 5,
      events: [],
      outages: [],
      zoneOutages: [],
    };
    const targets = [{ metric: "jobWaitMs" as const, max: 1000 }];
    const pass = checkDesign(backgroundWork({ requestsPerSecond: 50 }), {
      scenarios: [scenario],
      seeds: [1],
      targets,
    });
    const fail = checkDesign(backgroundWork({ requestsPerSecond: 150 }), {
      scenarios: [scenario],
      seeds: [1],
      targets,
    });
    expect(pass.passed).toBe(true);
    expect(fail.passed).toBe(false);
  });

  it("gives the same results for the same seed", () => {
    const a = run(backgroundWork({ requestsPerSecond: 150, maxDepth: 300 }), 15).metrics;
    const b = run(backgroundWork({ requestsPerSecond: 150, maxDepth: 300 }), 15).metrics;
    expect(a).toEqual(b);
  });
});

/**
 * Users -> a fast server -> a queue -> 20 worker cores of 1 ms jobs, each writing to a one-core
 * database that needs 10 ms per write: at most 100 writes per second. `maxConnections` decides
 * whether writes beyond that wait at the database or are refused.
 */
function jobsWritingTo(options: { requestsPerSecond: number; maxConnections: number }): Design {
  return design({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: options.requestsPerSecond, writeShare: 0 },
      { id: "api", type: "server", cores: 4, queueCapacity: 100, serviceTime: { kind: "constant", ms: 1 } },
      { id: "jobs", type: "queue", maxDepth: 1_000_000 },
      { id: "worker", type: "worker", cores: 20, serviceTime: { kind: "constant", ms: 1 } },
      {
        id: "db",
        type: "database",
        cores: 1,
        maxConnections: options.maxConnections,
        readTime: { kind: "constant", ms: 1 },
        writeTime: { kind: "constant", ms: 10 },
      },
    ],
    edges: [
      { from: "users", to: "api" },
      { from: "api", to: "jobs" },
      { from: "jobs", to: "worker" },
      { from: "worker", to: "db" },
    ],
  });
}

describe("jobs whose work fails", () => {
  it("counts jobs the database refuses, which clients never see", () => {
    // 300 jobs a second against at most 100 writes a second: about two jobs in three must fail.
    const result = runDesign(jobsWritingTo({ requestsPerSecond: 300, maxConnections: 2 }), {
      durationSeconds: 30,
      warmupSeconds: 5,
      seed: 1,
    });
    expect(result.errorRate).toBe(0);
    expect(result.jobs.failed).toBeGreaterThan(0);
    expect(result.jobErrorRate).toBeGreaterThan(0.6);
    expect(result.jobErrorRate).toBeLessThan(0.7);
  });

  it("finds no failed jobs when the database lets writes wait", () => {
    // 20 jobs a second for the 50 measured seconds: about 1,000 jobs, none refused.
    const result = runDesign(jobsWritingTo({ requestsPerSecond: 20, maxConnections: 100 }), {
      durationSeconds: 55,
      warmupSeconds: 5,
      seed: 1,
    });
    expect(result.jobs.failed).toBe(0);
    expect(result.jobErrorRate).toBe(0);
    expect(result.jobs.completed).toBeGreaterThan(850);
    expect(result.jobs.completed).toBeLessThan(1150);
  });

  it("checks a target on the share of failed jobs", () => {
    const overloaded = jobsWritingTo({ requestsPerSecond: 300, maxConnections: 2 });
    const check = checkDesign(overloaded, {
      scenarios: [
        { name: "Steady", durationSeconds: 20, warmupSeconds: 5, events: [], outages: [], zoneOutages: [] },
      ],
      seeds: [1],
      targets: [{ metric: "jobErrorRate", max: 0.001 }],
    });
    expect(check.passed).toBe(false);
  });
});

describe("failed jobs in a live run", () => {
  it("reports the share of jobs that failed in the metrics window", () => {
    const { metrics } = run(jobsWritingTo({ requestsPerSecond: 300, maxConnections: 2 }), 10);
    expect(metrics.errorRate).toBe(0);
    expect(metrics.jobErrorRate).toBeGreaterThan(0.6);
    expect(metrics.jobErrorRate).toBeLessThan(0.7);
  });

  it("reports none when every job's work succeeds", () => {
    const { metrics } = run(jobsWritingTo({ requestsPerSecond: 20, maxConnections: 100 }), 10);
    expect(metrics.jobErrorRate).toBe(0);
  });

  it("has no job error rate without workers", () => {
    const plain = design({
      schemaVersion: 2,
      nodes: [
        { id: "users", type: "clients", requestsPerSecond: 50, writeShare: 0 },
        { id: "api", type: "server", cores: 4, queueCapacity: 100, serviceTime: { kind: "constant", ms: 1 } },
      ],
      edges: [{ from: "users", to: "api" }],
    });
    const { metrics } = run(plain, 5);
    expect(metrics.jobErrorRate).toBeUndefined();
  });
});

/**
 * People signing in and a campaign, each through a server of its own. The campaign sends 1,000 jobs within a second,
 * and a worker does 100 a second. With `shared`, both use one queue; otherwise each has its own, with such a worker.
 */
function codesAndCampaign(shared: boolean): Design {
  const queueOf = { logins: shared ? "bulk" : "codes", campaign: "bulk" };
  const queues = [...new Set(Object.values(queueOf))];
  return design({
    schemaVersion: 2,
    nodes: [
      { id: "logins", type: "clients", requestsPerSecond: 10, writeShare: 1 },
      { id: "campaign", type: "clients", requestsPerSecond: 1000, writeShare: 1 },
      ...["logins", "campaign"].map((id) => ({
        id: `${id}-api`,
        type: "server",
        cores: 4,
        queueCapacity: 100,
        serviceTime: { kind: "constant", ms: 1 },
      })),
      ...queues.map((id) => ({ id, type: "queue", maxDepth: 1_000_000 })),
      ...queues.map((id) => ({
        id: `${id}-sender`,
        type: "worker",
        cores: 1,
        serviceTime: { kind: "constant", ms: 10 },
      })),
    ],
    edges: [
      ...(["logins", "campaign"] as const).flatMap((id) => [
        { from: id, to: `${id}-api` },
        { from: `${id}-api`, to: queueOf[id] },
      ]),
      ...queues.map((id) => ({ from: id, to: `${id}-sender` })),
    ],
  });
}

describe("a limit on how long the jobs of some users wait", () => {
  const burst = {
    name: "A campaign",
    durationSeconds: 30,
    warmupSeconds: 0,
    events: [
      { clients: "campaign", atSeconds: 0, requestsPerSecond: 0, rampSeconds: 0 },
      { clients: "campaign", atSeconds: 5, requestsPerSecond: 1000, rampSeconds: 0 },
      { clients: "campaign", atSeconds: 6, requestsPerSecond: 0, rampSeconds: 0 },
    ],
    outages: [],
    zoneOutages: [],
  };
  const waits = (shared: boolean, durationSeconds = 30) =>
    checkDesign(codesAndCampaign(shared), {
      scenarios: [{ ...burst, durationSeconds }],
      seeds: [1],
      targets: [
        { metric: "jobWaitMs", max: 60_000 },
        { metric: "jobWaitMs", max: 1000, clients: "logins" },
        { metric: "jobWaitMs", max: 60_000, clients: "campaign" },
      ],
    }).scenarios[0]!.targets;

  it("counts only their jobs, so a campaign in a queue of its own does not count for them", () => {
    // About 1,000 jobs arrive within a second and 100 a second are done: the last wait about 9 s.
    const [all, logins, campaign] = waits(false);
    expect(logins!.met).toBe(true);
    expect(logins!.value).toBeLessThan(200);
    expect(all!.value).toBeGreaterThan(8000);
    expect(campaign!.value).toBe(all!.value);
  });

  it("is missed when their jobs wait behind the campaign in the same queue", () => {
    const logins = waits(true)[1]!;
    expect(logins.met).toBe(false);
    expect(logins.value).toBeGreaterThan(8000);
  });

  it("counts their jobs that still wait when the run ends", () => {
    // Two seconds after the campaign began, sign-ins from the first of them on still wait.
    expect(waits(true, 8)[1]!.value).toBeGreaterThan(1500);
  });

  it("blames the schedule of the worker that keeps their jobs waiting, not a longer line elsewhere", () => {
    const codes = codesAndCampaign(false);
    const nodes = codes.nodes.map((node) =>
      node.id === "codes-sender" ? { ...node, runEverySeconds: 5, startupSeconds: 0 } : node,
    ) as Design["nodes"];
    const [scenario] = checkDesign(
      { ...codes, nodes },
      {
        scenarios: [burst],
        seeds: [1],
        targets: [
          { metric: "jobWaitMs", max: 60_000 },
          { metric: "jobWaitMs", max: 1000, clients: "logins" },
        ],
      },
    ).scenarios;
    expect(scenario!.bottleneck).toMatchObject({ nodeId: "codes-sender", kind: "starts_rarely" });
  });

  it("has nothing to measure without a job of theirs", () => {
    const [target] = checkDesign(codesAndCampaign(false), {
      scenarios: [{ ...burst, durationSeconds: 4 }],
      seeds: [1],
      targets: [{ metric: "jobWaitMs", max: 1000, clients: "campaign" }],
    }).scenarios[0]!.targets;
    expect(target!.value).toBeUndefined();
    expect(target!.met).toBe(false);
  });
});
