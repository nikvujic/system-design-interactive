import { BaseEdge, type EdgeProps, getBezierPath } from "@xyflow/react";
import type { LinkCanvasEdge } from "./to-flow";

/** A link to or from a planned component: a quiet dashed line, since no simulated traffic uses it. */
export function LinkEdge(props: EdgeProps<LinkCanvasEdge>) {
  const [path] = getBezierPath(props);
  return <BaseEdge id={props.id} path={path} markerEnd={props.markerEnd} className="link-edge" />;
}
