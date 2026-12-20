import type { LiveMetrics } from "@sdi/engine";
import { getBezierPath, Position } from "@xyflow/react";
import { describe, expect, it } from "vitest";
import { LiveStore } from "./live-store";
import { failingShare, pointOnConnection, rateLabel } from "./TrafficEdge";
import { labelPosition } from "./to-flow";

describe("rateLabel", () => {
  it("labels traffic briefly", () => {
    expect(rateLabel(850)).toBe("850/s");
    expect(rateLabel(1_234)).toBe("1.2k/s");
  });
});

describe("failingShare", () => {
  it("is the share of the traffic that fails, and never more than all of it", () => {
    expect(failingShare({ requestsPerSecond: 200, rejectedPerSecond: 50 })).toBe(0.25);
    expect(failingShare({ requestsPerSecond: 30, rejectedPerSecond: 60 })).toBe(1);
    expect(failingShare({ requestsPerSecond: 0, rejectedPerSecond: 60 })).toBe(0);
  });
});

describe("LiveStore", () => {
  const metrics = {
    nodes: [{ id: "api-1", type: "server", utilization: 0.6 }],
    edges: [{ from: "users", to: "lb", requestsPerSecond: 2000, rejectedPerSecond: 0 }],
  } as unknown as LiveMetrics;

  it("hands out one node's or one connection's metrics and notifies subscribers", () => {
    const store = new LiveStore();
    let notified = 0;
    const unsubscribe = store.subscribe(() => notified++);
    store.set(metrics, true);
    expect(notified).toBe(1);
    expect(store.node("api-1")?.utilization).toBe(0.6);
    expect(store.edge(0)?.requestsPerSecond).toBe(2000);
    expect(store.isPlaying()).toBe(true);
    unsubscribe();
    store.set(undefined, false);
    expect(notified).toBe(1);
    expect(store.node("api-1")).toBeUndefined();
  });
});

describe("lag", () => {
  it("picks a readable unit", async () => {
    const { lag } = await import("./nodes");
    expect([lag(0), lag(0.456), lag(12.4), lag(2500)]).toEqual(["0.00 ms", "0.46 ms", "12 ms", "2.5 s"]);
  });
});

describe("pointOnConnection", () => {
  const source = { x: 100, y: 40 };
  const target = { x: 420, y: 260 };

  it("matches React Flow's own label point in the middle of the curve", () => {
    const [, x, y] = getBezierPath({
      sourceX: source.x,
      sourceY: source.y,
      sourcePosition: Position.Right,
      targetX: target.x,
      targetY: target.y,
      targetPosition: Position.Left,
    });
    const middle = pointOnConnection(source, target, 0.5);
    expect(middle.x).toBeCloseTo(x, 6);
    expect(middle.y).toBeCloseTo(y, 6);
  });

  it("starts at the source and ends at the target", () => {
    expect(pointOnConnection(source, target, 0)).toEqual(source);
    expect(pointOnConnection(source, target, 1)).toEqual(target);
  });
});

describe("labelPosition", () => {
  it("moves labels away from an end several connections share", () => {
    expect(labelPosition(true, false)).toBe(0.62);
    expect(labelPosition(false, true)).toBe(0.38);
    expect(labelPosition(false, false)).toBe(0.5);
    expect(labelPosition(true, true)).toBe(0.5);
  });
});
