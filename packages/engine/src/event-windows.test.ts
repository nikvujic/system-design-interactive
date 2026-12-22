import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { LiveRun } from "./live-run";
import { runDesign } from "./run-design";
import { seconds } from "./time";

interface Settings {
  rate?: number;
  partitions?: number;
  workers?: number;
  windowSeconds?: number;
  waitForLateSeconds?: number;
  lateShare?: number;
  lateBySeconds?: number;
}

/**
 * Clients whose requests a quick server publishes to a stream; workers count its events in windows, each
 * event taking a fixed 10 ms, so one partition is read at 100 events a second.
 */
function counted({
  rate = 100,
  partitions = 4,
  workers = 1,
  windowSeconds = 10,
  waitForLateSeconds = 0,
  lateShare = 0,
  lateBySeconds = 5,
}: Settings): Design {
  const ids = Array.from({ length: workers }, (_, i) => `counter-${i + 1}`);
  const result = parseDesign({
    schemaVersion: 2,
    nodes: [
      {
        id: "phones",
        type: "clients",
        requestsPerSecond: rate,
        writeShare: 0,
        dataItems: 10_000,
        popularitySkew: 0,
        lateShare,
        lateBySeconds,
      },
      {
        id: "api",
        type: "server",
        cores: 16,
        queueCapacity: 100,
        serviceTime: { kind: "constant", ms: 0.1 },
      },
      { id: "events", type: "stream", partitions },
      ...ids.map((id) => ({
        id,
        type: "worker",
        cores: 8,
        serviceTime: { kind: "constant", ms: 10 },
        windowSeconds,
        waitForLateSeconds,
      })),
    ],
    edges: [
      { from: "phones", to: "api" },
      { from: "api", to: "events" },
      ...ids.map((id) => ({ from: "events", to: id })),
    ],
  });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
}

const run = (settings: Settings, durationSeconds = 620) =>
  runDesign(counted(settings), { durationSeconds, warmupSeconds: 20, seed: 1 });

describe("Counting a stream's events in windows of time", () => {
  /**
   * An event is late by an exponential delay of mean D, and happened a uniform time before its window of
   * W ended. It misses the count when its delay is longer than what was left of the window plus the wait L:
   * (D / W) e^(-L / D) (1 - e^(-W / D)). With D = 5 and W = 10 that is 43.23% without a wait, and
   * 5.85% with a wait of 10.
   */
  it("drops the late events that come after their window's count is out", () => {
    const noWait = run({ lateShare: 0.2 });
    expect(noWait.lateDroppedShare).toBeGreaterThan(0.2 * 0.4323 * 0.95);
    expect(noWait.lateDroppedShare).toBeLessThan(0.2 * 0.4323 * 1.05);
  });

  it("drops fewer the longer it waits, and its results are later by as much", () => {
    const waiting = run({ lateShare: 0.2, waitForLateSeconds: 10 });
    expect(waiting.lateDroppedShare).toBeGreaterThan(0.2 * 0.0585 * 0.85);
    expect(waiting.lateDroppedShare).toBeLessThan(0.2 * 0.0585 * 1.15);
    expect(waiting.resultDelayMs).toBeGreaterThanOrEqual(10_000);
    expect(waiting.resultDelayMs).toBeLessThan(10_200);
  });

  it("drops nothing when events come at once and it waits a moment", () => {
    const result = run({ waitForLateSeconds: 1 }, 120);
    expect(result.lateDroppedShare).toBe(0);
    expect(result.resultDelayMs).toBeGreaterThanOrEqual(1000);
    expect(result.resultDelayMs).toBeLessThan(1200);
  });

  it("publishes a count late, but complete, when the workers fall behind", () => {
    // One partition reads 100 of the 200 events a second. All events up to second 30 are read by about
    // second 60, so that window's count is 30 seconds late; the next one, due at 40, is still 20 late at 60.
    const result = runDesign(counted({ rate: 200, partitions: 1, waitForLateSeconds: 1 }), {
      durationSeconds: 64,
      warmupSeconds: 25,
      seed: 1,
    });
    expect(result.lateDroppedShare).toBe(0);
    expect(result.resultDelayMs! / 1000).toBeGreaterThan(28);
    expect(result.resultDelayMs! / 1000).toBeLessThan(35);
  });

  it("counts results still not out at the end of a run", () => {
    // The window ending at second 30 needs until about second 60, and the run stops at 50.
    const result = runDesign(counted({ rate: 200, partitions: 1 }), {
      durationSeconds: 50,
      warmupSeconds: 25,
      seed: 1,
    });
    expect(result.resultDelayMs).toBe(20_000);
  });

  it("measures the slowest worker's results and the share of all events dropped", () => {
    const one = run({ lateShare: 0.2 });
    const three = run({ lateShare: 0.2, workers: 3 });
    expect(three.lateDroppedShare! / one.lateDroppedShare!).toBeGreaterThan(0.95);
    expect(three.lateDroppedShare! / one.lateDroppedShare!).toBeLessThan(1.05);
    const delays = three.nodes.flatMap((node) => node.resultDelayMs ?? []);
    expect(delays).toHaveLength(3);
    expect(three.resultDelayMs).toBe(Math.max(...delays));
  });

  it("has nothing to measure without windows, and other results stay the same", () => {
    const without = run({ windowSeconds: 0, lateShare: 0.2 }, 60);
    expect(without.lateDroppedShare).toBeUndefined();
    expect(without.resultDelayMs).toBeUndefined();
    const windowed = run({ lateShare: 0.2 }, 60);
    expect(windowed.latency).toEqual(without.latency);
    expect(windowed.longestJobWaitMs).toBe(without.longestJobWaitMs);
    // Which events are late is drawn apart from everything else.
    expect(run({ windowSeconds: 0 }, 60).latency).toEqual(without.latency);
  });

  it("counts a request sent again by when it first happened", () => {
    // Every request fails while the server is down from second 21 to 34 and is retried after 10 seconds.
    const design = counted({});
    const nodes = design.nodes.map((node) =>
      node.type === "clients" ? { ...node, retries: 2, retryDelayMs: 10_000 } : node,
    );
    const result = runDesign(
      { ...design, nodes },
      {
        durationSeconds: 120,
        warmupSeconds: 20,
        seed: 1,
        outages: [{ node: "api", atSeconds: 21, durationSeconds: 7 }],
      },
    );
    // Those from 21 to 28 arrive from 31 to 38, after their window ended at 30: 700 of about 10,000.
    expect(result.lateDroppedShare).toBeGreaterThan(0.06);
    expect(result.lateDroppedShare).toBeLessThan(0.08);
  });
});

describe("Windows in a live run", () => {
  const counter = (live: LiveRun) => live.metrics(10).nodes.find((n) => n.id === "counter-1")!;

  it("shows the share dropped lately and how late the last count came out", () => {
    const live = new LiveRun(counted({ lateShare: 0.2, waitForLateSeconds: 3 }), { seed: 1 });
    live.advance(seconds(9));
    expect(counter(live).resultDelayMs).toBeUndefined();
    live.advance(seconds(100));
    expect(counter(live).resultDelayMs).toBeGreaterThanOrEqual(3000);
    expect(counter(live).resultDelayMs).toBeLessThan(3200);
    expect(counter(live).lateDroppedShare).toBeGreaterThan(0.02);
    expect(live.metrics(10).lateDroppedShare).toBe(counter(live).lateDroppedShare);
    expect(live.metrics(10).resultDelayMs).toBe(counter(live).resultDelayMs);
  });

  it("takes a new wait while running", () => {
    const design = (wait: number) => counted({ lateShare: 0.2, waitForLateSeconds: wait });
    const live = new LiveRun(design(0), { seed: 1 });
    live.advance(seconds(60));
    live.retune(design(8));
    live.advance(seconds(60));
    expect(counter(live).resultDelayMs).toBeGreaterThanOrEqual(8000);
    expect(counter(live).resultDelayMs).toBeLessThan(8200);
    live.retune(design(2));
    live.advance(seconds(60));
    expect(counter(live).resultDelayMs).toBeGreaterThanOrEqual(2000);
    expect(counter(live).resultDelayMs).toBeLessThan(2200);
  });
});
