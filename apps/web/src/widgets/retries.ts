/** How a client waits before trying a failed request again. */
export type RetryPolicy = "fixed" | "backoff" | "jitter";

export interface RetrySettings {
  policy: RetryPolicy;
  /** Allow retries only while they stay under a share of first attempts (a retry budget). */
  budget: boolean;
}

/** The scene the widget plays out; the numbers are illustrative, chosen to make the patterns visible. */
export const RETRY_SCENE = {
  clients: 1000,
  /** First attempts all fall within this long, in milliseconds: the outage fails them together. */
  arrivalSpreadMs: 100,
  /** The service is down for this long, then serves at most `capacityPerBucket` attempts per bucket. */
  outageMs: 2000,
  capacityPerBucket: 120,
  bucketMs: 100,
  durationMs: 10_000,
  /** The first retry waits this long; backoff doubles it each time, up to `maxDelayMs`. */
  baseDelayMs: 100,
  maxDelayMs: 3200,
  maxAttempts: 8,
  /** With a budget, retries may be at most this share of first attempts so far. */
  budgetShare: 0.2,
} as const;

export interface RetryOutcome {
  /** Attempts in each bucket of `RETRY_SCENE.bucketMs`, over the whole duration. */
  attemptsPerBucket: number[];
  attempts: number;
  succeeded: number;
  /** Clients that stopped retrying: out of attempts, or refused by the budget. */
  gaveUp: number;
}

/** A small seeded random generator (mulberry32), so the widget shows the same picture every time. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Plays out the scene: every client sends one request; attempts during the outage, or beyond the
 * capacity of their bucket afterwards, fail and are retried under the policy until they succeed, run
 * out of attempts or (with a budget) are refused a retry.
 */
export function playRetries({ policy, budget }: RetrySettings, seed = 1): RetryOutcome {
  const s = RETRY_SCENE;
  const next = random(seed);
  const buckets = Math.ceil(s.durationMs / s.bucketMs);
  const attemptsPerBucket = Array.from({ length: buckets }, () => 0);
  const served = Array.from({ length: buckets }, () => 0);
  // Pending attempts by bucket, with which attempt each is for its client.
  const pending: { attempt: number }[][] = Array.from({ length: buckets }, () => []);
  for (let client = 0; client < s.clients; client++) {
    pending[Math.floor((next() * s.arrivalSpreadMs) / s.bucketMs)]!.push({ attempt: 1 });
  }
  let firsts = 0;
  let retries = 0;
  /** Retries granted so far, counted when scheduled, so a budget holds even before they run. */
  let granted = 0;
  let succeeded = 0;
  let gaveUp = 0;
  for (let b = 0; b < buckets; b++) {
    for (const { attempt } of pending[b]!) {
      attemptsPerBucket[b]!++;
      if (attempt === 1) firsts++;
      else retries++;
      const up = b * s.bucketMs >= s.outageMs;
      if (up && served[b]! < s.capacityPerBucket) {
        served[b]!++;
        succeeded++;
        continue;
      }
      const allowed = !budget || granted < firsts * s.budgetShare;
      if (attempt >= s.maxAttempts || !allowed) {
        gaveUp++;
        continue;
      }
      const ceiling =
        policy === "fixed" ? s.baseDelayMs : Math.min(s.maxDelayMs, s.baseDelayMs * 2 ** (attempt - 1));
      const delay = policy === "jitter" ? next() * ceiling : ceiling;
      const at = b + Math.max(1, Math.round(delay / s.bucketMs));
      granted++;
      if (at < buckets) pending[at]!.push({ attempt: attempt + 1 });
    }
  }
  return { attemptsPerBucket, attempts: firsts + retries, succeeded, gaveUp };
}
