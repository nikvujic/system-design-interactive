import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { LiveRun } from "./live-run";
import { runDesign } from "./run-design";
import { seconds } from "./time";

/**
 * Clients sending `rate` requests a second to a quick server that publishes each as an event to a
 * stream of `partitions`, read by `workers` workers of `cores` cores, each event taking a fixed 10 ms.
 */
function streamed(
  rate: number,
  partitions: number,
  workers: number,
  cores = 8,
  clientSettings: Record<string, unknown> = {},
): Design {
  const ids = Array.from({ length: workers }, (_, i) => `reader-${i + 1}`);
  const result = parseDesign({
    schemaVersion: 2,
    nodes: [
      {
        id: "users",
        type: "clients",
        requestsPerSecond: rate,
        writeShare: 0,
        dataItems: 10_000,
        popularitySkew: 0,
        ...clientSettings,
      },
      {
        id: "api",
        type: "server",
        cores: 16,
        queueCapacity: 100,
        serviceTime: { kind: "constant", ms: 0.1 },
      },
      { id: "events", type: "stream", partitions },
      ...ids.map((id) => ({ id, type: "worker", cores, serviceTime: { kind: "constant", ms: 10 } })),
    ],
    edges: [
      { from: "users", to: "api" },
      { from: "api", to: "events" },
      ...ids.map((id) => ({ from: "events", to: id })),
    ],
  });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
}

const run = (design: Design) => runDesign(design, { durationSeconds: 30, warmupSeconds: 5, seed: 1 });
const node = (result: ReturnType<typeof runDesign>, id: string) => result.nodes.find((n) => n.id === id)!;

describe("An event stream", () => {
  it("answers the requests that publish to it at once, as a queue does", () => {
    const result = run(streamed(100, 4, 1));
    expect(result.errorRate).toBe(0);
    expect(result.latency!.p99Ms).toBeLessThan(1);
  });

  it("works each partition through one event at a time, so the partitions cap the work done at once", () => {
    // 300 events a second at 10 ms each need 3 at once. One partition does 100 a second however many
    // cores read it, so 200 a second pile up; four partitions keep up.
    const one = run(streamed(300, 1, 1));
    expect(node(one, "reader-1").completed! / 30).toBeCloseTo(100, -1);
    expect(one.longestJobWaitMs).toBeGreaterThan(10_000);
    const four = run(streamed(300, 4, 1));
    expect(node(four, "reader-1").completed! / 30).toBeCloseTo(300, -1);
    expect(four.longestJobWaitMs).toBeLessThan(500);
  });

  it("gives workers beyond the partitions nothing to read", () => {
    const result = run(streamed(100, 2, 4, 1));
    const busy = ["reader-1", "reader-2", "reader-3", "reader-4"].map(
      (id) => node(result, id).completed ?? 0,
    );
    expect(busy.filter((count) => count > 0)).toHaveLength(2);
  });

  it("shares a worker's cores among its partitions", () => {
    // Four partitions on one single-core worker: still one event at a time in all.
    const result = run(streamed(300, 4, 1, 1));
    expect(node(result, "reader-1").completed! / 30).toBeCloseTo(100, -1);
  });

  it("lets a worker's partitions take turns when it has fewer cores than partitions", () => {
    // 300 a second into 4 even partitions on one single-core worker reading 100 a second: every partition
    // falls behind, and taking turns keeps them about level.
    const live = new LiveRun(streamed(300, 4, 1, 1), { seed: 1 });
    live.advance(seconds(10));
    const lags = live.metrics(5).nodes.find((n) => n.id === "events")!.partitionLag!;
    expect(Math.min(...lags)).toBeGreaterThan(Math.max(...lags) * 0.8);
  });

  it("puts a popular key's events all in one partition, which falls behind while the others keep up", () => {
    // A strongly skewed key: the most popular key alone is a large share of all events.
    const live = new LiveRun(streamed(300, 4, 4, 8, { popularitySkew: 2 }), { seed: 1 });
    live.advance(seconds(10));
    const stream = live.metrics(5).nodes.find((n) => n.id === "events")!;
    const lags = stream.partitionLag!;
    expect(lags).toHaveLength(4);
    expect(Math.max(...lags)).toBeGreaterThan(100);
    expect(Math.min(...lags)).toBeLessThan(5);
    expect(stream.queueLength).toBe(lags.reduce((sum, lag) => sum + lag, 0));
    expect(stream.oldestJobAgeMs).toBeGreaterThan(1000);
  });
});
