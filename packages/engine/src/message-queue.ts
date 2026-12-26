import type { RunSchedule } from "./run-schedule";
import { Fifo, type Outcome, type Server, type SimRequest } from "./server";
import type { Simulation } from "./simulation";
import type { Micros } from "./time";

/** One worker taking jobs from a queue, and how a job travels to it (so the connection counts it). */
export interface Consumer {
  worker: Server;
  send: (job: SimRequest) => void;
  /** Set for a worker that runs on a schedule: it takes work only during a run, and only what came before it. */
  schedule?: RunSchedule;
}

/** Counters a queue keeps about everything it has done so far. */
export interface QueueStats {
  /** Jobs taken in, whether handed straight to a worker or left waiting. */
  accepted: number;
  /** Jobs refused because the queue was full. */
  rejected: number;
  /** Failed jobs put back for another try. */
  retried: number;
}

/** What a queue does with jobs, which can change while running. */
export interface QueueSettings {
  /** Jobs that may wait for a worker. */
  maxDepth: number;
  /** How many more times a job that failed is tried. */
  retries: number;
  /** The wait before a job's first retry; it doubles for each one after. */
  retryDelay: Micros;
}

/**
 * A message queue between servers and workers. A published job goes straight to a worker with a
 * free core if there is one, otherwise waits, oldest first, up to `maxDepth` jobs; beyond that it is
 * refused. When a worker frees a core, it takes the oldest waiting job. Handing jobs over takes no
 * simulated time. A failed job can be put back, after a wait, until its retries are used up.
 */
export class MessageQueue {
  private readonly waiting = new Fifo<{ job: SimRequest; since: Micros }>();
  private readonly consumers: Consumer[] = [];
  /** Where the search for a free worker starts, so idle workers take turns. */
  private next = 0;
  private accepted = 0;
  private rejected = 0;
  private retried = 0;
  /** Failed jobs waiting out the delay before they come back. */
  private readonly delayed = new Set<SimRequest>();
  /** Jobs that failed at least once and are not with a worker: delayed, or waiting again. */
  private readonly unfinished = new Set<SimRequest>();
  /** The longest from taking a job in to a worker starting it, for any try, since the last reset. */
  private longestWaitSoFar: Micros = 0;
  /** The same for the jobs of each clients node alone. */
  private readonly longestWaitsSoFar = new Map<string, Micros>();

  constructor(
    private readonly sim: Simulation,
    private settings: QueueSettings,
  ) {}

  addConsumer(consumer: Consumer): void {
    this.consumers.push(consumer);
  }

  /** Jobs waiting for a worker right now. */
  get depth(): number {
    return this.waiting.length;
  }

  /** How long the job next in line has been waiting for a worker, or 0 with none waiting: how far workers are behind. */
  get backlogAge(): Micros {
    const next = this.waiting.peek();
    return next === undefined ? 0 : this.sim.now - next.since;
  }

  /**
   * How long ago the oldest job not with a worker came, or 0 without any. A job being retried counts from
   * when it first came, so failed tries and delays cannot hide that it is late.
   */
  get oldestAge(): Micros {
    const first = this.waiting.peek();
    let oldest = first === undefined ? 0 : this.sim.now - first.job.createdAt;
    for (const job of this.unfinished) oldest = Math.max(oldest, this.sim.now - job.createdAt);
    return oldest;
  }

  /** The longest from a job coming to a worker starting it, since the last reset, counting jobs still waiting. */
  get longestWait(): Micros {
    return Math.max(this.longestWaitSoFar, this.oldestAge);
  }

  /** The longest wait as in `longestWait`, for the jobs of each clients node alone. Looks at every waiting job. */
  longestWaits(): Map<string, Micros> {
    const longest = new Map(this.longestWaitsSoFar);
    for (const { job } of this.waiting) keepLongest(longest, job.clients, this.sim.now - job.createdAt);
    for (const job of this.unfinished) keepLongest(longest, job.clients, this.sim.now - job.createdAt);
    return longest;
  }

  /** Starts measuring the longest wait afresh, such as at the end of a warm-up. */
  resetLongestWait(): void {
    this.longestWaitSoFar = 0;
    this.longestWaitsSoFar.clear();
  }

  get stats(): QueueStats {
    return { accepted: this.accepted, rejected: this.rejected, retried: this.retried };
  }

  /** Failed jobs waiting to be tried again, not counted in `depth`. */
  get waitingToRetry(): ReadonlySet<SimRequest> {
    return this.delayed;
  }

  /** Changes the settings; jobs already waiting stay, and new ones are refused while over the limit. */
  retune(settings: QueueSettings): void {
    this.settings = settings;
  }

  /** Takes a job in, or refuses it when full. */
  publish(job: SimRequest): Outcome {
    if (this.waiting.length >= this.settings.maxDepth && !this.hasFreeConsumer()) {
      this.rejected++;
      return "rejected";
    }
    this.accepted++;
    this.handOver(job);
    return "ok";
  }

  /**
   * A worker failed this job: puts it back after a wait, or returns false when its retries are used up.
   * It was taken in before, so it gets a place even when the queue is full.
   */
  retry(job: SimRequest): boolean {
    const failedTries = (job.failedTries ?? 0) + 1;
    if (failedTries > this.settings.retries) return false;
    job.failedTries = failedTries;
    this.retried++;
    this.delayed.add(job);
    this.unfinished.add(job);
    this.sim.schedule(this.settings.retryDelay * 2 ** (failedTries - 1), () => {
      this.delayed.delete(job);
      this.handOver(job);
    });
    return true;
  }

  private handOver(job: SimRequest): void {
    const free = this.freeConsumer();
    if (free) this.start(free, job);
    else this.waiting.push({ job, since: this.sim.now });
  }

  /** A consumer's worker has a free core: give it the oldest waiting job, if there is one it takes. */
  pull(consumer: Consumer): void {
    const oldest = this.waiting.peek();
    if (!oldest || consumer.schedule?.takes(oldest.since) === false) return;
    this.waiting.shift();
    this.start(consumer, oldest.job);
  }

  /** How much longer the oldest job has waited than its workers' schedules plan for, and the longest that was. */
  get overdue(): { now: Micros; longest: Micros } {
    const planned = this.plannedWait;
    return { now: Math.max(0, this.oldestAge - planned), longest: Math.max(0, this.longestWait - planned) };
  }

  /** The longest a job waits by design: 0 with a worker that is always on, else the shortest of the schedules. */
  private get plannedWait(): Micros {
    if (this.consumers.length === 0) return 0;
    return Math.min(...this.consumers.map(({ schedule }) => schedule?.plannedWait ?? 0));
  }

  private start(consumer: Consumer, job: SimRequest): void {
    const waited = this.sim.now - job.createdAt;
    this.longestWaitSoFar = Math.max(this.longestWaitSoFar, waited);
    keepLongest(this.longestWaitsSoFar, job.clients, waited);
    this.unfinished.delete(job);
    consumer.send(job);
  }

  private hasFreeConsumer(): boolean {
    return this.consumers.some(isFree);
  }

  private freeConsumer(): Consumer | undefined {
    for (let k = 0; k < this.consumers.length; k++) {
      const i = (this.next + k) % this.consumers.length;
      const consumer = this.consumers[i]!;
      if (isFree(consumer)) {
        this.next = (i + 1) % this.consumers.length;
        return consumer;
      }
    }
    return undefined;
  }
}

/** Keeps the longest wait of each clients node's jobs. */
export function keepLongest(longest: Map<string, Micros>, clients: string | undefined, waited: Micros): void {
  if (clients !== undefined && waited >= (longest.get(clients) ?? 0)) longest.set(clients, waited);
}

/** Whether a new job can go straight to this worker. One on a schedule leaves new jobs for its next run. */
function isFree({ worker, schedule }: Consumer): boolean {
  return schedule === undefined && worker.inService < worker.cores;
}
