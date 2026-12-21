import type { Consumer } from "./message-queue";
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
  /** Whether each partition has an event with its worker now. */
  private readonly reading: boolean[];
  private readonly consumers: Consumer[] = [];
  /** Events each worker is working on now, so it never gets more than it has cores. */
  private readonly inHand: number[] = [];
  private readonly partitionOf = new Map<SimRequest, number>();
  /** For events without a key: the partition the next one goes to. */
  private nextKeyless = 0;
  private publishedCount = 0;
  private longestWaitSoFar: Micros = 0;

  constructor(
    private readonly sim: Simulation,
    partitions: number,
  ) {
    this.logs = Array.from({ length: partitions }, () => new Fifo());
    this.reading = new Array<boolean>(partitions).fill(false);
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

  /** Forgets the longest wait so far, as at the end of a warm-up. */
  resetLongestWait(): void {
    this.longestWaitSoFar = 0;
  }

  publish(event: SimRequest): void {
    this.publishedCount++;
    const partitions = this.logs.length;
    const partition = event.item !== undefined ? event.item % partitions : this.nextKeyless++ % partitions;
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
    this.reading[partition] = false;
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
    if (this.reading[partition] || this.consumers.length === 0) return;
    const log = this.logs[partition]!;
    const next = log.peek();
    if (!next) return;
    const index = partition % this.consumers.length;
    const consumer = this.consumers[index]!;
    if (this.inHand[index]! >= consumer.worker.cores) return;
    log.shift();
    this.reading[partition] = true;
    this.inHand[index]!++;
    this.partitionOf.set(next.event, partition);
    this.longestWaitSoFar = Math.max(this.longestWaitSoFar, this.sim.now - next.since);
    consumer.send(next.event);
  }
}
