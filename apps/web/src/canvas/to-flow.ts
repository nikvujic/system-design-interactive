import type { Design, Node as DesignNode } from "@sdi/schema";
import { type Edge, MarkerType, type Node } from "@xyflow/react";
import { layoutDesign } from "./layout";

/** What each canvas node receives: its part of the design. Live numbers come from the live store. */
export type CanvasNodeData = {
  node: DesignNode;
  /** Servers only: whether it calls a cache or database, so its box shows what waits for them. */
  fetchesData?: boolean;
};

export type CanvasNode = Node<CanvasNodeData, DesignNode["type"]>;

/** What each connection receives: its index in `design.edges`, to look up its live traffic. */
export type TrafficEdgeData = {
  index: number;
  /**
   * Where along the connection its label sits, from 0 (source) to 1 (target). Labels move away from
   * an end that several connections share, so they do not stack where the connections meet.
   */
  labelAt: number;
};

/**
 * Where a connection's label goes: toward the target when its source fans out to several nodes,
 * toward the source when its target collects several connections, otherwise in the middle.
 */
export function labelPosition(sourceFansOut: boolean, targetFansIn: boolean): number {
  if (sourceFansOut && !targetFansIn) return 0.62;
  if (targetFansIn && !sourceFansOut) return 0.38;
  return 0.5;
}

export type CanvasEdge = Edge<TrafficEdgeData, "traffic">;

/**
 * Converts a design into the nodes and edges React Flow draws. It depends on the design only, so
 * the objects stay the same while a simulation runs and React Flow does not rebuild or re-measure them.
 * The node's `type` selects its component, so each design node type has its own look.
 */
export function toFlow(design: Design): { nodes: CanvasNode[]; edges: CanvasEdge[] } {
  const positions = layoutDesign(design);
  const nodes = design.nodes.map(
    (node): CanvasNode => ({
      id: node.id,
      type: node.type,
      position: positions.get(node.id) ?? { x: 0, y: 0 },
      data:
        node.type === "server"
          ? { node, fetchesData: design.edges.some((edge) => edge.from === node.id) }
          : { node },
    }),
  );
  const count = (key: "from" | "to", id: string) => design.edges.filter((e) => e[key] === id).length;
  const edges = design.edges.map(
    (edge, index): CanvasEdge => ({
      id: `${edge.from}->${edge.to}`,
      source: edge.from,
      target: edge.to,
      type: "traffic",
      data: { index, labelAt: labelPosition(count("from", edge.from) > 1, count("to", edge.to) > 1) },
      markerEnd: { type: MarkerType.ArrowClosed },
    }),
  );
  return { nodes, edges };
}
