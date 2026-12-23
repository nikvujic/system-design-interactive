import { Handle, type NodeProps, NodeResizer, type NodeTypes, Position } from "@xyflow/react";
import { useContext } from "react";
import { BOUNDARY_SIZE } from "../design/design-store";
import { SKETCH_KIND } from "../design/sketch-kinds";
import { Icon } from "../ui/Icon";
import { NodeActionsContext } from "./QuickActions";
import { useSavedText } from "./saved-text";
import type { AnnotationNode } from "./to-flow";

type Props = NodeProps<AnnotationNode>;

function NoteNode({ data, selected }: Props) {
  const actions = useContext(NodeActionsContext);
  const { annotation } = data;
  const note = annotation.kind === "note" ? annotation : undefined;
  const field = useSavedText(note?.text ?? "", (next) => {
    if (note) actions?.updateAnnotation({ ...note, text: next });
  });
  if (!note) return null;
  return (
    <div className={selected ? "annotation-note selected" : "annotation-note"}>
      <textarea
        className="nodrag nopan"
        aria-label="Note"
        placeholder="Write a note…"
        maxLength={1000}
        readOnly={!actions}
        {...field}
      />
    </div>
  );
}

function BoundaryNode({ data, selected }: Props) {
  const actions = useContext(NodeActionsContext);
  const { annotation } = data;
  const boundary = annotation.kind === "boundary" ? annotation : undefined;
  const field = useSavedText(boundary?.label ?? "", (label) => {
    if (boundary) actions?.updateAnnotation({ ...boundary, label });
  });
  if (!boundary) return null;
  return (
    <div className={selected ? "annotation-boundary selected" : "annotation-boundary"}>
      <NodeResizer
        isVisible={selected}
        minWidth={120}
        minHeight={80}
        maxWidth={BOUNDARY_SIZE.max}
        maxHeight={BOUNDARY_SIZE.max}
        onResizeEnd={(_event, size) =>
          actions?.updateAnnotation({
            ...boundary,
            position: { x: Math.round(size.x), y: Math.round(size.y) },
            size: { width: Math.round(size.width), height: Math.round(size.height) },
          })
        }
      />
      <input
        className="nodrag annotation-label"
        aria-label="Boundary label"
        maxLength={100}
        readOnly={!actions}
        {...field}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
    </div>
  );
}

/**
 * A planned component: drawn like a component card with its icon and an editable name, but dashed
 * and marked as not simulated, so a sketch of a larger system can include parts the engine lacks. A
 * lesson's own drawing, where nothing runs, leaves the mark out.
 */
function SketchNode({ data }: Props) {
  const actions = useContext(NodeActionsContext);
  const { annotation } = data;
  const sketch = annotation.kind === "sketch" ? annotation : undefined;
  const field = useSavedText(sketch?.label ?? "", (label) => {
    if (sketch) actions?.updateAnnotation({ ...sketch, label });
  });
  if (!sketch) return null;
  const kind = SKETCH_KIND[sketch.component];
  return (
    <div className="node annotation-sketch" title={kind.description}>
      <Handle type="target" position={Position.Left} />
      <div className="node-head">
        <Icon name={kind.icon} />
        <div>
          <input
            className="nodrag sketch-name node-name"
            aria-label={`${kind.label} name`}
            maxLength={60}
            readOnly={!actions}
            {...field}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
          />
          <div className="node-kind">
            {kind.label}
            <span className="sketch-mark"> · not simulated</span>
          </div>
        </div>
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

/** The canvas components for annotations, by annotation kind. */
export const annotationTypes = {
  note: NoteNode,
  boundary: BoundaryNode,
  sketch: SketchNode,
} satisfies NodeTypes;
