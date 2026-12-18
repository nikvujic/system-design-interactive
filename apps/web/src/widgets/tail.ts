/**
 * A page built from the answers of many backends, called in parallel: it is only as fast as the
 * slowest answer, so rare slow answers from each backend add up to many slow pages.
 */

/**
 * Share of pages that wait on at least one slow answer, when each of `fanout` backends is slow
 * with chance `slowChance`, independently. With hedging, a call slower than usual gets a second
 * copy sent to another replica, and the first answer wins, so a call is slow only if both copies are.
 */
export function slowPageShare(fanout: number, slowChance: number, hedged: boolean): number {
  const slowCall = hedged ? slowChance * slowChance : slowChance;
  return 1 - (1 - slowCall) ** fanout;
}

/**
 * Extra backend calls hedging sends, as a share of all calls: a copy goes out for every call still
 * unanswered after the usual time, here the 95th percentile, so about 5% of calls.
 */
export const HEDGE_EXTRA_LOAD = 0.05;
