import { type Design, parseDesign, type Scenario } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { checkDesign } from "./check";

function design(input: unknown): Design {
  const result = parseDesign(input);
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
}

/** One server that finishes exactly 1,000 requests per second per core, at 2,000 requests per second. */
const oneServer = (cores: number) =>
  design({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: 2000, writeShare: 0 },
      { id: "api", type: "server", cores, queueCapacity: 50, serviceTime: { kind: "constant", ms: 1 } },
    ],
    edges: [{ from: "users", to: "api" }],
  });

const steady: Scenario = {
  name: "Steady",
  durationSeconds: 20,
  warmupSeconds: 2,
  events: [],
  outages: [],
  zoneOutages: [],
};
const spike: Scenario = {
  name: "Spike",
  durationSeconds: 20,
  warmupSeconds: 2,
  events: [{ atSeconds: 10, requestsPerSecond: 6000, rampSeconds: 0 }],
  outages: [],
  zoneOutages: [],
};

describe("checkDesign", () => {
  it("passes a design that meets every target in every scenario", () => {
    // 4 cores finish 4,000/s: 2,000/s keeps them half busy, and 6,000/s overloads them.
    const result = checkDesign(oneServer(4), {
      scenarios: [steady],
      seeds: [1, 2, 3],
      targets: [
        { metric: "errorRate", max: 0.001 },
        { metric: "monthlyCost", max: 200 },
      ],
    });
    expect(result.passed).toBe(true);
    expect(result.scenarios[0]?.targets.map((t) => t.met)).toEqual([true, true]);
  });

  it("fails a scenario when any seed misses a target, and reports the worst value", () => {
    const result = checkDesign(oneServer(4), {
      scenarios: [steady, spike],
      seeds: [1, 2],
      targets: [{ metric: "errorRate", max: 0.001 }],
    });
    expect(result.passed).toBe(false);
    const [steadyResult, spikeResult] = result.scenarios;
    expect(steadyResult?.passed).toBe(true);
    expect(spikeResult?.passed).toBe(false);
    // After the warm-up: 8 s at 2,000/s (16,000 requests), then 10 s at 6,000/s to a server finishing
    // 4,000/s, so about 20,000 of those 60,000 fail. 20,000 of 76,000 is about 26%.
    const errors = spikeResult!.targets[0]!;
    expect(errors.value).toBeGreaterThan(0.23);
    expect(errors.value).toBeLessThan(0.29);
    expect(errors.met).toBe(false);
    expect(spikeResult?.bottleneck).toMatchObject({ nodeId: "api", kind: "rejecting" });
    expect(steadyResult?.bottleneck).toBeUndefined();
  });

  it("checks cost from the design, the same in every scenario", () => {
    const result = checkDesign(oneServer(4), {
      scenarios: [steady],
      seeds: [1],
      targets: [{ metric: "monthlyCost", max: 100 }],
    });
    // 4 cores at $30 each.
    expect(result.scenarios[0]?.targets[0]).toEqual({
      metric: "monthlyCost",
      max: 100,
      value: 120,
      met: false,
    });
  });

  it("prices a server group at the servers it ran on average, not its fewest", () => {
    // One server of 4 cores ($120) carries 2,000/s at half busy; the spike to 6,000/s makes it start more.
    const group = design({
      schemaVersion: 2,
      nodes: [
        { id: "users", type: "clients", requestsPerSecond: 2000, writeShare: 0 },
        {
          id: "web",
          type: "server_group",
          cores: 4,
          queueCapacity: 50,
          serviceTime: { kind: "constant", ms: 1 },
          minServers: 1,
          maxServers: 4,
          bootSeconds: 0,
        },
      ],
      edges: [{ from: "users", to: "web" }],
    });
    const cost = (scenario: Scenario) =>
      checkDesign(group, {
        scenarios: [scenario],
        seeds: [1],
        targets: [{ metric: "monthlyCost", max: 1000 }],
      }).scenarios[0]!.targets[0]!.value!;
    expect(cost(steady)).toBe(120);
    // A minute, so that the checks every 10 s have time to start servers for the spike.
    const longSpike = { ...spike, durationSeconds: 60 };
    expect(cost(longSpike)).toBeGreaterThan(200);
    expect(cost(longSpike)).toBeLessThanOrEqual(480);
  });

  it("refuses to check without a scenario or a seed, rather than passing everything", () => {
    const targets = [{ metric: "errorRate" as const, max: 0.001 }];
    expect(() => checkDesign(oneServer(1), { scenarios: [], seeds: [1], targets })).toThrow(RangeError);
    expect(() => checkDesign(oneServer(1), { scenarios: [steady], seeds: [], targets })).toThrow(RangeError);
  });

  it("treats a run where no request finished as missing a latency target", () => {
    const result = checkDesign(oneServer(1), {
      scenarios: [
        {
          name: "Nothing",
          durationSeconds: 1,
          warmupSeconds: 0,
          events: [{ atSeconds: 0, requestsPerSecond: 0, rampSeconds: 0 }],
          outages: [],
          zoneOutages: [],
        },
      ],
      seeds: [1],
      targets: [{ metric: "latencyP99Ms", max: 50 }],
    });
    expect(result.scenarios[0]?.targets[0]?.met).toBe(false);
  });
});

describe("the cause of window counts that miss their targets", () => {
  /** Events, a fifth of them 5 seconds late on average, counted in windows of 10 seconds at 10 ms each. */
  const cause = (wait: number, partitions = 4) => {
    const counted = design({
      schemaVersion: 2,
      nodes: [
        {
          id: "phones",
          type: "clients",
          requestsPerSecond: 300,
          writeShare: 0,
          lateShare: 0.2,
          lateBySeconds: 5,
        },
        { id: "api", type: "server", cores: 4, queueCapacity: 50, serviceTime: { kind: "constant", ms: 1 } },
        { id: "events", type: "stream", partitions },
        {
          id: "counter",
          type: "worker",
          cores: 4,
          serviceTime: { kind: "constant", ms: 10 },
          windowSeconds: 10,
          waitForLateSeconds: wait,
        },
      ].map((node) => (node.type === "clients" ? { ...node, popularitySkew: 0 } : node)),
      edges: [
        { from: "phones", to: "api" },
        { from: "api", to: "events" },
        { from: "events", to: "counter" },
      ],
    });
    const result = checkDesign(counted, {
      scenarios: [{ ...steady, durationSeconds: 60, warmupSeconds: 20 }],
      seeds: [1],
      targets: [
        { metric: "lateDroppedShare", max: 0.02 },
        { metric: "resultDelayMs", max: 9000 },
      ],
    });
    const { nodeId, kind } = result.scenarios[0]?.bottleneck ?? {};
    return { nodeId, kind };
  };

  it("is the counter's wait when it closes windows too early or too late, however busy it is", () => {
    // Four partitions at 100 events a second each keep up with 300, which keeps the counter 75% busy.
    expect(cause(0)).toEqual({ nodeId: "counter", kind: "closes_early" });
    expect(cause(12)).toEqual({ nodeId: "counter", kind: "closes_late" });
  });

  it("is the stream when its events wait to be read", () => {
    expect(cause(8, 1)).toEqual({ nodeId: "events", kind: "behind" });
  });
});

describe("targets on background work", () => {
  const spec = {
    scenarios: [steady],
    seeds: [1],
    targets: [
      { metric: "jobWaitMs" as const, max: 1000 },
      { metric: "jobErrorRate" as const, max: 0.01 },
    ],
  };
  const users = { id: "users", type: "clients", requestsPerSecond: 50, writeShare: 0 };
  const api = {
    id: "api",
    type: "server",
    cores: 2,
    queueCapacity: 50,
    serviceTime: { kind: "constant", ms: 1 },
  };
  const jobs = { id: "jobs", type: "queue", maxDepth: 1000 };
  const worker = { id: "worker", type: "worker", cores: 2, serviceTime: { kind: "constant", ms: 5 } };
  const check = (nodes: object[], edges: object[]) =>
    checkDesign(design({ schemaVersion: 2, nodes, edges }), spec).scenarios[0]!;

  it("are met when jobs are taken in time", () => {
    const edges = [
      { from: "users", to: "api" },
      { from: "api", to: "jobs" },
      { from: "jobs", to: "worker" },
    ];
    expect(check([users, api, jobs, worker], edges).passed).toBe(true);
  });

  it("are missed when no job was handed over, since there is nothing to measure", () => {
    const without = check([users, api], [{ from: "users", to: "api" }]);
    const cutOff = check(
      [users, api, jobs, worker],
      [
        { from: "users", to: "api" },
        { from: "jobs", to: "worker" },
      ],
    );
    for (const { targets } of [without, cutOff])
      expect(targets.map(({ value, met }) => ({ value, met }))).toEqual([
        { value: undefined, met: false },
        { value: undefined, met: false },
      ]);
  });
});
