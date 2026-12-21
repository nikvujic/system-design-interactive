import type { Micros } from "./time";

/**
 * The instances of a serverless function that are not running a request: some kept always warm, the
 * rest warm until their keep-warm time runs out. A request takes an always-warm instance first, then
 * the most recently used warm one, as providers do; with none, it starts a new instance (a cold start).
 */
export class FunctionInstances {
  /**
   * When each idle on-demand instance was freed, oldest first (they are added in time order). It is shut
   * down once idle for the keep-warm time, read when needed, so a new time applies to idle instances too.
   */
  private readonly idleSince: Micros[] = [];
  /** Where the instances still warm start in `idleSince`; those before it have been shut down. */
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
    return this.alwaysIdle + this.idleSince.length - this.firstWarm;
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
    if (this.idleSince.length > this.firstWarm) {
      this.idleSince.pop();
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
    this.idleSince.push(now);
  }

  /**
   * New settings apply at once: to the instances idle now, and by adding or removing always-warm ones.
   * Instances already idle longer than the old keep-warm time stay shut down, whenever they were last looked at.
   */
  reconfigure(keepWarm: Micros, alwaysWarm: number, now: Micros): void {
    this.shutDownExpired(now);
    this.keepWarm = keepWarm;
    this.alwaysWarm = alwaysWarm;
    const extra = alwaysWarm - (this.alwaysIdle + this.alwaysBusy);
    if (extra > 0) this.alwaysIdle += extra;
    else this.alwaysIdle = Math.max(0, this.alwaysIdle + extra);
  }

  private shutDownExpired(now: Micros): void {
    const freedBy = now - this.keepWarm;
    while (this.firstWarm < this.idleSince.length && this.idleSince[this.firstWarm]! <= freedBy)
      this.firstWarm++;
    // Drop the shut-down prefix now and then so memory does not grow without bound.
    if (this.firstWarm > 1024 && this.firstWarm * 2 > this.idleSince.length) {
      this.idleSince.splice(0, this.firstWarm);
      this.firstWarm = 0;
    }
  }
}
