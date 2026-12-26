import { z } from "zod";
import { migrateDesign } from "./migrations";
import { ApiGatewayNodeSchema } from "./nodes/api-gateway";
import { CacheNodeSchema } from "./nodes/cache";
import { CdnNodeSchema } from "./nodes/cdn";
import { ClientsNodeSchema } from "./nodes/clients";
import { DatabaseNodeSchema } from "./nodes/database";
import { DnsNodeSchema } from "./nodes/dns";
import { ExternalServiceNodeSchema } from "./nodes/external-service";
import { FunctionNodeSchema } from "./nodes/function";
import { LoadBalancerNodeSchema } from "./nodes/load-balancer";
import { NosqlDatabaseNodeSchema } from "./nodes/nosql-database";
import { ObjectStorageNodeSchema } from "./nodes/object-storage";
import { type FieldMeta, NodeId, Position } from "./nodes/parts";
import { QueueNodeSchema } from "./nodes/queue";
import { SearchIndexNodeSchema } from "./nodes/search-index";
import { ServerNodeSchema } from "./nodes/server";
import { ServerGroupNodeSchema } from "./nodes/server-group";
import { StreamNodeSchema } from "./nodes/stream";
import { WorkerNodeSchema } from "./nodes/worker";
import { OwnTargetSchema } from "./targets";

/** Version of the saved design format. Bumped when the format changes, with a migration. */
export const DESIGN_SCHEMA_VERSION = 2;

export const NodeSchema = z.discriminatedUnion("type", [
  ClientsNodeSchema,
  LoadBalancerNodeSchema,
  ServerNodeSchema,
  ServerGroupNodeSchema,
  DnsNodeSchema,
  DatabaseNodeSchema,
  CacheNodeSchema,
  QueueNodeSchema,
  WorkerNodeSchema,
  CdnNodeSchema,
  ObjectStorageNodeSchema,
  ApiGatewayNodeSchema,
  ExternalServiceNodeSchema,
  FunctionNodeSchema,
  StreamNodeSchema,
  NosqlDatabaseNodeSchema,
  SearchIndexNodeSchema,
]);

/** Which node types each node type can send requests to. */
const SENDS_TO: Record<Node["type"], readonly Node["type"][]> = {
  clients: [
    "load_balancer",
    "server",
    "server_group",
    "function",
    "cdn",
    "object_storage",
    "api_gateway",
    "dns",
  ],
  dns: ["load_balancer", "server", "server_group", "api_gateway"],
  load_balancer: ["load_balancer", "server", "server_group", "function"],
  server: ["cache", "database", "nosql_database", "search_index", "queue", "stream", "external_service"],
  server_group: [
    "cache",
    "database",
    "nosql_database",
    "search_index",
    "queue",
    "stream",
    "external_service",
  ],
  function: ["cache", "database", "nosql_database", "search_index", "queue", "stream", "external_service"],
  database: ["database", "search_index"],
  nosql_database: ["search_index"],
  search_index: [],
  cache: [],
  queue: ["worker"],
  stream: ["worker"],
  worker: ["database", "nosql_database", "external_service"],
  cdn: ["load_balancer", "server", "server_group", "function", "object_storage", "api_gateway"],
  object_storage: [],
  api_gateway: ["load_balancer", "server", "server_group", "function"],
  external_service: [],
};

/** Whether a connection between these node types is allowed. Used by validation and the editor. */
export function canSendTo(from: Node["type"], to: Node["type"]): boolean {
  return SENDS_TO[from].includes(to);
}

const TYPE_NAME: Record<Node["type"], string> = {
  clients: "clients",
  load_balancer: "load balancer",
  server: "server",
  server_group: "server group",
  function: "function",
  dns: "DNS",
  database: "database",
  nosql_database: "NoSQL database",
  search_index: "search index",
  cache: "cache",
  queue: "queue",
  stream: "stream",
  worker: "worker",
  cdn: "CDN",
  object_storage: "object storage",
  api_gateway: "API gateway",
  external_service: "external service",
};

export const EdgeSchema = z.object({ from: NodeId, to: NodeId });

/** A drawn link to or from a planned component, optionally labeled with what travels along it. */
export const LinkSchema = EdgeSchema.extend({ label: z.string().max(40).optional() });

/**
 * Components that can be drawn to plan a design but are not simulated, shown with their own
 * icon and name so a sketch reads like a real architecture.
 */
export const SKETCH_COMPONENTS = [
  "cdn",
  "objectStorage",
  "apiGateway",
  "dns",
  "searchIndex",
  "externalService",
  "mobileApp",
  "dataWarehouse",
  "logging",
  "user",
  "service",
  "dataStore",
] as const;

export type SketchComponent = (typeof SKETCH_COMPONENTS)[number];

/**
 * Something drawn on the canvas only to explain or organize a design: a text note, a labeled
 * boundary around a group of components (such as a region), or a planned component that is not
 * simulated. The simulation ignores annotations and nothing connects to them.
 */
export const AnnotationSchema = z.discriminatedUnion("kind", [
  z.object({ id: NodeId, kind: z.literal("note"), text: z.string().max(1000), position: Position }),
  z.object({
    id: NodeId,
    kind: z.literal("boundary"),
    label: z.string().max(100),
    position: Position,
    size: z.object({ width: z.number().min(60).max(10_000), height: z.number().min(40).max(10_000) }),
  }),
  z.object({
    id: NodeId,
    kind: z.literal("sketch"),
    component: z.enum(SKETCH_COMPONENTS),
    label: z.string().max(60),
    position: Position,
  }),
]);

/**
 * Reports drawn links that do not join a planned component to a component or another planned
 * component. Links are only drawn; connections between components are `edges`.
 */
function checkLinks(
  design: {
    nodes: readonly { id: string }[];
    annotations: readonly Annotation[];
    links: readonly { from: string; to: string }[];
  },
  ctx: z.RefinementCtx,
): void {
  const components = new Set(design.nodes.map((node) => node.id));
  const sketches = new Set(design.annotations.flatMap((a) => (a.kind === "sketch" ? [a.id] : [])));
  design.links.forEach((link, index) => {
    for (const end of ["from", "to"] as const) {
      if (!components.has(link[end]) && !sketches.has(link[end])) {
        ctx.addIssue({
          code: "custom",
          message: `A link can only join components and planned components, not "${link[end]}"`,
          path: ["links", index, end],
        });
      }
    }
    if (link.from === link.to || (!sketches.has(link.from) && !sketches.has(link.to))) {
      ctx.addIssue({
        code: "custom",
        message: "A link joins a planned component to something else; components are joined by connections",
        path: ["links", index],
      });
    }
  });
}

/** Reports annotations whose id a component or an earlier annotation already uses. */
function checkAnnotationIds(
  design: { nodes: readonly { id: string }[]; annotations: readonly { id: string }[] },
  ctx: z.RefinementCtx,
): void {
  const taken = new Set(design.nodes.map((node) => node.id));
  design.annotations.forEach((annotation, index) => {
    if (taken.has(annotation.id)) {
      ctx.addIssue({
        code: "custom",
        message: `Duplicate id "${annotation.id}"`,
        path: ["annotations", index, "id"],
      });
    }
    taken.add(annotation.id);
  });
}

/**
 * A design that is still being edited: every field is valid, node ids are unique and every
 * connection joins two existing nodes, but it may not run yet (for example a load balancer with
 * nothing to send to, or no nodes at all). Used for autosave and import; `DesignSchema` decides
 * whether it can run.
 */
export const DraftDesignSchema = z
  .object({
    schemaVersion: z.literal(DESIGN_SCHEMA_VERSION),
    nodes: z.array(NodeSchema),
    edges: z.array(EdgeSchema),
    annotations: z.array(AnnotationSchema).default([]),
    /** Drawn arrows to and from planned components; the simulation ignores them. */
    links: z.array(LinkSchema).default([]),
    /** Targets the design's author set for it, which the Sandbox can check it against, as a problem does. */
    targets: z.array(OwnTargetSchema).optional(),
  })
  .superRefine((design, ctx) => {
    checkAnnotationIds(design, ctx);
    checkLinks(design, ctx);
    const ids = new Set<string>();
    design.nodes.forEach((node, index) => {
      if (ids.has(node.id)) {
        ctx.addIssue({
          code: "custom",
          message: `Duplicate node id "${node.id}"`,
          path: ["nodes", index, "id"],
        });
      }
      ids.add(node.id);
    });
    design.edges.forEach((edge, index) => {
      for (const end of ["from", "to"] as const) {
        if (!ids.has(edge[end])) {
          ctx.addIssue({
            code: "custom",
            message: `Unknown node "${edge[end]}"`,
            path: ["edges", index, end],
          });
        }
      }
    });
  });

/**
 * A saved design: components and the connections between them.
 *
 * Besides each field's own rules, the design as a whole must make sense as a graph (checked in
 * `superRefine` below). The rules reflect what the engine can run today: clients send to exactly
 * one node, load balancers spread traffic over one or more nodes, servers may call one database
 * (with one cache to check first), and databases and caches are endpoints.
 */
export const DesignSchema = z
  .object({
    schemaVersion: z.literal(DESIGN_SCHEMA_VERSION),
    // No `.min(1)`: the rule that a design needs a clients node already explains an empty design.
    nodes: z.array(NodeSchema),
    edges: z.array(EdgeSchema),
    annotations: z.array(AnnotationSchema).default([]),
    /** Drawn arrows to and from planned components; the simulation ignores them. */
    links: z.array(LinkSchema).default([]),
    /** Targets the design's author set for it, which the Sandbox can check it against, as a problem does. */
    targets: z.array(OwnTargetSchema).optional(),
  })
  .superRefine((design, ctx) => {
    checkAnnotationIds(design, ctx);
    checkLinks(design, ctx);
    const byId = new Map<string, Node>();
    design.nodes.forEach((node, index) => {
      if (byId.has(node.id)) {
        ctx.addIssue({
          code: "custom",
          message: `Duplicate node id "${node.id}"`,
          path: ["nodes", index, "id"],
        });
      }
      byId.set(node.id, node);
    });

    const outgoing = new Map<string, number>();
    const callsTo = (id: string, type: Node["type"]) =>
      design.edges.filter((edge) => edge.from === id && byId.get(edge.to)?.type === type).length;
    /** Databases of either kind a component calls: it keeps its data in one of them. */
    const databasesOf = (id: string) => callsTo(id, "database") + callsTo(id, "nosql_database");
    /** Every node that a search can arrive at or pass through. */
    const searched = reachedFrom(
      design,
      design.nodes.flatMap((node) => (node.type === "clients" && node.searchShare > 0 ? [node.id] : [])),
    );
    const seenEdges = new Set<string>();
    design.edges.forEach((edge, index) => {
      const path = ["edges", index];
      const from = byId.get(edge.from);
      const to = byId.get(edge.to);
      if (!from)
        ctx.addIssue({ code: "custom", message: `Unknown node "${edge.from}"`, path: [...path, "from"] });
      if (!to) ctx.addIssue({ code: "custom", message: `Unknown node "${edge.to}"`, path: [...path, "to"] });
      if (edge.from === edge.to)
        ctx.addIssue({ code: "custom", message: "A node cannot connect to itself", path });
      const key = `${edge.from}->${edge.to}`;
      if (seenEdges.has(key)) ctx.addIssue({ code: "custom", message: `Duplicate connection ${key}`, path });
      seenEdges.add(key);
      if (to?.type === "clients") {
        ctx.addIssue({
          code: "custom",
          message: "Clients only send traffic; nothing can connect to them",
          path,
        });
      } else if (from && to && from !== to && !canSendTo(from.type, to.type)) {
        const name = `${TYPE_NAME[from.type]} "${from.id}"`;
        ctx.addIssue({
          code: "custom",
          message: `${name[0]!.toUpperCase()}${name.slice(1)} cannot connect to ${TYPE_NAME[to.type]} "${to.id}"`,
          path,
        });
      }
      outgoing.set(edge.from, (outgoing.get(edge.from) ?? 0) + 1);
    });

    if (!design.nodes.some((node) => node.type === "clients")) {
      ctx.addIssue({ code: "custom", message: "A design needs at least one clients node", path: ["nodes"] });
    }
    design.nodes.forEach((node, index) => {
      const count = outgoing.get(node.id) ?? 0;
      const path = ["nodes", index];
      if (node.type === "clients" && count !== 1) {
        ctx.addIssue({
          code: "custom",
          message: `Clients "${node.id}" must connect to exactly one node`,
          path,
        });
      }
      if (node.type === "api_gateway" && count === 0) {
        ctx.addIssue({
          code: "custom",
          message: `API gateway "${node.id}" must connect to at least one load balancer or server`,
          path,
        });
      }
      if (node.type === "load_balancer" && count === 0) {
        ctx.addIssue({
          code: "custom",
          message: `Load balancer "${node.id}" must connect to at least one node`,
          path,
        });
      }
      if (node.type === "dns" && count === 0) {
        ctx.addIssue({
          code: "custom",
          message: `DNS "${node.id}" must connect to at least one region's entry, such as a load balancer`,
          path,
        });
      }
      if (node.type === "cdn" && count !== 1) {
        ctx.addIssue({
          code: "custom",
          message: `CDN "${node.id}" must connect to exactly one origin, where it fetches what it does not hold`,
          path,
        });
      }
      if (node.type === "database") {
        const primaries = design.edges.filter(
          (edge) => edge.to === node.id && byId.get(edge.from)?.type === "database",
        ).length;
        const copies = callsTo(node.id, "database");
        if (primaries > 1) {
          ctx.addIssue({
            code: "custom",
            message: `Database "${node.id}" can be a copy of only one database`,
            path,
          });
        }
        if (primaries > 0 && (node.readReplicas > 0 || node.shards > 1 || copies > 0)) {
          ctx.addIssue({
            code: "custom",
            message: `Database "${node.id}" is a copy of another, so it cannot have read replicas, shards or copies of its own yet`,
            path,
          });
        }
        const takers = design.edges.filter((edge) => {
          const copy = edge.from === node.id ? byId.get(edge.to) : undefined;
          return copy?.type === "database" && copy.takeOverAfterSeconds > 0;
        }).length;
        if (takers > 0 && copies > 1) {
          ctx.addIssue({
            code: "custom",
            message: `Database "${node.id}" has a copy that can take over, so it cannot have other copies yet`,
            path,
          });
        }
        if ((primaries > 0 || takers > 0) && callsTo(node.id, "search_index") > 0) {
          ctx.addIssue({
            code: "custom",
            message: `Database "${node.id}" is a copy or has one that can take over, so it cannot feed a search index`,
            path,
          });
        }
        if (copies > 0 && node.shards > 1) {
          ctx.addIssue({
            code: "custom",
            message: `Database "${node.id}" is sharded, so it cannot have copies yet`,
            path,
          });
        }
      }
      if (node.type === "database" || node.type === "nosql_database") {
        if (callsTo(node.id, "search_index") > 1) {
          ctx.addIssue({
            code: "custom",
            message: `"${node.id}" can feed only one search index`,
            path,
          });
        }
      }
      if (node.type === "search_index") {
        const feeds = design.edges.filter((edge) => {
          const type = byId.get(edge.from)?.type;
          return edge.to === node.id && (type === "database" || type === "nosql_database");
        }).length;
        if (feeds !== 1) {
          ctx.addIssue({
            code: "custom",
            message: `Search index "${node.id}" needs exactly one database connected to it, which passes it the changes`,
            path,
          });
        }
      }
      if (node.type === "queue" && count === 0) {
        ctx.addIssue({
          code: "custom",
          message: `Queue "${node.id}" needs at least one worker to take its jobs`,
          path,
        });
      }
      if (node.type === "stream" && count === 0) {
        ctx.addIssue({
          code: "custom",
          message: `Stream "${node.id}" needs at least one worker to read its events`,
          path,
        });
      }
      if (node.type === "worker") {
        const sources = design.edges.filter((edge) => {
          const type = design.nodes.find((n) => n.id === edge.from)?.type;
          return edge.to === node.id && (type === "queue" || type === "stream");
        }).length;
        if (sources === 0) {
          ctx.addIssue({
            code: "custom",
            message: `Worker "${node.id}" needs a queue or a stream to take work from`,
            path,
          });
        }
        if (sources > 1) {
          ctx.addIssue({
            code: "custom",
            message: `Worker "${node.id}" can take work from only one queue or stream`,
            path,
          });
        }
        if (databasesOf(node.id) > 1) {
          ctx.addIssue({
            code: "custom",
            message: `Worker "${node.id}" can connect to only one database`,
            path,
          });
        }
        if (callsTo(node.id, "external_service") > 1) {
          ctx.addIssue({
            code: "custom",
            message: `Worker "${node.id}" can connect to only one external service`,
            path,
          });
        }
      }
      if (node.type === "server" || node.type === "server_group" || node.type === "function") {
        if (callsTo(node.id, "queue") > 0 && callsTo(node.id, "stream") > 0) {
          ctx.addIssue({
            code: "custom",
            message: `"${node.id}" can hand its work to a queue or a stream, not both`,
            path,
          });
        }
        const databases = databasesOf(node.id);
        const caches = callsTo(node.id, "cache");
        for (const [type, calls] of [
          ["database", databases],
          ["cache", caches],
          ["search index", callsTo(node.id, "search_index")],
          ["queue", callsTo(node.id, "queue")],
          ["stream", callsTo(node.id, "stream")],
          ["external service", callsTo(node.id, "external_service")],
        ] as const) {
          if (calls > 1) {
            ctx.addIssue({
              code: "custom",
              message: `${{ server: "Server", server_group: "Server group", function: "Function" }[node.type]} "${node.id}" can connect to only one ${type}`,
              path,
            });
          }
        }
        const store = design.edges
          .filter((edge) => edge.from === node.id)
          .map((edge) => byId.get(edge.to))
          .find((to) => to?.type === "nosql_database" || (to?.type === "database" && to.shards > 1));
        if (searched.has(node.id) && store && callsTo(node.id, "search_index") === 0) {
          ctx.addIssue({
            code: "custom",
            message: `"${store.id}" finds items only by their key, so "${node.id}" needs a search index to answer its users' searches`,
            path,
          });
        }
        if (caches > 0 && databases === 0) {
          ctx.addIssue({
            code: "custom",
            message: `Server "${node.id}" uses a cache but no database; connect it to the database that has the data the cache is missing`,
            path,
          });
        }
      }
    });

    const cycle = findCycle(design.nodes, design.edges);
    if (cycle) {
      ctx.addIssue({
        code: "custom",
        message: `Connections form a loop (${cycle.join(" -> ")}); requests would circle forever`,
        path: ["edges"],
      });
    }
  });

/** The ids reached from these nodes along the design's connections, themselves included. */
export function reachedFrom(
  design: { edges: readonly { from: string; to: string }[] },
  start: readonly string[],
): Set<string> {
  const reached = new Set(start);
  const pending = [...start];
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    for (const edge of design.edges) {
      if (edge.from === id && !reached.has(edge.to)) {
        reached.add(edge.to);
        pending.push(edge.to);
      }
    }
  }
  return reached;
}

/** Returns the node ids of one loop in the graph, or `undefined` if there is none. */
function findCycle(
  nodes: ReadonlyArray<{ id: string }>,
  edges: ReadonlyArray<{ from: string; to: string }>,
): string[] | undefined {
  const next = new Map<string, string[]>();
  for (const edge of edges) next.set(edge.from, [...(next.get(edge.from) ?? []), edge.to]);

  const state = new Map<string, "visiting" | "done">();
  const stack: string[] = [];
  const visit = (id: string): string[] | undefined => {
    if (state.get(id) === "done") return undefined;
    if (state.get(id) === "visiting") return [...stack.slice(stack.indexOf(id)), id];
    state.set(id, "visiting");
    stack.push(id);
    for (const target of next.get(id) ?? []) {
      const found = visit(target);
      if (found) return found;
    }
    stack.pop();
    state.set(id, "done");
    return undefined;
  };
  for (const node of nodes) {
    const found = visit(node.id);
    if (found) return found;
  }
  return undefined;
}

export type Node = z.infer<typeof NodeSchema>;

export type Annotation = z.infer<typeof AnnotationSchema>;

export type Edge = z.infer<typeof EdgeSchema>;

export type Design = z.infer<typeof DesignSchema>;

export type ParseResult = { ok: true; design: Design } | { ok: false; errors: string[] };

/**
 * Validates untrusted input as a design that may still be incomplete (see `DraftDesignSchema`):
 * a saved draft or an imported file. Designs saved in an older format are upgraded first. Errors have the same form as `parseDesign`'s.
 */
export function parseDraftDesign(input: unknown): ParseResult {
  const result = DraftDesignSchema.safeParse(migrateDesign(input, DESIGN_SCHEMA_VERSION));
  if (result.success) return { ok: true, design: result.data };
  return {
    ok: false,
    errors: result.error.issues.map((issue) => `${formatPath(issue.path)}: ${issue.message}`),
  };
}

/**
 * Validates untrusted input (a loaded file, an import, a pasted link) as a design that can run.
 * Designs saved in an older format are upgraded first.
 * Errors are readable one-liners with the location, e.g. `nodes[2].cores: Too small: ...`.
 * Every field-level problem is reported at once. Graph rules (connections, loops) are checked only
 * once every field is valid, so a design with both kinds of problems reports them in two rounds.
 */
export function parseDesign(input: unknown): ParseResult {
  const result = DesignSchema.safeParse(migrateDesign(input, DESIGN_SCHEMA_VERSION));
  if (result.success) return { ok: true, design: result.data };
  return {
    ok: false,
    errors: result.error.issues.map((issue) => `${formatPath(issue.path)}: ${issue.message}`),
  };
}

/** An error location such as `nodes[2].serviceTime.p99Ms`; `whole` names the top level. */
export function formatPath(path: readonly PropertyKey[], whole = "(design)"): string {
  if (path.length === 0) return whole;
  return path
    .map((part, i) => (typeof part === "number" ? `[${part}]` : `${i === 0 ? "" : "."}${String(part)}`))
    .join("");
}

/** The JSON Schema of one node type's fields, with their `FieldMeta`, for generating forms. */
export function nodeJsonSchema(type: Node["type"]): JsonSchema {
  const schema = {
    clients: ClientsNodeSchema,
    load_balancer: LoadBalancerNodeSchema,
    server: ServerNodeSchema,
    server_group: ServerGroupNodeSchema,
    function: FunctionNodeSchema,
    stream: StreamNodeSchema,
    dns: DnsNodeSchema,
    database: DatabaseNodeSchema,
    nosql_database: NosqlDatabaseNodeSchema,
    search_index: SearchIndexNodeSchema,
    cache: CacheNodeSchema,
    queue: QueueNodeSchema,
    worker: WorkerNodeSchema,
    cdn: CdnNodeSchema,
    object_storage: ObjectStorageNodeSchema,
    api_gateway: ApiGatewayNodeSchema,
    external_service: ExternalServiceNodeSchema,
  }[type];
  return z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as JsonSchema;
}

/** The parts of JSON Schema that `nodeJsonSchema` produces and forms read. */
export interface JsonSchema extends FieldMeta {
  type?: string;
  const?: string | number;
  enum?: string[];
  default?: unknown;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  oneOf?: JsonSchema[];
}
