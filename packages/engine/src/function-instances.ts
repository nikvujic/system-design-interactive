import type { Micros } from "./time";

/**
 * The instances of a serverless function that are not running a request: some kept always warm, the
 * rest warm until their keep-warm time runs out. A request takes an always-warm instance first, then
 * the most recently used warm one, as providers do; with none, it starts a new instance (a cold start).
 */
export class FunctionInstances {
  /** When each idle on-demand instance is shut down, oldest first (they are added in time order). */
  private readonly idleUntil: Micros[] = [];
  /** Where the instances still warm start in `idleUntil`; those before it have been shut down. */
  private firstWarm = 0;
  private alwaysIdle: number;
  private alwaysBusy = 0;
  private coldStartCount = 0;

  constructor(
    private keepWarm: Micros,
    private alwaysWarm: number,
  ) {
    this.alwaysIdle = alwaysWarm;
  }

  /** Cold starts since the beginning. */
  get coldStarts(): number {
    return this.coldStartCount;
  }

  /** Idle instances that would start a request at once: always-warm ones and those still warm. */
  idleWarm(now: Micros): number {
    this.shutDownExpired(now);
    return this.alwaysIdle + this.idleUntil.length - this.firstWarm;
  }

  /**
   * Gives a request an instance: `always` when it is an always-warm one, `cold` when it had to be
   * started. Call `release` with the same kind when the request leaves it.
   */
  acquire(now: Micros): "always" | "warm" | "cold" {
    if (this.alwaysIdle > 0) {
      this.alwaysIdle--;
      this.alwaysBusy++;
      return "always";
    }
    this.shutDownExpired(now);
    if (this.idleUntil.length > this.firstWarm) {
      this.idleUntil.pop();
      return "warm";
    }
    this.coldStartCount++;
    return "cold";
  }

  /** An instance has finished its request and waits, warm, for the next one. */
  release(kind: "always" | "warm" | "cold", now: Micros): void {
    if (kind === "always") {
      this.alwaysBusy--;
      // With fewer always-warm instances wanted than there are, this one becomes an ordinary instance.
      if (this.alwaysIdle + this.alwaysBusy < this.alwaysWarm) {
        this.alwaysIdle++;
        return;
      }
    }
    this.idleUntil.push(now + this.keepWarm);
  }

  /** New settings apply to instances freed from now on; always-warm ones are added or removed at once. */
  reconfigure(keepWarm: Micros, alwaysWarm: number): void {
    this.keepWarm = keepWarm;
    this.alwaysWarm = alwaysWarm;
    const extra = alwaysWarm - (this.alwaysIdle + this.alwaysBusy);
    if (extra > 0) this.alwaysIdle += extra;
    else this.alwaysIdle = Math.max(0, this.alwaysIdle + extra);
  }

  private shutDownExpired(now: Micros): void {
    while (this.firstWarm < this.idleUntil.length && this.idleUntil[this.firstWarm]! <= now) this.firstWarm++;
    // Drop the shut-down prefix now and then so memory does not grow without bound.
    if (this.firstWarm > 1024 && this.firstWarm * 2 > this.idleUntil.length) {
      this.idleUntil.splice(0, this.firstWarm);
      this.firstWarm = 0;
    }
  }
}
