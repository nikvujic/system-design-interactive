/** The traffic the widget sends, in requests per bucket of `BUCKET_MS`: steady, one burst, one busy spell. */
export const BUCKET_MS = 200;
export const RATE_LIMIT_TRAFFIC: readonly number[] = Array.from({ length: 50 }, (_, i) => {
  const second = (i * BUCKET_MS) / 1000;
  if (i === 15) return 2 + 40; // a burst of 40 at 3 seconds, on top of the steady 10 a second
  if (second >= 6 && second < 8) return 6; // 30 a second for two seconds
  return 2; // 10 a second
});

export interface BucketOutcome {
  allowed: number[];
  rejected: number[];
  /** Tokens left at the end of each bucket. */
  tokens: number[];
}

/**
 * A token bucket rate limiter: it holds at most `capacity` tokens, gains `refillPerSecond` tokens a
 * second, starts full, and each request spends one token or is rejected when none is left.
 */
export function tokenBucket(
  traffic: readonly number[],
  capacity: number,
  refillPerSecond: number,
): BucketOutcome {
  const refill = (refillPerSecond * BUCKET_MS) / 1000;
  let tokens = capacity;
  const outcome: BucketOutcome = { allowed: [], rejected: [], tokens: [] };
  for (const requests of traffic) {
    tokens = Math.min(capacity, tokens + refill);
    const allowed = Math.min(requests, Math.floor(tokens));
    tokens -= allowed;
    outcome.allowed.push(allowed);
    outcome.rejected.push(requests - allowed);
    outcome.tokens.push(tokens);
  }
  return outcome;
}
