import { BaseEdge, EdgeLabelRenderer, type EdgeProps, getBezierPath } from "@xyflow/react";
import { useContext } from "react";
import { ConnectionToolbar } from "./ConnectionToolbar";
import { NodeActionsContext } from "./QuickActions";
import { useSavedText } from "./saved-text";
import type { LinkCanvasEdge } from "./to-flow";

/**
 * A link to or from a planned component: a quiet dashed line, since no simulated traffic uses it,
 * with an optional label edited in place. An empty label shows only while the link is selected.
 */
export function LinkEdge(props: EdgeProps<LinkCanvasEdge>) {
  const [path, labelX, labelY] = getBezierPath(props);
  const actions = useContext(NodeActionsContext);
  const label = props.data?.label ?? "";
  const field = useSavedText(label, (text) => actions?.labelLink(props.id, text));
  return (
    <>
      <BaseEdge id={props.id} path={path} markerEnd={props.markerEnd} className="link-edge" />
      <ConnectionToolbar id={props.id} x={labelX} y={labelY - 12} selected={props.selected} />
      {(label || (props.selected && actions)) && (
        <EdgeLabelRenderer>
          <input
            className="nodrag nopan link-label"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
            aria-label="Link label"
            placeholder="label"
            maxLength={40}
            size={Math.max(5, field.value.length)}
            readOnly={!actions}
            {...field}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
          />
        </EdgeLabelRenderer>
      )}
    </>
  );
}
