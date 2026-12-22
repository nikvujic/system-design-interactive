import type { Annotation, Design, Node, SketchComponent } from "@sdi/schema";
import {
  Background,
  BackgroundVariant,
  Controls,
  type EdgeTypes,
  type FitViewOptions,
  type IsValidConnection,
  type OnEdgesChange,
  type OnNodesChange,
  ReactFlow,
  type ReactFlowInstance,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { canConnect } from "../design/design-store";
import { isTyping } from "../design/History";
import { ANNOTATION_DRAG_TYPE, NODE_KIND_DRAG_TYPE, SKETCH_DRAG_TYPE } from "../design/Palette";
import { nodeLock } from "../problems/locks";
import { useOpenProblem } from "../problems/workspace-store";
import { annotationTypes } from "./annotations";
import { LinkEdge } from "./LinkEdge";
import { type LiveStore, LiveStoreContext } from "./live-store";
import { nodeTypes as componentTypes } from "./nodes";
import { type NodeActions, NodeActionsContext } from "./QuickActions";
import { TrafficEdge } from "./TrafficEdge";
import { type CanvasEdge, type CanvasNode, toFlow } from "./to-flow";

const edgeTypes = { traffic: TrafficEdge, link: LinkEdge } satisfies EdgeTypes;

export interface DesignEditing {
  moveNode(id: string, position: { x: number; y: number }): void;
  connect(from: string, to: string): void;
  remove(nodeIds: readonly string[], edgeKeys: readonly string[]): void;
  /** The single selected node, or `undefined` when none or several are selected. */
  select(nodeId: string | undefined): void;
  /** The single selected connection when no node is selected, by its `from->to` key. */
  selectEdge(edgeKey: string | undefined): void;
  /** Replaces a node's settings, from the selected node's toolbar. */
  updateNode(node: Node): void;
  /** Adds a node of this kind at a canvas position, when one is dropped from the palette. */
  addNode(kind: Node["type"], position: { x: number; y: number }): void;
  /** Adds a note, boundary or planned component at a canvas position, when one is dropped from the palette. */
  addAnnotation(kind: Annotation["kind"], position: { x: number; y: number }, sketch?: SketchComponent): void;
  /** Saves a note's text or a boundary's label, position or size. */
  updateAnnotation(annotation: Annotation): void;
  /** Saves a link's label, by its `from->to` key. */
  labelLink(linkKey: string, label: string): void;
  /** Adds a copy of a node with the same settings and connections, from its toolbar. */
  duplicateNode(id: string): void;
  /** A node or connection was clicked, even one already selected, so its details should show. */
  inspect(): void;
}

/** Every canvas node component: components of the design and annotations. */
const nodeTypes = { ...componentTypes, ...annotationTypes };

/**
 * How far the canvas zooms out. Low enough that a design seven or eight columns wide still fits a
 * laptop screen whole; the cards are small then, but the shape of the design is visible.
 */
const MIN_ZOOM = 0.25;
/** Fitting a small design into view zooms in no further than this, so its cards keep a normal size. */
const MAX_FIT_ZOOM = 1.1;
// A plain number would be read as pixels and rounded down, so the margin is given with its unit.
const FIT_OPTIONS: FitViewOptions = { padding: "40px", maxZoom: MAX_FIT_ZOOM, minZoom: MIN_ZOOM };

/** Where a dropped card goes, relative to the pointer: centered across, the pointer on its title row. */
const DROP_OFFSET = { x: 100, y: 20 };

/**
 * Draws a design as boxes and connections, with live numbers on each node and moving dashes for the
 * traffic on each connection. Nodes can be dragged, connected by dragging from a node's right handle
 * to another node's left handle, and removed by selecting them and pressing Delete or Backspace.
 * Every change is reported to `editing`, which updates the design.
 *
 * Its props change only when the design changes. Live updates reach the nodes and connections through
 * the live store, so a metrics update re-renders them alone, not the canvas.
 */
export const DesignCanvas = memo(function DesignCanvas({
  design,
  selectedId,
  loads,
  live,
  editing,
}: {
  design: Design;
  /** Changes when a whole design is loaded; the view then zooms to fit it. */
  loads: number;
  /** The node shown in the inspector. When it is closed from outside, the canvas deselects the node too. */
  selectedId: string | undefined;
  live: LiveStore;
  /** Where edits go; without it, the design can be looked at but not changed. */
  editing?: DesignEditing;
}) {
  const flow = useMemo(() => toFlow(design), [design]);
  const problem = useOpenProblem();
  const actions = useMemo<NodeActions | undefined>(
    () =>
      editing && {
        update: editing.updateNode,
        remove: (id) => editing.remove([id], []),
        updateAnnotation: editing.updateAnnotation,
        labelLink: editing.labelLink,
        duplicate: editing.duplicateNode,
        removeConnection: (key) => editing.remove([], [key]),
      },
    [editing],
  );
  // React Flow's own copies: it moves nodes while dragging, records their measured size and tracks
  // what is selected. The design is only updated when an edit is finished.
  const [nodes, setNodes] = useState<CanvasNode[]>(flow.nodes);
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const [edges, setEdges] = useState<CanvasEdge[]>(flow.edges);
  // After a design is loaded, fit it into view once every node has been measured.
  const instance = useRef<ReactFlowInstance<CanvasNode, CanvasEdge>>(undefined);
  // The first design is fitted like a loaded one: once React Flow has measured every card.
  const fitPending = useRef(true);
  const fittedLoads = useRef(loads);
  // Nodes just added, such as from a click in the palette, which may land outside the view.
  const shownIds = useRef(new Set(flow.nodes.map((node) => node.id)));
  const revealPending = useRef<string[]>([]);
  const container = useRef<HTMLDivElement>(null);
  // Whether the user has panned or zoomed since the design was last fitted. Until they do, the view
  // keeps fitting the design, such as when web fonts finish loading (cards grow a little) or the
  // canvas is resized by dragging or folding a side panel.
  const userMovedView = useRef(false);
  useEffect(() => {
    const refit = () => {
      if (!userMovedView.current) void instance.current?.fitView(FIT_OPTIONS);
    };
    void document.fonts?.ready.then(refit);
    const observer = new ResizeObserver(refit);
    if (container.current) observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    // The design changed: take its nodes and connections, keeping measured sizes (so nothing
    // flickers while React Flow measures again) and the selection. A loaded design is measured
    // afresh, since its cards may differ from earlier ones with the same id.
    const loaded = loads !== fittedLoads.current;
    fittedLoads.current = loads;
    if (loaded) {
      fitPending.current = true;
      userMovedView.current = false;
    } else revealPending.current = flow.nodes.filter((n) => !shownIds.current.has(n.id)).map((n) => n.id);
    shownIds.current = new Set(flow.nodes.map((node) => node.id));
    setNodes((previous) =>
      flow.nodes.map((node) => {
        const before = loaded ? undefined : previous.find((p) => p.id === node.id);
        // A node the open problem sets cannot be removed, so React Flow must not drop it either.
        const deletable = nodeLock(problem, node.id) !== "node";
        // A node with a new id, such as a renamed one, is selected if the store says so.
        const selected = before ? before.selected : !loaded && node.id === selectedRef.current;
        return { ...node, deletable, measured: before?.measured, selected };
      }),
    );
    setEdges((previous) =>
      flow.edges.map((edge) => ({ ...edge, selected: previous.find((p) => p.id === edge.id)?.selected })),
    );
  }, [flow, loads, problem]);

  useEffect(() => {
    const view = instance.current;
    if (!view) return;
    if (fitPending.current && nodes.every((node) => node.measured)) {
      fitPending.current = false;
      void view.fitView({ ...FIT_OPTIONS, duration: 200 });
      return;
    }
    // A new node that is not fully in view brings the whole design into view, so it is never added
    // out of sight.
    const added = nodes.filter((node) => revealPending.current.includes(node.id));
    const bounds = container.current?.getBoundingClientRect();
    if (added.length === 0 || !bounds || !added.every((node) => node.measured)) return;
    revealPending.current = [];
    const outside = added.some((node) => {
      const topLeft = view.flowToScreenPosition(node.position);
      const bottomRight = view.flowToScreenPosition({
        x: node.position.x + (node.measured?.width ?? 0),
        y: node.position.y + (node.measured?.height ?? 0),
      });
      return (
        topLeft.x < bounds.left ||
        topLeft.y < bounds.top ||
        bottomRight.x > bounds.right ||
        bottomRight.y > bounds.bottom
      );
    });
    if (outside) void view.fitView({ ...FIT_OPTIONS, duration: 200 });
  }, [nodes]);

  useEffect(() => {
    // The inspector was closed: deselect the node, or it would stay highlighted, clicking it would not
    // open the inspector again, and Delete would remove it. Several selected nodes also show no
    // inspector, so they are left alone.
    if (selectedId !== undefined) return;
    setNodes((current) =>
      current.filter((node) => node.selected).length === 1
        ? current.map((node) => (node.selected ? { ...node, selected: false } : node))
        : current,
    );
  }, [selectedId]);

  // Escape clears the selection, as in other editors; the side panel goes back to the overview.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || isTyping(event.target)) return;
      const deselect = <T extends { selected?: boolean }>(items: T[]) =>
        items.some((item) => item.selected) ? items.map((item) => ({ ...item, selected: false })) : items;
      setNodes(deselect);
      setEdges(deselect);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const onNodesChange: OnNodesChange<CanvasNode> = (changes) =>
    setNodes((current) => changes.applyTo(current));
  const onEdgesChange: OnEdgesChange<CanvasEdge> = (changes) =>
    setEdges((current) => changes.applyTo(current));
  const isValidConnection: IsValidConnection<CanvasEdge> = (connection) =>
    canConnect(design, connection.source, connection.target);

  return (
    <LiveStoreContext value={live}>
      <NodeActionsContext value={actions}>
        <ReactFlow
          ref={container}
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onDragOver={(event) => {
            const types = event.dataTransfer.types;
            if (
              ![NODE_KIND_DRAG_TYPE, ANNOTATION_DRAG_TYPE, SKETCH_DRAG_TYPE].some((type) =>
                types.includes(type),
              )
            )
              return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
          }}
          onDrop={(event) => {
            const kind = event.dataTransfer.getData(NODE_KIND_DRAG_TYPE) as Node["type"];
            const annotation = event.dataTransfer.getData(ANNOTATION_DRAG_TYPE) as Annotation["kind"];
            const sketch = event.dataTransfer.getData(SKETCH_DRAG_TYPE) as SketchComponent;
            if (!editing || (!kind && !annotation && !sketch) || !instance.current) return;
            event.preventDefault();
            const point = instance.current.screenToFlowPosition({ x: event.clientX, y: event.clientY });
            const at = { x: point.x - DROP_OFFSET.x, y: point.y - DROP_OFFSET.y };
            if (kind) editing.addNode(kind, at);
            else if (sketch) editing.addAnnotation("sketch", at, sketch);
            else editing.addAnnotation(annotation, at);
          }}
          onInit={(flowInstance) => {
            instance.current = flowInstance;
          }}
          onNodeDragStop={(_event, node) => editing?.moveNode(node.id, node.position)}
          isValidConnection={isValidConnection}
          onConnect={(connection) => editing?.connect(connection.source, connection.target)}
          onDelete={({ nodes: removedNodes, edges: removedEdges }) =>
            editing?.remove(
              removedNodes.map((node) => node.id),
              removedEdges.map((edge) => edge.id),
            )
          }
          onSelectionChange={({ nodes: selectedNodes, edges: selectedEdges }) => {
            editing?.select(selectedNodes.length === 1 ? selectedNodes[0]?.id : undefined);
            editing?.selectEdge(
              selectedNodes.length === 0 && selectedEdges.length === 1 ? selectedEdges[0]?.id : undefined,
            );
          }}
          // Annotations have nothing to inspect, so clicking one leaves the side panel as it is.
          onNodeClick={(_event, node) => {
            if (node.type !== "note" && node.type !== "boundary" && node.type !== "sketch")
              editing?.inspect();
          }}
          // Selection must not lift a boundary above the components drawn inside it.
          elevateNodesOnSelect={false}
          // Links to planned components carry no traffic, so only connections have something to inspect.
          onEdgeClick={(_event, edge) => {
            if (edge.type === "traffic") editing?.inspect();
          }}
          deleteKeyCode={editing ? ["Delete", "Backspace"] : null}
          nodesDraggable={editing !== undefined}
          nodesConnectable={editing !== undefined}
          elementsSelectable={editing !== undefined}
          forceColorMode="dark"
          fitView
          fitViewOptions={FIT_OPTIONS}
          minZoom={MIN_ZOOM}
          onMoveStart={(event) => {
            // Moves without an event are fits, or the zoom buttons, which mark the view themselves.
            if (event) userMovedView.current = true;
          }}
        >
          <Background variant={BackgroundVariant.Dots} gap={32} size={1.2} />
          {/* Fitting from the controls is welcome to keep refitting; zooming by hand is not. */}
          <Controls
            showInteractive={false}
            onZoomIn={() => {
              userMovedView.current = true;
            }}
            onZoomOut={() => {
              userMovedView.current = true;
            }}
            onFitView={() => {
              userMovedView.current = false;
            }}
          />
        </ReactFlow>
      </NodeActionsContext>
    </LiveStoreContext>
  );
});
