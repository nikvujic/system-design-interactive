import type { SimRequest } from "./server";
import type { Simulation } from "./simulation";
import type { Micros } from "./time";

/**
 * A stream worker's counts of events in windows of time, by when each event happened rather than when it
 * came. A window's count is published once the worker has read everything published up to the window's
 * end plus the wait for late events. An event read after that is dropped: its window's count is out.
 *
 * A worker that falls behind therefore publishes later but drops no more, since what it still has to read
 * was published in time.
 */
export class EventWindows {
  /** The first window whose count is not out yet; window `k` runs from `k` to `k + 1` window lengths. */
  private next: number;
  /** When the next check for a window to close is due, so each is scheduled once. */
  private checkAt: Micros = -1;
  private readonly counts = { read: 0, dropped: 0 };
  /** Only windows ending from then on are measured; at first, those that end during the run. */
  private measuredFrom: Micros = 1;
  private longest: Micros | undefined;
  private last: Micros | undefined;

  /** `readUpTo` tells up to when everything published to the worker's partitions has been read. */
  constructor(
    private readonly sim: Simulation,
    private readonly length: Micros,
    private wait: Micros,
    private readonly readUpTo: () => Micros,
  ) {
    // Windows from before the run, which late events can belong to, are as far along as in a run long underway.
    this.next = Math.floor(-wait / length);
    this.closeDue();
  }

  /** Events read, and those among them dropped for coming after their window's count was out. */
  get totals(): { read: number; dropped: number } {
    return { ...this.counts };
  }

  /** How long after its window ended a count came out, at most since measuring started, or is overdue by now. */
  get longestDelay(): Micros | undefined {
    const first = Math.max(this.next, Math.ceil(this.measuredFrom / this.length) - 1);
    const overdue = this.overdue(first);
    return overdue === undefined ? this.longest : Math.max(this.longest ?? 0, overdue);
  }

  /** The delay of the count that came out last, or of the next one once that is overdue. */
  get delay(): Micros | undefined {
    return this.overdue(this.next) ?? this.last;
  }

  /** Forgets what was counted so far, as at the end of a warm-up; only windows that end from now on count. */
  startMeasuring(): void {
    this.measuredFrom = this.sim.now;
    this.longest = undefined;
    this.counts.read = 0;
    this.counts.dropped = 0;
  }

  /** The worker finished an event. Called before the stream takes note, so the event's window can still be open. */
  read(event: SimRequest): void {
    this.closeDue();
    this.counts.read++;
    if (Math.floor((event.happenedAt ?? event.createdAt) / this.length) < this.next) this.counts.dropped++;
  }

  /** Publishes the counts of windows whose events, late ones included, have all been read. */
  closeDue(): void {
    const readUpTo = this.readUpTo();
    while (this.endOf(this.next) + this.wait <= readUpTo) {
      const end = this.endOf(this.next);
      if (end > 0) this.last = this.sim.now - end;
      if (end >= this.measuredFrom) this.longest = Math.max(this.longest ?? 0, this.sim.now - end);
      this.next++;
    }
    // Until then nothing can close; after it, the worker still has events to read and calls this again.
    const due = this.endOf(this.next) + this.wait;
    if (due <= this.sim.now || due === this.checkAt) return;
    this.checkAt = due;
    this.sim.schedule(due - this.sim.now, () => this.closeDue());
  }

  /** Waits this long for late events from now on. Counts already out stay out. */
  retune(wait: Micros): void {
    this.wait = wait;
    this.closeDue();
  }

  private endOf(window: number): Micros {
    return (window + 1) * this.length;
  }

  /** How long ago this window ended, if it did during the run and its count should be out by now. */
  private overdue(window: number): Micros | undefined {
    const end = this.endOf(window);
    return end > 0 && end + this.wait <= this.sim.now ? this.sim.now - end : undefined;
  }
}
