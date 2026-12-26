import { type Consumer, keepLongest } from "./message-queue";
import { Fifo, type SimRequest } from "./server";
import type { Simulation } from "./simulation";
import type { Micros } from "./time";

/**
 * An event stream: a log split into partitions. An event goes to the partition its key (the data item it
 * concerns) picks, so events with the same key stay in order. The workers reading the stream are one
 * consumer group: partition `p` belongs to worker `p` modulo their number, which works it through one
 * event at a time, in order, using one of its cores. Workers beyond the partitions get none. Events are
 * kept until read; retention is not modeled, so nothing is ever refused.
 */
export class EventStream {
  private readonly logs: Fifo<{ event: SimRequest; since: Micros }>[];
  /** When the event each partition's worker has now was published, or `undefined` when it has none. */
  private readonly reading: (Micros | undefined)[];
  private readonly consumers: Consumer[] = [];
  /** Events each worker is working on now, so it never gets more than it has cores. */
  private readonly inHand: number[] = [];
  private readonly partitionOf = new Map<SimRequest, number>();
  private publishedCount = 0;
  private longestWaitSoFar: Micros = 0;
  private longestOverdue: Micros = 0;
  /** The longest wait so far for the events of each clients node alone. */
  private readonly longestWaitsSoFar = new Map<string, Micros>();

  constructor(
    private readonly sim: Simulation,
    partitions: number,
  ) {
    this.logs = Array.from({ length: partitions }, () => new Fifo());
    this.reading = new Array<Micros | undefined>(partitions).fill(undefined);
  }

  addConsumer(consumer: Consumer): void {
    this.consumers.push(consumer);
    this.inHand.push(0);
  }

  /** Events published so far. */
  get published(): number {
    return this.publishedCount;
  }

  /** Events not yet read, in each partition. */
  get partitionLags(): number[] {
    return this.logs.map((log) => log.length);
  }

  /** Events not yet read, in all partitions. */
  get depth(): number {
    return this.logs.reduce((sum, log) => sum + log.length, 0);
  }

  /** How long ago the oldest unread event was published, or 0 with none: how far its readers are behind. */
  get oldestAge(): Micros {
    let oldest = 0;
    for (const log of this.logs) {
      const first = log.peek();
      if (first) oldest = Math.max(oldest, this.sim.now - first.since);
    }
    return oldest;
  }

  /** The longest an event waited to be read since the last reset, counting those still waiting. */
  get longestWait(): Micros {
    return Math.max(this.longestWaitSoFar, this.oldestAge);
  }

  /** The longest wait as in `longestWait`, for the events of each clients node alone. Looks at every unread event. */
  longestWaits(): Map<string, Micros> {
    const longest = new Map(this.longestWaitsSoFar);
    for (const log of this.logs)
      for (const { event, since } of log) keepLongest(longest, event.clients, this.sim.now - since);
    return longest;
  }

  /**
   * How much longer the oldest unread event has waited than the schedule of its partition's worker plans for, and
   * the longest that was since the last reset.
   */
  get overdue(): { now: Micros; longest: Micros } {
    let now = 0;
    this.logs.forEach((log, p) => {
      const first = log.peek();
      if (first) now = Math.max(now, this.sim.now - first.since - this.plannedWait(p));
    });
    return { now, longest: Math.max(now, this.longestOverdue) };
  }

  /** How long events of a partition wait by design: 0 when its worker is always on. */
  private plannedWait(partition: number): Micros {
    return this.consumers[partition % this.consumers.length]?.schedule?.plannedWait ?? 0;
  }

  /** Up to when this worker has read, and finished, everything published to its partitions. */
  readUpTo(consumer: Consumer): Micros {
    const own = this.consumers.indexOf(consumer);
    // A worker without partitions misses nothing, whenever it runs.
    if (own >= this.logs.length) return this.sim.now;
    // A worker on a schedule has not looked at anything that came after its latest run began.
    let upTo = consumer.schedule?.lookedUpTo ?? this.sim.now;
    const workers = this.consumers.length;
    for (let p = own; p < this.logs.length; p += workers) {
      upTo = Math.min(upTo, this.reading[p] ?? this.logs[p]!.peek()?.since ?? upTo);
    }
    return upTo;
  }

  /** Forgets the longest wait so far, as at the end of a warm-up. */
  resetLongestWait(): void {
    this.longestWaitSoFar = 0;
    this.longestOverdue = 0;
    this.longestWaitsSoFar.clear();
  }

  publish(event: SimRequest): void {
    this.publishedCount++;
    const partitions = this.logs.length;
    // Every request carries a data item in a design with a stream, and it is the event's key.
    const partition = event.item! % partitions;
    this.logs[partition]!.push({ event, since: this.sim.now });
    this.read(partition);
  }

  /**
   * A worker finished an event. The core it frees goes round the worker's partitions starting after this
   * one, so with fewer cores than partitions they take turns rather than this one keeping it.
   */
  finished(event: SimRequest): void {
    const partition = this.partitionOf.get(event);
    if (partition === undefined) return;
    this.partitionOf.delete(event);
    this.reading[partition] = undefined;
    const workers = this.consumers.length;
    this.inHand[partition % workers]!--;
    this.readFrom(partition % workers, partition + workers);
  }

  /** A worker has a free core: it reads from its partitions that have events waiting. */
  pull(consumer: Consumer): void {
    const index = this.consumers.indexOf(consumer);
    this.readFrom(index, index);
  }

  /** Offers worker `index`'s partitions a read in turn, from partition `first` round to the one before it. */
  private readFrom(index: number, first: number): void {
    const workers = this.consumers.length;
    const own = Math.ceil((this.logs.length - index) / workers);
    const start = Math.floor((first - index) / workers);
    for (let k = 0; k < own; k++) this.read(index + ((start + k) % own) * workers);
  }

  /** Hands the partition's next event to its worker, if it is not reading one and the worker has room. */
  private read(partition: number): void {
    if (this.reading[partition] !== undefined || this.consumers.length === 0) return;
    const log = this.logs[partition]!;
    const next = log.peek();
    if (!next) return;
    const index = partition % this.consumers.length;
    const consumer = this.consumers[index]!;
    if (this.inHand[index]! >= consumer.worker.cores) return;
    if (consumer.schedule?.takes(next.since) === false) return;
    log.shift();
    this.reading[partition] = next.since;
    this.inHand[index]!++;
    this.partitionOf.set(next.event, partition);
    const waited = this.sim.now - next.since;
    this.longestWaitSoFar = Math.max(this.longestWaitSoFar, waited);
    keepLongest(this.longestWaitsSoFar, next.event.clients, waited);
    this.longestOverdue = Math.max(this.longestOverdue, waited - (consumer.schedule?.plannedWait ?? 0));
    consumer.send(next.event);
  }
}
