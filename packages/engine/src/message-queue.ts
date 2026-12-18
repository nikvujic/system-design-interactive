import { Fifo, type Outcome, type Server, type SimRequest } from "./server";
import type { Simulation } from "./simulation";
import type { Micros } from "./time";

/** One worker taking jobs from a queue, and how a job travels to it (so the connection counts it). */
export interface Consumer {
  worker: Server;
  send: (job: SimRequest) => void;
}

/** Counters a queue keeps about everything it has done so far. */
export interface QueueStats {
  /** Jobs taken in, whether handed straight to a worker or left waiting. */
  accepted: number;
  /** Jobs refused because the queue was full. */
  rejected: number;
}

/**
 * A message queue between servers and workers. A published job goes straight to a worker with a
 * free core if there is one, otherwise waits, oldest first, up to `maxDepth` jobs; beyond that it is
 * refused. When a worker frees a core, it takes the oldest waiting job. Handing jobs over takes no
 * simulated time.
 */
export class MessageQueue {
  private readonly waiting = new Fifo<{ job: SimRequest; since: Micros }>();
  private readonly consumers: Consumer[] = [];
  /** Where the search for a free worker starts, so idle workers take turns. */
  private next = 0;
  private accepted = 0;
  private rejected = 0;
  /** The longest any job has waited before a worker took it, since the last reset. */
  private longestWaitSoFar: Micros = 0;

  constructor(
    private readonly sim: Simulation,
    private maxDepth: number,
  ) {}

  addConsumer(consumer: Consumer): void {
    this.consumers.push(consumer);
  }

  /** Jobs waiting for a worker right now. */
  get depth(): number {
    return this.waiting.length;
  }

  /** How long the oldest waiting job has waited, or 0 with none waiting. */
  get oldestAge(): Micros {
    const oldest = this.waiting.peek();
    return oldest === undefined ? 0 : this.sim.now - oldest.since;
  }

  /** The longest wait of a job taken by a worker since the last reset, or of the oldest still waiting. */
  get longestWait(): Micros {
    return Math.max(this.longestWaitSoFar, this.oldestAge);
  }

  /** Starts measuring the longest wait afresh, such as at the end of a warm-up. */
  resetLongestWait(): void {
    this.longestWaitSoFar = 0;
  }

  get stats(): QueueStats {
    return { accepted: this.accepted, rejected: this.rejected };
  }

  /** Takes a job in, or refuses it when full. */
  /** Changes how many jobs may wait; jobs already waiting stay, and new ones are refused while over. */
  setMaxDepth(maxDepth: number): void {
    this.maxDepth = maxDepth;
  }

  publish(job: SimRequest): Outcome {
    const free = this.freeConsumer();
    if (free) {
      this.accepted++;
      free.send(job);
      return "ok";
    }
    if (this.waiting.length >= this.maxDepth) {
      this.rejected++;
      return "rejected";
    }
    this.accepted++;
    this.waiting.push({ job, since: this.sim.now });
    return "ok";
  }

  /** A consumer's worker has a free core: give it the oldest waiting job, if any. */
  pull(consumer: Consumer): void {
    const oldest = this.waiting.shift();
    if (!oldest) return;
    this.longestWaitSoFar = Math.max(this.longestWaitSoFar, this.sim.now - oldest.since);
    consumer.send(oldest.job);
  }

  private freeConsumer(): Consumer | undefined {
    for (let k = 0; k < this.consumers.length; k++) {
      const i = (this.next + k) % this.consumers.length;
      const consumer = this.consumers[i]!;
      if (consumer.worker.inService < consumer.worker.cores) {
        this.next = (i + 1) % this.consumers.length;
        return consumer;
      }
    }
    return undefined;
  }
}
