import type { LiveMetrics, LiveNodeMetrics } from "@sdi/engine";
import { describe, expect, it, vi } from "vitest";
import { MetricsHistory } from "./metrics-history";

function sample(timeSeconds: number, servers: Record<string, number> = { "api-1": 0.5 }): LiveMetrics {
  const nodes: LiveNodeMetrics[] = Object.entries(servers).map(([id, utilization]) => ({
    id,
    type: "server",
    utilization,
  }));
  return {
    timeSeconds,
    windowSeconds: 5,
    requests: { completed: 500, rejected: 10 },
    errorRate: 10 / 510,
    throughputPerSecond: 100,
    latency: { meanMs: 3, p50Ms: 2, p95Ms: 6, p99Ms: 8, maxMs: 12 },
    nodes,
    edges: [],
    eventsProcessed: 0,
    staleReadShare: 0,
    wentWithoutShare: 0,
  };
}

describe("MetricsHistory", () => {
  it("adds one sample per update", () => {
    const history = new MetricsHistory();
    history.add(sample(1));
    history.add({ ...sample(2), latency: undefined });
    const c = history.current();
    expect(c.time).toEqual([1, 2]);
    expect(c.p99Ms).toEqual([8, null]);
    expect(c.completedPerSecond).toEqual([100, 100]);
    expect(c.rejectedPerSecond).toEqual([2, 2]);
    expect(c.utilization).toEqual([{ id: "api-1", values: [0.5, 0.5] }]);
  });

  it("replaces a sample for the same time, and starts again when time goes back", () => {
    const history = new MetricsHistory();
    history.add(sample(1));
    history.add(sample(2));
    history.add(sample(2, { "api-1": 0.9 }));
    expect(history.current().time).toEqual([1, 2]);
    expect(history.current().utilization[0]?.values).toEqual([0.5, 0.9]);
    history.add(sample(0));
    expect(history.current().time).toEqual([0]);
  });

  it("keeps every column the same length when servers come and go", () => {
    const history = new MetricsHistory();
    history.add(sample(1, { a: 0.1 }));
    history.add(sample(2, { b: 0.2 }));
    const c = history.current();
    expect(c.utilization).toEqual([
      { id: "a", values: [0.1, null] },
      { id: "b", values: [null, 0.2] },
    ]);
  });

  it("draws a database's replicas as a line of their own", () => {
    const history = new MetricsHistory();
    const metrics = sample(1, {});
    metrics.nodes = [{ id: "db", type: "database", utilization: 0.3, replicaUtilization: 0.6 }];
    history.add(metrics);
    expect(history.current().utilization).toEqual([
      { id: "db", values: [0.3] },
      { id: "db replicas", values: [0.6] },
    ]);
  });

  it("drops the oldest samples past the limit", () => {
    const history = new MetricsHistory(3);
    for (let t = 1; t <= 5; t++) history.add(sample(t));
    expect(history.current().time).toEqual([3, 4, 5]);
    expect(history.current().utilization[0]?.values).toHaveLength(3);
  });

  it("tells subscribers about every change", () => {
    const history = new MetricsHistory();
    const listener = vi.fn();
    const unsubscribe = history.subscribe(listener);
    history.add(sample(1));
    history.clear();
    unsubscribe();
    history.add(sample(2));
    expect(listener).toHaveBeenCalledTimes(2);
    expect(history.current().time).toEqual([2]);
  });
});
