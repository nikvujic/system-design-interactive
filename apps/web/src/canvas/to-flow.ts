import {
  type Annotation,
  type Design,
  type Node as DesignNode,
  type Location,
  nodePlaces,
} from "@sdi/schema";
import { type Edge, MarkerType, type Node } from "@xyflow/react";
import { layoutDesign } from "./layout";

/** What each canvas node receives: its part of the design. Live numbers come from the live store. */
export type CanvasNodeData = {
  node: DesignNode;
  /**
   * Where it runs: its own location, or the one it gets from what sends to it. For users, where they are.
   */
  place: Location;
  /** Databases only: the database this one is a copy of, if it is one. */
  copyOf?: string;
  /** Servers only: whether it calls a cache or database, so its box shows what waits for them. */
  fetchesData?: boolean;
};

/** A component of the design, drawn as a card. */
export type ComponentNode = Node<CanvasNodeData, DesignNode["type"]>;
/** A note or boundary, drawn only to explain the design. */
export type AnnotationNode = Node<{ annotation: Annotation }, Annotation["kind"]>;
export type CanvasNode = ComponentNode | AnnotationNode;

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

export type TrafficCanvasEdge = Edge<TrafficEdgeData, "traffic">;
/** A drawn link to or from a planned component, which carries no simulated traffic. */
export type LinkCanvasEdge = Edge<{ label?: string }, "link">;
export type CanvasEdge = TrafficCanvasEdge | LinkCanvasEdge;

/**
 * Converts a design into the nodes and edges React Flow draws. It depends on the design only, so
 * the objects stay the same while a simulation runs and React Flow does not rebuild or re-measure them.
 * The node's `type` selects its component, so each design node type has its own look.
 */
export function toFlow(design: Design): { nodes: CanvasNode[]; edges: CanvasEdge[] } {
  const positions = layoutDesign(design);
  // Boundaries go first and behind everything, so components drawn inside them stay clickable.
  const annotations = [...design.annotations]
    .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "boundary" ? -1 : 1))
    .map(
      (annotation): AnnotationNode => ({
        id: annotation.id,
        type: annotation.kind,
        position: annotation.position,
        data: { annotation },
        ...(annotation.kind === "boundary" && {
          width: annotation.size.width,
          height: annotation.size.height,
          zIndex: -1,
        }),
      }),
    );
  const places = nodePlaces(design);
  const placeOf = (node: DesignNode): Location =>
    node.type === "clients" ? node.location : (places.get(node.id) ?? "none");
  const copyOf = (id: string) => {
    const primary = design.edges.find(
      (edge) => edge.to === id && design.nodes.find((n) => n.id === edge.from)?.type === "database",
    );
    return primary ? { copyOf: primary.from } : {};
  };
  const components = design.nodes.map(
    (node): ComponentNode => ({
      id: node.id,
      type: node.type,
      position: positions.get(node.id) ?? { x: 0, y: 0 },
      data:
        node.type === "server"
          ? { node, place: placeOf(node), fetchesData: design.edges.some((edge) => edge.from === node.id) }
          : node.type === "database"
            ? { node, place: placeOf(node), ...copyOf(node.id) }
            : { node, place: placeOf(node) },
    }),
  );
  const nodes: CanvasNode[] = [...annotations, ...components];
  const count = (key: "from" | "to", id: string) => design.edges.filter((e) => e[key] === id).length;
  const traffic = design.edges.map(
    (edge, index): TrafficCanvasEdge => ({
      id: `${edge.from}->${edge.to}`,
      source: edge.from,
      target: edge.to,
      type: "traffic",
      data: { index, labelAt: labelPosition(count("from", edge.from) > 1, count("to", edge.to) > 1) },
      markerEnd: { type: MarkerType.ArrowClosed },
    }),
  );
  const links = design.links.map(
    (link): LinkCanvasEdge => ({
      id: `${link.from}->${link.to}`,
      source: link.from,
      target: link.to,
      type: "link",
      data: link.label ? { label: link.label } : {},
      markerEnd: { type: MarkerType.ArrowClosed },
    }),
  );
  return { nodes, edges: [...traffic, ...links] };
}
