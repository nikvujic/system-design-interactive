import type { RandomStream } from "./random";
import type { SimRequest } from "./server";
import type { ServiceTime } from "./service-time";
import type { Simulation } from "./simulation";
import { ms } from "./time";
import { TokenBucket } from "./token-bucket";

export interface ExternalServiceConfig {
  responseTime: ServiceTime;
  /** Calls per second it accepts, with a burst of one second's worth; 0 for no limit. */
  rateLimitPerSecond: number;
  /** Share of accepted calls it answers with an error. */
  failureShare: number;
  /** How long callers wait before giving up on a call; 0 for as long as it takes. */
  timeoutMs: number;
}

/**
 * A service run by someone else. It takes any number of calls at once, but may refuse calls over a
 * rate limit, answer some with an error, or take longer than its callers wait.
 */
export class ExternalService {
  /** Calls answered well, calls that failed (an error, or no answer in time), and calls refused by the rate limit. */
  readonly counts = { answered: 0, failed: 0, refused: 0 };
  private readonly bucket: TokenBucket;

  constructor(
    private readonly sim: Simulation,
    private config: ExternalServiceConfig,
    private readonly responses: RandomStream,
    private readonly failures: RandomStream,
  ) {
    const { rateLimitPerSecond } = config;
    this.bucket = new TokenBucket(rateLimitPerSecond, Math.max(1, rateLimitPerSecond), sim.now);
  }

  receive(request: SimRequest): void {
    const { responseTime, rateLimitPerSecond, failureShare, timeoutMs } = this.config;
    // Kept now: the request's `reply` belongs to whichever node it waits for.
    const reply = request.reply!;
    if (rateLimitPerSecond > 0 && !this.bucket.take(this.sim.now)) {
      this.counts.refused++;
      reply("rejected");
      return;
    }
    const takes = responseTime(this.responses);
    const fails = failureShare > 0 && this.failures.next() < failureShare;
    const tooSlow = timeoutMs > 0 && takes > ms(timeoutMs);
    this.sim.schedule(tooSlow ? ms(timeoutMs) : takes, () => {
      const ok = !fails && !tooSlow;
      if (ok) this.counts.answered++;
      else this.counts.failed++;
      reply(ok ? "ok" : "rejected");
    });
  }

  /** Applies new settings to calls from now on; calls already made keep the old ones. */
  retune(config: ExternalServiceConfig): void {
    this.config = config;
    const { rateLimitPerSecond } = config;
    this.bucket.retune(rateLimitPerSecond, Math.max(1, rateLimitPerSecond), this.sim.now);
  }
}
