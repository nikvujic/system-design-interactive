import type { Server } from "./server";
import type { Simulation } from "./simulation";
import type { Micros } from "./time";

/** What a worker that runs on a schedule is doing: nothing, starting its machine, or working. */
export type RunState = "off" | "starting" | "on";

/** What had been paid for, in core-microseconds, at a moment. */
interface Reading {
  at: Micros;
  paid: number;
}

/** The cores paid for on average between two readings, or `undefined` without two. */
function average(from: Reading | undefined, to: Reading | undefined): number | undefined {
  return from && to && to.at > from.at ? (to.paid - from.paid) / (to.at - from.at) : undefined;
}

/**
 * The schedule of a worker that is not always on. A run is due every `every`; it takes `startup` to start, then
 * works through everything that had come by then and stops. A run due while the one before is still going is
 * left out. The machine is paid for from the start of a run to its end, starting up included.
 */
export class RunSchedule {
  private current: RunState = "off";
  /** Work that came up to this moment belongs to the current run; the rest waits for the next one. */
  private worksUpTo: Micros = 0;
  private nextDue: Micros;
  /** Core-microseconds paid for so far, up to `lastChange`. */
  private paid = 0;
  private lastChange: Micros = 0;
  /** When each run so far began working and when it was done; the current one has no end yet. */
  private readonly runs: { from: Micros; to?: Micros }[] = [];
  /** What had been paid when the first run since measuring began was due, and at the latest two runs due. */
  private firstDue: Reading | undefined;
  private previousDue: Reading | undefined;
  private latestDue: Reading | undefined;

  constructor(
    private readonly sim: Simulation,
    private readonly every: Micros,
    private readonly startup: Micros,
    private readonly worker: Server,
    /** Has the worker take what waits for it, as many at a time as it has cores. */
    private readonly takeWork: () => void,
  ) {
    this.nextDue = every;
    sim.schedule(every, () => this.due());
  }

  get state(): RunState {
    return this.current;
  }

  /** How long until the next run is due. */
  get untilNext(): Micros {
    return this.nextDue - this.sim.now;
  }

  /**
   * The longest a schedule that keeps up leaves work waiting: a period and a startup, and one period more when a
   * run takes too long after a busy stretch and the next one is left out.
   */
  get plannedWait(): Micros {
    return 2 * this.every + this.startup;
  }

  /** Up to when the worker has looked at what came: the moment its latest run began working. */
  get lookedUpTo(): Micros {
    return this.worksUpTo;
  }

  /** Whether the current run takes work that came at `since`. */
  takes(since: Micros): boolean {
    return this.current === "on" && since <= this.worksUpTo;
  }

  /** The worker has taken all it can for now: with nothing left in hand, its run is over. */
  stopIfDone(): void {
    if (this.current === "on" && this.worker.inService === 0) this.change("off");
  }

  /** The times its runs have been working so far, not counting their starts. */
  get worked(): { from: Micros; to: Micros }[] {
    return this.runs.map(({ from, to = this.sim.now }) => ({ from, to }));
  }

  /** Adds up what was paid so far. Call before the worker's cores change. */
  settle(): void {
    this.paid = this.paidNow;
    this.lastChange = this.sim.now;
  }

  private get paidNow(): number {
    const cores = this.current === "off" ? 0 : this.worker.cores;
    return this.paid + (this.sim.now - this.lastChange) * cores;
  }

  /** Leaves everything so far out of `averagePaidCores`, as at the end of a warm-up. */
  startMeasuring(): void {
    this.firstDue = undefined;
  }

  /**
   * The cores paid for on average since measuring began. It counts whole periods, from one due run to a later
   * one, so where the measurement happens to end does not change the price. `undefined` before there is one.
   */
  get averagePaidCores(): number | undefined {
    return average(this.firstDue, this.latestDue);
  }

  /** The cores paid for on average over the latest whole period, or since the beginning before there is one. */
  get latestPaidCores(): number {
    const elapsed = this.sim.now;
    return average(this.previousDue, this.latestDue) ?? (elapsed === 0 ? 0 : this.paidNow / elapsed);
  }

  private change(state: RunState): void {
    this.settle();
    if (state === "on") this.runs.push({ from: this.sim.now });
    else if (this.current === "on") this.runs.at(-1)!.to = this.sim.now;
    this.current = state;
  }

  private due(): void {
    this.settle();
    this.previousDue = this.latestDue;
    this.latestDue = { at: this.sim.now, paid: this.paid };
    this.firstDue ??= this.latestDue;
    this.nextDue = this.sim.now + this.every;
    this.sim.schedule(this.every, () => this.due());
    if (this.current !== "off") return;
    this.change("starting");
    this.sim.schedule(this.startup, () => {
      this.change("on");
      this.worksUpTo = this.sim.now;
      this.takeWork();
      this.stopIfDone();
    });
  }
}
