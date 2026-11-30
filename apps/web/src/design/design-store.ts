import type { Design, Node } from "@sdi/schema";
import { create } from "zustand";
import { COLUMN_WIDTH, layoutDesign, ROW_HEIGHT } from "../canvas/layout";
import { twoServers } from "../examples";

export type NodeKind = Node["type"];

/**
 * Settings a newly added node starts with. These are initial estimates for a small web service,
 * not sourced values; the user adjusts them per design.
 */
const NEW_NODE: { [K in NodeKind]: (id: string) => Extract<Node, { type: K }> } = {
  clients: (id) => ({ id, type: "clients", requestsPerSecond: 1000 }),
  load_balancer: (id) => ({ id, type: "load_balancer", algorithm: "round_robin" }),
  server: (id) => ({
    id,
    type: "server",
    cores: 4,
    queueCapacity: 100,
    serviceTime: { kind: "lognormal", medianMs: 2, p99Ms: 8 },
  }),
};

const ID_PREFIX: Record<NodeKind, string> = { clients: "clients", load_balancer: "lb", server: "server" };

/** The first free id like `server-3` for a new node of this kind. */
export function nextNodeId(design: Design, kind: NodeKind): string {
  const taken = new Set(design.nodes.map((node) => node.id));
  for (let i = 1; ; i++) {
    const id = `${ID_PREFIX[kind]}-${i}`;
    if (!taken.has(id)) return id;
  }
}

/**
 * Whether a new connection from `from` to `to` could ever be part of a valid design: not to itself,
 * not into clients, not out of a server, not a second connection between the same nodes, and not
 * one that closes a loop. Other rules (such as clients needing exactly one connection) are reported
 * by `parseDesign` instead, since the design may be half-built while editing.
 */
export function canConnect(design: Design, from: string, to: string): boolean {
  if (from === to) return false;
  const kind = (id: string) => design.nodes.find((node) => node.id === id)?.type;
  if (kind(to) === undefined || kind(to) === "clients" || kind(from) === "server") return false;
  if (design.edges.some((edge) => edge.from === from && edge.to === to)) return false;
  // A loop would form if `from` can already be reached from `to`.
  const seen = new Set<string>();
  const stack = [to];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (id === from) return false;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const edge of design.edges) if (edge.from === id) stack.push(edge.to);
  }
  return true;
}

export interface DesignState {
  /**
   * The design being edited. Every field is valid, but while editing it may break the graph rules
   * (for example a server not connected yet); `parseDesign` says whether it can run.
   */
  design: Design;
  /** Saves where a node sits on the canvas. Positions are whole canvas units. */
  moveNode(id: string, position: { x: number; y: number }): void;
  /** Adds a node with starting settings, right of the current design. Returns its id. */
  addNode(kind: NodeKind): string;
  /** Replaces a node's settings (same id and type), keeping its position. */
  updateNode(node: Node): void;
  /** Connects two nodes, unless they are connected already. */
  connect(from: string, to: string): void;
  /** Removes nodes (with their connections) and connections, by node id and `from->to` key. */
  remove(nodeIds: readonly string[], edgeKeys: readonly string[]): void;
  /** Replaces the whole design, for example when loading one. */
  setDesign(design: Design): void;
  /** The node shown in the inspector, if one is selected. */
  selectedId: string | undefined;
  select(nodeId: string | undefined): void;
}

/** The design being edited, shared by the canvas, the palette, the controls and (later) saving. */
export const useDesignStore = create<DesignState>()((set, get) => ({
  design: twoServers,

  moveNode: (id, position) =>
    set(({ design }) => ({
      design: {
        ...design,
        nodes: design.nodes.map((node) =>
          node.id === id
            ? { ...node, position: { x: Math.round(position.x), y: Math.round(position.y) } }
            : node,
        ),
      },
    })),

  addNode: (kind) => {
    const { design } = get();
    const id = nextNodeId(design, kind);
    // Save the current layout first, so existing nodes stay where they are shown.
    const positions = layoutDesign(design);
    const nodes = design.nodes.map((node) => ({
      ...node,
      position: positions.get(node.id) ?? { x: 0, y: 0 },
    }));
    const x = Math.max(0, ...nodes.map((node) => node.position.x)) + COLUMN_WIDTH;
    let y = 0;
    while (nodes.some((node) => Math.abs(node.position.x - x) < 50 && Math.abs(node.position.y - y) < 50)) {
      y += ROW_HEIGHT;
    }
    set({ design: { ...design, nodes: [...nodes, { ...NEW_NODE[kind](id), position: { x, y } }] } });
    return id;
  },

  updateNode: (updated) =>
    set(({ design }) => ({
      design: {
        ...design,
        nodes: design.nodes.map((node) =>
          node.id === updated.id ? { ...updated, position: node.position } : node,
        ),
      },
    })),

  connect: (from, to) =>
    set(({ design }) =>
      design.edges.some((edge) => edge.from === from && edge.to === to)
        ? { design }
        : { design: { ...design, edges: [...design.edges, { from, to }] } },
    ),

  remove: (nodeIds, edgeKeys) =>
    set(({ design }) => {
      const nodes = new Set(nodeIds);
      const edges = new Set(edgeKeys);
      return {
        design: {
          ...design,
          nodes: design.nodes.filter((node) => !nodes.has(node.id)),
          edges: design.edges.filter(
            (edge) => !nodes.has(edge.from) && !nodes.has(edge.to) && !edges.has(`${edge.from}->${edge.to}`),
          ),
        },
      };
    }),

  setDesign: (design) => set({ design }),

  selectedId: undefined,
  select: (nodeId) => set({ selectedId: nodeId }),
}));
