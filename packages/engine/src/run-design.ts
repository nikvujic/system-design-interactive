import {
  type Design,
  type Node,
  type Outage,
  type Scenario,
  type TrafficEvent,
  zoneOutageServers,
} from "@sdi/schema";
import { buildDesign, edgeHitRate } from "./build-design";
import type { EventStream } from "./event-stream";
import type { EventWindows } from "./event-windows";
import type { ExternalService } from "./external-service";
import { Histogram } from "./histogram";
import { keepLongest, type MessageQueue } from "./message-queue";
import { latencyOf, type ServerStats, type SimRequest } from "./server";
import { Simulation } from "./simulation";
import { MICROS_PER_MS, MICROS_PER_SECOND, type Micros, seconds } from "./time";
import { trafficSchedule } from "./traffic";

export interface RunOptions {
  /** Simulated time to run, in seconds. */
  durationSeconds: number;
  /** Seed for every random stream. Same design + options = same result. */
  seed: number;
  /**
   * Requests sent during the first `warmupSeconds` are left out of the client-side results,
   * so an empty system filling up doesn't distort them. Default 0.
   */
  warmupSeconds?: number;
  /** How the clients' traffic changes during the run (a scenario's events). Default: none. */
  traffic?: readonly TrafficEvent[];
  /** When external services are down and servers crashed (a scenario's outages). Default: never. */
  outages?: readonly Outage[];
}

export interface LatencySummary {
  meanMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
}

export interface NodeResult {
  id: string;
  type: Node["type"];
  /**
   * Servers, databases and caches: requests answered and turned away, utilization and average requests
   * inside. External services: calls answered, and calls refused by the rate limit. Load balancers:
   * requests refused because no target was in rotation.
   */
  completed?: number;
  rejected?: number;
  utilization?: number;
  averageInFlight?: number;
  /**
   * External services only: calls that failed, took longer than their callers wait, or were not made
   * because the circuit breaker was open.
   */
  failed?: number;
  /** External services only: requests carry on without its answer, so its failures harm none of them. */
  optional?: boolean;
  /** Caches only: share of lookups that found their item, from 0 to 1. */
  hitRate?: number;
  /**
   * Servers and databases only: requests or queries lost to an outage, inside when it went down or sent to
   * it while down (a database's replicas included). NoSQL databases: reads and writes that failed because
   * too few copies were up.
   */
  lost?: number;
  /**
   * Serverless functions only: requests that started a new instance over the whole run; and after the
   * warm-up, requests run per second, answered or failed further down (not those refused by the
   * concurrency limit), and instances busy on average, which the provider bills.
   */
  coldStarts?: number;
  invocationsPerSecond?: number;
  busyInstances?: number;
  /** Databases whose writes lock rows only: writes waiting for a locked row, on average over the run. */
  waitingForRow?: number;
  /** The same for the one row that the most waited for. */
  longestRowLine?: number;
  /** Server groups only: servers paid for on average over the run (starting ones included), and the most at once. */
  servers?: { average: number; most: number };
  /**
   * Databases with read replicas only: the replicas together (reads answered, reads refused, average
   * share of busy cores), and the share of their reads that returned out-of-date data.
   */
  replicas?: { count: number; completed: number; rejected: number; utilization: number };
  staleReadShare?: number;
  /**
   * Copies that took over from the database they copy: when, in seconds of simulated time, and the writes
   * confirmed to clients whose changes had not reached the copy, which are lost.
   */
  tookOverAtSeconds?: number;
  lostWrites?: number;
  /**
   * Databases with more than one shard only: each shard's queries answered and refused, and its
   * share of busy cores. `completed` and `rejected` above add up all shards, and `utilization` is
   * the busiest shard's, because that shard is the first to run out. For a NoSQL database, its machines,
   * each counting every copy of a read or write it worked on; `completed` and `rejected` above then count
   * each read or write once.
   */
  shards?: { completed: number; rejected: number; utilization: number }[];
  /**
   * Queues and streams only: `completed` and `rejected` count jobs taken in (events published) and refused;
   * these are the jobs still waiting at the end of the run, how long the oldest of them had waited, and the
   * longest any waited to be taken after the warm-up, in milliseconds.
   */
  jobsWaitingAtEnd?: number;
  oldestJobAgeMs?: number;
  longestJobWaitMs?: number;
  /** For queues and streams: the same for the jobs of each clients node alone, by its id. */
  longestJobWaitMsOf?: Record<string, number>;
  /** Queues and streams only: how much longer any waited than their workers' schedules plan for. */
  overdueMs?: number;
  /**
   * Workers on a schedule only: the cores paid for on average after the warm-up, over whole periods from one
   * due run to a later one. `undefined` when the run was too short for one.
   */
  paidCores?: number;
  scheduled?: true;
  /** Workers on a schedule only: when its runs were working, starts not counted, as shares of the whole run. */
  worked?: { from: number; to: number }[];
  /**
   * Search indexes only: changes the database saved that searches could still miss at the end of the run, and
   * the longest one took to show up in searches after the warm-up, counting those, in milliseconds.
   * `shards` lists the shards, each with all its copies together, and `utilization` is the busiest one's.
   */
  changesBehind?: number;
  searchLagMs?: number;
  /**
   * Workers that count a stream's events in windows only, after the warm-up: the share of the events they
   * read that came after their window's count was out and were dropped, and the longest from a window's end
   * to its count, in milliseconds, counting one overdue at the end of the run.
   */
  lateDroppedShare?: number;
  resultDelayMs?: number;
}

export interface RunResult {
  durationSeconds: number;
  warmupSeconds: number;
  /**
   * Client-side view, for requests sent after the warm-up. Requests still in flight at the end are
   * not counted, except that one waiting to retry counts as rejected.
   */
  requests: { completed: number; rejected: number };
  /** Share of finished requests that failed (rejected), from 0 to 1. */
  errorRate: number;
  /** Completed requests per second of measured time. */
  throughputPerSecond: number;
  /** End-to-end latency as clients see it, or `undefined` if no request completed. */
  latency: LatencySummary | undefined;
  /** Per-node view over the whole run, including the warm-up. */
  nodes: NodeResult[];
  /**
   * With queues or streams: the longest from a job being queued (or an event published) to a worker
   * starting it after the warm-up, counting
   * jobs still waiting at the end, in milliseconds. A retry counts from when the job was first queued.
   * 0 without queues.
   */
  longestJobWaitMs: number;
  /** The same for the jobs that each clients node's requests caused, by its id; without the ones that caused none. */
  longestJobWaitMsOf: Record<string, number>;
  /**
   * With workers: jobs created after the warm-up that a worker finished, and those that failed because
   * a node the worker called (such as an overloaded database) refused the work. Clients never see
   * these failures, since they were answered when the job was queued.
   */
  jobs: { completed: number; failed: number };
  /** Share of finished jobs that failed, from 0 to 1; 0 without jobs. */
  jobErrorRate: number;
  /**
   * Share of database reads answered after the warm-up that returned out-of-date data, from 0 to 1,
   * over every database with read replicas and every NoSQL database. 0 without them, since a primary is always current.
   */
  staleReadShare: number;
  /**
   * Share of calls after the warm-up to external services that requests can go without which brought no
   * answer: failed, refused, or never made because of an open circuit breaker. 0 without such services.
   */
  wentWithoutShare: number;
  /**
   * Writes users were told were saved that a copy of a database never got because it took over from its
   * source first, over the whole run. 0 without a takeover.
   */
  lostWrites: number;
  /**
   * With a search index: the longest a change the database had saved took to show up in searches after the
   * warm-up, in milliseconds, counting changes still not in the index at the end. 0 without one.
   */
  searchLagMs: number;
  /**
   * With workers that count a stream's events in windows, after the warm-up: the share of events dropped for
   * coming after their window's count was out, from 0 to 1, and the longest from a window's end until its
   * count was out on every worker, in milliseconds. `undefined` without any, or when nothing was measured.
   */
  lateDroppedShare: number | undefined;
  resultDelayMs: number | undefined;
  /** Simulation work done; useful for performance reporting. */
  eventsProcessed: number;
}

/** Runs a design through a scenario: its duration, warm-up, traffic changes and outages. */
export function runScenario(design: Design, scenario: Scenario, seed: number): RunResult {
  return runDesign(design, {
    durationSeconds: scenario.durationSeconds,
    warmupSeconds: scenario.warmupSeconds,
    seed,
    traffic: scenario.events,
    // A zone outage crashes the servers in the zone as the design has them.
    outages: [
      ...scenario.outages,
      ...scenario.zoneOutages.flatMap((outage) =>
        zoneOutageServers(design, outage).map((node) => ({
          node,
          atSeconds: outage.atSeconds,
          durationSeconds: outage.durationSeconds,
        })),
      ),
    ],
  });
}

/**
 * Builds the simulation described by a validated design, runs it and summarizes the results.
 * The design must come from `parseDesign`; graph rules (no loops, valid connections) are assumed.
 */
export function runDesign(design: Design, options: RunOptions): RunResult {
  const warmupSeconds = options.warmupSeconds ?? 0;
  if (!(options.durationSeconds > warmupSeconds && warmupSeconds >= 0)) {
    throw new RangeError("durationSeconds must be greater than warmupSeconds, and warmupSeconds >= 0");
  }
  const warmupEnd = seconds(warmupSeconds);
  const sim = new Simulation();

  const latencies = new Histogram();
  let completed = 0;
  let rejected = 0;
  const record = (request: SimRequest, outcome: "ok" | "rejected") => {
    if (request.createdAt < warmupEnd) return;
    if (outcome === "ok") {
      completed++;
      latencies.record(latencyOf(request, sim.now));
    } else {
      rejected++;
    }
  };

  const jobs = { completed: 0, failed: 0 };
  const recordJob = (job: SimRequest, outcome: "ok" | "rejected") => {
    if (job.createdAt < warmupEnd) return;
    if (outcome === "ok") jobs.completed++;
    else jobs.failed++;
  };

  const {
    servers,
    caches,
    cdns,
    gateways,
    externals,
    groups,
    functions,
    balancers,
    replications,
    copies,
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
  } = buildDesign(sim, design, options.seed, record, {
    onJobResult: recordJob,
  });
  /** Everything that answers reads which may be out of date. */
  const readers = [...replications.values(), ...copies.values(), ...stores.values()];
  // Reads counted before the warm-up ends, subtracted at the end so only measured reads count.
  const readsAtWarmup = { reads: 0, staleReads: 0 };
  let optionalAtWarmup = optionalCalls(externals.values());
  // Each function's requests run and instance time at the end of the warm-up, so its bill leaves out the
  // cold starts of the first requests, as the latency does.
  const functionsAtWarmup = new Map<string, { runs: number; busy: Micros }>();
  sim.schedule(warmupEnd, () => {
    optionalAtWarmup = optionalCalls(externals.values());
    for (const id of functions.keys()) {
      const { completed, failed, busyCoreMicros } = servers.get(id)!.stats;
      functionsAtWarmup.set(id, { runs: completed + failed, busy: busyCoreMicros });
    }
    for (const queue of queues.values()) queue.resetLongestWait();
    for (const stream of streams.values()) stream.resetLongestWait();
    for (const index of searchIndexes.values()) index.resetLongestLag();
    for (const counts of windows.values()) counts.startMeasuring();
    for (const schedule of schedules.values()) schedule.startMeasuring();
    for (const replication of readers) {
      readsAtWarmup.reads += replication.totals.reads;
      readsAtWarmup.staleReads += replication.totals.staleReads;
    }
  });
  for (const step of trafficSchedule(design, options.traffic ?? [])) {
    sim.schedule(step.atMicros, () => sources.get(step.clients)?.setRate(step.requestsPerSecond));
  }

  // Ends first: where one outage follows another at once, the node must stay down.
  const outages = options.outages ?? [];
  // A slowed node keeps answering, more slowly; the others go down. A node covered by several outages at
  // once, such as its own and its zone's, comes back only when the last of them ends.
  const active = new Map<string, number>();
  const affect = (node: string, slowerBy: number | undefined, on: boolean) => {
    const key = slowerBy === undefined ? node : `${node}#slow`;
    const count = (active.get(key) ?? 0) + (on ? 1 : -1);
    active.set(key, count);
    if (on ? count !== 1 : count !== 0) return;
    if (slowerBy === undefined)
      (externals.get(node) ?? databaseOutages.get(node) ?? servers.get(node))?.setDown(on);
    else (externals.get(node) ?? stores.get(node) ?? servers.get(node))?.setSlowerBy(on ? slowerBy : 1);
  };
  for (const { node, atSeconds, durationSeconds, slowerBy } of outages)
    sim.schedule(seconds(atSeconds + durationSeconds), () => affect(node, slowerBy, false));
  for (const { node, atSeconds, slowerBy } of outages)
    sim.schedule(seconds(atSeconds), () => affect(node, slowerBy, true));

  sim.run(seconds(options.durationSeconds));
  // A request still waiting to retry has failed every try so far; it counts as failed, so a design
  // cannot look better because its clients wait long between tries.
  for (const request of waitingToRetry) record(request, "rejected");
  for (const queue of queues.values()) for (const job of queue.waitingToRetry) recordJob(job, "rejected");

  const measuredSeconds = options.durationSeconds - warmupSeconds;
  let reads = -readsAtWarmup.reads;
  let staleReads = -readsAtWarmup.staleReads;
  for (const replication of readers) {
    reads += replication.totals.reads;
    staleReads += replication.totals.staleReads;
  }
  const finished = completed + rejected;
  const optional = optionalCalls(externals.values());
  /** A function's cold starts, and what it ran after the warm-up, for its bill. */
  const functionBilling = (id: string, stats: ServerStats) => {
    const start = functionsAtWarmup.get(id) ?? { runs: 0, busy: 0 };
    const measured = sim.now - warmupEnd;
    return {
      coldStarts: functions.get(id)!.coldStarts,
      invocationsPerSecond: (stats.completed + stats.failed - start.runs) / (measured / MICROS_PER_SECOND),
      busyInstances: (stats.busyCoreMicros - start.busy) / measured,
    };
  };
  return {
    durationSeconds: options.durationSeconds,
    warmupSeconds,
    requests: { completed, rejected },
    errorRate: finished === 0 ? 0 : rejected / finished,
    throughputPerSecond: completed / measuredSeconds,
    latency: summarizeLatency(latencies),
    nodes: design.nodes.map((node): NodeResult => {
      const queue = queues.get(node.id);
      if (queue) {
        return {
          id: node.id,
          type: node.type,
          completed: queue.stats.accepted,
          rejected: queue.stats.rejected,
          jobsWaitingAtEnd: queue.depth,
          oldestJobAgeMs: queue.oldestAge / MICROS_PER_MS,
          longestJobWaitMs: queue.longestWait / MICROS_PER_MS,
          longestJobWaitMsOf: longestWaitsMs([queue]),
          overdueMs: queue.overdue.longest / MICROS_PER_MS,
        };
      }
      const stream = streams.get(node.id);
      if (stream) {
        return {
          id: node.id,
          type: node.type,
          completed: stream.published,
          rejected: 0,
          jobsWaitingAtEnd: stream.depth,
          oldestJobAgeMs: stream.oldestAge / MICROS_PER_MS,
          longestJobWaitMs: stream.longestWait / MICROS_PER_MS,
          longestJobWaitMsOf: longestWaitsMs([stream]),
          overdueMs: stream.overdue.longest / MICROS_PER_MS,
        };
      }
      const sharding = shardings.get(node.id);
      if (sharding) {
        const shards = sharding.shards.map((shard) => {
          const { completed, rejected, utilization } = shard.stats;
          return { completed, rejected, utilization };
        });
        return {
          id: node.id,
          type: node.type,
          completed: shards.reduce((sum, shard) => sum + shard.completed, 0),
          rejected: shards.reduce((sum, shard) => sum + shard.rejected, 0),
          utilization: Math.max(...shards.map((shard) => shard.utilization)),
          averageInFlight: sharding.shards.reduce((sum, shard) => sum + shard.stats.averageInFlight, 0),
          ...(node.type === "database" &&
            node.rowLockMs > 0 && {
              waitingForRow: sharding.shards.reduce(
                (sum, shard) => sum + shard.stats.averageWaitingForRow,
                0,
              ),
              longestRowLine: Math.max(...sharding.shards.map((shard) => shard.stats.longestRowLine)),
            }),
          shards,
        };
      }
      const store = stores.get(node.id);
      if (store) {
        const { completed, rejected, lost, reads, staleReads } = store.totals;
        const machines = store.machineTotals;
        return {
          id: node.id,
          type: node.type,
          completed,
          rejected,
          lost,
          utilization: Math.max(...machines.map((machine) => machine.utilization)),
          averageInFlight: machines.reduce((sum, machine) => sum + machine.averageInFlight, 0),
          staleReadShare: share(staleReads, reads),
          shards: machines.map(({ completed, rejected, utilization }) => ({
            completed,
            rejected,
            utilization,
          })),
        };
      }
      const index = searchIndexes.get(node.id);
      if (index) {
        const { completed, rejected } = index.totals;
        const shards = index.shardTotals;
        return {
          id: node.id,
          type: node.type,
          completed,
          rejected,
          utilization: Math.max(...shards.map((shard) => shard.utilization)),
          averageInFlight: shards.reduce((sum, shard) => sum + shard.averageInFlight, 0),
          shards: shards.map(({ completed, rejected, utilization }) => ({
            completed,
            rejected,
            utilization,
          })),
          changesBehind: index.behind,
          searchLagMs: index.longestLag / MICROS_PER_MS,
        };
      }
      const group = groups.get(node.id);
      if (group) {
        const { completed, rejected, busyCoreMicros, capacityMicros, averageServers, mostServers } =
          group.stats;
        return {
          id: node.id,
          type: node.type,
          completed,
          rejected,
          utilization: capacityMicros === 0 ? 0 : busyCoreMicros / capacityMicros,
          servers: { average: averageServers, most: mostServers },
        };
      }
      const balancer = balancers.get(node.id);
      if (balancer) return { id: node.id, type: node.type, rejected: balancer.refused };
      const gateway = gateways.get(node.id);
      if (gateway)
        return { id: node.id, type: node.type, completed: gateway.passed, rejected: gateway.refused };
      const external = externals.get(node.id);
      if (external) {
        const { answered, failed, refused, skipped } = external.counts;
        return {
          id: node.id,
          type: node.type,
          completed: answered,
          rejected: refused,
          failed: failed + skipped,
          ...(node.type === "external_service" && node.onFailure === "go_without" && { optional: true }),
        };
      }
      const edge = cdns.get(node.id);
      if (edge) {
        // Requests answered at the edge; the rest went on to the origin.
        return {
          id: node.id,
          type: node.type,
          completed: edge.files.hits,
          hitRate: edgeHitRate({ hits: edge.files.hits, misses: edge.files.misses, passedOn: edge.passedOn }),
        };
      }
      const server = servers.get(node.id);
      if (!server) return { id: node.id, type: node.type };
      const stats = server.stats;
      const cache = caches.get(node.id);
      const replication = replications.get(node.id);
      const replicas = replication?.totals;
      // A copy's own reads, from the replication that keeps it up to date.
      const copied = copies.get(node.id)?.totals;
      return {
        id: node.id,
        type: node.type,
        completed: stats.completed,
        rejected: stats.rejected,
        utilization: stats.utilization,
        averageInFlight: stats.averageInFlight,
        ...(node.type === "server" && { lost: stats.lost }),
        ...(node.type === "database" && {
          lost: stats.lost + (replicas?.lost ?? 0),
          ...(node.rowLockMs > 0 && {
            waitingForRow: stats.averageWaitingForRow,
            longestRowLine: stats.longestRowLine,
          }),
        }),
        ...(node.type === "function" && functionBilling(node.id, stats)),
        ...(windows.has(node.id) && windowResults([windows.get(node.id)!])),
        ...(schedules.has(node.id) && {
          scheduled: true,
          worked: schedules
            .get(node.id)!
            .worked.map(({ from, to }) => ({ from: from / sim.now, to: to / sim.now })),
          paidCores: schedules.get(node.id)!.averagePaidCores,
        }),
        ...(cache && { hitRate: hitRate(cache.hits, cache.misses) }),
        ...(replication &&
          replicas && {
            replicas: {
              count: replication.replicaCount,
              completed: replicas.completed,
              rejected: replicas.rejected,
              utilization: replicas.busyCoreMicros / sim.now / (server.cores * replication.replicaCount),
            },
            staleReadShare: share(replicas.staleReads, replicas.reads),
          }),
        ...(copied && { staleReadShare: share(copied.staleReads, copied.reads) }),
        ...(takeovers.has(node.id) && {
          tookOverAtSeconds: takeovers.get(node.id)! / MICROS_PER_SECOND,
          lostWrites: copies.get(node.id)!.lostWrites,
        }),
      };
    }),
    longestJobWaitMs: Math.max(
      0,
      ...[...queues.values(), ...streams.values()].map((source) => source.longestWait / MICROS_PER_MS),
    ),
    longestJobWaitMsOf: longestWaitsMs([...queues.values(), ...streams.values()]),
    jobs,
    jobErrorRate: share(jobs.failed, jobs.completed + jobs.failed) ?? 0,
    staleReadShare: share(staleReads, reads) ?? 0,
    wentWithoutShare:
      share(optional.without - optionalAtWarmup.without, optional.calls - optionalAtWarmup.calls) ?? 0,
    lostWrites: [...copies.values()].reduce((sum, copying) => sum + copying.lostWrites, 0),
    searchLagMs: Math.max(0, ...[...searchIndexes.values()].map((index) => index.longestLag / MICROS_PER_MS)),
    ...windowResults([...windows.values()]),
    eventsProcessed: sim.eventsProcessed,
  };
}

/** The longest wait of each clients node's jobs, by its id, over all of these queues and streams. */
function longestWaitsMs(sources: readonly (MessageQueue | EventStream)[]): Record<string, number> {
  const longest = new Map<string, Micros>();
  for (const source of sources)
    for (const [clients, waited] of source.longestWaits()) keepLongest(longest, clients, waited);
  return Object.fromEntries([...longest].map(([clients, waited]) => [clients, waited / MICROS_PER_MS]));
}

/** The share of late events these workers dropped, and the longest a window's count took, together. */
function windowResults(all: readonly EventWindows[]) {
  const totals = all.map((counts) => counts.totals);
  const delays = all.flatMap((counts) => counts.longestDelay ?? []);
  return {
    lateDroppedShare: share(
      totals.reduce((sum, { dropped }) => sum + dropped, 0),
      totals.reduce((sum, { read }) => sum + read, 0),
    ),
    resultDelayMs: delays.length === 0 ? undefined : Math.max(...delays) / MICROS_PER_MS,
  };
}

/** The calls requests could go without to these external services together, and how many brought no answer. */
function optionalCalls(services: Iterable<ExternalService>): { calls: number; without: number } {
  const total = { calls: 0, without: 0 };
  for (const { optional } of services) {
    total.calls += optional.calls;
    total.without += optional.without;
  }
  return total;
}

/** Share of lookups that were hits, or `undefined` without lookups. */
export function hitRate(hits: number, misses: number): number | undefined {
  return share(hits, hits + misses);
}

/** `part / whole`, or `undefined` when `whole` is 0. */
export function share(part: number, whole: number): number | undefined {
  return whole === 0 ? undefined : part / whole;
}

/** Client-side latency percentiles in milliseconds, or `undefined` if nothing was recorded. */
export function summarizeLatency(latencies: Histogram): LatencySummary | undefined {
  if (latencies.count === 0) return undefined;
  const toMs = (micros: number) => micros / MICROS_PER_MS;
  return {
    meanMs: toMs(latencies.mean!),
    p50Ms: toMs(latencies.percentile(50)!),
    p95Ms: toMs(latencies.percentile(95)!),
    p99Ms: toMs(latencies.percentile(99)!),
    maxMs: toMs(latencies.max!),
  };
}
