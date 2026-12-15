import { BaseEdge, EdgeLabelRenderer, type EdgeProps, getBezierPath } from "@xyflow/react";
import { useEdgeMetrics, usePlaying } from "./live-store";
import type { CanvasEdge } from "./to-flow";
import "./traffic-edge.css";

/** Below this many requests per second a connection counts as idle. */
const IDLE_RATE = 0.5;

/** Requests per second as a short label, e.g. `850/s` or `1.2k/s`. */
export function rateLabel(requestsPerSecond: number): string {
  if (requestsPerSecond >= 1000) return `${(requestsPerSecond / 1000).toFixed(1)}k/s`;
  return `${Math.round(requestsPerSecond)}/s`;
}

/**
 * A connection that shows whether traffic flows on it: a plain line when idle, moving dashes while
 * requests travel it (paused with the simulation). The label in the middle carries the numbers.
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
}: EdgeProps<CanvasEdge>) {
  const traffic = useEdgeMetrics(data?.index ?? -1);
  const playing = usePlaying();
  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });
  const rate = traffic?.requestsPerSecond ?? 0;
  const flowing = rate >= IDLE_RATE;
  const rejectedShare = flowing ? (traffic?.rejectedPerSecond ?? 0) / rate : 0;

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        className={flowing ? `traffic-flowing${playing ? "" : " traffic-paused"}` : undefined}
      />
      {flowing && (
        <EdgeLabelRenderer>
          <div
            className="edge-label nodrag nopan"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
          >
            {rateLabel(rate)}
            {rejectedShare >= 0.005 && (
              <span className="bad"> · {Math.round(rejectedShare * 100)}% rejected</span>
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
