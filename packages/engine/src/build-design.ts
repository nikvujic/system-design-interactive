import {
  type Design,
  type Location,
  type Node,
  nodePlaces,
  type QueueNode,
  roundTripBetween,
  type ServiceTimeSpec,
  type WorkerNode,
} from "@sdi/schema";
import { EventStream } from "./event-stream";
import { EventWindows } from "./event-windows";
import { ExternalService } from "./external-service";
import { FunctionInstances } from "./function-instances";
import { LruCache } from "./lru-cache";
import { type Consumer, MessageQueue, type QueueSettings } from "./message-queue";
import type { ParticleSampler } from "./particles";
import { zipfPicker } from "./popularity";
import { createStream, type RandomStream } from "./random";
import { ReplicatedStore } from "./replicated-store";
import { Replication } from "./replication";
import { RunSchedule } from "./run-schedule";
import { partOfSearch, SearchIndex } from "./search-index";
import { type Outcome, Server, type ServerConfig, type SimRequest } from "./server";
import { ServerGroup } from "./server-group";
import {
  constantServiceTime,
  exponentialServiceTime,
  lognormalServiceTime,
  type ServiceTime,
} from "./service-time";
import { Sharding } from "./sharding";
import type { Simulation } from "./simulation";
import { type PoissonSource, startPoissonSource } from "./source";
import { type Micros, ms, seconds } from "./time";
import { TokenBucket } from "./token-bucket";
import type { TraceSampler } from "./traces";

/** Where a DNS sends a request: the connection's index in `design.edges`, and the place it leads to. */
export interface Route {
  edge: number;
  place: Location;
}

/** A component that can go down and come back: a server, an external service or a database. */
export interface Outageable {
  readonly isDown: boolean;
  setDown(down: boolean): void;
}

/** The running pieces of a design, by node id. */
export interface BuiltDesign {
  /** Servers, databases and caches: everything that processes requests on cores. */
  servers: Map<string, Server>;
  /** What each cache holds. */
  caches: Map<string, LruCache>;
  /** Each CDN's edge: what it holds, and the requests it passed on without looking (writes, files it may not keep). */
  cdns: Map<string, CdnEdge>;
  /** Each database that is a copy of another: its replication from that database. */
  copies: Map<string, Replication>;
  /** Each database without shards: taking it down takes its replicas with it, and holds its copies' changes. */
  databaseOutages: Map<string, Outageable>;
  /** Each copy that has taken over from the database it copies, and when, in simulated time. */
  takeovers: Map<string, Micros>;
  /** The read replicas of each database that has them. */
  replications: Map<string, Replication>;
  /** The shards of each database that has more than one. Such a database is not in `servers`. */
  shardings: Map<string, Sharding>;
  /** NoSQL databases, by node id. Their machines are not in `servers`. */
  stores: Map<string, ReplicatedStore>;
  /** Search indexes, by node id. Their machines are not in `servers`. */
  searchIndexes: Map<string, SearchIndex>;
  /** Each API gateway's counts: requests passed on and requests refused by its rate limit. */
  gateways: Map<string, { passed: number; refused: number }>;
  /** Services run by someone else, which servers and workers call. */
  externals: Map<string, ExternalService>;
  /** Server groups, which start and stop servers with their load. */
  groups: Map<string, ServerGroup>;
  /** Each serverless function's idle instances and cold starts. Its running instances are in `servers`. */
  functions: Map<string, FunctionInstances>;
  /**
   * Each DNS's current answer, as the target or targets it sends users to now, and the route for a
   * request from users in a given place.
   */
  dns: Map<string, { answer: () => string; route: (users: Location) => Route }>;
  /** Each load balancer's requests refused because no target was in rotation, and the targets out of it now. */
  balancers: Map<string, { refused: number; outOfRotation: () => string[] }>;
  /** Message queues, by node id. Their workers are in `servers`. */
  queues: Map<string, MessageQueue>;
  /** Event streams, by node id. Their workers are in `servers`. */
  streams: Map<string, EventStream>;
  /** The counts in windows of each stream worker that keeps them, by the worker's node id. */
  windows: Map<string, EventWindows>;
  /** The schedule of each worker that is not always on, by its node id. */
  schedules: Map<string, RunSchedule>;
  sources: Map<string, PoissonSource>;
  /** Client requests that failed a try and are waiting to be sent again. */
  waitingToRetry: ReadonlySet<SimRequest>;
  /**
   * For each node, applies new settings to it while running (see `structureKey` for which settings
   * can change this way). The node's id and type must stay the same.
   */
  retune: Map<string, (node: Node) => void>;
}

type Receiver = (request: SimRequest) => void;

export interface CdnEdge {
  files: LruCache;
  /** Requests sent to the origin without a lookup, because the edge may not keep their answer. */
  passedOn: number;
}

/** Share of a CDN's requests it answered at the edge, or `undefined` before any request. */
export function edgeHitRate(edge: { hits: number; misses: number; passedOn: number }): number | undefined {
  const all = edge.hits + edge.misses + edge.passedOn;
  return all === 0 ? undefined : edge.hits / all;
}

/**
 * Object storage serves any number of requests at once; it is modeled as a server with this many
 * cores, which nothing in a browser-sized simulation can fill.
 */
const OBJECT_STORAGE_PARALLEL = 1_000_000;

/**
 * Whether a data item is one a CDN may keep, given the share of items that are: decided by the item,
 * spread evenly over popular and unpopular items by a multiplicative hash.
 */
function isCacheable(item: number, share: number): boolean {
  return Math.imul(item + 1, 2_654_435_761) >>> 0 < share * 2 ** 32;
}

function queueSettings(node: QueueNode): QueueSettings {
  return { maxDepth: node.maxDepth, retries: node.retries, retryDelay: ms(node.retryDelayMs) };
}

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
  /** Picks the requests whose trip is traced, node by node. */
  traces?: TraceSampler;
  /** Called for every request that travels a connection, with the connection's index in `design.edges`. */
  onHop?: (request: SimRequest, edgeIndex: number) => void;
  /** Called once per job, at its end: "ok", or "rejected" when a node it called refused the work on its last try. */
  onJobResult?: (job: SimRequest, outcome: Outcome) => void;
  /**
   * Called for each rejected try that the client will send again, with the clients node's id; the
   * request's final outcome comes later.
   */
  onRetry?: (request: SimRequest, clients: string) => void;
  /** Called for each try a client gives up waiting for, with the clients node's id. */
  onTimeout?: (request: SimRequest, clients: string) => void;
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
  { particles, traces, onHop, onJobResult, onRetry, onTimeout }: BuildObservers = {},
): BuiltDesign {
  /** Indexes in `design.edges` of the connections leaving `id`, in order. */
  const edgesFrom = (id: string) => design.edges.flatMap((edge, index) => (edge.from === id ? [index] : []));
  // Receivers are looked up when a request is delivered, so nodes can be built in any order.
  const receivers = new Map<string, Receiver>();
  const typeOf = new Map(design.nodes.map((node) => [node.id, node.type]));
  /**
   * Hands a request to the node at the other end of a connection, at once, or to `to` when another node has
   * replaced that one; it is still drawn and counted on the connection.
   */
  const arrive = (edgeIndex: number, request: SimRequest, to = design.edges[edgeIndex]!.to) => {
    const edge = design.edges[edgeIndex]!;
    particles?.hop(request, edge.from, edge.to, sim.now);
    request.trace?.arrive(to, typeOf.get(to)!, sim.now);
    onHop?.(request, edgeIndex);
    receivers.get(to)!(request);
  };
  const places = nodePlaces(design);
  /**
   * How long travel along each connection takes there and back, in microseconds: the round trip between
   * two places, and nothing within one place or when either is not set.
   */
  const tripBetweenNodes = (a: string, b: string) => {
    const from = places.get(a) ?? "none";
    const to = places.get(b) ?? "none";
    return from === to ? 0 : ms(roundTripBetween(from, to) ?? 0);
  };
  const tripsBetween = design.edges.map((edge) => tripBetweenNodes(edge.from, edge.to));
  /** Each database that a copy has taken over from, and that copy. Calls to the database go to the copy. */
  const takenOver = new Map<string, string>();
  /**
   * Passes a request on along a connection, as a load balancer or gateway does. Between two places it
   * travels there and its answer back, which adds to its latency; calls, which wait, go through `ask`.
   */
  const deliver = (edgeIndex: number, request: SimRequest) => {
    const trip = tripsBetween[edgeIndex]!;
    if (trip > 0) {
      request.travel = (request.travel ?? 0) + trip;
      // The users' wait grew at once, so they may give up sooner than their timer was set for.
      const patience = request.patience;
      if (patience && !request.settled) {
        const left = patience.limit - waited(request);
        sim.schedule(Math.max(0, left), () => {
          if (!request.settled) giveUp(request);
        });
      }
    }
    arrive(edgeIndex, request);
  };
  const servers = new Map<string, Server>();
  /**
   * Ends a client's request at the node that answered or refused it: anything waiting for its end
   * hears the outcome, and a refused try may be sent again instead of counting as final.
   */
  /** How long the client has waited for this try so far, with a timeout: time inside plus new travel. */
  const waited = (request: SimRequest) =>
    request.patience
      ? sim.now - request.patience.start + (request.travel ?? 0) - request.patience.travelBefore
      : 0;
  /** The client stops waiting: the try failed, and is sent again if the client retries. */
  const giveUp = (request: SimRequest) => {
    request.timedOut = true;
    request.settled = true;
    onTimeout?.(request, request.patience!.clients);
    if (request.retry?.()) return;
    onClientResult(request, "rejected");
  };
  const finish = (request: SimRequest, nodeId: string, outcome: Outcome) => {
    if (request.whenFinished) for (const finished of request.whenFinished) finished(outcome);
    request.trace?.end(nodeId, outcome, sim.now);
    particles?.done(request, nodeId, outcome, sim.now);
    // The client already gave up on it and counted it then.
    if (request.timedOut) return;
    // An answer that arrives, with its travel, after the client stopped waiting is a timeout too.
    if (request.patience && waited(request) >= request.patience.limit) {
      giveUp(request);
      return;
    }
    request.settled = true;
    if (outcome === "rejected" && request.retry?.()) return;
    onClientResult(request, outcome);
  };
  // Caches are filled in before the other nodes, so servers can refer to them.
  const caches = new Map<string, LruCache>();
  const itemCount = Math.max(
    0,
    ...design.nodes.map((node) => (node.type === "clients" ? node.dataItems : 0)),
  );
  // Queues too, so workers can be attached to them whatever order the nodes come in.
  const queues = new Map<string, MessageQueue>();
  const streams = new Map<string, EventStream>();
  const windows = new Map<string, EventWindows>();
  const schedules = new Map<string, RunSchedule>();
  /** Gives a worker that is not always on its schedule; `takeWork` fills its cores when a run begins. */
  const runOnSchedule = (node: WorkerNode, consumer: Consumer, takeWork: () => void) => {
    if (node.runEverySeconds === 0) return;
    const [every, startup] = [seconds(node.runEverySeconds), seconds(node.startupSeconds)];
    consumer.schedule = new RunSchedule(sim, every, startup, consumer.worker, takeWork);
    schedules.set(node.id, consumer.schedule);
  };
  /** Each cache's current settings, read on every lookup so they can change while running. */
  const cacheSettings = new Map<string, { onMiss: string }>();
  const cdns = new Map<string, CdnEdge>();
  const gateways = new Map<string, { passed: number; refused: number }>();
  const externals = new Map<string, ExternalService>();
  const groups = new Map<string, ServerGroup>();
  const functions = new Map<string, FunctionInstances>();
  const dns = new Map<string, { answer: () => string; route: (users: Location) => Route }>();
  /**
   * Whether requests sent to a node can be answered, as a health check through it would find: some
   * server behind it is up and, behind a load balancer, in rotation. Server groups and CDNs always answer.
   */
  const answersRequests = (id: string): boolean => {
    const type = typeOf.get(id);
    if (type === "server") return !servers.get(id)!.isDown;
    const onward = edgesFrom(id).map((index) => design.edges[index]!.to);
    if (type === "load_balancer") {
      const out = new Set(balancers.get(id)!.outOfRotation());
      return onward.some((to) => !out.has(to) && answersRequests(to));
    }
    if (type === "api_gateway") return onward.some(answersRequests);
    return true;
  };
  const balancers = new Map<string, { refused: number; outOfRotation: () => string[] }>();
  const retune = new Map<string, (node: Node) => void>();
  /** What else hears a node's new settings, added to its own retuning once every node is built. */
  const alsoRetune: [id: string, hear: (node: Node) => void][] = [];
  for (const node of design.nodes) {
    if (node.type === "cache") {
      const ttl = node.ttlSeconds > 0 ? seconds(node.ttlSeconds) : undefined;
      caches.set(node.id, new LruCache(node.capacityItems, itemCount, ttl));
      cacheSettings.set(node.id, { onMiss: node.onMiss });
    }
    if (node.type === "queue") queues.set(node.id, new MessageQueue(sim, queueSettings(node)));
    if (node.type === "stream") streams.set(node.id, new EventStream(sim, node.partitions));
    if (node.type === "cdn") {
      const ttl = node.ttlSeconds > 0 ? seconds(node.ttlSeconds) : undefined;
      cdns.set(node.id, { files: new LruCache(node.capacityItems, itemCount, ttl), passedOn: 0 });
    }
  }
  /** Jobs get their own ids, below zero, so they never share one with a client's request. */
  let lastJobId = 0;
  /** The connection from `id` to a node of this type, if it has one. */
  const edgeTo = (id: string, type: Node["type"]) =>
    edgesFrom(id).find((index) => design.nodes.find((n) => n.id === design.edges[index]!.to)?.type === type);
  /**
   * Sends a request along a connection; `reply` gets the outcome from the node at the other end. A call
   * to another place arrives after half the round trip and its answer comes back after the other half,
   * while the caller keeps the request open.
   */
  const ask = (edgeIndex: number, request: SimRequest, reply: (outcome: Outcome) => void) => {
    const answer = request.trace
      ? (outcome: Outcome) => {
          request.trace?.answered(outcome, sim.now);
          reply(outcome);
        }
      : reply;
    const edge = design.edges[edgeIndex]!;
    const to = takenOver.size > 0 ? (takenOver.get(edge.to) ?? edge.to) : edge.to;
    const trip = to === edge.to ? tripsBetween[edgeIndex]! : tripBetweenNodes(edge.from, to);
    request.callTrip = trip;
    if (trip === 0) {
      request.reply = answer;
      arrive(edgeIndex, request, to);
      return;
    }
    const there = Math.floor(trip / 2);
    request.reply = (outcome) => sim.schedule(trip - there, () => answer(outcome));
    sim.schedule(there, () => arrive(edgeIndex, request, to));
  };
  /**
   * What a server does after processing a request. With a database, it sends one query. With a
   * cache too, it follows the cache-aside pattern. A read looks the item up in the cache, and only if
   * it is missing, queries the database and stores the item for next time. A write goes to the
   * database and then removes the item from the cache, so later reads fetch the new data. Storing and
   * removing are not simulated as work: a real server does them without making the client wait.
   */
  const callFrom = (id: string): ServerConfig["call"] => {
    const data = workCallFrom(id);
    const queueEdge = edgeTo(id, "queue") ?? edgeTo(id, "stream");
    if (queueEdge === undefined) return data;
    // A server with a queue hands each request's remaining work to it as a job, then answers the
    // client without waiting for the job; a refused job fails the request.
    const publish = (request: SimRequest, reply: (outcome: Outcome) => void) => {
      const job: SimRequest = { id: --lastJobId, createdAt: sim.now, write: true };
      if (request.item !== undefined) job.item = request.item;
      if (request.clients !== undefined) job.clients = request.clients;
      if (streams.size > 0) job.happenedAt = request.happenedAt ?? request.createdAt;
      ask(queueEdge, job, (outcome) => {
        // The job's own route holds the connection to the queue; a refused job fails the request
        // there, so live runs count it on that connection too.
        if (outcome !== "ok" && job.route) request.route = [...(request.route ?? []), ...job.route];
        reply(outcome);
      });
    };
    if (!data) return publish;
    return (request, reply) =>
      data(request, (outcome) => (outcome === "ok" ? publish(request, reply) : reply(outcome)));
  };
  /**
   * The calls a server or worker waits for: an external service first, then the database, which saves
   * or reads what belongs to it. A failed call ends the work there, so nothing is saved for it.
   */
  const workCallFrom = (id: string): ServerConfig["call"] => {
    const data = dataCallFrom(id);
    const externalEdge = edgeTo(id, "external_service");
    if (externalEdge === undefined) return data;
    const serviceId = design.edges[externalEdge]!.to;
    const call = (request: SimRequest, reply: (outcome: Outcome) => void) => {
      const skipped = externals.get(serviceId)!.skipCall();
      if (skipped === undefined) ask(externalEdge, request, reply);
      else reply(skipped);
    };
    if (!data) return call;
    return (request, reply) =>
      call(request, (outcome) => (outcome === "ok" ? data(request, reply) : reply(outcome)));
  };
  /**
   * The database, cache and search calls a server or worker makes. Searches go to the search index, or
   * without one to the database, past any cache.
   */
  const dataCallFrom = (id: string): ServerConfig["call"] => {
    const items = itemCallFrom(id);
    const searchEdge = edgeTo(id, "search_index") ?? edgeTo(id, "database");
    if (searchEdge === undefined) return items;
    return (request, reply) => {
      if (request.search) ask(searchEdge, request, reply);
      else if (items) items(request, reply);
      else reply("ok");
    };
  };
  /** The calls for one item: to the database, following cache-aside with a cache. */
  const itemCallFrom = (id: string): ServerConfig["call"] => {
    const databaseEdge = edgeTo(id, "database") ?? edgeTo(id, "nosql_database");
    const cacheEdge = edgeTo(id, "cache");
    if (databaseEdge === undefined) return undefined;
    if (cacheEdge === undefined) return (request, reply) => ask(databaseEdge, request, reply);
    const cacheId = design.edges[cacheEdge]!.to;
    const cache = caches.get(cacheId)!;
    const settings = cacheSettings.get(cacheId)!;
    // With request coalescing: the items this server is fetching now, and the requests waiting for each.
    const fetching = new Map<number, ((outcome: Outcome) => void)[]>();
    const fetch = (request: SimRequest, reply: (outcome: Outcome) => void) => {
      const item = request.item!;
      const waiting = fetching.get(item);
      if (waiting) {
        waiting.push(reply);
        return;
      }
      if (settings.onMiss === "first_request_fetches") fetching.set(item, []);
      ask(databaseEdge, request, (query) => {
        if (query === "ok") cache.store(item, sim.now);
        reply(query);
        const waiters = fetching.get(item);
        fetching.delete(item);
        // The waiting requests get the same answer, a refusal too: with a database in another place,
        // more requests can start waiting while the query travels to it.
        for (const waiter of waiters ?? []) waiter(query);
      });
    };
    return (request, reply) => {
      if (request.write) {
        ask(databaseEdge, request, (query) => {
          if (query === "ok") cache.remove(request.item!);
          reply(query);
        });
        return;
      }
      ask(cacheEdge, request, (lookup) => {
        if (lookup !== "ok" || cache.lookup(request.item!, sim.now)) {
          reply(lookup);
          return;
        }
        fetch(request, reply);
      });
    };
  };
  const sources = new Map<string, PoissonSource>();
  const waitingToRetry = new Set<SimRequest>();
  const replications = new Map<string, Replication>();
  const shardings = new Map<string, Sharding>();
  const stores = new Map<string, ReplicatedStore>();
  const searchIndexes = new Map<string, SearchIndex>();
  /** Each primary database's count of writes to each item, shared by its read replicas and copies. */
  const versions = new Map<string, Int32Array>();
  const versionsOf = (id: string) => {
    let counts = versions.get(id);
    if (!counts) {
      counts = new Int32Array(itemCount);
      versions.set(id, counts);
    }
    return counts;
  };
  /**
   * Each database's copies: how a change reaches each, whether its writes wait for it, and, for a copy that
   * can take over, how long the database must be down first and what taking over does.
   */
  const copiesOf = new Map<
    string,
    {
      replication: Replication;
      synchronous: boolean;
      back: number;
      takeOverAfter: Micros;
      takeOver: () => void;
    }[]
  >();
  /** When each copy that took over did so. */
  const takeovers = new Map<string, Micros>();
  /** Each copy database's replication from the database it copies. */
  const copiesByNode = new Map<string, Replication>();
  /** Each database without shards, and each NoSQL database: how it, or one of its machines, goes down and comes back. */
  const databaseOutages = new Map<string, Outageable>();
  // Requests need a data item when a cache looks it up, replicas or copies track which items are out of
  // date, writes lock an item's row, or shards or a NoSQL database's machines decide where an item lives.
  const needsItems =
    caches.size > 0 ||
    cdns.size > 0 ||
    streams.size > 0 ||
    design.nodes.some((node) => node.type === "nosql_database") ||
    design.nodes.some(
      (node) => node.type === "database" && (node.readReplicas > 0 || node.shards > 1 || node.rowLockMs > 0),
    ) ||
    design.edges.some((edge) => typeOf.get(edge.from) === "database");

  for (const node of design.nodes) {
    switch (node.type) {
      case "server": {
        const server = new Server(
          sim,
          {
            cores: node.cores,
            queueCapacity: node.queueCapacity,
            maxInProgress: node.maxInProgress || undefined,
            serviceTime: toServiceTime(node.serviceTime),
            call: callFrom(node.id),
          },
          createStream(seed, node.id),
          (request, outcome) => finish(request, node.id, outcome),
        );
        servers.set(node.id, server);
        receivers.set(node.id, (request) => server.receive(request));
        retune.set(node.id, (n) => {
          if (n.type !== "server") return;
          server.reconfigure({
            cores: n.cores,
            queueCapacity: n.queueCapacity,
            maxInProgress: n.maxInProgress || undefined,
            serviceTime: toServiceTime(n.serviceTime),
          });
        });
        break;
      }
      case "function": {
        let current = node;
        const instances = new FunctionInstances(seconds(node.keepWarmSeconds), node.alwaysWarm);
        /** The kind of instance each running request took, to hand it back when the request leaves. */
        const taken = new Map<SimRequest, "always" | "warm" | "cold">();
        const runTime = (n: typeof node) => {
          const work = toServiceTime(n.serviceTime);
          return (rng: RandomStream, request: SimRequest) => {
            // The work is drawn either way, so cold starts do not change any later draw.
            const time = work(rng);
            const kind = instances.acquire(sim.now);
            taken.set(request, kind);
            return kind === "cold" ? time + ms(current.coldStartMs) : time;
          };
        };
        // One core per instance, with no queue: a request beyond the limit is throttled at once, and an
        // instance stays with its request while it waits for the database, as a function's does.
        const fn = new Server(
          sim,
          {
            cores: node.maxConcurrency,
            queueCapacity: 0,
            serviceTime: runTime(node),
            call: callFrom(node.id),
            holdCoreWhileCalling: true,
          },
          createStream(seed, node.id),
          (request, outcome) => {
            const kind = taken.get(request);
            if (kind !== undefined) {
              taken.delete(request);
              instances.release(kind, sim.now);
            }
            finish(request, node.id, outcome);
          },
        );
        servers.set(node.id, fn);
        functions.set(node.id, instances);
        receivers.set(node.id, (request) => fn.receive(request));
        retune.set(node.id, (n) => {
          if (n.type !== "function") return;
          current = n;
          fn.reconfigure({ cores: n.maxConcurrency, serviceTime: runTime(n) });
          instances.reconfigure(seconds(n.keepWarmSeconds), n.alwaysWarm, sim.now);
        });
        break;
      }
      case "server_group": {
        const scaling = (n: typeof node) => ({
          minServers: n.minServers,
          maxServers: n.maxServers,
          targetUtilization: n.targetUtilization,
          bootSeconds: n.bootSeconds,
        });
        const group = new ServerGroup(
          sim,
          {
            cores: node.cores,
            queueCapacity: node.queueCapacity,
            serviceTime: toServiceTime(node.serviceTime),
            call: callFrom(node.id),
          },
          scaling(node),
          // Each server draws from its own stream, so starting one does not change the others' times.
          (config, index) =>
            new Server(sim, config, createStream(seed, `${node.id}#${index + 1}`), (request, outcome) =>
              finish(request, node.id, outcome),
            ),
        );
        groups.set(node.id, group);
        receivers.set(node.id, (request) => group.receive(request));
        retune.set(node.id, (n) => {
          if (n.type !== "server_group") return;
          group.reconfigure(
            { cores: n.cores, queueCapacity: n.queueCapacity, serviceTime: toServiceTime(n.serviceTime) },
            scaling(n),
          );
        });
        break;
      }
      case "database": {
        const databaseConfig = (n: typeof node) => {
          const read = toServiceTime(n.readTime);
          const write = toServiceTime(n.writeTime);
          const search = toServiceTime(n.searchTime);
          return {
            cores: n.cores,
            queueCapacity: n.maxConnections - n.cores,
            serviceTime: (rng: RandomStream, request: SimRequest) =>
              request.search ? search(rng) : request.write ? write(rng) : read(rng),
          };
        };
        // Which of its item's rows a write changes comes from a stream of its own, so splitting an item's
        // row does not change how long queries take.
        const rows = createStream(seed, `${node.id}#rows`);
        const config: ServerConfig = {
          ...databaseConfig(node),
          ...(node.rowLockMs > 0 && {
            rowLocks: {
              rowOf: (request: SimRequest) =>
                request.write && request.item !== undefined
                  ? request.item * node.rowsPerItem + Math.floor(rows.next() * node.rowsPerItem)
                  : undefined,
              holdFor: ms(node.rowLockMs),
            },
          }),
        };
        /** Every machine of this database: the primary and its replicas, or its shards. */
        const machines: Server[] = [];
        retune.set(node.id, (n) => {
          if (n.type !== "database") return;
          for (const machine of machines) machine.reconfigure(databaseConfig(n));
        });
        if (node.shards > 1) {
          const shards = Array.from(
            { length: node.shards },
            (_, i) =>
              // "#" cannot appear in a node id, so a shard's stream never coincides with a node's.
              new Server(sim, config, createStream(seed, `${node.id}#shard-${i + 1}`), (request, outcome) =>
                request.reply!(outcome),
              ),
          );
          machines.push(...shards);
          const sharding = new Sharding(shards);
          shardings.set(node.id, sharding);
          receivers.set(node.id, (request) => sharding.receive(request));
          break;
        }
        const primaryEdge = design.edges.findIndex(
          (edge) => edge.to === node.id && typeOf.get(edge.from) === "database",
        );
        if (primaryEdge >= 0) {
          // A copy of another database, maybe in another place: reads are answered here, writes go there.
          const primaryId = design.edges[primaryEdge]!.from;
          const trip = tripsBetween[primaryEdge]!;
          const there = Math.floor(trip / 2);
          const copying = new Replication(sim, versionsOf(primaryId), there);
          const copy = new Server(sim, config, createStream(seed, node.id), (request, outcome) => {
            if (copying.finished(0, request, outcome)) return;
            request.reply!(outcome);
          });
          copying.addReplica(copy);
          const copies = copiesOf.get(primaryId) ?? [];
          copies.push({
            replication: copying,
            synchronous: node.replication === "synchronous",
            back: trip - there,
            takeOverAfter: seconds(node.takeOverAfterSeconds),
            takeOver: () => {
              if (copy.isDown) return;
              copying.replace();
              takenOver.set(primaryId, node.id);
              takeovers.set(node.id, sim.now);
            },
          });
          copiesOf.set(primaryId, copies);
          copiesByNode.set(node.id, copying);
          servers.set(node.id, copy);
          machines.push(copy);
          databaseOutages.set(node.id, {
            get isDown() {
              return copy.isDown;
            },
            setDown(down) {
              copy.setDown(down);
              if (!down) copying.deliverHeld();
            },
          });
          receivers.set(node.id, (request) => {
            if (!request.write || takenOver.get(primaryId) === node.id) {
              copy.receive(request);
              return;
            }
            const reply = request.reply!;
            request.reply = (outcome) => sim.schedule(trip - there, () => reply(outcome));
            sim.schedule(there, () => receivers.get(primaryId)!(request));
          });
          break;
        }
        const versions = versionsOf(node.id);
        const replication = node.readReplicas > 0 ? new Replication(sim, versions) : undefined;
        /** Saved writes waiting for synchronous copies: how many confirmations each still needs. */
        const unconfirmed = new Map<SimRequest, number>();
        const database = new Server(sim, config, createStream(seed, node.id), (request, outcome) => {
          // The answer goes back to the server that asked, which then answers the client.
          if (outcome !== "ok" || !request.write || request.item === undefined) {
            request.reply!(outcome);
            return;
          }
          const version = ++versions[request.item]!;
          replication?.copy(request.item, version);
          const copies = copiesOf.get(node.id) ?? [];
          // A synchronous copy's confirmation travels back before the write is answered.
          const synchronous = copies.filter((c) => c.synchronous).length;
          if (synchronous > 0) unconfirmed.set(request, synchronous);
          const confirm = () => {
            const left = unconfirmed.get(request);
            // Gone when the database went down meanwhile: that write has already failed.
            if (left === undefined) return;
            if (left > 1) unconfirmed.set(request, left - 1);
            else {
              unconfirmed.delete(request);
              request.reply!(outcome);
            }
          };
          for (const c of copies) {
            c.replication.copy(
              request.item,
              version,
              c.synchronous ? () => sim.schedule(c.back, confirm) : undefined,
            );
          }
          if (synchronous === 0) request.reply!(outcome);
        });
        servers.set(node.id, database);
        machines.push(database);
        if (replication) {
          for (let i = 0; i < node.readReplicas; i++) {
            // "#" cannot appear in a node id, so a replica's stream never coincides with a node's.
            const replica = new Server(
              sim,
              config,
              createStream(seed, `${node.id}#replica-${i + 1}`),
              (request, outcome) => {
                if (replication.finished(i, request, outcome)) return;
                request.reply!(outcome);
              },
            );
            replication.addReplica(replica);
            machines.push(replica);
          }
          replications.set(node.id, replication);
        }
        /** Counts this database's outages, so a takeover planned during one is not made after it. */
        let outages = 0;
        databaseOutages.set(node.id, {
          get isDown() {
            return database.isDown;
          },
          // The whole database goes down: the primary, its replicas, and the writes it has not answered.
          setDown(down) {
            if (down === database.isDown) return;
            for (const machine of machines) machine.setDown(down);
            if (down) {
              const failed = [...unconfirmed.keys()];
              unconfirmed.clear();
              for (const request of failed) request.reply!("rejected");
            }
            replication?.deliverHeld();
            const copies = copiesOf.get(node.id) ?? [];
            for (const c of copies) c.replication.setPaused(down);
            if (!down || takenOver.has(node.id)) return;
            const outage = ++outages;
            for (const c of copies) {
              if (c.takeOverAfter === 0) continue;
              sim.schedule(c.takeOverAfter, () => {
                if (outage === outages && database.isDown && !takenOver.has(node.id)) c.takeOver();
              });
            }
          },
        });
        // With replicas, the primary takes the writes and the replicas share the reads.
        receivers.set(node.id, (request) =>
          replication && !request.write ? replication.read(request) : database.receive(request),
        );
        break;
      }
      case "nosql_database": {
        const machineConfig = (n: typeof node): ServerConfig => {
          const read = toServiceTime(n.readTime);
          const write = toServiceTime(n.writeTime);
          return {
            cores: n.cores,
            queueCapacity: n.maxConnections - n.cores,
            serviceTime: (rng, request) => (request.write ? write(rng) : read(rng)),
          };
        };
        const store = new ReplicatedStore(sim, node.copies, itemCount, node);
        const machines = Array.from(
          { length: node.machines },
          (_, i) =>
            // "#" cannot appear in a node id, so a machine's stream never coincides with a node's.
            new Server(
              sim,
              machineConfig(node),
              createStream(seed, `${node.id}#machine-${i + 1}`),
              (request, outcome) => store.finished(request, outcome),
            ),
        );
        for (const machine of machines) store.addMachine(machine);
        stores.set(node.id, store);
        databaseOutages.set(node.id, store);
        receivers.set(node.id, (request) => store.receive(request));
        retune.set(node.id, (n) => {
          if (n.type !== "nosql_database") return;
          for (const machine of machines) machine.reconfigure(machineConfig(n));
          store.retune(n);
        });
        break;
      }
      case "search_index": {
        const machineConfig = (n: typeof node): ServerConfig => {
          const search = toServiceTime(n.searchTime);
          const change = toServiceTime(n.indexTime);
          const part = partOfSearch(n.shards);
          return {
            cores: n.cores,
            queueCapacity: n.maxConnections - n.cores,
            serviceTime: (rng, request) => (request.search ? Math.round(search(rng) * part) : change(rng)),
          };
        };
        const index = new SearchIndex(
          sim,
          node.shards,
          node.copies,
          // "#" cannot appear in a node id, so a machine's stream never coincides with a node's.
          (i, onDone) =>
            new Server(sim, machineConfig(node), createStream(seed, `${node.id}#machine-${i + 1}`), onDone),
        );
        searchIndexes.set(node.id, index);
        receivers.set(node.id, (request) => index.search(request));
        retune.set(node.id, (n) => {
          if (n.type !== "search_index") return;
          for (const machine of index.machines) machine.reconfigure(machineConfig(n));
        });
        break;
      }
      case "queue": {
        const queue = queues.get(node.id)!;
        receivers.set(node.id, (job) => job.reply!(queue.publish(job)));
        retune.set(node.id, (n) => {
          if (n.type === "queue") queue.retune(queueSettings(n));
        });
        break;
      }
      case "stream": {
        const stream = streams.get(node.id)!;
        // The log keeps every event, so publishing always succeeds.
        receivers.set(node.id, (event) => {
          stream.publish(event);
          event.reply!("ok");
        });
        break;
      }
      case "worker": {
        const sourceEdge = design.edges.findIndex(
          (edge) => edge.to === node.id && (queues.has(edge.from) || streams.has(edge.from)),
        );
        const stream = streams.get(design.edges[sourceEdge]!.from);
        if (stream) {
          // A stream hands each event to the worker its partition belongs to, one per partition at a time.
          const consumer: Consumer = {
            worker: new Server(
              sim,
              {
                cores: node.cores,
                queueCapacity: 0,
                serviceTime: toServiceTime(node.serviceTime),
                call: workCallFrom(node.id),
                holdCoreWhileCalling: true,
                onCoreFree: () => {
                  stream.pull(consumer);
                  consumer.schedule?.stopIfDone();
                },
              },
              createStream(seed, node.id),
              (event, outcome) => {
                const counts = windows.get(node.id);
                counts?.read(event);
                stream.finished(event);
                counts?.closeDue();
                onJobResult?.(event, outcome);
              },
            ),
            send: (event) => deliver(sourceEdge, event),
          };
          stream.addConsumer(consumer);
          runOnSchedule(node, consumer, () => {
            stream.pull(consumer);
            // With nothing to read, the run still finds out that windows have ended.
            windows.get(node.id)?.closeDue();
          });
          if (node.windowSeconds > 0) {
            const wait = seconds(node.waitForLateSeconds);
            windows.set(
              node.id,
              new EventWindows(sim, seconds(node.windowSeconds), wait, () => stream.readUpTo(consumer)),
            );
          }
          servers.set(node.id, consumer.worker);
          receivers.set(node.id, (event) => consumer.worker.receive(event));
          retune.set(node.id, (n) => {
            if (n.type === "worker") {
              consumer.schedule?.settle();
              consumer.worker.reconfigure({ cores: n.cores, serviceTime: toServiceTime(n.serviceTime) });
              windows.get(node.id)?.retune(seconds(n.waitForLateSeconds));
            }
          });
          break;
        }
        const queueEdge = sourceEdge;
        const queue = queues.get(design.edges[queueEdge]!.from)!;
        const consumer: Consumer = {
          worker: new Server(
            sim,
            {
              cores: node.cores,
              // Jobs wait in the queue, not in the worker.
              queueCapacity: 0,
              serviceTime: toServiceTime(node.serviceTime),
              call: workCallFrom(node.id),
              holdCoreWhileCalling: true,
              onCoreFree: () => {
                queue.pull(consumer);
                consumer.schedule?.stopIfDone();
              },
            },
            createStream(seed, node.id),
            (job, outcome) => {
              if (outcome === "rejected" && queue.retry(job)) return;
              onJobResult?.(job, outcome);
            },
          ),
          send: (job) => deliver(queueEdge, job),
        };
        queue.addConsumer(consumer);
        runOnSchedule(node, consumer, () => {
          for (let core = 0; core < consumer.worker.cores; core++) queue.pull(consumer);
        });
        servers.set(node.id, consumer.worker);
        receivers.set(node.id, (job) => consumer.worker.receive(job));
        retune.set(node.id, (n) => {
          if (n.type === "worker") {
            consumer.schedule?.settle();
            consumer.worker.reconfigure({ cores: n.cores, serviceTime: toServiceTime(n.serviceTime) });
          }
        });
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
        retune.set(node.id, (n) => {
          if (n.type !== "cache") return;
          lookups.reconfigure({
            queueCapacity: n.maxConnections - 1,
            serviceTime: toServiceTime(n.lookupTime),
          });
          const ttl = n.ttlSeconds > 0 ? seconds(n.ttlSeconds) : undefined;
          caches.get(n.id)!.retune(n.capacityItems, ttl, sim.now);
          cacheSettings.get(n.id)!.onMiss = n.onMiss;
        });
        break;
      }
      case "cdn": {
        const origin = edgesFrom(node.id)[0]!;
        const edge = cdns.get(node.id)!;
        const files = edge.files;
        let current = node;
        receivers.set(node.id, (request) => {
          // Users reach the nearest edge rather than the servers, so this trip replaces theirs.
          request.travel = (request.travel ?? 0) + ms(current.edgeRoundTripMs);
          const item = request.item!;
          const keepable = !request.write && !request.search && isCacheable(item, current.cacheableShare);
          if (!keepable) edge.passedOn++;
          else if (files.lookup(item, sim.now)) {
            finish(request, node.id, "ok");
            return;
          }
          // A miss travels on from the edge to the origin, about as far as the users are from it.
          request.travel += request.originTrip ?? 0;
          if (keepable) {
            request.whenFinished ??= [];
            request.whenFinished.push((outcome) => {
              if (outcome === "ok") files.store(item, sim.now);
            });
          }
          deliver(origin, request);
        });
        retune.set(node.id, (n) => {
          if (n.type !== "cdn") return;
          current = n;
          files.retune(n.capacityItems, n.ttlSeconds > 0 ? seconds(n.ttlSeconds) : undefined, sim.now);
        });
        break;
      }
      case "object_storage": {
        const storage = new Server(
          sim,
          {
            cores: OBJECT_STORAGE_PARALLEL,
            queueCapacity: 0,
            serviceTime: toServiceTime(node.responseTime),
          },
          createStream(seed, node.id),
          (request, outcome) => finish(request, node.id, outcome),
        );
        servers.set(node.id, storage);
        receivers.set(node.id, (request) => storage.receive(request));
        retune.set(node.id, (n) => {
          if (n.type === "object_storage")
            storage.reconfigure({ serviceTime: toServiceTime(n.responseTime) });
        });
        break;
      }
      case "external_service": {
        const settings = (n: typeof node) => ({ ...n, responseTime: toServiceTime(n.responseTime) });
        const external = new ExternalService(
          sim,
          settings(node),
          createStream(seed, node.id),
          // "#" cannot appear in a node id, so this stream never coincides with a node's.
          createStream(seed, `${node.id}#failures`),
        );
        externals.set(node.id, external);
        receivers.set(node.id, (request) => external.receive(request));
        retune.set(node.id, (n) => {
          if (n.type === "external_service") external.retune(settings(n));
        });
        break;
      }
      case "api_gateway": {
        const outgoing = edgesFrom(node.id);
        const counts = { passed: 0, refused: 0 };
        gateways.set(node.id, counts);
        let current = node;
        const bucket = new TokenBucket(node.rateLimitPerSecond, node.burst, sim.now);
        let next = 0;
        receivers.set(node.id, (request) => {
          if (current.rateLimitPerSecond > 0 && !bucket.take(sim.now)) {
            counts.refused++;
            finish(request, node.id, "rejected");
            return;
          }
          counts.passed++;
          // Gateways scale out, so their own work adds latency without a capacity limit, like travel.
          if (current.overheadMs > 0) request.travel = (request.travel ?? 0) + ms(current.overheadMs);
          const edgeIndex = outgoing[next]!;
          next = (next + 1) % outgoing.length;
          deliver(edgeIndex, request);
        });
        retune.set(node.id, (n) => {
          if (n.type !== "api_gateway") return;
          current = n;
          bucket.retune(n.rateLimitPerSecond, n.burst, sim.now);
        });
        break;
      }
      case "dns": {
        const outgoing = edgesFrom(node.id);
        const targets = outgoing.map((index) => design.edges[index]!.to);
        const placeOf = targets.map((id) => places.get(id) ?? "none");
        let current = node;
        /**
         * What the DNS answers from: which targets pass its checks, and each target's DNS weight. A change in
         * either is a new answer, which users get as their cached answers run out.
         */
        interface Answer {
          passing: readonly boolean[];
          weights: readonly number[];
        }
        let latest: Answer = {
          passing: targets.map(() => true),
          weights: targets.map((id) => {
            const target = design.nodes.find((n) => n.id === id);
            return target && "dnsWeight" in target ? target.dnsWeight : 1;
          }),
        };
        /**
         * The targets weighted routing shares users among, with their weights: the passing ones with a weight,
         * else the passing standbys equally, else the first target, as DNS has nowhere better to send users.
         */
        const shares = ({ passing, weights }: Answer): number[] => {
          const weighted = weights.map((weight, i) => (passing[i] ? weight : 0));
          if (weighted.some((weight) => weight > 0)) return weighted;
          if (passing.some((pass) => pass)) return passing.map((pass) => (pass ? 1 : 0));
          return targets.map((_, i) => (i === 0 ? 1 : 0));
        };
        // Drawn from only with weighted routing, so other designs draw nothing.
        const lookups = createStream(seed, `${node.id}#weights`);
        // Failed checks in a row of each target.
        const failedChecks = targets.map(() => 0);
        /** The target it sends users from `users` to, given an answer. */
        const choose = (answer: Answer, users: Location): number => {
          const passes = answer.passing;
          if (current.routing === "weighted") {
            const share = shares(answer);
            let left = lookups.next() * share.reduce((sum, weight) => sum + weight, 0);
            for (let i = 0; i < share.length; i++) {
              left -= share[i]!;
              if (left < 0) return i;
            }
            // Reached only by rounding at the very top of the range: the last target with a share.
            let last = 0;
            for (let i = 0; i < share.length; i++) if (share[i]! > 0) last = i;
            return last;
          }
          if (current.routing === "nearest") {
            let best = 0;
            let bestRank = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
            for (let i = 0; i < targets.length; i++) {
              // Passing targets first, then the closest; targets at an unknown distance after known ones.
              const rank = [
                passes[i] ? 0 : 1,
                roundTripBetween(users, placeOf[i]!) ?? Number.MAX_SAFE_INTEGER,
              ];
              if (rank[0]! < bestRank[0]! || (rank[0] === bestRank[0] && rank[1]! < bestRank[1]!)) {
                best = i;
                bestRank = rank;
              }
            }
            return best;
          }
          // With none passing, it keeps answering with the first, as DNS has nowhere better to send users.
          return Math.max(0, passes.indexOf(true));
        };
        /** What its answers depend on: a change in it is a new answer for some users. */
        const answerKey = (answer: Answer) =>
          current.routing === "failover"
            ? String(choose(answer, "none"))
            : current.routing === "nearest"
              ? answer.passing.join()
              : `${answer.passing.join()}|${answer.weights.join()}`;
        /**
         * Its answers over time, oldest first: each user holds the answer given when they last looked the
         * name up, and those lookups are spread evenly over the last time to live.
         */
        const history: { from: number; answer: Answer }[] = [
          { from: Number.NEGATIVE_INFINITY, answer: latest },
        ];
        // Drawn from only while an older answer may still be cached, so a design without a switch draws nothing.
        const caches = createStream(seed, `${node.id}#ttl`);
        const answerNow = (next: Answer) => {
          if (answerKey(next) !== answerKey(latest)) history.push({ from: sim.now, answer: next });
          latest = next;
        };
        targets.forEach((id, i) => {
          alsoRetune.push([
            id,
            (n) => {
              if (!("dnsWeight" in n) || n.dnsWeight === latest.weights[i]) return;
              answerNow({
                ...latest,
                weights: latest.weights.map((weight, j) => (j === i ? n.dnsWeight : weight)),
              });
            },
          ]);
        });
        const checkTargets = () => {
          const passing = targets.map((target, i) => {
            if (answersRequests(target)) {
              failedChecks[i] = 0;
              return true;
            }
            failedChecks[i]!++;
            return failedChecks[i]! >= current.unhealthyAfter ? false : latest.passing[i]!;
          });
          answerNow({ ...latest, passing });
        };
        let rounds = 0;
        const startChecks = () => {
          const round = ++rounds;
          const interval = ms(current.healthCheckIntervalMs);
          const tick = () => {
            if (round !== rounds) return;
            checkTargets();
            sim.schedule(interval, tick);
          };
          sim.schedule(interval, tick);
        };
        startChecks();
        retune.set(node.id, (n) => {
          if (n.type !== "dns") return;
          const restart = n.healthCheckIntervalMs !== current.healthCheckIntervalMs;
          current = n;
          if (restart) startChecks();
        });
        const route = (users: Location): Route => {
          let answer = latest;
          const ttl = seconds(current.ttlSeconds);
          // Answers older than the time to live are held by nobody; the last of them still counts until replaced.
          while (history.length > 1 && history[1]!.from <= sim.now - ttl) history.shift();
          if (history.length > 1) {
            const lookedUp = sim.now - caches.next() * ttl;
            for (let i = history.length - 1; i >= 0; i--) {
              if (history[i]!.from <= lookedUp) {
                answer = history[i]!.answer;
                break;
              }
            }
          }
          const target = choose(answer, users);
          return { edge: outgoing[target]!, place: placeOf[target]! };
        };
        dns.set(node.id, {
          answer: () => {
            if (current.routing === "nearest")
              return targets.filter((_, i) => latest.passing[i]).join(", ") || targets.join(", ");
            if (current.routing === "weighted") {
              const share = shares(latest);
              const total = share.reduce((sum, weight) => sum + weight, 0);
              return targets
                .flatMap((target, i) =>
                  share[i]! > 0 ? [`${target} ${Math.round((share[i]! / total) * 100)}%`] : [],
                )
                .join(", ");
            }
            return targets[choose(latest, "none")]!;
          },
          route,
        });
        receivers.set(node.id, (request) => {
          // Users pick their route before sending, to know how far they travel; anything else asks now.
          const edge = request.dnsEdge ?? route("none").edge;
          request.dnsEdge = undefined;
          deliver(edge, request);
        });
        break;
      }
      case "load_balancer": {
        const outgoing = edgesFrom(node.id);
        const targets = outgoing.map((index) => design.edges[index]!.to);
        let next = 0;
        // With health checks: failed checks in a row for each target, and whether it passes them.
        const failedChecks = outgoing.map(() => 0);
        const passing = outgoing.map(() => true);
        // With outlier detection: errors in a row from each target, and whether it is out for them.
        // `ejections` counts each target's times out, so a return planned for an earlier one is ignored.
        const errorsInRow = outgoing.map(() => 0);
        const ejected = outgoing.map(() => false);
        const ejections = outgoing.map(() => 0);
        const inRotation = (i: number) => passing[i]! && !ejected[i];
        const state = {
          refused: 0,
          outOfRotation: () => targets.filter((_, i) => !inRotation(i)),
        };
        balancers.set(node.id, state);
        let current = node;
        /** Counts the times checks were restarted; an older round of checks stops when it sees a newer one. */
        let rounds = 0;
        const checkTargets = () => {
          for (let i = 0; i < targets.length; i++) {
            // Only servers crash; a load balancer behind this one always answers.
            if (servers.get(targets[i]!)?.isDown) {
              failedChecks[i]!++;
              if (failedChecks[i]! >= current.unhealthyAfter) passing[i] = false;
            } else {
              failedChecks[i] = 0;
              passing[i] = true;
            }
          }
        };
        // A new interval keeps what the checks found so far; only turning them off puts every target back.
        const startChecks = () => {
          const round = ++rounds;
          if (current.healthCheckIntervalMs === 0) {
            failedChecks.fill(0);
            passing.fill(true);
            return;
          }
          const interval = ms(current.healthCheckIntervalMs);
          const tick = () => {
            if (round !== rounds) return;
            checkTargets();
            sim.schedule(interval, tick);
          };
          sim.schedule(interval, tick);
        };
        startChecks();
        // Errors take a target out only while fewer than half are out, for errors or failed checks: when
        // a fault further down makes every target fail, emptying the rotation would only turn its errors
        // into the load balancer's own.
        const mostOut = Math.floor(targets.length / 2);
        /** Counts the answer to a request sent to target `i`, taking the target out after too many errors. */
        const watch = (i: number, outcome: Outcome) => {
          if (current.ejectAfterErrors === 0) return;
          if (outcome === "ok") {
            errorsInRow[i] = 0;
            return;
          }
          errorsInRow[i]!++;
          if (ejected[i] || errorsInRow[i]! < current.ejectAfterErrors) return;
          if (targets.filter((_, k) => !inRotation(k)).length >= mostOut) return;
          ejected[i] = true;
          const ejection = ++ejections[i]!;
          sim.schedule(seconds(current.ejectForSeconds), () => {
            if (ejection !== ejections[i]) return;
            ejected[i] = false;
            errorsInRow[i] = 0;
          });
        };
        /** Sends a request to target `i`, watching its answer when outlier detection is on. */
        const sendTo = (i: number, request: SimRequest) => {
          if (current.ejectAfterErrors > 0) {
            request.whenFinished ??= [];
            request.whenFinished.push((outcome) => watch(i, outcome));
          }
          deliver(outgoing[i]!, request);
        };
        retune.set(node.id, (n) => {
          if (n.type !== "load_balancer") return;
          const restart = n.healthCheckIntervalMs !== current.healthCheckIntervalMs;
          current = n;
          if (restart) startChecks();
          // Turning outlier detection off puts every target taken out by it back.
          if (n.ejectAfterErrors === 0) {
            for (let i = 0; i < targets.length; i++) {
              if (ejected[i]) ejections[i]!++;
            }
            ejected.fill(false);
            errorsInRow.fill(0);
          }
        });
        /** Without a target in rotation, the load balancer answers the request with an error itself. */
        const refuse = (request: SimRequest) => {
          state.refused++;
          finish(request, node.id, "rejected");
        };
        if (node.algorithm === "least_connections") {
          // Requests sent to each target that have not finished yet. The load balancer only knows
          // about its own requests, as a real one does.
          const inProgress = outgoing.map(() => 0);
          receivers.set(node.id, (request) => {
            // The target in rotation with the fewest; ties go to the first from `next` on, so equal
            // targets take turns.
            let pick = -1;
            for (let k = 0; k < outgoing.length; k++) {
              const i = (next + k) % outgoing.length;
              if (inRotation(i) && (pick === -1 || inProgress[i]! < inProgress[pick]!)) pick = i;
            }
            if (pick === -1) {
              refuse(request);
              return;
            }
            next = (pick + 1) % outgoing.length;
            inProgress[pick]!++;
            request.whenFinished ??= [];
            request.whenFinished.push(() => {
              inProgress[pick]!--;
            });
            sendTo(pick, request);
          });
          break;
        }
        receivers.set(node.id, (request) => {
          // The next target in turn that is in rotation.
          for (let k = 0; k < outgoing.length; k++) {
            const i = (next + k) % outgoing.length;
            if (!inRotation(i)) continue;
            next = (i + 1) % outgoing.length;
            sendTo(i, request);
            return;
          }
          refuse(request);
        });
        break;
      }
      case "clients": {
        const edgeIndex = edgesFrom(node.id)[0]!;
        const entry = design.nodes.find((n) => n.id === design.edges[edgeIndex]!.to)!;
        // A CDN in front adds its own, shorter trip, and the users' trip only for what it passes on.
        const viaCdn = entry.type === "cdn";
        const entryPlace = places.get(entry.id) ?? "none";
        // Items come from their own random stream ("#" cannot appear in a node id), so adding a
        // cache does not change when requests arrive.
        const pickItem = needsItems ? zipfPicker(node.dataItems, node.popularitySkew) : undefined;
        const items = createStream(seed, `${node.id}#items`);
        // Writes only make a difference with a database. Without writes nothing is drawn, so designs
        // without them give the same results as before writes existed.
        const searchable = design.nodes.some((n) => n.type === "database" || n.type === "search_index");
        const hasDatabase = design.nodes.some((n) => n.type === "database" || n.type === "nosql_database");
        // The settings that can change while running; the random streams for them are created when
        // first needed, so designs that never use them draw nothing from them.
        let current = node;
        let retryWaits: RandomStream | undefined;
        let writes: RandomStream | undefined;
        let searches: RandomStream | undefined;
        let delays: RandomStream | undefined;
        /** The wait before retry number `retry` (1 for the first), in microseconds. */
        const waitBefore = (retry: number): number => {
          const base = ms(current.retryDelayMs);
          if (current.retryBackoff === "fixed") return base;
          const doubled = base * 2 ** (retry - 1);
          if (current.retryBackoff === "exponential") return doubled;
          // Full jitter: anywhere from no wait up to the doubled wait.
          retryWaits ??= createStream(seed, `${node.id}#retries`);
          return Math.round(retryWaits.next() * doubled);
        };
        /** Sends a try of a request; `tries` counts the ones before it. */
        const send = (request: SimRequest, tries: number) => {
          if (current.retries > 0) {
            request.retry = () => {
              if (tries >= current.retries) return false;
              onRetry?.(request, node.id);
              // The trace moves to the next try; whatever the abandoned try still does is not traced.
              const trace = request.trace;
              request.trace = undefined;
              trace?.retry(sim.now);
              waitingToRetry.add(request);
              sim.schedule(waitBefore(tries + 1), () => {
                waitingToRetry.delete(request);
                // A fresh try of the same request: same item, same send time for measuring latency.
                const again: SimRequest = { id: request.id, createdAt: request.createdAt };
                if (request.item !== undefined) again.item = request.item;
                if (request.clients !== undefined) again.clients = request.clients;
                if (request.happenedAt !== undefined) again.happenedAt = request.happenedAt;
                if (request.write) again.write = true;
                if (request.search) again.search = true;
                // Earlier tries traveled too, and the user waited for them.
                if (request.travel !== undefined) again.travel = request.travel;
                if (trace) again.trace = trace;
                send(again, tries + 1);
              });
              return true;
            };
          }
          const travelBefore = request.travel ?? 0;
          // Behind a DNS the users learn where they are sent first, since how far they travel depends on it.
          let place = entryPlace;
          if (entry.type === "dns") {
            const route = dns.get(entry.id)!.route(current.location);
            request.dnsEdge = route.edge;
            place = route.place;
          }
          const between = roundTripBetween(current.location, place);
          const trip = ms(between ?? current.networkRoundTripMs);
          if (trip > 0) {
            request.originTrip = trip;
            if (!viaCdn) request.travel = (request.travel ?? 0) + trip;
          }
          if (current.timeoutMs > 0) {
            request.patience = {
              start: sim.now,
              travelBefore,
              limit: ms(current.timeoutMs),
              clients: node.id,
            };
            const check = () => {
              if (request.settled) return;
              const left = request.patience!.limit - waited(request);
              if (left > 0) sim.schedule(left, check);
              else giveUp(request);
            };
            check();
          }
          deliver(edgeIndex, request);
        };
        const source = startPoissonSource(
          sim,
          createStream(seed, node.id),
          node.requestsPerSecond,
          (request) => {
            if (pickItem) request.item = pickItem(items);
            if (queues.size > 0 || streams.size > 0) request.clients = node.id;
            if (current.writeShare > 0 && hasDatabase) {
              writes ??= createStream(seed, `${node.id}#writes`);
              if (writes.next() < current.writeShare) request.write = true;
            }
            if (current.searchShare > 0 && searchable && !request.write) {
              searches ??= createStream(seed, `${node.id}#searches`);
              if (searches.next() < current.searchShare) request.search = true;
            }
            // When an event happened only matters to the workers that count a stream's events in windows.
            if (current.lateShare > 0 && windows.size > 0) {
              delays ??= createStream(seed, `${node.id}#late`);
              if (delays.next() < current.lateShare) {
                const delay = Math.round(delays.exponential(seconds(current.lateBySeconds)));
                request.happenedAt = request.createdAt - delay;
              }
            }
            particles?.sample(request, source.ratePerSecond);
            traces?.sample(request, node.id, source.ratePerSecond);
            send(request, 0);
          },
        );
        sources.set(node.id, source);
        retune.set(node.id, (n) => {
          if (n.type === "clients") current = n;
        });
        break;
      }
    }
  }
  // A database passes each write it has confirmed on to the search index it feeds, after answering it.
  design.edges.forEach((edge, edgeIndex) => {
    const index = searchIndexes.get(edge.to);
    if (!index || !["database", "nosql_database"].includes(typeOf.get(edge.from)!)) return;
    const there = Math.floor(tripsBetween[edgeIndex]! / 2);
    const receive = receivers.get(edge.from)!;
    receivers.set(edge.from, (request) => {
      if (request.write) {
        const reply = request.reply!;
        request.reply = (outcome) => {
          reply(outcome);
          if (outcome !== "ok") return;
          const item = request.item!;
          onHop?.({ id: -1, createdAt: sim.now, item, write: true }, edgeIndex);
          index.change(item, there);
        };
      }
      receive(request);
    });
  });
  for (const [id, hear] of alsoRetune) {
    const own = retune.get(id);
    retune.set(id, (n) => {
      own?.(n);
      hear(n);
    });
  }
  return {
    servers,
    caches,
    cdns,
    gateways,
    externals,
    groups,
    functions,
    dns,
    balancers,
    replications,
    copies: copiesByNode,
    databaseOutages,
    takeovers,
    shardings,
    stores,
    searchIndexes,
    queues,
    streams,
    windows,
    schedules,
    sources,
    waitingToRetry,
    retune,
  };
}
