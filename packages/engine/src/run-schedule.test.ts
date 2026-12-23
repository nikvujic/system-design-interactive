import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { findBottleneck } from "./bottleneck";
import { checkDesign } from "./check";
import { PRICES, runCost } from "./cost";
import { LiveRun } from "./live-run";
import { runDesign } from "./run-design";
import { seconds } from "./time";

/**
 * 50 events a second for a 4-core worker taking a fixed 20 ms each: 60 seconds of them are 3,000 events, or
 * 15 seconds of work for all its cores. Starting it takes 10 seconds.
 */
function loading(runEverySeconds: number, source: object = { type: "queue", maxDepth: 100_000 }): Design {
  const result = parseDesign({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: 50, writeShare: 0, popularitySkew: 0 },
      { id: "api", type: "server", cores: 1, queueCapacity: 100, serviceTime: { kind: "constant", ms: 1 } },
      { id: "events", ...source },
      {
        id: "loader",
        type: "worker",
        cores: 4,
        serviceTime: { kind: "constant", ms: 20 },
        runEverySeconds,
        startupSeconds: 10,
      },
    ],
    edges: [
      { from: "users", to: "api" },
      { from: "api", to: "events" },
      { from: "events", to: "loader" },
    ],
  });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
}

const run = (design: Design) => runDesign(design, { durationSeconds: 720, warmupSeconds: 120, seed: 1 });
const fixedCost = PRICES.serverPerCore + PRICES.queue;

describe("A worker that runs on a schedule", () => {
  it("is paid for its startup and its work, and not for the time between runs", () => {
    // 10 seconds to start and 15 of work in every 60: 4 cores for 25 / 60 of the time.
    const design = loading(60);
    const result = run(design);
    const paid = result.nodes.find((node) => node.id === "loader")!.paidCores!;
    expect(paid / ((4 * 25) / 60)).toBeGreaterThan(0.97);
    expect(paid / ((4 * 25) / 60)).toBeLessThan(1.03);
    expect(runCost(design, result)).toBeCloseTo(fixedCost + paid * PRICES.serverPerCore, 6);
  });

  it("does all the work, leaving each event to wait up to the time between runs", () => {
    const result = run(loading(60));
    expect(result.jobs.failed).toBe(0);
    expect(result.jobs.completed).toBeGreaterThan(50 * 600 * 0.85);
    expect(result.longestJobWaitMs / 1000).toBeGreaterThan(59);
    expect(result.longestJobWaitMs / 1000).toBeLessThan(61);
  });

  it("never overlaps itself: a run due while one is going is left out", () => {
    // Every second is less than it takes to start, so runs follow one another at once: a run of 10 seconds and
    // the work T / 4 that came since the last one, T = 13.3 seconds, and up to a second until the next start.
    const result = run(loading(1));
    expect(result.longestJobWaitMs / 1000).toBeGreaterThan(13);
    expect(result.longestJobWaitMs / 1000).toBeLessThan(16);
    expect(result.nodes.find((node) => node.id === "loader")!.paidCores).toBeGreaterThan(3.6);
  });

  it("reads a stream the same way", () => {
    const result = run(loading(60, { type: "stream", partitions: 4 }));
    const paid = result.nodes.find((node) => node.id === "loader")!.paidCores!;
    // Partitions are not perfectly even, so the last one takes a little longer than 15 seconds.
    expect(paid / ((4 * 25) / 60)).toBeGreaterThan(0.97);
    expect(paid / ((4 * 25) / 60)).toBeLessThan(1.08);
    expect(result.longestJobWaitMs / 1000).toBeGreaterThan(59);
    expect(result.longestJobWaitMs / 1000).toBeLessThan(61);
  });

  it("is paid for all the time, and takes events at once, without a schedule", () => {
    const design = loading(0);
    const result = run(design);
    expect(result.nodes.find((node) => node.id === "loader")!.paidCores).toBeUndefined();
    expect(runCost(design, result)).toBe(fixedCost + 4 * PRICES.serverPerCore);
    expect(result.longestJobWaitMs).toBeLessThan(500);
  });

  it("pays for the cores it had at each moment when they change during a run", () => {
    const live = new LiveRun(loading(60), { seed: 1 });
    // The first run starts at second 60, and has 4 cores for 5 seconds and 8 for the rest of its startup.
    live.advance(seconds(65));
    const design = loading(60);
    const nodes = design.nodes.map((node) => (node.type === "worker" ? { ...node, cores: 8 } : node));
    expect(live.retune({ ...design, nodes })).toBe(true);
    live.advance(seconds(5));
    const loader = live.metrics(5).nodes.find((node) => node.id === "loader")!;
    expect(loader.paidCores).toBeCloseTo((4 * 5 + 8 * 5) / 70, 6);
  });

  it("leaves a queue it cannot keep up with behind", () => {
    // One core takes 60 seconds for a minute of events, and 10 more to start.
    const design = loading(60);
    const nodes = design.nodes.map((node) => (node.type === "worker" ? { ...node, cores: 1 } : node));
    expect(findBottleneck(run({ ...design, nodes }))).toMatchObject({ nodeId: "events", kind: "behind" });
  });

  it("does not make its queue look behind, since the wait is planned", () => {
    expect(findBottleneck(run(loading(60)))).toBeUndefined();
  });

  it("shows in a live run whether it is running, when it starts next, and what it costs", () => {
    const live = new LiveRun(loading(60), { seed: 1 });
    const loader = () => live.metrics(5).nodes.find((node) => node.id === "loader")!;
    live.advance(seconds(50));
    expect(loader()).toMatchObject({ running: "off", nextStartMs: 10_000, completedPerSecond: 0 });
    live.advance(seconds(15));
    expect(loader().running).toBe("starting");
    live.advance(seconds(10));
    expect(loader().running).toBe("on");
    live.advance(seconds(110));
    // The first full cycle ran from second 60 to 120: 10 to start, and 70 seconds of events, 17.5 of work.
    // The second, up to second 180, had 60 seconds of events.
    expect(loader().paidCores! / ((4 * 25) / 60)).toBeGreaterThan(0.95);
    expect(loader().paidCores! / ((4 * 25) / 60)).toBeLessThan(1.05);
  });
});

describe("why a check fails with a worker on a schedule", () => {
  const minutes = (durationSeconds: number) => ({
    name: "Day",
    durationSeconds,
    warmupSeconds: 120,
    events: [],
    outages: [],
    zoneOutages: [],
  });
  const worker = (design: Design, changes: object): Design => ({
    ...design,
    nodes: design.nodes.map((node) => (node.type === "worker" ? { ...node, ...changes } : node)),
  });
  /** What a check names when jobs may wait this long. */
  const cause = (design: Design, waitSeconds: number) => {
    const { bottleneck } = checkDesign(design, {
      scenarios: [minutes(420)],
      seeds: [1],
      targets: [{ metric: "jobWaitMs", max: waitSeconds * 1000 }],
    }).scenarios[0]!;
    return bottleneck && { nodeId: bottleneck.nodeId, kind: bottleneck.kind };
  };
  const rarely = { nodeId: "loader", kind: "starts_rarely" };

  /** The design with a second worker on the same queue or stream. */
  const withHelper = (design: Design, changes: object): Design => {
    const loader = design.nodes.find((node) => node.type === "worker")!;
    return {
      ...design,
      nodes: [...design.nodes, { ...loader, id: "helper", ...changes } as typeof loader],
      edges: [...design.edges, { from: "events", to: "helper" } as (typeof design.edges)[number]],
    };
  };

  it("is the schedule when the time between runs is longer than work may wait", () => {
    expect(cause(loading(60), 30)).toEqual(rarely);
  });

  it("is the schedule when starting alone takes longer than work may wait, however often it runs", () => {
    expect(cause(loading(1), 5)).toEqual(rarely);
  });

  it("is the queue when the schedule would do but each run takes too long", () => {
    // One core needs 54 seconds for a minute of events and 10 to start, so every other run is left out.
    const slow = worker(loading(60), { cores: 1, serviceTime: { kind: "constant", ms: 18 } });
    expect(cause(slow, 65)).toEqual({ nodeId: "events", kind: "behind" });
  });

  it("is not the schedule of a helper when an always-on worker takes jobs from the same queue", () => {
    const helped = loading(0);
    const busy = worker(helped, { cores: 1, serviceTime: { kind: "constant", ms: 21 } });
    expect(cause(withHelper(busy, { runEverySeconds: 600 }), 2)).toEqual({
      nodeId: "loader",
      kind: "saturated",
    });
  });

  it("is not the schedule of a helper when another worker of the queue runs often enough", () => {
    const slow = worker(loading(60), { cores: 1, serviceTime: { kind: "constant", ms: 21 } });
    const design = withHelper(slow, { runEverySeconds: 600 });
    expect(cause(design, 65)).toEqual({ nodeId: "events", kind: "behind" });
  });

  it("is a full database that makes the runs slow, rather than the queue", () => {
    // The database saves 40 changes a second of the 50 that come.
    const base = loading(60);
    const design = parseDesign({
      ...base,
      nodes: [
        ...base.nodes,
        {
          id: "db",
          type: "database",
          cores: 1,
          maxConnections: 100,
          readReplicas: 0,
          readTime: { kind: "constant", ms: 1 },
          writeTime: { kind: "constant", ms: 25 },
        },
      ],
      edges: [...base.edges, { from: "loader", to: "db" }],
    });
    if (!design.ok) throw new Error(design.errors.join("\n"));
    expect(cause(worker(design.design, { cores: 16 }), 65)).toEqual({ nodeId: "db", kind: "saturated" });
  });

  it("is nothing about waiting when no work was handed over", () => {
    const { nodes, edges, ...rest } = loading(60);
    const queueFirst = [...nodes].sort((a, b) => Number(b.type === "queue") - Number(a.type === "queue"));
    const cutOff = { ...rest, nodes: queueFirst, edges: edges.filter((edge) => edge.to !== "events") };
    expect(cause(cutOff, 30)).toBeUndefined();
  });

  /** What a check names when window counts may take this long, with a worker counting events in windows. */
  const countCause = (every: number, settings: object, delaySeconds: number) => {
    const counting = worker(loading(every, { type: "stream", partitions: 4 }), settings);
    const { bottleneck } = checkDesign(counting, {
      scenarios: [minutes(420)],
      seeds: [1],
      targets: [{ metric: "resultDelayMs", max: delaySeconds * 1000 }],
    }).scenarios[0]!;
    return bottleneck && { nodeId: bottleneck.nodeId, kind: bottleneck.kind };
  };

  it("is the schedule when window counts come out late because of it", () => {
    expect(countCause(120, { windowSeconds: 10, waitForLateSeconds: 5 }, 9)).toEqual(rarely);
  });

  it("is the stream when each window ends just as a run is due, and reading takes too long", () => {
    // The schedule alone delays a count by the 10 seconds of a start; reading a minute of events adds 15.
    expect(countCause(60, { windowSeconds: 60 }, 20)).toEqual({ nodeId: "events", kind: "behind" });
    expect(countCause(60, { windowSeconds: 60 }, 9)).toEqual(rarely);
  });

  it("counts every start that is left out when starting takes as long as the time between runs, or longer", () => {
    // Starting takes 60 seconds, so every other run is left out: work begins at 120, 240 and so on.
    expect(countCause(60, { windowSeconds: 60, startupSeconds: 60 }, 55)).toEqual(rarely);
    expect(cause(worker(loading(60), { startupSeconds: 60 }), 90)).toEqual(rarely);
    // Work begins at 150, 270 and so on. With 40 seconds of waiting, the window ending at 120 comes out at 270.
    const longStart = { windowSeconds: 120, startupSeconds: 90 };
    expect(countCause(60, { ...longStart, waitForLateSeconds: 40 }, 120)).toEqual(rarely);
    // Without it the same count comes out 30 seconds after its window, plus the reading.
    expect(countCause(60, longStart, 35)).toEqual({ nodeId: "events", kind: "behind" });
  });

  it("is not a counter without a partition, whatever its schedule", () => {
    // One partition is read at 50 events a second of 21 ms each, a little less than comes.
    const slow = { serviceTime: { kind: "constant", ms: 21 }, windowSeconds: 10 };
    const design = withHelper(worker(loading(0, { type: "stream", partitions: 1 }), slow), {
      runEverySeconds: 300,
    });
    const { bottleneck } = checkDesign(design, {
      scenarios: [minutes(420)],
      seeds: [1],
      targets: [{ metric: "resultDelayMs", max: 2000 }],
    }).scenarios[0]!;
    expect(bottleneck).toMatchObject({ nodeId: "events", kind: "behind" });
  });

  it("is not a busy server that the late work never goes through", () => {
    const slow = worker(loading(60), { cores: 1, serviceTime: { kind: "constant", ms: 18 } });
    const nodes = slow.nodes.map((node) =>
      node.type === "server" ? { ...node, serviceTime: { kind: "constant" as const, ms: 18.6 } } : node,
    );
    expect(cause({ ...slow, nodes }, 65)).toEqual({ nodeId: "events", kind: "behind" });
  });

  it("is not a database with room when the partitions keep the loader's cores idle", () => {
    // Two partitions are read one event at a time: two of 16 cores work, and one of the database's four.
    const base = loading(60, { type: "stream", partitions: 2 });
    const design = parseDesign({
      ...base,
      nodes: [
        ...base.nodes,
        {
          id: "db",
          type: "database",
          cores: 4,
          maxConnections: 100,
          readReplicas: 0,
          readTime: { kind: "constant", ms: 1 },
          writeTime: { kind: "constant", ms: 20 },
        },
      ],
      edges: [...base.edges, { from: "loader", to: "db" }],
    });
    if (!design.ok) throw new Error(design.errors.join("\n"));
    expect(cause(worker(design.design, { cores: 16 }), 65)).toEqual({ nodeId: "events", kind: "behind" });
  });

  /** The design with a one-core database that every worker writes to, 59 events a second at most. */
  const savingTo = (design: Design): Design => {
    const workers = design.nodes.filter((node) => node.type === "worker");
    const result = parseDesign({
      ...design,
      nodes: [
        ...design.nodes,
        {
          id: "db",
          type: "database",
          cores: 1,
          maxConnections: 100,
          readReplicas: 0,
          readTime: { kind: "constant", ms: 1 },
          writeTime: { kind: "constant", ms: 17 },
        },
      ],
      edges: [...design.edges, ...workers.map(({ id }) => ({ from: id, to: "db" }))],
    });
    if (!result.ok) throw new Error(result.errors.join("\n"));
    return result.design;
  };

  it("is a database that two workers fill together, although it rests between their runs", () => {
    // A minute of events takes the database 51 seconds. With 10 to start, every other run is left out, and it and
    // both workers work 102 seconds of every 120.
    expect(cause(savingTo(withHelper(loading(60), {})), 65)).toEqual({ nodeId: "db", kind: "saturated" });
  });

  it("is a full database behind late window counts, when several workers of the stream share it", () => {
    const counting = worker(loading(60, { type: "stream", partitions: 8 }), { windowSeconds: 60 });
    const { bottleneck } = checkDesign(savingTo(withHelper(counting, {})), {
      scenarios: [minutes(420)],
      seeds: [1],
      targets: [{ metric: "resultDelayMs", max: 20_000 }],
    }).scenarios[0]!;
    expect(bottleneck).toMatchObject({ nodeId: "db", kind: "saturated" });
  });

  it("is not a database that only another worker of the stream calls", () => {
    // Each worker reads half of the 50 events a second. The counter needs 31 seconds on its one core for a minute
    // of them; the helper, which counts nothing, writes them to a database that saves 20 a second.
    const slow = { cores: 1, serviceTime: { kind: "constant", ms: 21 }, windowSeconds: 60 };
    const both = savingTo(
      withHelper(worker(loading(60, { type: "stream", partitions: 8 }), slow), {
        windowSeconds: 0,
        cores: 4,
      }),
    );
    const design: Design = {
      ...both,
      nodes: both.nodes.map((node) =>
        node.type === "database" ? { ...node, writeTime: { kind: "constant", ms: 50 } } : node,
      ),
      edges: both.edges.filter(({ from, to }) => !(from === "loader" && to === "db")),
    };
    const { bottleneck } = checkDesign(design, {
      scenarios: [minutes(420)],
      seeds: [1],
      targets: [{ metric: "resultDelayMs", max: 20_000 }],
    }).scenarios[0]!;
    expect(bottleneck).toMatchObject({ nodeId: "events", kind: "behind" });
  });

  it("is not the schedule for a window whose count would come out only after the check has ended", () => {
    // Work begins at 310 and 610: the windows ending at 240 and 480 wait 70 and 130 seconds for it, and reading
    // takes longer than the 20 left. The one ending at 720 would wait for 910, but the check ends at 720.
    const counting = worker(loading(300, { type: "stream", partitions: 4 }), { windowSeconds: 240 });
    const { bottleneck } = checkDesign(counting, {
      scenarios: [minutes(720)],
      seeds: [1],
      targets: [{ metric: "resultDelayMs", max: 150_000 }],
    }).scenarios[0]!;
    expect(bottleneck).toMatchObject({ nodeId: "events", kind: "behind" });
  });

  it("has no cost to compare, and does not pass, without a whole period to measure it over", () => {
    const [cost] = checkDesign(loading(600), {
      scenarios: [minutes(420)],
      seeds: [1],
      targets: [{ metric: "monthlyCost", max: 1000 }],
    }).scenarios[0]!.targets;
    expect(cost).toMatchObject({ value: undefined, met: false });
  });
});

describe("a stream with a worker on a schedule", () => {
  it("shows a partition behind when its own worker is always on, whatever the other's schedule", () => {
    // The always-on worker has one of two partitions, 25 events a second of 50 ms each: more than it can do.
    const base = loading(300, { type: "stream", partitions: 2 });
    const loader = base.nodes.find((node) => node.type === "worker")!;
    const slow = { ...loader, id: "slow", runEverySeconds: 0, serviceTime: { kind: "constant", ms: 50 } };
    const design: Design = {
      ...base,
      nodes: [...base.nodes, slow as typeof loader],
      edges: [...base.edges, { from: "events", to: "slow" } as (typeof base.edges)[number]],
    };
    // One of its four cores is busy, so the stream is what shows the trouble.
    expect(findBottleneck(run(design))).toMatchObject({ nodeId: "events", kind: "behind" });
  });

  it("does not delay results for a worker that has no partition to read", () => {
    const counting = loading(0, { type: "stream", partitions: 1 });
    const loader = counting.nodes.find((node) => node.type === "worker")!;
    const counter = {
      ...loader,
      windowSeconds: 10,
      serviceTime: { kind: "constant", ms: 5 },
    } as typeof loader;
    const idle = { ...counter, id: "idle", runEverySeconds: 300 } as typeof loader;
    const result = run({
      ...counting,
      nodes: [...counting.nodes.filter((node) => node !== loader), counter, idle],
      edges: [...counting.edges, { from: "events", to: "idle" } as (typeof counting.edges)[number]],
    });
    expect(result.resultDelayMs).toBeLessThan(1000);
  });

  it("publishes window counts only while the worker runs", () => {
    // Traffic stops after 30 seconds, so later runs find nothing; the count of a window still waits for one.
    const counting = loading(60, { type: "stream", partitions: 4 });
    const nodes = counting.nodes.map((node) =>
      node.type === "worker" ? { ...node, windowSeconds: 10 } : node,
    );
    const result = runDesign(
      { ...counting, nodes },
      {
        durationSeconds: 400,
        warmupSeconds: 120,
        seed: 1,
        traffic: [{ atSeconds: 30, requestsPerSecond: 0, rampSeconds: 0 }],
      },
    );
    // Runs start working at 190, 250 and so on. The window ending at 200 is the first after one, 50 seconds early.
    expect(result.resultDelayMs).toBe(50_000);
  });
});
