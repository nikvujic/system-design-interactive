// @vitest-environment jsdom
import type { Annotation } from "@sdi/schema";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { NodeProps } from "@xyflow/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { annotationTypes } from "./annotations";
import { type NodeActions, NodeActionsContext } from "./QuickActions";
import type { AnnotationNode } from "./to-flow";

afterEach(cleanup);

const Note = annotationTypes.note;
const note = (text: string): Annotation => ({ id: "note-1", kind: "note", text, position: { x: 0, y: 0 } });

function show(annotation: Annotation, actions: NodeActions | undefined) {
  const props = {
    id: annotation.id,
    data: { annotation },
    selected: false,
  } as unknown as NodeProps<AnnotationNode>;
  return (
    <NodeActionsContext value={actions}>
      <Note {...props} />
    </NodeActionsContext>
  );
}

const actions = (): NodeActions => ({
  update: vi.fn(),
  remove: vi.fn(),
  updateAnnotation: vi.fn(),
  labelLink: vi.fn(),
  duplicate: vi.fn(),
  removeConnection: vi.fn(),
});

describe("a note on the canvas", () => {
  it("saves typed text when it loses focus", () => {
    const spy = actions();
    render(show(note(""), spy));
    const field = screen.getByRole("textbox", { name: "Note" });
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: "Watch the backlog" } });
    fireEvent.blur(field);
    expect(spy.updateAnnotation).toHaveBeenCalledWith(note("Watch the backlog"));
  });

  it("can be read but not written where nothing can be edited", () => {
    render(show(note("Watch the backlog"), undefined));
    expect((screen.getByRole("textbox", { name: "Note" }) as HTMLTextAreaElement).readOnly).toBe(true);
  });

  it("shows the saved text after an undo, without saving the undone text again", () => {
    const spy = actions();
    const { rerender } = render(show(note("Watch the backlog"), spy));
    rerender(show(note(""), spy));
    const field = screen.getByRole("textbox", { name: "Note" }) as HTMLTextAreaElement;
    expect(field.value).toBe("");
    fireEvent.focus(field);
    fireEvent.blur(field);
    expect(spy.updateAnnotation).not.toHaveBeenCalled();
  });
});
