import { type NodeProps, NodeResizer, type NodeTypes } from "@xyflow/react";
import { useContext, useEffect, useRef, useState } from "react";
import { BOUNDARY_SIZE } from "../design/design-store";
import { NodeActionsContext } from "./QuickActions";
import type { AnnotationNode } from "./to-flow";

type Props = NodeProps<AnnotationNode>;

function saveIfChanged({ text, saved, save }: { text: string; saved: string; save: (text: string) => void }) {
  if (text !== saved) save(text);
}

/**
 * Text that is edited in place and saved when the field loses focus, or when it disappears while it
 * still has focus (as when the annotation is deleted or the canvas reloads), so typing is never lost.
 * When the saved text changes from outside, such as by undo, the field shows it unless it is being
 * edited.
 */
function useSavedText(saved: string, save: (text: string) => void) {
  const [text, setText] = useState(saved);
  const editing = useRef(false);
  const latest = useRef({ text, saved, save });
  latest.current = { text, saved, save };
  useEffect(() => {
    if (!editing.current) setText(saved);
  }, [saved]);
  useEffect(() => () => saveIfChanged(latest.current), []);
  const field = {
    value: text,
    onChange: (event: { target: { value: string } }) => setText(event.target.value),
    onFocus: () => {
      editing.current = true;
    },
    onBlur: () => {
      editing.current = false;
      saveIfChanged(latest.current);
    },
  };
  return field;
}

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
        {...field}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
    </div>
  );
}

/** The canvas components for annotations, by annotation kind. */
export const annotationTypes = { note: NoteNode, boundary: BoundaryNode } satisfies NodeTypes;
