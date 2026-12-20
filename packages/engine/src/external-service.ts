import type { RandomStream } from "./random";
import type { Outcome, SimRequest } from "./server";
import type { ServiceTime } from "./service-time";
import type { Simulation } from "./simulation";
import { type Micros, ms } from "./time";
import { TokenBucket } from "./token-bucket";

export interface ExternalServiceConfig {
  responseTime: ServiceTime;
  /** Calls per second it accepts, with a burst of one second's worth; 0 for no limit. */
  rateLimitPerSecond: number;
  /** Share of accepted calls it answers with an error. */
  failureShare: number;
  /** How long callers wait before giving up on a call; 0 for as long as it takes. */
  timeoutMs: number;
  /** Whether a request whose call did not work fails too, or carries on without the answer. */
  onFailure: "fail_request" | "go_without";
  /** Calls failing in a row that open the callers' circuit breaker; 0 for no breaker. */
  breakerFailures: number;
  /** How long an open breaker keeps callers away before one call is tried. */
  breakerOpenMs: number;
}

/**
 * A service run by someone else. It takes any number of calls at once, but may refuse calls over a
 * rate limit, answer some with an error, or take longer than its callers wait. The callers' side of a
 * call is modeled here too: their timeout, and a circuit breaker they all share.
 */
export class ExternalService {
  /**
   * Calls answered well, calls that failed (an error, or no answer in time), calls refused by the rate
   * limit, and calls never made because the breaker was open.
   */
  readonly counts = { answered: 0, failed: 0, refused: 0, skipped: 0 };
  private readonly bucket: TokenBucket;
  private failuresInARow = 0;
  /** While the breaker is open: when one call may be tried again. */
  private openUntil: Micros | undefined;
  /** Whether that one call is on its way. */
  private trying = false;
  /** Goes up whenever the breaker opens or closes, so results of calls made before that are told apart. */
  private period = 0;

  constructor(
    private readonly sim: Simulation,
    private config: ExternalServiceConfig,
    private readonly responses: RandomStream,
    private readonly failures: RandomStream,
  ) {
    const { rateLimitPerSecond } = config;
    this.bucket = new TokenBucket(rateLimitPerSecond, Math.max(1, rateLimitPerSecond), sim.now);
  }

  /** Whether callers stay away right now. */
  get breakerOpen(): boolean {
    return this.openUntil !== undefined;
  }

  /** What a request gets when its call does not work. */
  private get without(): Outcome {
    return this.config.onFailure === "go_without" ? "ok" : "rejected";
  }

  /**
   * Asked by a caller before it makes a call: the outcome for its request if the open breaker keeps it
   * from calling, or `undefined` if it should call now. Nothing travels for a skipped call.
   */
  skipCall(): Outcome | undefined {
    if (this.openUntil === undefined) return undefined;
    if (!this.trying && this.sim.now >= this.openUntil) {
      this.trying = true;
      return undefined;
    }
    this.counts.skipped++;
    return this.without;
  }

  receive(request: SimRequest): void {
    const { responseTime, rateLimitPerSecond, failureShare, timeoutMs } = this.config;
    // Kept now: the request's `reply` belongs to whichever node it waits for.
    const reply = request.reply!;
    const { without, period } = this;
    if (rateLimitPerSecond > 0 && !this.bucket.take(this.sim.now)) {
      this.counts.refused++;
      this.learn(false, period);
      reply(without);
      return;
    }
    const takes = responseTime(this.responses);
    const fails = failureShare > 0 && this.failures.next() < failureShare;
    const tooSlow = timeoutMs > 0 && takes > ms(timeoutMs);
    this.sim.schedule(tooSlow ? ms(timeoutMs) : takes, () => {
      const ok = !fails && !tooSlow;
      if (ok) this.counts.answered++;
      else this.counts.failed++;
      this.learn(ok, period);
      reply(ok ? "ok" : without);
    });
  }

  /** Applies new settings to calls from now on; calls already made keep the old ones. */
  retune(config: ExternalServiceConfig): void {
    this.config = config;
    const { rateLimitPerSecond } = config;
    this.bucket.retune(rateLimitPerSecond, Math.max(1, rateLimitPerSecond), this.sim.now);
    if (config.breakerFailures === 0) this.close();
  }

  /**
   * Takes a call's result into account for the breaker. Calls from an earlier period say nothing about now:
   * timeouts of calls made before the breaker opened can still come in after it closed again.
   */
  private learn(ok: boolean, period: number): void {
    const { breakerFailures, breakerOpenMs } = this.config;
    if (breakerFailures === 0 || period !== this.period) return;
    if (this.openUntil !== undefined) {
      // While it is open, only the one call let through is made.
      if (ok) this.close();
      else {
        this.trying = false;
        this.openUntil = this.sim.now + ms(breakerOpenMs);
      }
      return;
    }
    this.failuresInARow = ok ? 0 : this.failuresInARow + 1;
    if (this.failuresInARow >= breakerFailures) {
      this.openUntil = this.sim.now + ms(breakerOpenMs);
      this.period++;
    }
  }

  private close(): void {
    this.period++;
    this.openUntil = undefined;
    this.trying = false;
    this.failuresInARow = 0;
  }
}
