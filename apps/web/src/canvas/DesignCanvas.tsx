import type { Design } from "@sdi/schema";
import { Background, Controls, type EdgeTypes, type OnNodesChange, ReactFlow } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { memo, useEffect, useMemo, useState } from "react";
import { type LiveStore, LiveStoreContext } from "./live-store";
import { nodeTypes } from "./nodes";
import { TrafficEdge } from "./TrafficEdge";
import { type CanvasNode, toFlow } from "./to-flow";

const edgeTypes = { traffic: TrafficEdge } satisfies EdgeTypes;

/**
 * Draws a design as boxes and connections, with live numbers on each node and moving dashes for the
 * traffic on each connection. Nodes can be dragged; where one is dropped is reported with `onMoveNode`.
 *
 * Its props change only when the design changes. Live updates reach the nodes and connections through
 * the live store, so a metrics update re-renders them alone, not the canvas.
 */
export const DesignCanvas = memo(function DesignCanvas({
  design,
  live,
  onMoveNode,
}: {
  design: Design;
  live: LiveStore;
  onMoveNode: (id: string, position: { x: number; y: number }) => void;
}) {
  const flow = useMemo(() => toFlow(design), [design]);
  // React Flow's own copy of the nodes: it moves them while dragging and records their measured
  // size. The design is only updated when a drag ends.
  const [nodes, setNodes] = useState<CanvasNode[]>(flow.nodes);
  useEffect(() => {
    // The design changed: take its nodes, keeping each node's measured size so nothing flickers
    // while React Flow measures again.
    setNodes((previous) =>
      flow.nodes.map((node) => ({ ...node, measured: previous.find((p) => p.id === node.id)?.measured })),
    );
  }, [flow]);
  const onNodesChange: OnNodesChange<CanvasNode> = (changes) =>
    setNodes((current) => changes.applyTo(current));

  return (
    <LiveStoreContext value={live}>
      <ReactFlow
        nodes={nodes}
        edges={flow.edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onNodeDragStop={(_event, node) => onMoveNode(node.id, node.position)}
        nodesConnectable={false}
        elementsSelectable={false}
        fitView
      >
        <Background />
        <Controls showInteractive={false} />
      </ReactFlow>
    </LiveStoreContext>
  );
});
