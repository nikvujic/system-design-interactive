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

/** A call made while the service is down, waiting for it to come back. */
interface HeldCall {
  /** When its caller gives up; infinity without a timeout. */
  deadline: Micros;
  answer: () => void;
  giveUp: () => void;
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
  /** Calls made, or skipped, for requests that could go without the answer, and how many of them did. */
  readonly optional = { calls: 0, without: 0 };
  private readonly bucket: TokenBucket;
  private failuresInARow = 0;
  /** While the breaker is open: when one call may be tried again. */
  private openUntil: Micros | undefined;
  /** Whether that one call is on its way. */
  private trying = false;
  /** Goes up whenever the breaker opens or closes, so results of calls made before that are told apart. */
  private period = 0;

  private down = false;
  private slowerBy = 1;
  /** Calls made while the service is down, to be answered once it is back unless their callers give up. */
  private readonly held = new Set<HeldCall>();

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

  /** Whether the service is down: it answers no calls until it is back. */
  get isDown(): boolean {
    return this.down;
  }

  /** How many times as long each call takes as its response time says; 1 normally. */
  get slowdown(): number {
    return this.slowerBy;
  }

  /** Makes each call from now on take `factor` times its response time; 1 is normal speed. */
  setSlowerBy(factor: number): void {
    if (!(factor >= 1)) throw new RangeError(`factor must be at least 1, got ${factor}`);
    this.slowerBy = factor;
  }

  /** Takes the service down or brings it back. Calls already accepted before it went down are still answered. */
  setDown(down: boolean): void {
    this.down = down;
    if (down) return;
    const held = [...this.held];
    this.held.clear();
    for (const call of held) call.answer();
  }

  /** What a request gets when its call does not work. */
  private get without(): Outcome {
    return this.config.onFailure === "go_without" ? "ok" : "rejected";
  }

  /** Notes whether a call brought an answer, if its request could go without it: if it gets "ok" either way. */
  private noteOptional(answered: boolean, without: Outcome): void {
    if (without !== "ok") return;
    this.optional.calls++;
    if (!answered) this.optional.without++;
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
    this.noteOptional(false, this.without);
    return this.without;
  }

  receive(request: SimRequest): void {
    const { responseTime, rateLimitPerSecond, failureShare, timeoutMs } = this.config;
    // Kept now: the request's `reply` belongs to whichever node it waits for.
    const reply = request.reply!;
    const { without, period } = this;
    if (rateLimitPerSecond > 0 && !this.bucket.take(this.sim.now)) {
      this.counts.refused++;
      this.noteOptional(false, without);
      this.learn(false, period);
      reply(without);
      return;
    }
    const takes = Math.round(responseTime(this.responses) * this.slowerBy);
    const fails = failureShare > 0 && this.failures.next() < failureShare;
    const finish = (ok: boolean) => {
      if (ok) this.counts.answered++;
      else this.counts.failed++;
      this.noteOptional(ok, without);
      this.learn(ok, period);
      reply(ok ? "ok" : without);
    };
    /** Plans the end of the call, now that the service starts on it: its answer, or the timeout if that is first. */
    const answer = (deadline: Micros) => {
      const at = this.sim.now + takes;
      const tooSlow = at > deadline;
      this.sim.schedule(Math.min(at, deadline) - this.sim.now, () => finish(!fails && !tooSlow));
    };
    // The caller's wait started before the call travelled here and goes on while the answer travels back.
    // A timeout shorter than the trip itself ends the call on arrival; the caller still waits for the trip.
    const deadline =
      timeoutMs > 0
        ? this.sim.now + Math.max(0, ms(timeoutMs) - (request.callTrip ?? 0))
        : Number.POSITIVE_INFINITY;
    if (!this.down) {
      answer(deadline);
      return;
    }
    const call: HeldCall = { deadline, answer: () => answer(call.deadline), giveUp: () => finish(false) };
    this.held.add(call);
    if (timeoutMs > 0) this.giveUpLater(call);
  }

  /** Ends a held call at its deadline, unless the service is back by then. */
  private giveUpLater(call: HeldCall): void {
    this.sim.schedule(call.deadline - this.sim.now, () => {
      if (this.held.delete(call)) call.giveUp();
    });
  }

  /**
   * Applies new settings to calls from now on; calls already made keep the old ones. The exception is a
   * timeout, which also ends calls waiting without one for a service that is down: otherwise they would
   * keep their callers full for the whole outage, whatever the new settings are.
   */
  retune(config: ExternalServiceConfig): void {
    this.config = config;
    const { rateLimitPerSecond } = config;
    this.bucket.retune(rateLimitPerSecond, Math.max(1, rateLimitPerSecond), this.sim.now);
    if (config.breakerFailures === 0) this.close();
    if (config.timeoutMs === 0) return;
    for (const call of this.held) {
      if (call.deadline !== Number.POSITIVE_INFINITY) continue;
      call.deadline = this.sim.now + ms(config.timeoutMs);
      this.giveUpLater(call);
    }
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
