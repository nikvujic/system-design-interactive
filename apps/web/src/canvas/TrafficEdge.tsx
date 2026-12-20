import { BaseEdge, EdgeLabelRenderer, type EdgeProps, getBezierPath } from "@xyflow/react";
import { ConnectionToolbar } from "./ConnectionToolbar";
import { useEdgeMetrics, usePlaying } from "./live-store";
import type { TrafficCanvasEdge } from "./to-flow";
import "./traffic-edge.css";

/** Below this many requests per second a connection counts as idle. */
const IDLE_RATE = 0.5;

/** Requests per second as a short label, e.g. `850/s` or `1.2k/s`. */
export function rateLabel(requestsPerSecond: number): string {
  if (requestsPerSecond >= 1000) return `${(requestsPerSecond / 1000).toFixed(1)}k/s`;
  return `${Math.round(requestsPerSecond)}/s`;
}

/**
 * The share of a connection's traffic that fails, from 0 to 1. A request counts as traffic when it sets
 * out and as failed when it fails, so right after the traffic drops, such as when a circuit breaker opens,
 * earlier requests can outnumber the new ones; all of the traffic is the most that can fail.
 */
export function failingShare(traffic: { requestsPerSecond: number; rejectedPerSecond: number }): number {
  if (traffic.requestsPerSecond <= 0) return 0;
  return Math.min(1, traffic.rejectedPerSecond / traffic.requestsPerSecond);
}

/**
 * A point on a connection drawn left to right: React Flow's bezier, whose control points sit half the
 * horizontal distance in from each end, evaluated at `t` from 0 (source) to 1 (target).
 */
export function pointOnConnection(
  source: { x: number; y: number },
  target: { x: number; y: number },
  t: number,
): { x: number; y: number } {
  const half = (target.x - source.x) / 2;
  const c1 = { x: source.x + half, y: source.y };
  const c2 = { x: target.x - half, y: target.y };
  const u = 1 - t;
  const at = (p0: number, p1: number, p2: number, p3: number) =>
    u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
  return { x: at(source.x, c1.x, c2.x, target.x), y: at(source.y, c1.y, c2.y, target.y) };
}

/**
 * A connection that shows whether traffic flows on it: a plain line when idle, moving dashes while
 * requests travel it (paused with the simulation). A label on it carries the numbers.
 */
export function TrafficEdge({
  id,
  sourceX,
  sourceY,
  sourcePosition,
  targetX,
  targetY,
  targetPosition,
  markerEnd,
  data,
  selected,
}: EdgeProps<TrafficCanvasEdge>) {
  const traffic = useEdgeMetrics(data?.index ?? -1);
  const playing = usePlaying();
  const [path, centerX, centerY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });
  // Connections that run backwards (target left of source) curve differently; their label stays centered.
  const label =
    targetX > sourceX
      ? pointOnConnection({ x: sourceX, y: sourceY }, { x: targetX, y: targetY }, data?.labelAt ?? 0.5)
      : { x: centerX, y: centerY };
  const rate = traffic?.requestsPerSecond ?? 0;
  const flowing = rate >= IDLE_RATE;
  const rejectedShare = flowing && traffic ? failingShare(traffic) : 0;

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        className={flowing ? `traffic-flowing${playing ? "" : " traffic-paused"}` : undefined}
      />
      <ConnectionToolbar id={id} x={label.x} y={label.y - 10} selected={selected} />
      {flowing && (
        <EdgeLabelRenderer>
          <div
            className="edge-label nodrag nopan"
            style={{ transform: `translate(-50%, -50%) translate(${label.x}px, ${label.y}px)` }}
          >
            {rateLabel(rate)}
            {rejectedShare >= 0.005 && <span className="bad">{Math.round(rejectedShare * 100)}% fail</span>}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
