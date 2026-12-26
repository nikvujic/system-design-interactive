import type { RandomStream } from "./random";
import type { Simulation } from "./simulation";
import type { Micros } from "./time";
import type { TraceRecorder } from "./traces";

/** One request traveling through the simulated system. */
export interface SimRequest {
  id: number;
  /** When the client sent it. Latency is measured from here. */
  createdAt: Micros;
  /**
   * When what it tells of happened, if not when it was sent: an event from a phone that was offline comes
   * late. An event published to a stream has it from the request that published it.
   */
  happenedAt?: Micros;
  /** The clients node it came from, or the one whose request caused this job. Set only in designs with jobs. */
  clients?: string;
  /** The data item it asks for, from 0 (the most popular). Set only in designs with a cache. */
  item?: number;
  /** Whether it changes data rather than reading it. */
  write?: boolean;
  /** Whether it searches the data by words rather than reading one item. */
  search?: boolean;
  /**
   * Time that adds to the latency the client sees but that no node's capacity limits: travel over
   * networks, such as between the users and the servers and back, and an API gateway's own work. The
   * request is not held up on its way; only its measured latency grows.
   */
  travel?: Micros;
  /** The users' round trip to the servers, carried so a CDN can add it to a request it passes on. */
  originTrip?: Micros;
  /**
   * The round trip of the call it is on now, between the caller's place and the one called; a service
   * that times out its caller counts it, since the caller's wait includes it.
   */
  callTrip?: Micros;
  /** Behind a DNS: the connection it sends this request on, picked by the users before sending. */
  dnsEdge?: number;
  /**
   * Work a node does for itself rather than for a client, such as applying a replicated change.
   * It is never refused, waits without taking a connection, and is not counted as served.
   */
  background?: boolean;
  /**
   * With a client timeout: when this try was sent, the travel it had gathered before, and how long the
   * client waits, so its wait can be told at any moment (time inside the system plus new travel).
   */
  patience?: { start: Micros; travelBefore: Micros; limit: Micros; clients: string };
  /** Set once the client has the request's outcome, so a timeout firing later does nothing. */
  settled?: boolean;
  /**
   * Set when the client gave up waiting. The nodes still working on it finish their work, but its
   * outcome no longer reaches the client, which counted it as failed when it gave up.
   */
  timedOut?: boolean;
  /** Jobs only: how many times a worker has tried and failed it, when its queue retries failed jobs. */
  failedTries?: number;
  /** Set when the request was sampled for animation (see `ParticleSampler`). */
  particleId?: number;
  /** Set when the request is traced (see `TraceSampler`): the nodes it visits report to it. */
  trace?: TraceRecorder;
  /** Live runs only: indexes of the connections the request traveled, in order. */
  route?: number[];
  /** Set while a server waits for another node to answer: how that node hands back its outcome. */
  reply?: (outcome: Outcome) => void;
  /**
   * Called once the request has its final outcome, answered or rejected. Load balancers that pick
   * the target with the fewest requests in progress use it to count them.
   */
  whenFinished?: ((outcome: Outcome) => void)[];
  /**
   * Set by clients that retry: called when the request was rejected, and returns true if the
   * client will send it again, so this outcome is not its final one.
   */
  retry?: () => boolean;
}

export type Outcome = "ok" | "rejected";

/** The latency a client sees for a request answered at `now`: time inside the system plus travel. */
export function latencyOf(request: SimRequest, now: Micros): Micros {
  return now - request.createdAt + (request.travel ?? 0);
}

export interface ServerConfig {
  /** Requests that can be worked on at the same time. */
  cores: number;
  /** Requests that can wait for a free core. Beyond this, new requests are rejected. */
  queueCapacity: number;
  /** Requests open at once, on a core or waiting for a node they called; beyond this they queue. No limit without it. */
  maxInProgress?: number;
  /** Draws how long one request takes to process; it may depend on the request, such as reads and writes. */
  serviceTime: (rng: RandomStream, request: SimRequest) => Micros;
  /**
   * Sends the request on to another node (such as a database) after processing, and calls `reply`
   * with the outcome. The request stays inside the server until then, but does not hold a core.
   * Without it, a request is answered as soon as it is processed.
   */
  call?: (request: SimRequest, reply: (outcome: Outcome) => void) => void;
  /**
   * With `call`, keep the request's core until the called node answers, as a worker thread blocked
   * on a database write does. By default the core is freed for the next request while waiting.
   */
  holdCoreWhileCalling?: boolean;
  /** Called when a core becomes free and nothing is waiting for it, so work can be handed over. */
  onCoreFree?: () => void;
  /**
   * For a database whose writes lock the row they change. The row of a request, or `undefined` if it locks
   * none, and how long it stays locked after the work. A request whose row is locked waits its turn without
   * a core; whether it waits for a row or keeps one locked, it uses a connection, so it counts against
   * `cores + queueCapacity`.
   */
  rowLocks?: { rowOf: (request: SimRequest) => number | undefined; holdFor: Micros };
}

/** First-in, first-out queue. Avoids `Array.shift()`, which copies the whole array each time. */
export class Fifo<T> {
  private items: T[] = [];
  private head = 0;

  get length(): number {
    return this.items.length - this.head;
  }

  push(item: T): void {
    this.items.push(item);
  }

  /** The first item, without removing it. */
  peek(): T | undefined {
    return this.head < this.items.length ? this.items[this.head] : undefined;
  }

  /** Every item, from the first to the last, without removing any. */
  *[Symbol.iterator](): Iterator<T> {
    for (let i = this.head; i < this.items.length; i++) yield this.items[i]!;
  }

  shift(): T | undefined {
    if (this.head >= this.items.length) return undefined;
    const item = this.items[this.head++];
    // Drop the consumed prefix now and then so memory doesn't grow without bound.
    if (this.head > 1024 && this.head * 2 > this.items.length) {
      this.items = this.items.slice(this.head);
      this.head = 0;
    }
    return item;
  }
}

/** The requests waiting for one locked row, and the time they waited for it, summed over all of them. */
class RowLine {
  private waiting = new Fifo<SimRequest>();
  private waitedMicros = 0;
  private lastChange: Micros = 0;

  push(request: SimRequest, now: Micros): void {
    this.waitedMicros = this.waitedUntil(now);
    this.lastChange = now;
    this.waiting.push(request);
  }

  shift(now: Micros): SimRequest | undefined {
    this.waitedMicros = this.waitedUntil(now);
    this.lastChange = now;
    const next = this.waiting.shift();
    // The line itself is kept for the rest of the run, so it must not keep the requests that left it.
    if (next !== undefined && this.waiting.length === 0) this.waiting = new Fifo();
    return next;
  }

  waitedUntil(now: Micros): number {
    return this.waitedMicros + this.waiting.length * (now - this.lastChange);
  }
}

/** Counters a server keeps about everything it has done so far. */
export interface ServerStats {
  /** Requests answered successfully. */
  completed: number;
  /** Requests turned away because the queue was full. */
  rejected: number;
  /** Requests that were processed here but failed because the node called afterwards refused them. */
  failed: number;
  /** Requests that found every core busy and had to wait. */
  waited: number;
  /** Requests lost to a crash: those inside when it went down, and those sent to it while it was down. */
  lost: number;
  /** Average number of requests inside the server (waiting, in service or calling) since time 0. */
  averageInFlight: number;
  /** Average number of requests waiting for a row that another has locked, since time 0. */
  averageWaitingForRow: number;
  /** The same for the one row that the most waited for. */
  longestRowLine: number;
  /** Average share of cores that were busy since time 0, from 0 to 1. */
  utilization: number;
  /**
   * Running totals behind the averages: core-microseconds spent busy, and request-microseconds
   * spent inside the server. Differences between two readings give averages over any period.
   */
  busyCoreMicros: number;
  inFlightMicros: number;
  /** Core-microseconds available: cores times time, summed as the number of cores changes. */
  capacityMicros: number;
}

/**
 * A server with a fixed number of cores and a bounded waiting queue.
 * Arriving requests start on a free core, otherwise wait, otherwise are rejected.
 * Databases and caches use the same model, with queries and lookups as requests.
 */
export class Server {
  private busyCores = 0;
  private readonly waiting = new Fifo<SimRequest>();
  /** With row locks: the row of each request that has one locked, and who waits or has waited for each row. */
  private readonly rowHeldBy = new Map<SimRequest, number>();
  private readonly lockedRows = new Set<number>();
  /** Kept once a row has had anyone waiting, for the time spent waiting for it. */
  private readonly rowLines = new Map<number, RowLine>();
  private rowWaiters = 0;
  /** Requests whose work is done and that keep their row locked a while longer. */
  private holding = 0;
  /** Waiting requests that are background work; they do not count against the queue capacity. */
  private waitingBackground = 0;
  /** Requests processed here that wait for another node's answer. */
  private calling = 0;
  /**
   * Requests on a core or waiting for a called node, so a crash can fail them. Each keeps its slot
   * until it leaves; the code finishing it knows the slot, so no lookup is needed.
   */
  private slots: (SimRequest | undefined)[] = [];
  private freeSlots: number[] = [];
  private down = false;
  private slowerBy = 1;
  /** Counts crashes. Work started before the latest one finds a different number and is dropped. */
  private crashes = 0;

  private completed = 0;
  private rejected = 0;
  private failed = 0;
  private waited = 0;
  private lost = 0;
  // Time-weighted totals: "requests inside x how long they were inside", summed over time.
  private inFlightArea = 0;
  private rowWaiterArea = 0;
  private busyCoreArea = 0;
  private capacityArea = 0;
  /** Servers built during a run, such as those a server group starts, count from that moment. */
  private lastChange: Micros;

  constructor(
    private readonly sim: Simulation,
    private config: ServerConfig,
    private readonly rng: RandomStream,
    private readonly onDone: (request: SimRequest, outcome: Outcome) => void,
  ) {
    if (!Number.isInteger(config.cores) || config.cores < 1) {
      throw new RangeError(`cores must be a positive integer, got ${config.cores}`);
    }
    this.lastChange = sim.now;
  }

  get cores(): number {
    return this.config.cores;
  }

  /** Requests currently being processed. */
  get inService(): number {
    return this.busyCores;
  }

  /**
   * Requests currently inside without a core, not counting background work or those waiting for another
   * node: waiting for a core or for a locked row, or keeping a row locked after their work.
   */
  get queueLength(): number {
    return this.waiting.length - this.waitingBackground + this.rowWaiters + this.holding;
  }

  /** Requests currently waiting for a row that another has locked. */
  get waitingForRow(): number {
    return this.rowWaiters;
  }

  /** Requests currently waiting for another node's answer, without holding a core. */
  get waitingOnCalls(): number {
    return this.calling;
  }

  get stats(): ServerStats {
    const now = this.sim.now;
    const elapsed = now - this.lastChange;
    const inFlightArea = this.inFlightArea + this.inFlight * elapsed;
    const busyCoreArea = this.busyCoreArea + this.busyCores * elapsed;
    const capacityArea = this.capacityArea + this.config.cores * elapsed;
    return {
      completed: this.completed,
      rejected: this.rejected,
      failed: this.failed,
      waited: this.waited,
      lost: this.lost,
      averageInFlight: now === 0 ? 0 : inFlightArea / now,
      averageWaitingForRow:
        now === 0 ? 0 : (this.rowWaiterArea + this.rowWaiters * (now - this.lastChange)) / now,
      longestRowLine: now === 0 ? 0 : this.longestRowWait(now) / now,
      utilization: capacityArea === 0 ? 0 : busyCoreArea / capacityArea,
      busyCoreMicros: busyCoreArea,
      inFlightMicros: inFlightArea,
      capacityMicros: capacityArea,
    };
  }

  private longestRowWait(now: Micros): number {
    let longest = 0;
    for (const line of this.rowLines.values()) longest = Math.max(longest, line.waitedUntil(now));
    return longest;
  }

  /**
   * Changes cores, queue capacity or service time while running, keeping every request inside. Extra
   * cores start waiting work at once; with fewer cores, running work finishes and no new work starts
   * until fewer than the new number are busy. Utilization counts the cores there were at each moment.
   */
  reconfigure(
    changes: Partial<Pick<ServerConfig, "cores" | "queueCapacity" | "maxInProgress" | "serviceTime">>,
  ): void {
    if (changes.cores !== undefined && (!Number.isInteger(changes.cores) || changes.cores < 1)) {
      throw new RangeError(`cores must be a positive integer, got ${changes.cores}`);
    }
    this.accumulate();
    this.config = { ...this.config, ...changes };
    while (this.hasRoom) {
      const busy = this.busyCores;
      this.startNext();
      if (this.busyCores === busy) break;
    }
  }

  get isDown(): boolean {
    return this.down;
  }

  /** How many times as long each request takes as its service time says; 1 normally. */
  get slowdown(): number {
    return this.slowerBy;
  }

  /** Makes each request that starts from now on take `factor` times its service time; 1 is normal speed. */
  setSlowerBy(factor: number): void {
    if (!(factor >= 1)) throw new RangeError(`factor must be at least 1, got ${factor}`);
    this.slowerBy = factor;
  }

  /**
   * Crashes the server or brings it back. A crash fails every request inside it at once, as a client
   * whose connection drops sees, and the server refuses requests until it is back, empty.
   */
  setDown(down: boolean): void {
    if (down === this.down) return;
    this.accumulate();
    this.down = down;
    if (!down) return;
    this.crashes++;
    const lost = this.slots.filter((request) => request !== undefined);
    for (let next = this.waiting.shift(); next !== undefined; next = this.waiting.shift()) lost.push(next);
    for (const line of this.rowLines.values()) {
      const now = this.sim.now;
      for (let next = line.shift(now); next !== undefined; next = line.shift(now)) lost.push(next);
    }
    this.lockedRows.clear();
    this.rowHeldBy.clear();
    this.rowWaiters = 0;
    this.holding = 0;
    this.slots = [];
    this.freeSlots = [];
    this.busyCores = 0;
    this.calling = 0;
    this.waitingBackground = 0;
    for (const request of lost) this.lose(request);
  }

  private lose(request: SimRequest): void {
    // Background work, such as a change being copied here, is not a request anyone waits for.
    if (!request.background) this.lost++;
    this.onDone(request, "rejected");
  }

  receive(request: SimRequest): void {
    this.accumulate();
    if (this.down) {
      this.lose(request);
    } else if (this.config.rowLocks && !request.background && this.connectionsFull) {
      this.rejected++;
      this.onDone(request, "rejected");
    } else if (this.hasRoom) {
      this.start(request);
    } else if (request.background) {
      this.waitingBackground++;
      this.waiting.push(request);
    } else if (this.queueLength < this.config.queueCapacity) {
      this.waited++;
      this.waiting.push(request);
    } else {
      this.rejected++;
      this.onDone(request, "rejected");
    }
  }

  /** Starts a request on a core, unless the row it changes is locked: then it waits for that. */
  private start(request: SimRequest): void {
    if (this.config.rowLocks && !this.lockRow(request)) return;
    this.busyCores++;
    const slot = this.freeSlots.pop() ?? this.slots.length;
    this.slots[slot] = request;
    request.trace?.start(this.sim.now);
    const crashes = this.crashes;
    const time = this.config.serviceTime(this.rng, request);
    this.sim.schedule(this.slowerBy === 1 ? time : Math.round(time * this.slowerBy), () => {
      if (crashes === this.crashes) this.finish(request, slot);
    });
  }

  /** Locks the request's row for it. Returns false if another has it, with the request now in line for it. */
  private lockRow(request: SimRequest): boolean {
    // A request that waited for its row was given it when the one before was done.
    if (request.background || this.rowHeldBy.has(request)) return true;
    const row = this.config.rowLocks!.rowOf(request);
    if (row === undefined) return true;
    if (this.lockedRows.has(row)) {
      const line = this.rowLines.get(row) ?? new RowLine();
      this.rowLines.set(row, line);
      line.push(request, this.sim.now);
      this.rowWaiters++;
      return false;
    }
    this.lockedRows.add(row);
    this.rowHeldBy.set(request, row);
    return true;
  }

  /** The request is done with its row: the next in line gets it, and a core as soon as one is free. */
  private unlockRow(request: SimRequest): void {
    const row = this.rowHeldBy.get(request);
    if (row === undefined) return;
    this.rowHeldBy.delete(request);
    const next = this.rowLines.get(row)?.shift(this.sim.now);
    if (next === undefined) {
      this.lockedRows.delete(row);
      return;
    }
    this.rowWaiters--;
    this.rowHeldBy.set(next, row);
    if (this.hasRoom) this.start(next);
    else this.waiting.push(next);
  }

  /** The request in `slot` leaves the server. */
  private release(slot: number): void {
    this.slots[slot] = undefined;
    this.freeSlots.push(slot);
  }

  private finish(request: SimRequest, slot: number): void {
    this.accumulate();
    request.trace?.processed(this.sim.now);
    const { call } = this.config;
    const crashes = this.crashes;
    if (call && !request.background && this.config.holdCoreWhileCalling) {
      call(request, (outcome) => {
        if (crashes !== this.crashes) return;
        this.accumulate();
        this.busyCores--;
        this.settle(request, outcome, slot);
        this.startNext();
      });
      return;
    }
    this.busyCores--;
    if (request.background) {
      this.release(slot);
      this.onDone(request, "ok");
    } else if (call) {
      this.calling++;
      call(request, (outcome) => {
        if (crashes !== this.crashes) return;
        this.accumulate();
        this.calling--;
        this.settle(request, outcome, slot);
        // Without a limit on requests in progress, an answer frees nothing a waiting request needs.
        if (this.config.maxInProgress !== undefined) this.startNext();
      });
    } else if (this.config.rowLocks && this.rowHeldBy.has(request)) {
      this.holding++;
      this.sim.schedule(this.config.rowLocks.holdFor, () => {
        if (crashes !== this.crashes) return;
        this.accumulate();
        this.holding--;
        this.release(slot);
        this.completed++;
        this.unlockRow(request);
        this.onDone(request, "ok");
      });
    } else {
      this.release(slot);
      this.completed++;
      this.onDone(request, "ok");
    }
    this.startNext();
  }

  /** The called node answered: the request leaves the server with that outcome. */
  private settle(request: SimRequest, outcome: Outcome, slot: number): void {
    this.release(slot);
    if (outcome === "ok") this.completed++;
    else this.failed++;
    this.onDone(request, outcome);
  }

  /** A core has become free: give it the next waiting request, or say it is free. */
  private startNext(): void {
    // After the cores were reduced, running work drains before anything new starts.
    if (!this.hasRoom) return;
    const busy = this.busyCores;
    // One that finds its row locked steps aside without taking the core, so the next one gets it.
    while (this.busyCores === busy) {
      const next = this.waiting.shift();
      if (next === undefined) {
        this.config.onCoreFree?.();
        return;
      }
      if (next.background) this.waitingBackground--;
      this.start(next);
    }
  }

  private get connectionsFull(): boolean {
    return this.busyCores + this.queueLength >= this.config.cores + this.config.queueCapacity;
  }

  /** Whether another request can start: a core is free and the limit on requests in progress allows it. */
  private get hasRoom(): boolean {
    const { cores, maxInProgress = Number.POSITIVE_INFINITY } = this.config;
    return this.busyCores < cores && this.busyCores + this.calling < maxInProgress;
  }

  private get inFlight(): number {
    return this.busyCores + this.waiting.length + this.calling + this.rowWaiters + this.holding;
  }

  /** Adds the time since the last change to the time-weighted totals. Call before any change. */
  private accumulate(): void {
    const now = this.sim.now;
    const elapsed = now - this.lastChange;
    this.inFlightArea += this.inFlight * elapsed;
    this.rowWaiterArea += this.rowWaiters * elapsed;
    this.busyCoreArea += this.busyCores * elapsed;
    this.capacityArea += this.config.cores * elapsed;
    this.lastChange = now;
  }
}
