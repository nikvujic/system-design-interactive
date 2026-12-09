import type { Design, Node, ServiceTimeSpec } from "@sdi/schema";
import { LruCache } from "./lru-cache";
import type { ParticleSampler } from "./particles";
import { zipfPicker } from "./popularity";
import { createStream } from "./random";
import { type Outcome, Server, type ServerConfig, type SimRequest } from "./server";
import {
  constantServiceTime,
  exponentialServiceTime,
  lognormalServiceTime,
  type ServiceTime,
} from "./service-time";
import type { Simulation } from "./simulation";
import { type PoissonSource, startPoissonSource } from "./source";
import { ms } from "./time";

/** The running pieces of a design, by node id. */
export interface BuiltDesign {
  /** Servers, databases and caches: everything that processes requests on cores. */
  servers: Map<string, Server>;
  /** What each cache holds. */
  caches: Map<string, LruCache>;
  sources: Map<string, PoissonSource>;
}

type Receiver = (request: SimRequest) => void;

function toServiceTime(spec: ServiceTimeSpec): ServiceTime {
  switch (spec.kind) {
    case "constant":
      return constantServiceTime(ms(spec.ms));
    case "exponential":
      return exponentialServiceTime(ms(spec.meanMs));
    case "lognormal":
      return lognormalServiceTime(ms(spec.medianMs), ms(spec.p99Ms));
  }
}

/** Optional observers of what happens inside a built design. */
export interface BuildObservers {
  /** Sampled requests also report their hops and outcomes for animation. */
  particles?: ParticleSampler;
  /** Called for every request that travels a connection, with the connection's index in `design.edges`. */
  onHop?: (request: SimRequest, edgeIndex: number) => void;
}

/**
 * Creates the nodes of a validated design inside `sim` and starts its traffic.
 * The design must come from `parseDesign`; graph rules (no loops, valid connections) are assumed.
 * `onClientResult` is called once per request, when it completes or is rejected.
 */
export function buildDesign(
  sim: Simulation,
  design: Design,
  seed: number,
  onClientResult: (request: SimRequest, outcome: Outcome) => void,
  { particles, onHop }: BuildObservers = {},
): BuiltDesign {
  /** Indexes in `design.edges` of the connections leaving `id`, in order. */
  const edgesFrom = (id: string) => design.edges.flatMap((edge, index) => (edge.from === id ? [index] : []));
  // Receivers are looked up when a request is delivered, so nodes can be built in any order.
  const receivers = new Map<string, Receiver>();
  const deliver = (edgeIndex: number, request: SimRequest) => {
    const edge = design.edges[edgeIndex]!;
    particles?.hop(request, edge.from, edge.to, sim.now);
    onHop?.(request, edgeIndex);
    receivers.get(edge.to)!(request);
  };
  const servers = new Map<string, Server>();
  // Caches are filled in before the other nodes, so servers can refer to them.
  const caches = new Map<string, LruCache>();
  const itemCount = Math.max(
    0,
    ...design.nodes.map((node) => (node.type === "clients" ? node.dataItems : 0)),
  );
  for (const node of design.nodes) {
    if (node.type === "cache") caches.set(node.id, new LruCache(node.capacityItems, itemCount));
  }
  /** The connection from `id` to a node of this type, if it has one. */
  const edgeTo = (id: string, type: Node["type"]) =>
    edgesFrom(id).find((index) => design.nodes.find((n) => n.id === design.edges[index]!.to)?.type === type);
  /** Sends a request along a connection; `reply` gets the outcome from the node at the other end. */
  const ask = (edgeIndex: number, request: SimRequest, reply: (outcome: Outcome) => void) => {
    request.reply = reply;
    deliver(edgeIndex, request);
  };
  /**
   * What a server does after processing a request. With a database, it sends one query. With a
   * cache too, it follows the cache-aside pattern: look the item up in the cache, and only if it is
   * missing, query the database and store the item for next time. Storing is not simulated as work:
   * a real server does it without making the client wait.
   */
  const callFrom = (id: string): ServerConfig["call"] => {
    const databaseEdge = edgeTo(id, "database");
    const cacheEdge = edgeTo(id, "cache");
    if (databaseEdge === undefined) return undefined;
    if (cacheEdge === undefined) return (request, reply) => ask(databaseEdge, request, reply);
    const cache = caches.get(design.edges[cacheEdge]!.to)!;
    return (request, reply) =>
      ask(cacheEdge, request, (lookup) => {
        if (lookup !== "ok" || cache.lookup(request.item!)) {
          reply(lookup);
          return;
        }
        ask(databaseEdge, request, (query) => {
          if (query === "ok") cache.store(request.item!);
          reply(query);
        });
      });
  };
  const sources = new Map<string, PoissonSource>();

  for (const node of design.nodes) {
    switch (node.type) {
      case "server": {
        const server = new Server(
          sim,
          {
            cores: node.cores,
            queueCapacity: node.queueCapacity,
            serviceTime: toServiceTime(node.serviceTime),
            call: callFrom(node.id),
          },
          createStream(seed, node.id),
          (request, outcome) => {
            particles?.done(request, node.id, outcome, sim.now);
            onClientResult(request, outcome);
          },
        );
        servers.set(node.id, server);
        receivers.set(node.id, (request) => server.receive(request));
        break;
      }
      case "database": {
        const database = new Server(
          sim,
          {
            cores: node.cores,
            queueCapacity: node.maxConnections - node.cores,
            serviceTime: toServiceTime(node.queryTime),
          },
          createStream(seed, node.id),
          // The answer goes back to the server that asked, which then answers the client.
          (request, outcome) => request.reply!(outcome),
        );
        servers.set(node.id, database);
        receivers.set(node.id, (request) => database.receive(request));
        break;
      }
      case "cache": {
        const lookups = new Server(
          sim,
          {
            // One lookup at a time, like common single-threaded caches.
            cores: 1,
            queueCapacity: node.maxConnections - 1,
            serviceTime: toServiceTime(node.lookupTime),
          },
          createStream(seed, node.id),
          (request, outcome) => request.reply!(outcome),
        );
        servers.set(node.id, lookups);
        receivers.set(node.id, (request) => lookups.receive(request));
        break;
      }
      case "load_balancer": {
        const outgoing = edgesFrom(node.id);
        let next = 0;
        receivers.set(node.id, (request) => {
          const edgeIndex = outgoing[next]!;
          next = (next + 1) % outgoing.length;
          deliver(edgeIndex, request);
        });
        break;
      }
      case "clients": {
        const edgeIndex = edgesFrom(node.id)[0]!;
        // Items come from their own random stream ("#" cannot appear in a node id), so adding a
        // cache does not change when requests arrive.
        const pickItem = caches.size > 0 ? zipfPicker(node.dataItems, node.popularitySkew) : undefined;
        const items = createStream(seed, `${node.id}#items`);
        const source = startPoissonSource(
          sim,
          createStream(seed, node.id),
          node.requestsPerSecond,
          (request) => {
            if (pickItem) request.item = pickItem(items);
            particles?.sample(request, source.ratePerSecond);
            deliver(edgeIndex, request);
          },
        );
        sources.set(node.id, source);
        break;
      }
    }
  }
  return { servers, caches, sources };
}
