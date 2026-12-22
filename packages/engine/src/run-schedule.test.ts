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

  it("is named as the cause when a check allows less waiting than its schedule", () => {
    const result = checkDesign(loading(60), {
      scenarios: [
        { name: "Day", durationSeconds: 300, warmupSeconds: 120, events: [], outages: [], zoneOutages: [] },
      ],
      seeds: [1],
      targets: [{ metric: "jobWaitMs", max: 30_000 }],
    });
    expect(result.scenarios[0]?.bottleneck).toMatchObject({ nodeId: "loader", kind: "starts_rarely" });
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
