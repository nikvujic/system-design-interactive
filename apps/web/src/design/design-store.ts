import {
  type Annotation,
  canSendTo,
  DESIGN_SCHEMA_VERSION,
  type Design,
  type Node,
  NodeIdSchema,
  parseDraftDesign,
  type SketchComponent,
  type Target,
} from "@sdi/schema";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { COLUMN_WIDTH, layoutDesign, ROW_HEIGHT } from "../canvas/layout";
import { twoServers } from "../examples";
import { SKETCH_KIND, sketchIdPrefix } from "./sketch-kinds";

export type NodeKind = Node["type"];

/**
 * Settings a newly added node starts with. These are initial estimates for a small web service,
 * not sourced values; the user adjusts them per design.
 */
const NEW_NODE: { [K in NodeKind]: (id: string) => Extract<Node, { type: K }> } = {
  clients: (id) => ({
    id,
    type: "clients",
    requestsPerSecond: 1000,
    dataItems: 100_000,
    popularitySkew: 1,
    writeShare: 0.1,
    searchShare: 0,
    retries: 0,
    retryDelayMs: 100,
    retryBackoff: "fixed",
    networkRoundTripMs: 0,
    timeoutMs: 0,
    location: "none",
    lateShare: 0,
    lateBySeconds: 10,
  }),
  load_balancer: (id) => ({
    id,
    type: "load_balancer",
    algorithm: "round_robin",
    healthCheckIntervalMs: 0,
    unhealthyAfter: 2,
    ejectAfterErrors: 0,
    ejectForSeconds: 10,
    location: "none",
    dnsWeight: 1,
  }),
  server: (id) => ({
    id,
    type: "server",
    cores: 4,
    queueCapacity: 100,
    maxInProgress: 0,
    serviceTime: { kind: "lognormal", medianMs: 2, p99Ms: 8 },
    location: "none",
    dnsWeight: 1,
    zone: "none",
  }),
  function: (id) => ({
    id,
    type: "function",
    serviceTime: { kind: "lognormal", medianMs: 20, p99Ms: 80 },
    maxConcurrency: 1000,
    coldStartMs: 500,
    keepWarmSeconds: 300,
    alwaysWarm: 0,
    location: "none",
  }),
  stream: (id) => ({ id, type: "stream", partitions: 4 }),
  dns: (id) => ({
    id,
    type: "dns",
    routing: "failover",
    healthCheckIntervalMs: 10_000,
    unhealthyAfter: 3,
    ttlSeconds: 300,
  }),
  server_group: (id) => ({
    id,
    type: "server_group",
    cores: 4,
    queueCapacity: 100,
    serviceTime: { kind: "lognormal", medianMs: 2, p99Ms: 8 },
    minServers: 2,
    maxServers: 10,
    targetUtilization: 0.6,
    bootSeconds: 90,
    location: "none",
    dnsWeight: 1,
  }),
  database: (id) => ({
    id,
    type: "database",
    cores: 4,
    maxConnections: 200,
    readReplicas: 0,
    shards: 1,
    readTime: { kind: "lognormal", medianMs: 0.5, p99Ms: 2.5 },
    writeTime: { kind: "lognormal", medianMs: 2, p99Ms: 6 },
    searchTime: { kind: "lognormal", medianMs: 40, p99Ms: 150 },
    rowLockMs: 0,
    rowsPerItem: 1,
    location: "none",
    replication: "asynchronous",
    takeOverAfterSeconds: 0,
  }),
  search_index: (id) => ({
    id,
    type: "search_index",
    shards: 2,
    copies: 1,
    cores: 2,
    maxConnections: 100,
    searchTime: { kind: "lognormal", medianMs: 10, p99Ms: 40 },
    indexTime: { kind: "lognormal", medianMs: 4, p99Ms: 15 },
    location: "none",
  }),
  nosql_database: (id) => ({
    id,
    type: "nosql_database",
    machines: 3,
    copies: 3,
    cores: 2,
    maxConnections: 200,
    readConsistency: "quorum",
    writeConsistency: "quorum",
    readTime: { kind: "lognormal", medianMs: 1, p99Ms: 5 },
    writeTime: { kind: "lognormal", medianMs: 1, p99Ms: 5 },
    location: "none",
  }),
  queue: (id) => ({ id, type: "queue", maxDepth: 100_000, retries: 0, retryDelayMs: 1000 }),
  worker: (id) => ({
    id,
    type: "worker",
    cores: 2,
    serviceTime: { kind: "lognormal", medianMs: 20, p99Ms: 80 },
    windowSeconds: 0,
    waitForLateSeconds: 0,
    runEverySeconds: 0,
    startupSeconds: 30,
  }),
  cache: (id) => ({
    id,
    type: "cache",
    capacityItems: 10_000,
    maxConnections: 10_000,
    lookupTime: { kind: "constant", ms: 0.01 },
    ttlSeconds: 0,
    onMiss: "every_request_fetches",
    location: "none",
  }),
  cdn: (id) => ({
    id,
    type: "cdn",
    edgeRoundTripMs: 15,
    cacheableShare: 0.8,
    capacityItems: 10_000,
    ttlSeconds: 3600,
  }),
  api_gateway: (id) => ({
    id,
    type: "api_gateway",
    rateLimitPerSecond: 0,
    burst: 100,
    overheadMs: 1,
    location: "none",
    dnsWeight: 1,
  }),
  external_service: (id) => ({
    id,
    type: "external_service",
    responseTime: { kind: "lognormal", medianMs: 150, p99Ms: 800 },
    rateLimitPerSecond: 0,
    failureShare: 0,
    timeoutMs: 0,
    onFailure: "fail_request",
    breakerFailures: 0,
    breakerOpenMs: 5000,
    location: "none",
  }),
  object_storage: (id) => ({
    id,
    type: "object_storage",
    responseTime: { kind: "lognormal", medianMs: 30, p99Ms: 100 },
  }),
};

/** Whether the design has the connection with this `from->to` key. */
/** Whether `id` is a planned component, which links instead of connecting. */
function isSketch(design: Design, id: string): boolean {
  return design.annotations.some((annotation) => annotation.kind === "sketch" && annotation.id === id);
}

function hasEdge(design: Design, key: string | undefined): boolean {
  return key !== undefined && design.edges.some((edge) => `${edge.from}->${edge.to}` === key);
}

/** About how much room a component's card takes on the canvas, for placing annotations around it. */
const CARD = { width: 220, height: 100 };

/** The sizes a saved design allows for a boundary (see `AnnotationSchema`). */
export const BOUNDARY_SIZE = { minWidth: 60, minHeight: 40, max: 10_000 } as const;

/** A boundary with its size brought within what a saved design allows; notes are unchanged. */
function withinLimits(annotation: Annotation): Annotation {
  if (annotation.kind !== "boundary") return annotation;
  const clamp = (value: number, min: number) => Math.round(Math.min(BOUNDARY_SIZE.max, Math.max(min, value)));
  return {
    ...annotation,
    size: {
      width: clamp(annotation.size.width, BOUNDARY_SIZE.minWidth),
      height: clamp(annotation.size.height, BOUNDARY_SIZE.minHeight),
    },
  };
}

/**
 * A new note or boundary. At `position` if given; otherwise a boundary surrounds the whole design (the
 * usual intent: "these components are one region") and a note goes below it, under any earlier notes.
 */
function newAnnotation(
  design: Design,
  kind: Annotation["kind"],
  id: string,
  position?: { x: number; y: number },
  sketch: SketchComponent = "cdn",
): Annotation {
  const placed = [...layoutDesign(design).values()];
  const left = Math.min(0, ...placed.map((p) => p.x));
  const top = Math.min(0, ...placed.map((p) => p.y));
  const right = Math.max(CARD.width, ...placed.map((p) => p.x + CARD.width));
  const bottom = Math.max(CARD.height, ...placed.map((p) => p.y + CARD.height));
  const at = (x: number, y: number) => ({ x: Math.round(x), y: Math.round(y) });
  if (kind === "boundary") {
    // Dropped somewhere: a modest box there. Otherwise: around the whole design.
    if (position)
      return {
        id,
        kind,
        label: "Boundary",
        position: at(position.x, position.y),
        size: { width: 320, height: 200 },
      };
    const pad = 40;
    return withinLimits({
      id,
      kind,
      label: "Boundary",
      position: at(left - pad, top - pad - 20),
      size: { width: right - left + 2 * pad, height: bottom - top + 2 * pad + 20 },
    });
  }
  if (kind === "sketch") {
    const label = SKETCH_KIND[sketch].label;
    if (position) return { id, kind, component: sketch, label, position: at(position.x, position.y) };
    // Without a position, planned components go in a column to the right of the design, one column
    // past where the next component added by click would go.
    const x = right - CARD.width + 2 * COLUMN_WIDTH;
    let y = top;
    while (design.annotations.some((a) => a.kind === "sketch" && a.position.x === x && a.position.y === y))
      y += CARD.height + 30;
    return { id, kind, component: sketch, label, position: at(x, y) };
  }
  if (position) return { id, kind, text: "", position: at(position.x, position.y) };
  let y = bottom + 80;
  while (design.annotations.some((a) => a.kind === "note" && a.position.x === left && a.position.y === y))
    y += 90;
  return { id, kind, text: "", position: at(left, y) };
}

/** A new node of this kind with its starting settings. */
export function startingNode(kind: NodeKind, id: string): Node {
  return NEW_NODE[kind](id);
}

const ID_PREFIX: Record<NodeKind, string> = {
  clients: "clients",
  load_balancer: "lb",
  server: "server",
  server_group: "group",
  function: "fn",
  stream: "stream",
  dns: "dns",
  database: "db",
  nosql_database: "nosql",
  search_index: "search",
  cache: "cache",
  queue: "queue",
  worker: "worker",
  cdn: "cdn",
  object_storage: "storage",
  api_gateway: "gateway",
  external_service: "provider",
};

/** The first free id like `server-3` for a new node of this kind. */
export function nextNodeId(design: Design, kind: NodeKind): string {
  return freeId(design, ID_PREFIX[kind]);
}

/** Ids are at most this long (the design schema's limit). */
const MAX_ID_LENGTH = 64;

/** The first id like `prefix-3` that no node or annotation uses, shortening the prefix to fit. */
function freeId(design: Design, prefix: string): string {
  const taken = new Set([...design.nodes, ...design.annotations].map((item) => item.id));
  for (let i = 1; ; i++) {
    const suffix = `-${i}`;
    const id = `${prefix.slice(0, MAX_ID_LENGTH - suffix.length)}${suffix}`;
    if (!taken.has(id)) return id;
  }
}

/**
 * Whether a new connection from `from` to `to` could ever be part of a valid design: between node
 * types that can call each other (`canSendTo`), not to itself, not a second connection between the
 * same nodes, and not one that closes a loop. Other rules (such as clients needing exactly one connection) are reported
 * by `parseDesign` instead, since the design may be half-built while editing.
 */
export function canConnect(design: Design, from: string, to: string): boolean {
  if (from === to) return false;
  // A planned component links to components and other planned components, once per pair.
  if (isSketch(design, from) || isSketch(design, to)) {
    const exists = (id: string) => isSketch(design, id) || design.nodes.some((node) => node.id === id);
    return exists(from) && exists(to) && !design.links.some((link) => link.from === from && link.to === to);
  }
  const kind = (id: string) => design.nodes.find((node) => node.id === id)?.type;
  const fromKind = kind(from);
  const toKind = kind(to);
  if (!fromKind || !toKind || !canSendTo(fromKind, toKind)) return false;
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
  /**
   * Adds a node with starting settings at `position` (such as where it was dropped), or right of the
   * current design without one; `settings` replace some of the starting ones. Returns its id.
   */
  addNode(kind: NodeKind, position?: { x: number; y: number }, settings?: Partial<Node>): string;
  /**
   * Replaces a node's settings (same id and type), keeping its position. Consecutive edits with the
   * same `group`, such as the values applied while one field is being typed in, are one undo step.
   */
  updateNode(node: Node, group?: string): void;
  /**
   * Adds a note, a boundary or a planned component (`sketch` says which) at `position`, or next to
   * the current design without one. Returns its id. Annotations are moved with `moveNode` and
   * removed with `remove`, like components.
   */
  addAnnotation(
    kind: Annotation["kind"],
    position?: { x: number; y: number },
    sketch?: SketchComponent,
  ): string;
  /** Replaces an annotation (same id), such as its text, label or size. */
  updateAnnotation(annotation: Annotation): void;
  /** Connects two nodes, unless they are connected already. */
  connect(from: string, to: string): void;
  /**
   * Adds a copy of a node with the same settings, below it, connected to and from the same nodes,
   * as one undo step. Returns the copy's id.
   */
  duplicateNode(id: string): string | undefined;
  /** Sets the label of the link with this `from->to` key; an empty label removes it. */
  labelLink(linkKey: string, label: string): void;
  /** Sets the targets the design is checked against in the Sandbox, as one undo step; none removes them. */
  setTargets(targets: Target[]): void;
  /**
   * Gives a node a new id, in its connections, links and the selection too, as one undo step.
   * Returns why the name cannot be used, if it cannot: not a valid id, or already taken.
   */
  renameNode(id: string, newId: string): string | undefined;
  /** Removes nodes (with their connections) and connections, by node id and `from->to` key. */
  remove(nodeIds: readonly string[], edgeKeys: readonly string[]): void;
  /** Replaces the whole design, for example when loading one. Can be undone like any edit. */
  setDesign(design: Design): void;
  /**
   * Shows a different design, such as another problem's, with a fresh undo history: undo never steps
   * back into the design that was open before.
   */
  replaceDesign(design: Design): void;
  /** Counts whole-design replacements, so the canvas can fit the new design into view. */
  loads: number;
  /** Earlier designs, oldest first; `undo` goes back to the last one. */
  past: Design[];
  /** Designs undone, the next one to redo last. Cleared by any new edit. */
  future: Design[];
  undo(): void;
  redo(): void;
  /** The node shown in the inspector, if one is selected. */
  selectedId: string | undefined;
  select(nodeId: string | undefined): void;
  /** The connection shown in the side panel, by its `from->to` key, when no node is selected. */
  selectedEdge: string | undefined;
  selectEdge(edgeKey: string | undefined): void;
}

/** How many edits can be undone. Older ones are dropped. */
export const HISTORY_LIMIT = 100;

/**
 * The design in data saved by the store, or `undefined` if there is none or it is not a valid
 * design. Saved data comes from outside the program, so it is checked, and upgraded from an older
 * format, like an imported file.
 */
export function restoreDesign(saved: unknown): Design | undefined {
  const parsed = parseDraftDesign((saved as { design?: unknown } | undefined)?.design);
  return parsed.ok ? parsed.design : undefined;
}

/** Browser storage key of the autosaved design. */
export const STORAGE_KEY = "sdi.design";

/**
 * The design being edited, shared by the canvas, the palette, the inspector and the controls.
 * It is saved in the browser's local storage on every change and restored on the next visit; a
 * saved design that no longer passes the draft check is ignored and the example loads instead.
 *
 * Undo and redo keep whole designs rather than a list of edits to reverse. Designs are small and
 * every edit already makes a new design object (unchanged nodes are shared, not copied), so keeping
 * the previous one is cheap, and no edit needs its own "reverse" code. The history is not saved.
 */
export const useDesignStore = create<DesignState>()(
  persist(
    (set, get) => {
      /** The group of the last edit, while no other edit, undo or load has happened since. */
      let lastGroup: string | undefined;
      /**
       * Makes `next` the design and records the current one for undo. An edit that changes nothing
       * returns the same design object, which records nothing. An edit in the same group as the one
       * before replaces that one's result, so undo goes back to before the whole group.
       */
      const commit = (next: Design, group?: string) => {
        const { design, past } = get();
        if (next === design) return;
        const merge = group !== undefined && group === lastGroup && past.length > 0;
        lastGroup = group;
        set({ design: next, past: merge ? past : [...past, design].slice(-HISTORY_LIMIT), future: [] });
      };
      /** Shows a design from the history, dropping the selection if its node or connection is not in it. */
      const restore = (design: Design, past: Design[], future: Design[]) => {
        lastGroup = undefined;
        const { selectedId, selectedEdge } = get();
        set({
          design,
          past,
          future,
          selectedId: design.nodes.some((node) => node.id === selectedId) ? selectedId : undefined,
          selectedEdge: hasEdge(design, selectedEdge) ? selectedEdge : undefined,
        });
      };

      return {
        design: twoServers,
        past: [],
        future: [],

        moveNode: (id, position) => {
          const { design } = get();
          const rounded = { x: Math.round(position.x), y: Math.round(position.y) };
          const annotation = design.annotations.find((a) => a.id === id);
          if (annotation) {
            if (annotation.position.x === rounded.x && annotation.position.y === rounded.y) return;
            commit({
              ...design,
              annotations: design.annotations.map((a) => (a.id === id ? { ...a, position: rounded } : a)),
            });
            return;
          }
          const node = design.nodes.find((n) => n.id === id);
          if (!node || (node.position?.x === rounded.x && node.position?.y === rounded.y)) return;
          commit({
            ...design,
            nodes: design.nodes.map((n) => (n.id === id ? { ...n, position: rounded } : n)),
          });
        },

        addNode: (kind, position, settings) => {
          const { design } = get();
          const id = nextNodeId(design, kind);
          // Save the current layout first, so existing nodes stay where they are shown.
          const positions = layoutDesign(design);
          const nodes = design.nodes.map((node) => ({
            ...node,
            position: positions.get(node.id) ?? { x: 0, y: 0 },
          }));
          const place = () => {
            if (position) return { x: Math.round(position.x), y: Math.round(position.y) };
            const x = Math.max(0, ...nodes.map((node) => node.position.x)) + COLUMN_WIDTH;
            // Planned components sit on the canvas too, so a new card steps around them as well.
            const taken = [
              ...nodes.map((node) => node.position),
              ...design.annotations.flatMap((a) => (a.kind === "sketch" ? [a.position] : [])),
            ];
            let y = 0;
            while (taken.some((p) => Math.abs(p.x - x) < 50 && Math.abs(p.y - y) < 50)) {
              y += ROW_HEIGHT;
            }
            return { x, y };
          };
          const node = { ...NEW_NODE[kind](id), ...settings, id, type: kind, position: place() } as Node;
          commit({ ...design, nodes: [...nodes, node] });
          return id;
        },

        updateNode: (updated, group) => {
          const { design } = get();
          commit(
            {
              ...design,
              nodes: design.nodes.map((node) =>
                node.id === updated.id ? { ...updated, position: node.position } : node,
              ),
            },
            group,
          );
        },

        addAnnotation: (kind, position, sketch) => {
          const { design } = get();
          const prefix = kind === "sketch" ? sketchIdPrefix(sketch ?? "cdn") : kind;
          const annotation = newAnnotation(design, kind, freeId(design, prefix), position, sketch);
          commit({ ...design, annotations: [...design.annotations, annotation] });
          return annotation.id;
        },

        updateAnnotation: (edited) => {
          const { design } = get();
          const current = design.annotations.find((a) => a.id === edited.id);
          const updated = withinLimits(edited);
          // An edit that changes nothing (or arrives for a removed annotation) adds no undo step.
          if (!current || JSON.stringify(current) === JSON.stringify(updated)) return;
          commit({
            ...design,
            annotations: design.annotations.map((a) => (a.id === updated.id ? updated : a)),
          });
        },

        connect: (from, to) => {
          const { design } = get();
          if (isSketch(design, from) || isSketch(design, to)) {
            if (canConnect(design, from, to)) commit({ ...design, links: [...design.links, { from, to }] });
            return;
          }
          if (design.edges.some((edge) => edge.from === from && edge.to === to)) return;
          commit({ ...design, edges: [...design.edges, { from, to }] });
        },

        duplicateNode: (id) => {
          const { design } = get();
          const original = design.nodes.find((node) => node.id === id);
          if (!original) return undefined;
          const copyId = freeId(design, id.replace(/-\d+$/, ""));
          // Save the current layout first, so existing nodes stay where they are shown.
          const positions = layoutDesign(design);
          const nodes = design.nodes.map((node) => ({
            ...node,
            position: positions.get(node.id) ?? { x: 0, y: 0 },
          }));
          const from = positions.get(id) ?? { x: 0, y: 0 };
          const taken = [
            ...nodes.map((node) => node.position),
            ...design.annotations.flatMap((a) => (a.kind === "sketch" ? [a.position] : [])),
          ];
          let y = from.y + ROW_HEIGHT;
          while (taken.some((p) => Math.abs(p.x - from.x) < 50 && Math.abs(p.y - y) < 50)) y += ROW_HEIGHT;
          let next: Design = {
            ...design,
            nodes: [...nodes, { ...original, id: copyId, position: { x: from.x, y } }],
          };
          // The same connections as the original, where the design rules allow them.
          for (const edge of design.edges) {
            const other = design.nodes.find((node) => node.id === (edge.to === id ? edge.from : edge.to));
            // Clients send along exactly one connection, and servers, server groups, functions and workers
            // use at most one database, search index, cache, queue, stream and external service: the other end
            // already uses the original, so it keeps that.
            if (other?.type === "clients") continue;
            const oneEach = [
              "database",
              "nosql_database",
              "search_index",
              "cache",
              "queue",
              "stream",
              "external_service",
            ].includes(original.type);
            const caller = ["server", "server_group", "function", "worker"].includes(other?.type ?? "");
            if (oneEach && caller) continue;
            // A search index is fed by one database, and a database feeds one index.
            const feeds = (type: string | undefined) => type === "database" || type === "nosql_database";
            if (original.type === "search_index" && feeds(other?.type)) continue;
            if (feeds(original.type) && other?.type === "search_index") continue;
            // A copy of a database has one source, which stays the original.
            if (original.type === "database" && other?.type === "database" && edge.from === id) continue;
            const copied =
              edge.to === id
                ? { from: edge.from, to: copyId }
                : edge.from === id
                  ? { from: copyId, to: edge.to }
                  : undefined;
            if (copied && canConnect(next, copied.from, copied.to))
              next = { ...next, edges: [...next.edges, copied] };
          }
          commit(next);
          return copyId;
        },

        labelLink: (linkKey, label) => {
          const { design } = get();
          const text = label.trim().slice(0, 40);
          const link = design.links.find((l) => `${l.from}->${l.to}` === linkKey);
          if (!link || (link.label ?? "") === text) return;
          const { label: _old, ...plain } = link;
          commit({
            ...design,
            links: design.links.map((l) => (l === link ? (text ? { ...plain, label: text } : plain) : l)),
          });
        },

        setTargets: (targets) => {
          const { design } = get();
          const { targets: _old, ...rest } = design;
          if (JSON.stringify(design.targets ?? []) === JSON.stringify(targets)) return;
          commit(targets.length > 0 ? { ...rest, targets } : rest);
        },

        renameNode: (id, newId) => {
          const { design, selectedId, selectedEdge } = get();
          if (newId === id) return undefined;
          const valid = NodeIdSchema.safeParse(newId);
          if (!valid.success) return valid.error.issues[0]?.message ?? "Not a valid name";
          if (design.nodes.some((n) => n.id === newId) || design.annotations.some((a) => a.id === newId)) {
            return `"${newId}" is already used by another component`;
          }
          const renamed = (other: string) => (other === id ? newId : other);
          commit({
            ...design,
            nodes: design.nodes.map((n) => (n.id === id ? { ...n, id: newId } : n)),
            edges: design.edges.map((e) => ({ ...e, from: renamed(e.from), to: renamed(e.to) })),
            links: design.links.map((l) => ({ ...l, from: renamed(l.from), to: renamed(l.to) })),
          });
          const [from, to] = selectedEdge?.split("->") ?? [];
          set({
            selectedId: selectedId === id ? newId : selectedId,
            selectedEdge:
              from !== undefined && to !== undefined ? `${renamed(from)}->${renamed(to)}` : selectedEdge,
          });
          return undefined;
        },

        remove: (nodeIds, edgeKeys) => {
          const { design } = get();
          const nodes = new Set(nodeIds);
          const edges = new Set(edgeKeys);
          const next = {
            ...design,
            annotations: design.annotations.filter((annotation) => !nodes.has(annotation.id)),
            nodes: design.nodes.filter((node) => !nodes.has(node.id)),
            edges: design.edges.filter(
              (edge) =>
                !nodes.has(edge.from) && !nodes.has(edge.to) && !edges.has(`${edge.from}->${edge.to}`),
            ),
            links: design.links.filter(
              (link) =>
                !nodes.has(link.from) && !nodes.has(link.to) && !edges.has(`${link.from}->${link.to}`),
            ),
          };
          const removedSomething =
            next.links.length !== design.links.length ||
            next.nodes.length !== design.nodes.length ||
            next.edges.length !== design.edges.length ||
            next.annotations.length !== design.annotations.length;
          if (removedSomething) commit(next);
          if (!hasEdge(next, get().selectedEdge)) set({ selectedEdge: undefined });
        },

        setDesign: (design) => {
          // Loading the design already shown changes nothing, so the view is not fitted again.
          const changed = design !== get().design;
          commit(design);
          set((state) => ({
            selectedId: undefined,
            selectedEdge: undefined,
            loads: changed ? state.loads + 1 : state.loads,
          }));
        },
        replaceDesign: (design) => {
          lastGroup = undefined;
          set((state) => ({
            design,
            past: [],
            future: [],
            selectedId: undefined,
            selectedEdge: undefined,
            loads: state.loads + 1,
          }));
        },
        loads: 0,

        undo: () => {
          const { design, past, future } = get();
          const previous = past.at(-1);
          if (previous) restore(previous, past.slice(0, -1), [...future, design]);
        },

        redo: () => {
          const { design, past, future } = get();
          const next = future.at(-1);
          if (next) restore(next, [...past, design], future.slice(0, -1));
        },

        selectedId: undefined,
        select: (nodeId) => set({ selectedId: nodeId }),
        selectedEdge: undefined,
        selectEdge: (edgeKey) => set({ selectedEdge: edgeKey }),
      };
    },
    {
      name: STORAGE_KEY,
      version: DESIGN_SCHEMA_VERSION,
      storage: createJSONStorage(() => localStorage),
      // Only the design is saved; the selection and the undo history are not.
      partialize: (state) => ({ design: state.design }),
      // Saved data of an older version is passed on as it is: `merge` upgrades it like a file.
      migrate: (saved) => saved,
      merge: (saved, current) => {
        const design = restoreDesign(saved);
        return design ? { ...current, design } : current;
      },
    },
  ),
);
