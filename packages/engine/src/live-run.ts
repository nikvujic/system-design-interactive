import type { Design, Node } from "@sdi/schema";
import { type BuiltDesign, buildDesign, type CdnEdge, edgeHitRate } from "./build-design";
import type { ExternalService } from "./external-service";
import { Histogram } from "./histogram";
import type { LruCache } from "./lru-cache";
import type { MessageQueue } from "./message-queue";
import { type Particle, ParticleSampler } from "./particles";
import { createStream } from "./random";
import type { ReplicaTotals, Replication } from "./replication";
import { hitRate, type LatencySummary, share, summarizeLatency } from "./run-design";
import type { RunState } from "./run-schedule";
import { latencyOf, type Server, type SimRequest } from "./server";
import type { Sharding } from "./sharding";
import { Simulation } from "./simulation";
import type { PoissonSource } from "./source";
import { structureKey } from "./structure";
import { MICROS_PER_MS, MICROS_PER_SECOND, type Micros, ms, seconds } from "./time";
import { type Trace, TraceSampler } from "./traces";

/** Results are collected in buckets of this much simulated time. */
export const LIVE_BUCKET: Micros = ms(250);
/** The longest window `metrics()` can report on. Older buckets are discarded. */
export const LIVE_MAX_WINDOW_SECONDS = 10;
const MAX_BUCKETS = (LIVE_MAX_WINDOW_SECONDS * MICROS_PER_SECOND) / LIVE_BUCKET;

export interface LiveNodeMetrics {
  id: string;
  type: Node["type"];
  /** Clients only: the traffic they currently send, in requests per second. */
  requestsPerSecond?: number;
  /** Clients and queues that retry, over the window: failed tries or jobs sent again, per second. */
  retriesPerSecond?: number;
  /** Clients with a timeout, over the window: tries they gave up waiting for, per second. */
  timedOutPerSecond?: number;
  /** Servers, databases and caches, over the window: requests answered and turned away per second. */
  completedPerSecond?: number;
  rejectedPerSecond?: number;
  /**
   * Over the window. Servers and workers: requests or jobs per second that failed because something they
   * called refused or failed them. External services: accepted calls per second that failed or timed out.
   */
  failedPerSecond?: number;
  /** External services only: calls per second not made because the breaker was open, and whether it is now. */
  skippedPerSecond?: number;
  breakerOpen?: boolean;
  /**
   * External services, servers and databases without shards: whether it is down now, answering no calls or
   * crashed. NoSQL databases: whether one of its machines is.
   */
  down?: boolean;
  /**
   * Copies of a database that have taken over from it, and the writes lost doing so: confirmed to clients,
   * but their changes had not reached the copy.
   */
  tookOver?: boolean;
  lostWrites?: number;
  /** DNS only, right now: the target it sends users to, though some may still use an older answer. */
  dnsAnswer?: string;
  /**
   * Serverless functions only. Right now: instances running a request and idle instances still warm.
   * Over the window: requests per second that started a new instance. `rejectedPerSecond` counts requests
   * refused by the concurrency limit (throttled).
   */
  instancesBusy?: number;
  instancesWarm?: number;
  coldStartsPerSecond?: number;
  /** Server groups only, right now: servers taking requests, and servers started but not taking any yet. */
  serversRunning?: number;
  serversStarting?: number;
  /** Servers, databases and external services that are slowed now: how many times as long each request takes. */
  slowerBy?: number;
  /** While a node is down, and while it is slowed: for how many seconds it has been so. */
  downForSeconds?: number;
  slowedForSeconds?: number;
  /**
   * Servers and databases without shards, over the window: requests or queries per second lost to an
   * outage, inside it or sent to it while down.
   */
  lostPerSecond?: number;
  /**
   * Load balancers only. Right now: the targets its health checks have taken out of rotation. Over the
   * window, `rejectedPerSecond` counts requests it refused because no target was in rotation.
   */
  outOfRotation?: string[];
  /** Servers, databases and caches, over the window: average share of busy cores, from 0 to 1. */
  utilization?: number;
  /** Servers, databases and caches, right now: requests on a core and requests waiting for one. */
  inService?: number;
  queueLength?: number;
  /** Databases with shards only, right now: the requests inside the shard with the most, each on a connection. */
  fullestShardConnections?: number;
  /** Databases whose writes lock rows only, right now: writes waiting for a locked row, part of `queueLength`. */
  waitingForRow?: number;
  /** Servers only, right now: requests waiting for the cache's or database's answer. */
  waitingOnCalls?: number;
  /**
   * Databases with read replicas only. Over the window: the replicas' average share of busy cores,
   * and the share of their reads that returned data older than the primary's (`undefined` without
   * reads). Right now: how far behind the replicas are, in milliseconds. A copy of another database
   * has the last two for itself.
   */
  replicaUtilization?: number;
  staleReadShare?: number;
  replicationLagMs?: number;
  /**
   * Databases with more than one shard only, over the window: each shard's share of busy cores.
   * `utilization` is then the busiest shard's, and the per-second counts add up all shards. A NoSQL
   * database's machines are listed the same way, with each read or write counted once.
   */
  shardUtilization?: number[];
  /**
   * Search indexes only: changes saved in the database that searches can still miss, how long the oldest of
   * them has waited, and changes worked in per second. `shardUtilization` then lists its shards, each with
   * its copies together.
   */
  changesBehind?: number;
  searchLagMs?: number;
  changesPerSecond?: number;
  /**
   * Workers that count a stream's events in windows only. Over the reporting period: the share of the events
   * they read that were dropped, their window's count being out. Right now: how long after its window ended
   * the last count came out, or how long ago the next window ended once its count is overdue.
   */
  lateDroppedShare?: number;
  resultDelayMs?: number;
  /**
   * Workers on a schedule only: whether one is running right now, how long until its next run is due, and
   * the cores paid for on average over the latest whole period between two due runs.
   */
  scheduled?: true;
  running?: RunState;
  nextStartMs?: number;
  paidCores?: number;
  /** Caches only, over the window: share of lookups that found their item, or `undefined` without lookups. */
  hitRate?: number;
  /** Caches only, right now: items stored. */
  storedItems?: number;
  /**
   * Queues only. Over the window, `completedPerSecond` and `rejectedPerSecond` count jobs taken in
   * and refused. Right now, `queueLength` is the jobs waiting for a worker, and this is how long ago the
   * oldest job not with a worker came, in milliseconds (0 without any), counting jobs due for a retry.
   */
  oldestJobAgeMs?: number;
  /**
   * Streams only, right now: events not yet read in each partition. `queueLength` adds them up, and
   * `oldestJobAgeMs` is the oldest unread event's age; `completedPerSecond` counts events published.
   */
  partitionLag?: number[];
  /** Queues and streams only: how much longer than their workers' schedules plan for the oldest has waited, right now. */
  overdueMs?: number;
  /** Queues only, right now: how long the job next in line has waited for a worker, in milliseconds. */
  backlogAgeMs?: number;
  /** Queues only, right now: failed jobs waiting out the delay before their next try. */
  jobsToRetry?: number;
}

/** Traffic on one connection over the window. */
export interface LiveEdgeMetrics {
  from: string;
  to: string;
  /** Requests that travelled the connection, per second. */
  requestsPerSecond: number;
  /**
   * Requests per second that travelled the connection and were then rejected, here or further
   * along. Divided by `requestsPerSecond`, it gives the share of the connection's traffic that fails.
   */
  rejectedPerSecond: number;
}

export interface LiveMetrics {
  /** Simulated time, in seconds since the start of the run. */
  timeSeconds: number;
  /** The period the numbers cover, in seconds. Shorter than requested early in a run. */
  windowSeconds: number;
  /** Client-side view of requests that finished during the window. */
  requests: { completed: number; rejected: number };
  /** Share of finished requests that failed (rejected), from 0 to 1. */
  errorRate: number;
  throughputPerSecond: number;
  latency: LatencySummary | undefined;
  /**
   * With workers: the share of jobs they finished in the window whose work failed (a database or
   * cache refused it). Clients never see these failures. 0 with no jobs finished; absent without workers.
   */
  jobErrorRate?: number;
  /**
   * The share of database reads answered in the window that returned out-of-date data, over every
   * database with read replicas. 0 without replicas, since a primary is always current.
   */
  staleReadShare: number;
  /** Share of calls to external services that requests can go without which brought no answer, from 0 to 1. */
  wentWithoutShare: number;
  /** Writes lost since the run started by copies of databases that took over (see `RunResult.lostWrites`). */
  lostWrites: number;
  /** How long the oldest saved change that searches can still miss has waited, in milliseconds; 0 with none. */
  searchLagMs: number;
  /**
   * With workers that count a stream's events in windows: the share of events dropped over the reporting
   * period, and the slowest worker's result delay now (see `LiveNodeMetrics`). Absent before there are any.
   */
  lateDroppedShare?: number;
  resultDelayMs?: number;
  nodes: LiveNodeMetrics[];
  /** One entry per connection, in the order of `design.edges`. */
  edges: LiveEdgeMetrics[];
  /** Simulation work done since the start; useful for performance reporting. */
  eventsProcessed: number;
}

/** Running totals of one server, database, cache, worker or queue, read at the start of a bucket. */
interface ServerReading {
  completed: number;
  rejected: number;
  /** For a queue: failed jobs it put back for another try. */
  failed: number;
  busyCoreMicros: number;
  capacityMicros: number;
  /** Caches only; 0 for the others. */
  hits: number;
  misses: number;
  /** Databases with read replicas only. */
  replicas?: ReplicaTotals;
  /** NoSQL databases only: its reads and the stale ones among them. */
  reads?: { reads: number; staleReads: number };
  /** Search indexes only: changes worked in. */
  changes?: number;
  /** Copies of another database only: its reads and the stale ones among them. */
  copied?: ReplicaTotals;
  /** CDNs only: requests passed to the origin without a lookup. */
  passedOn?: number;
  /** External services only: calls not made because the circuit breaker was open. */
  skipped?: number;
  /** External services only: calls requests could go without, and how many of them brought no answer. */
  optional?: { calls: number; without: number };
  /** Servers only: requests lost to crashes. */
  lost?: number;
  /** Serverless functions only: cold starts so far. */
  coldStarts?: number;
  /** Workers that count events in windows only: events read and dropped so far. */
  windows?: { read: number; dropped: number };
}

/** Client-side results of one slice of simulated time. */
interface Bucket {
  start: Micros;
  completed: number;
  rejected: number;
  latencies: Histogram;
  /** Server, database and cache totals when the bucket started, by node id. */
  servers: Map<string, ServerReading>;
  /** Per connection (index in `design.edges`): requests that travelled it, and of those, rejections. */
  edgeRequests: number[];
  edgeRejected: number[];
  /** Failed tries sent again, by clients node id. */
  retries: Map<string, number>;
  /** Tries given up on, by clients node id. */
  timeouts: Map<string, number>;
}

/** Share of available core time that was busy between two readings, from 0 to 1. */
function busyShare(
  now: { busyCoreMicros: number; capacityMicros: number },
  start: { busyCoreMicros: number; capacityMicros: number },
): number {
  const capacity = now.capacityMicros - start.capacityMicros;
  return capacity === 0 ? 0 : (now.busyCoreMicros - start.busyCoreMicros) / capacity;
}

/**
 * A simulation that runs in steps for as long as it is needed, as in the interactive sandbox.
 * The caller advances simulated time in slices, may change traffic between slices, and reads
 * metrics for the most recent seconds. Results are deterministic: the same design, seed, slices
 * and traffic changes at the same simulated times give the same metrics, however the time is sliced.
 */
export class LiveRun {
  private readonly sim = new Simulation();
  private readonly servers: Map<string, Server>;
  private readonly caches: Map<string, LruCache>;
  private readonly cdns: Map<string, CdnEdge>;
  private readonly gateways: Map<string, { passed: number; refused: number }>;
  private readonly externals: Map<string, ExternalService>;
  private readonly balancers: BuiltDesign["balancers"];
  private readonly groups: BuiltDesign["groups"];
  private readonly functions: BuiltDesign["functions"];
  private readonly dns: BuiltDesign["dns"];
  private readonly replications: Map<string, Replication>;
  private readonly copies: Map<string, Replication>;
  private readonly databaseOutages: BuiltDesign["databaseOutages"];
  /** Since when each node that is down or slowed now has been so. */
  private readonly downSince = new Map<string, Micros>();
  /** The time each slowed node got its present speed, and that speed. */
  private readonly slowedSince = new Map<string, { time: Micros; factor: number }>();
  private readonly takeovers: BuiltDesign["takeovers"];
  private readonly shardings: Map<string, Sharding>;
  private readonly stores: BuiltDesign["stores"];
  private readonly searchIndexes: BuiltDesign["searchIndexes"];
  private readonly queues: Map<string, MessageQueue>;
  private readonly streams: BuiltDesign["streams"];
  private readonly windows: BuiltDesign["windows"];
  private readonly schedules: BuiltDesign["schedules"];
  private readonly sources: Map<string, PoissonSource>;
  private readonly tuners: Map<string, (node: Node) => void>;
  private readonly buckets: Bucket[] = [];
  private readonly particles: ParticleSampler;
  private readonly traces: TraceSampler;

  constructor(
    private design: Design,
    options: { seed: number },
  ) {
    // "#" cannot appear in a node id, so this stream never coincides with a node's stream.
    this.particles = new ParticleSampler(createStream(options.seed, "#particles"));
    this.traces = new TraceSampler(createStream(options.seed, "#traces"));
    const built = buildDesign(
      this.sim,
      design,
      options.seed,
      (request, outcome) => this.record(request, outcome),
      {
        particles: this.particles,
        traces: this.traces,
        onHop: (request, edgeIndex) => {
          this.currentBucket().edgeRequests[edgeIndex]!++;
          if (request.route) request.route.push(edgeIndex);
          else request.route = [edgeIndex];
        },
        onRetry: (request, clients) => {
          const bucket = this.currentBucket();
          // The try failed on every connection it travelled, as a final rejection would have.
          for (const edgeIndex of request.route ?? []) bucket.edgeRejected[edgeIndex]!++;
          bucket.retries.set(clients, (bucket.retries.get(clients) ?? 0) + 1);
        },
        onTimeout: (_request, clients) => {
          const bucket = this.currentBucket();
          bucket.timeouts.set(clients, (bucket.timeouts.get(clients) ?? 0) + 1);
        },
      },
    );
    this.servers = built.servers;
    this.caches = built.caches;
    this.cdns = built.cdns;
    this.gateways = built.gateways;
    this.externals = built.externals;
    this.balancers = built.balancers;
    this.groups = built.groups;
    this.functions = built.functions;
    this.dns = built.dns;
    this.replications = built.replications;
    this.copies = built.copies;
    this.databaseOutages = built.databaseOutages;
    this.takeovers = built.takeovers;
    this.shardings = built.shardings;
    this.stores = built.stores;
    this.searchIndexes = built.searchIndexes;
    this.queues = built.queues;
    this.streams = built.streams;
    this.windows = built.windows;
    this.schedules = built.schedules;
    this.sources = built.sources;
    this.tuners = built.retune;
    this.startBucket();
    const tick = (sim: Simulation) => {
      this.startBucket();
      sim.schedule(LIVE_BUCKET, tick);
    };
    this.sim.schedule(LIVE_BUCKET, tick);
  }

  /** Current simulated time. */
  get now(): Micros {
    return this.sim.now;
  }

  /** Runs the simulation forward by `duration` of simulated time. */
  advance(duration: Micros): void {
    this.sim.run(this.sim.now + duration);
  }

  /**
   * Applies a changed design to the running simulation, from the current simulated time on, keeping
   * every request, queue and cache as it is. Only settings can change this way, such as cores or a
   * cache's size (see `structureKey`); returns false, changing nothing, when the design's structure
   * differs, which needs a new run.
   */
  retune(design: Design): boolean {
    if (structureKey(design) !== structureKey(this.design)) return false;
    for (const node of design.nodes) {
      this.tuners.get(node.id)?.(node);
      if (node.type === "clients") this.sources.get(node.id)?.setRate(node.requestsPerSecond);
    }
    this.design = design;
    return true;
  }

  /** Changes the traffic a clients node sends, from the current simulated time on. */
  setRequestsPerSecond(nodeId: string, requestsPerSecond: number): void {
    const source = this.sources.get(nodeId);
    if (!source) throw new Error(`"${nodeId}" is not a clients node in this design`);
    source.setRate(requestsPerSecond);
  }

  /**
   * Takes an external service down, so it answers no calls, or crashes a server, or takes down a database
   * without shards with its replicas, or brings any of them back, from the current simulated time on.
   */
  setOutage(nodeId: string, down: boolean): void {
    const node =
      this.externals.get(nodeId) ??
      this.databaseOutages.get(nodeId) ??
      (this.isServer(nodeId) ? this.servers.get(nodeId) : undefined);
    if (!node)
      throw new Error(`"${nodeId}" is not an external service, server or unsharded database in this design`);
    node.setDown(down);
    if (!down) this.downSince.delete(nodeId);
    else if (!this.downSince.has(nodeId)) this.downSince.set(nodeId, this.sim.now);
  }

  /**
   * Makes a server, an unsharded database or an external service take `factor` times as long for each
   * request or call from now on; 1 is normal speed.
   */
  setSlowerBy(nodeId: string, factor: number): void {
    const type = this.design.nodes.find((node) => node.id === nodeId)?.type;
    const target =
      this.externals.get(nodeId) ??
      this.stores.get(nodeId) ??
      (type === "server" || type === "database" ? this.servers.get(nodeId) : undefined);
    if (!target)
      throw new Error(`"${nodeId}" is not a server, unsharded database or external service in this design`);
    target.setSlowerBy(factor);
    if (factor <= 1) this.slowedSince.delete(nodeId);
    else if (this.slowedSince.get(nodeId)?.factor !== factor)
      this.slowedSince.set(nodeId, { time: this.sim.now, factor });
  }

  private isServer(nodeId: string): boolean {
    return this.design.nodes.some((node) => node.id === nodeId && node.type === "server");
  }

  /**
   * How many requests per simulated second each traffic source turns into particles for
   * animation (default 0, off). Sampling never changes the simulation's results.
   */
  setParticlesPerSecond(perSecond: number): void {
    this.particles.particlesPerSecond = perSecond;
  }

  /** The particles produced since the last call, oldest first. */
  drainParticles(): Particle[] {
    return this.particles.drain();
  }

  /**
   * How many requests per simulated second each traffic source traces (default 0, off). Tracing never
   * changes the simulation's results.
   */
  setTracesPerSecond(perSecond: number): void {
    this.traces.tracesPerSecond = perSecond;
  }

  /** The traces of requests that got their outcome since the last call, oldest first. */
  drainTraces(): Trace[] {
    return this.traces.drain();
  }

  /**
   * Metrics for the last `windowSeconds` of simulated time (default 5, at most
   * `LIVE_MAX_WINDOW_SECONDS`). The window starts on a bucket boundary, so it covers up to
   * a quarter of a second less than requested.
   */
  metrics(windowSeconds = 5): LiveMetrics {
    if (!(windowSeconds > 0 && windowSeconds <= LIVE_MAX_WINDOW_SECONDS)) {
      throw new RangeError(`windowSeconds must be above 0 and at most ${LIVE_MAX_WINDOW_SECONDS}`);
    }
    const now = this.sim.now;
    const from = now - seconds(windowSeconds);
    const inWindow = this.buckets.filter((bucket) => bucket.start >= from);
    // The current bucket always counts, even when the window is shorter than one bucket.
    const window = inWindow.length > 0 ? inWindow : this.buckets.slice(-1);
    const first = window[0]!;
    const covered = (now - first.start) / MICROS_PER_SECOND;
    const perSecond = (count: number) => (covered === 0 ? 0 : count / covered);

    const latencies = new Histogram();
    let completed = 0;
    let rejected = 0;
    const edgeRequests = this.design.edges.map(() => 0);
    const edgeRejected = this.design.edges.map(() => 0);
    for (const bucket of window) {
      completed += bucket.completed;
      rejected += bucket.rejected;
      latencies.merge(bucket.latencies);
      bucket.edgeRequests.forEach((count, i) => {
        edgeRequests[i]! += count;
      });
      bucket.edgeRejected.forEach((count, i) => {
        edgeRejected[i]! += count;
      });
    }
    const finished = completed + rejected;

    const reads = { all: 0, stale: 0 };
    const optionalCalls = { all: 0, without: 0 };
    const windowed: { read: number; dropped: number; delay?: Micros } = { read: 0, dropped: 0 };
    const result: LiveMetrics = {
      timeSeconds: now / MICROS_PER_SECOND,
      windowSeconds: covered,
      requests: { completed, rejected },
      errorRate: finished === 0 ? 0 : rejected / finished,
      throughputPerSecond: perSecond(completed),
      latency: summarizeLatency(latencies),
      nodes: this.design.nodes.map((node): LiveNodeMetrics => {
        if (node.type === "clients") {
          return {
            id: node.id,
            type: node.type,
            requestsPerSecond: this.sources.get(node.id)!.ratePerSecond,
            ...(node.retries > 0 && {
              retriesPerSecond: perSecond(
                window.reduce((sum, bucket) => sum + (bucket.retries.get(node.id) ?? 0), 0),
              ),
            }),
            ...(node.timeoutMs > 0 && {
              timedOutPerSecond: perSecond(
                window.reduce((sum, bucket) => sum + (bucket.timeouts.get(node.id) ?? 0), 0),
              ),
            }),
          };
        }
        const gateway = this.gateways.get(node.id);
        if (gateway) {
          const start = first.servers.get(node.id)!;
          return {
            id: node.id,
            type: node.type,
            completedPerSecond: perSecond(gateway.passed - start.completed),
            rejectedPerSecond: perSecond(gateway.refused - start.rejected),
          };
        }
        const external = this.externals.get(node.id);
        if (external) {
          const { answered, failed, refused, skipped } = external.counts;
          const start = first.servers.get(node.id)!;
          optionalCalls.all += external.optional.calls - start.optional!.calls;
          optionalCalls.without += external.optional.without - start.optional!.without;
          return {
            id: node.id,
            type: node.type,
            completedPerSecond: perSecond(answered - start.completed),
            rejectedPerSecond: perSecond(refused - start.rejected),
            failedPerSecond: perSecond(failed - start.failed),
            skippedPerSecond: perSecond(skipped - start.skipped!),
            breakerOpen: external.breakerOpen,
            down: external.isDown,
            ...(external.slowdown > 1 && { slowerBy: external.slowdown }),
          };
        }
        const edge = this.cdns.get(node.id);
        if (edge) {
          const start = first.servers.get(node.id)!;
          const hits = edge.files.hits - start.hits;
          return {
            id: node.id,
            type: node.type,
            // Requests answered at the edge; the rest show on the connection to the origin.
            completedPerSecond: perSecond(hits),
            rejectedPerSecond: 0,
            hitRate: edgeHitRate({
              hits,
              misses: edge.files.misses - start.misses,
              passedOn: edge.passedOn - start.passedOn!,
            }),
            storedItems: edge.files.size,
          };
        }
        const queue = this.queues.get(node.id);
        if (queue) {
          const { accepted, rejected, retried } = queue.stats;
          const start = first.servers.get(node.id)!;
          return {
            id: node.id,
            type: node.type,
            completedPerSecond: perSecond(accepted - start.completed),
            rejectedPerSecond: perSecond(rejected - start.rejected),
            ...(node.type === "queue" &&
              node.retries > 0 && { retriesPerSecond: perSecond(retried - start.failed) }),
            queueLength: queue.depth,
            oldestJobAgeMs: queue.oldestAge / MICROS_PER_MS,
            backlogAgeMs: queue.backlogAge / MICROS_PER_MS,
            jobsToRetry: queue.waitingToRetry.size,
            overdueMs: queue.overdue.now / MICROS_PER_MS,
          };
        }
        const stream = this.streams.get(node.id);
        if (stream) {
          const start = first.servers.get(node.id)!;
          return {
            id: node.id,
            type: node.type,
            completedPerSecond: perSecond(stream.published - start.completed),
            rejectedPerSecond: 0,
            queueLength: stream.depth,
            partitionLag: stream.partitionLags,
            oldestJobAgeMs: stream.oldestAge / MICROS_PER_MS,
            overdueMs: stream.overdue.now / MICROS_PER_MS,
          };
        }
        const sharding = this.shardings.get(node.id);
        if (sharding) {
          const totals = sharding.totals;
          const atStart = totals.map((_, i) => first.servers.get(`${node.id}#shard-${i + 1}`)!);
          const sum = (pick: (shard: { completed: number; rejected: number }) => number) =>
            totals.reduce((total, shard, i) => total + pick(shard) - pick(atStart[i]!), 0);
          const shardUtilization = totals.map((shard, i) =>
            covered === 0 ? 0 : busyShare(shard, atStart[i]!),
          );
          return {
            id: node.id,
            type: node.type,
            completedPerSecond: perSecond(sum((shard) => shard.completed)),
            rejectedPerSecond: perSecond(sum((shard) => shard.rejected)),
            utilization: Math.max(...shardUtilization),
            inService: sharding.shards.reduce((total, shard) => total + shard.inService, 0),
            queueLength: sharding.shards.reduce((total, shard) => total + shard.queueLength, 0),
            ...(node.type === "database" && {
              fullestShardConnections: Math.max(
                ...sharding.shards.map((shard) => shard.inService + shard.queueLength),
              ),
            }),
            ...(node.type === "database" &&
              node.rowLockMs > 0 && {
                waitingForRow: sharding.shards.reduce((total, shard) => total + shard.waitingForRow, 0),
              }),
            shardUtilization,
          };
        }
        const store = this.stores.get(node.id);
        if (store) {
          const now = store.totals;
          const start = first.servers.get(node.id)!;
          const readsNow = now.reads - start.reads!.reads;
          const stale = now.staleReads - start.reads!.staleReads;
          reads.all += readsNow;
          reads.stale += stale;
          const shardUtilization = store.machineTotals.map((machine, i) =>
            covered === 0 ? 0 : busyShare(machine, first.servers.get(`${node.id}#machine-${i + 1}`)!),
          );
          return {
            id: node.id,
            type: node.type,
            completedPerSecond: perSecond(now.completed - start.completed),
            rejectedPerSecond: perSecond(now.rejected - start.rejected),
            lostPerSecond: perSecond(now.lost - start.lost!),
            utilization: Math.max(...shardUtilization),
            inService: store.inService,
            queueLength: store.queueLength,
            shardUtilization,
            staleReadShare: share(stale, readsNow),
            down: store.isDown,
            ...(store.slowdown > 1 && { slowerBy: store.slowdown }),
          };
        }
        const index = this.searchIndexes.get(node.id);
        if (index) {
          const now = index.totals;
          const start = first.servers.get(node.id)!;
          const shardUtilization = index.shardTotals.map((shard, i) =>
            covered === 0 ? 0 : busyShare(shard, first.servers.get(`${node.id}#shard-${i + 1}`)!),
          );
          return {
            id: node.id,
            type: node.type,
            completedPerSecond: perSecond(now.completed - start.completed),
            rejectedPerSecond: perSecond(now.rejected - start.rejected),
            utilization: Math.max(...shardUtilization),
            inService: index.machines.reduce((total, machine) => total + machine.inService, 0),
            queueLength: index.machines.reduce((total, machine) => total + machine.queueLength, 0),
            shardUtilization,
            changesBehind: index.behind,
            searchLagMs: index.lag / MICROS_PER_MS,
            changesPerSecond: perSecond(now.changes - start.changes!),
          };
        }
        const resolver = this.dns.get(node.id);
        if (resolver) return { id: node.id, type: node.type, dnsAnswer: resolver.answer() };
        const group = this.groups.get(node.id);
        if (group) {
          const stats = group.stats;
          const start = first.servers.get(node.id)!;
          return {
            id: node.id,
            type: node.type,
            completedPerSecond: perSecond(stats.completed - start.completed),
            rejectedPerSecond: perSecond(stats.rejected - start.rejected),
            utilization: covered === 0 ? 0 : busyShare(stats, start),
            inService: group.inService,
            queueLength: group.queueLength,
            serversRunning: group.serversRunning,
            serversStarting: group.serversStarting,
          };
        }
        const balancer = this.balancers.get(node.id);
        if (balancer) {
          const start = first.servers.get(node.id)!;
          return {
            id: node.id,
            type: node.type,
            rejectedPerSecond: perSecond(balancer.refused - start.rejected),
            outOfRotation: balancer.outOfRotation(),
          };
        }
        const server = this.servers.get(node.id);
        if (!server) return { id: node.id, type: node.type };
        const stats = server.stats;
        const cache = this.caches.get(node.id);
        const start = first.servers.get(node.id)!;
        const replication = this.replications.get(node.id);
        const replicas = replication?.totals;
        const replicasAtStart = start.replicas;
        const replicaReads = replicas ? replicas.reads - replicasAtStart!.reads : 0;
        const staleReads = replicas ? replicas.staleReads - replicasAtStart!.staleReads : 0;
        const copying = this.copies.get(node.id);
        const copied = copying?.totals;
        const copiedReads = copied ? copied.reads - start.copied!.reads : 0;
        const copiedStale = copied ? copied.staleReads - start.copied!.staleReads : 0;
        reads.all += replicaReads + copiedReads;
        reads.stale += staleReads + copiedStale;
        const counts = this.windows.get(node.id);
        const readEvents = counts ? counts.totals.read - start.windows!.read : 0;
        const droppedLate = counts ? counts.totals.dropped - start.windows!.dropped : 0;
        const resultDelay = counts?.delay;
        const schedule = this.schedules.get(node.id);
        windowed.read += readEvents;
        windowed.dropped += droppedLate;
        if (resultDelay !== undefined) windowed.delay = Math.max(windowed.delay ?? 0, resultDelay);
        // Requests served by the node: the primary's, plus the replicas' reads.
        const completed =
          stats.completed -
          start.completed +
          (replicas ? replicas.completed - replicasAtStart!.completed : 0);
        const rejected =
          stats.rejected - start.rejected + (replicas ? replicas.rejected - replicasAtStart!.rejected : 0);
        return {
          id: node.id,
          type: node.type,
          completedPerSecond: perSecond(completed),
          rejectedPerSecond: perSecond(rejected),
          utilization: covered === 0 ? 0 : busyShare(stats, start),
          ...(server.slowdown > 1 && { slowerBy: server.slowdown }),
          inService: server.inService,
          queueLength: server.queueLength,
          ...(node.type === "server" && {
            waitingOnCalls: server.waitingOnCalls,
            down: server.isDown,
            lostPerSecond: perSecond(stats.lost - start.lost!),
          }),
          ...(node.type === "database" && {
            down: server.isDown,
            ...(node.rowLockMs > 0 && { waitingForRow: server.waitingForRow }),
            lostPerSecond: perSecond(
              stats.lost - start.lost! + (replicas ? replicas.lost - replicasAtStart!.lost : 0),
            ),
          }),
          ...((node.type === "server" || node.type === "worker" || node.type === "function") && {
            failedPerSecond: perSecond(stats.failed - start.failed),
          }),
          ...(counts && {
            lateDroppedShare: share(droppedLate, readEvents),
            ...(resultDelay !== undefined && { resultDelayMs: resultDelay / MICROS_PER_MS }),
          }),
          ...(schedule && {
            scheduled: true as const,
            running: schedule.state,
            nextStartMs: schedule.untilNext / MICROS_PER_MS,
            paidCores: schedule.latestPaidCores,
          }),
          ...(node.type === "function" && {
            instancesBusy: server.inService,
            instancesWarm: this.functions.get(node.id)!.idleWarm(this.sim.now),
            coldStartsPerSecond: perSecond(this.functions.get(node.id)!.coldStarts - start.coldStarts!),
          }),
          ...(replication &&
            replicas && {
              replicaUtilization: covered === 0 ? 0 : busyShare(replicas, replicasAtStart!),
              staleReadShare: share(staleReads, replicaReads),
              replicationLagMs: replication.lag / MICROS_PER_MS,
            }),
          ...(copying &&
            (this.takeovers.has(node.id)
              ? { tookOver: true, lostWrites: copying.lostWrites }
              : {
                  staleReadShare: share(copiedStale, copiedReads),
                  replicationLagMs: copying.lag / MICROS_PER_MS,
                })),
          ...(cache && {
            hitRate: hitRate(cache.hits - start.hits, cache.misses - start.misses),
            storedItems: cache.size,
          }),
        };
      }),
      edges: this.design.edges.map((edge, i) => ({
        from: edge.from,
        to: edge.to,
        requestsPerSecond: perSecond(edgeRequests[i]!),
        rejectedPerSecond: perSecond(edgeRejected[i]!),
      })),
      eventsProcessed: this.sim.eventsProcessed,
      // Set below, once the nodes above have added up their reads and calls.
      staleReadShare: 0,
      wentWithoutShare: 0,
      lostWrites: 0,
      searchLagMs: 0,
    };
    for (const node of result.nodes) {
      const down = this.downSince.get(node.id);
      if (down !== undefined) node.downForSeconds = (this.sim.now - down) / MICROS_PER_SECOND;
      const slowed = this.slowedSince.get(node.id);
      if (slowed) node.slowedForSeconds = (this.sim.now - slowed.time) / MICROS_PER_SECOND;
    }
    for (const index of this.searchIndexes.values())
      result.searchLagMs = Math.max(result.searchLagMs, index.lag / MICROS_PER_MS);
    for (const copying of this.copies.values()) result.lostWrites += copying.lostWrites;
    const droppedShare = share(windowed.dropped, windowed.read);
    if (droppedShare !== undefined) result.lateDroppedShare = droppedShare;
    if (windowed.delay !== undefined) result.resultDelayMs = windowed.delay / MICROS_PER_MS;
    result.staleReadShare = share(reads.stale, reads.all) ?? 0;
    result.wentWithoutShare = share(optionalCalls.without, optionalCalls.all) ?? 0;
    const jobs = { workers: 0, done: 0, failed: 0 };
    for (const node of this.design.nodes) {
      const start = first.servers.get(node.id);
      if (node.type === "worker") {
        const { completed, failed } = this.servers.get(node.id)!.stats;
        jobs.workers++;
        jobs.done += completed - start!.completed;
        jobs.failed += failed - start!.failed;
      }
      // A job put back for another try has not failed yet, whatever the queue's setting is by now.
      if (node.type === "queue") jobs.failed -= this.queues.get(node.id)!.stats.retried - start!.failed;
    }
    if (jobs.workers > 0) result.jobErrorRate = share(jobs.failed, jobs.done + jobs.failed) ?? 0;
    return result;
  }

  private currentBucket(): Bucket {
    return this.buckets[this.buckets.length - 1]!;
  }

  private record(request: SimRequest, outcome: "ok" | "rejected"): void {
    if (request.trace) this.traces.collect(request, outcome, this.sim.now);
    const bucket = this.currentBucket();
    if (outcome === "ok") {
      bucket.completed++;
      bucket.latencies.record(latencyOf(request, this.sim.now));
    } else {
      bucket.rejected++;
      for (const edgeIndex of request.route ?? []) bucket.edgeRejected[edgeIndex]!++;
    }
  }

  private startBucket(): void {
    const servers = new Map<string, ServerReading>();
    for (const [id, server] of this.servers) {
      const { completed, rejected, failed, lost, busyCoreMicros, capacityMicros } = server.stats;
      const cache = this.caches.get(id);
      const hits = cache?.hits ?? 0;
      const misses = cache?.misses ?? 0;
      const replicas = this.replications.get(id)?.totals;
      const copied = this.copies.get(id)?.totals;
      const instances = this.functions.get(id);
      const counts = this.windows.get(id);
      servers.set(id, {
        ...(counts && { windows: counts.totals }),
        ...(copied && { copied }),
        ...(instances && { coldStarts: instances.coldStarts }),
        completed,
        rejected,
        failed,
        busyCoreMicros,
        capacityMicros,
        hits,
        misses,
        replicas,
        lost,
      });
    }
    for (const [id, sharding] of this.shardings) {
      sharding.totals.forEach((shard, i) => {
        servers.set(`${id}#shard-${i + 1}`, { ...shard, failed: 0, hits: 0, misses: 0 });
      });
    }
    for (const [id, store] of this.stores) {
      const { completed, rejected, lost, reads, staleReads } = store.totals;
      servers.set(id, {
        completed,
        rejected,
        lost,
        reads: { reads, staleReads },
        failed: 0,
        busyCoreMicros: 0,
        capacityMicros: 0,
        hits: 0,
        misses: 0,
      });
      store.machineTotals.forEach((machine, i) => {
        servers.set(`${id}#machine-${i + 1}`, { ...machine, failed: 0, hits: 0, misses: 0 });
      });
    }
    for (const [id, index] of this.searchIndexes) {
      servers.set(id, {
        ...index.totals,
        failed: 0,
        busyCoreMicros: 0,
        capacityMicros: 0,
        hits: 0,
        misses: 0,
      });
      index.shardTotals.forEach((shard, i) => {
        servers.set(`${id}#shard-${i + 1}`, { ...shard, failed: 0, hits: 0, misses: 0 });
      });
    }
    for (const [id, group] of this.groups) {
      const { completed, rejected, busyCoreMicros, capacityMicros } = group.stats;
      servers.set(id, { completed, rejected, failed: 0, busyCoreMicros, capacityMicros, hits: 0, misses: 0 });
    }
    for (const [id, balancer] of this.balancers) {
      servers.set(id, {
        completed: 0,
        rejected: balancer.refused,
        failed: 0,
        busyCoreMicros: 0,
        capacityMicros: 0,
        hits: 0,
        misses: 0,
      });
    }
    for (const [id, gateway] of this.gateways) {
      servers.set(id, {
        completed: gateway.passed,
        rejected: gateway.refused,
        failed: 0,
        busyCoreMicros: 0,
        capacityMicros: 0,
        hits: 0,
        misses: 0,
      });
    }
    for (const [id, external] of this.externals) {
      servers.set(id, {
        completed: external.counts.answered,
        rejected: external.counts.refused,
        failed: external.counts.failed,
        skipped: external.counts.skipped,
        optional: { ...external.optional },
        busyCoreMicros: 0,
        capacityMicros: 0,
        hits: 0,
        misses: 0,
      });
    }
    for (const [id, edge] of this.cdns) {
      servers.set(id, {
        completed: edge.files.hits,
        rejected: 0,
        failed: 0,
        busyCoreMicros: 0,
        capacityMicros: 0,
        hits: edge.files.hits,
        misses: edge.files.misses,
        passedOn: edge.passedOn,
      });
    }
    for (const [id, stream] of this.streams) {
      servers.set(id, {
        completed: stream.published,
        rejected: 0,
        failed: 0,
        busyCoreMicros: 0,
        capacityMicros: 0,
        hits: 0,
        misses: 0,
      });
    }
    for (const [id, queue] of this.queues) {
      const { accepted, rejected, retried } = queue.stats;
      servers.set(id, {
        completed: accepted,
        rejected,
        failed: retried,
        busyCoreMicros: 0,
        capacityMicros: 0,
        hits: 0,
        misses: 0,
      });
    }
    this.buckets.push({
      start: this.sim.now,
      completed: 0,
      rejected: 0,
      latencies: new Histogram(),
      servers,
      edgeRequests: this.design.edges.map(() => 0),
      edgeRejected: this.design.edges.map(() => 0),
      retries: new Map(),
      timeouts: new Map(),
    });
    if (this.buckets.length > MAX_BUCKETS + 1) this.buckets.shift();
  }
}
