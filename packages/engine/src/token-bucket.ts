import { MICROS_PER_SECOND, type Micros } from "./time";

/**
 * A token bucket, the usual way to enforce a rate limit: it fills at a steady rate up to its size,
 * and each request that gets through takes one token. A quiet spell lets a burst of up to `size`
 * requests through at once; over time, no more than the rate gets through.
 */
export class TokenBucket {
  private tokens: number;
  private last: Micros;

  constructor(
    private ratePerSecond: number,
    private size: number,
    now: Micros,
  ) {
    this.tokens = size;
    this.last = now;
  }

  /** Takes a token if there is one; returns whether the request may go through. */
  take(now: Micros): boolean {
    this.refill(now);
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }

  /**
   * Changes the rate and size from `now` on, keeping the tokens saved so far (up to the new size). A
   * rate of 0 means no limit, so a limit switched back on starts full, like a new one.
   */
  retune(ratePerSecond: number, size: number, now: Micros): void {
    this.refill(now);
    const switchedOn = this.ratePerSecond === 0 && ratePerSecond > 0;
    this.ratePerSecond = ratePerSecond;
    this.size = size;
    this.tokens = switchedOn ? size : Math.min(this.tokens, size);
  }

  private refill(now: Micros): void {
    this.tokens = Math.min(
      this.size,
      this.tokens + ((now - this.last) * this.ratePerSecond) / MICROS_PER_SECOND,
    );
    this.last = now;
  }
}
