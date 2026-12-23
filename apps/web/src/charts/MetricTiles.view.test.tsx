// @vitest-environment jsdom
import type { LiveMetrics } from "@sdi/engine";
import type { Design, Target } from "@sdi/schema";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MetricTiles } from "./MetricTiles";
import { MetricsHistory } from "./metrics-history";

afterEach(cleanup);

const design: Design = {
  schemaVersion: 1,
  nodes: [],
  edges: [],
  annotations: [],
  links: [],
} as unknown as Design;
/** Live numbers with a queue whose oldest job has waited the given time. */
const withQueue = (oldestJobAgeMs: number): LiveMetrics => ({
  timeSeconds: 10,
  windowSeconds: 5,
  requests: { completed: 100, rejected: 0 },
  errorRate: 0,
  throughputPerSecond: 20,
  latency: undefined,
  nodes: [{ id: "jobs", queueLength: 30, oldestJobAgeMs } as LiveMetrics["nodes"][number]],
  edges: [],
  eventsProcessed: 0,
  staleReadShare: 0,
  wentWithoutShare: 0,
  lostWrites: 0,
  searchLagMs: 0,
});
const tiles = (metrics: LiveMetrics | undefined, targets: Target[] = [{ metric: "jobWaitMs", max: 2000 }]) =>
  render(<MetricTiles design={design} metrics={metrics} history={new MetricsHistory()} targets={targets} />);

describe("MetricTiles before a run", () => {
  it("shows no numbers until simulated time has passed", () => {
    const start = { ...withQueue(0), timeSeconds: 0, windowSeconds: 0, throughputPerSecond: 0, nodes: [] };
    tiles({ ...start, requests: { completed: 0, rejected: 0 } }, [{ metric: "lostWrites", max: 1 }]);
    for (const name of ["Latency p99", "Error rate", "Throughput"])
      expect(screen.getByText(name).closest(".tile")?.textContent).toContain("no requests yet");
    const lost = screen.getByText("Writes lost").closest(".tile");
    expect(lost?.textContent).toContain("–");
    expect(lost?.className).not.toContain("met");
  });
});

describe("MetricTiles with a job wait target", () => {
  it("shows how long the oldest job has waited, against the target", () => {
    tiles(withQueue(3500));
    const tile = screen.getByText("Oldest job").closest(".tile");
    expect(tile?.textContent).toContain("3.5");
    expect(tile?.textContent).toContain("target < 2 s");
    expect(tile?.className).toContain("missed");
  });

  it("marks the target met while jobs are picked up in time", () => {
    tiles(withQueue(400));
    expect(screen.getByText("Oldest job").closest(".tile")?.className).toContain("met");
  });

  it("keeps the throughput tile when no problem asks about job waits", () => {
    tiles(withQueue(400), []);
    expect(screen.queryByText("Oldest job")).toBeNull();
    expect(screen.getByText("Throughput")).toBeTruthy();
  });

  it("adds a failed-jobs tile when a problem has that target", () => {
    tiles({ ...withQueue(400), jobErrorRate: 0.25 }, [{ metric: "jobErrorRate", max: 0.001 }]);
    const tile = screen.getByText("Failed jobs").closest(".tile");
    expect(tile?.textContent).toContain("25.00");
    expect(tile?.className).toContain("missed");
  });

  it("shows late events dropped and the result delay when a problem has those targets", () => {
    const targets: Target[] = [
      { metric: "lateDroppedShare", max: 0.01 },
      { metric: "resultDelayMs", max: 8000 },
    ];
    tiles({ ...withQueue(400), lateDroppedShare: 0.037, resultDelayMs: 6100 }, targets);
    const dropped = screen.getByText("Late events dropped").closest(".tile");
    expect(dropped?.textContent).toContain("3.70");
    expect(dropped?.className).toContain("missed");
    const delay = screen.getByText("Result delay").closest(".tile");
    expect(delay?.textContent).toContain("6.1 s");
    expect(delay?.className).toContain("met");
  });
});
