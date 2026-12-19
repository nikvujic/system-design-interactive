/**
 * Putting a new version with a bug on a group of servers, and how many requests fail before it is gone
 * again. The new version's servers are compared with the old ones: the bug is noticed once enough
 * requests have failed to be sure, but not before the numbers have had a minute to come in. Going back
 * takes another minute. Initial estimates.
 */
export type Strategy = "allAtOnce" | "batches" | "canary";

export const SERVERS = 20;
export const REQUESTS_PER_SECOND = 1000;
/** Failed requests it takes to tell a bug from chance. */
const FAILURES_TO_NOTICE = 100;
const SECONDS_TO_REPORT = 60;
const SECONDS_TO_GO_BACK = 60;

/** Servers that get the new version first, and how long the whole rollout takes when all is well. */
const PLAN: Record<Strategy, { first: number; minutes: number }> = {
  allAtOnce: { first: SERVERS, minutes: 1 },
  // Five groups of four, a minute apart.
  batches: { first: 4, minutes: 5 },
  // One server watched for five minutes, then the batches.
  canary: { first: 1, minutes: 10 },
};

export interface Rollout {
  /** Servers running the new version when the bug is noticed. */
  exposed: number;
  secondsToNotice: number;
  /** Requests that failed until every server was back on the old version. */
  failedRequests: number;
  /** How long a rollout without a bug takes. */
  minutesWhenWell: number;
}

/** A rollout of a version that fails `failingShare` of the requests it gets. */
export function rollOut(strategy: Strategy, failingShare: number): Rollout {
  const { first, minutes } = PLAN[strategy];
  const failuresPerSecond = REQUESTS_PER_SECOND * (first / SERVERS) * failingShare;
  const secondsToNotice = Math.max(SECONDS_TO_REPORT, FAILURES_TO_NOTICE / failuresPerSecond);
  return {
    exposed: first,
    secondsToNotice,
    failedRequests: failuresPerSecond * (secondsToNotice + SECONDS_TO_GO_BACK),
    minutesWhenWell: minutes,
  };
}
