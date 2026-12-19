/**
 * The load on the busiest node of a cache spread over several nodes by key, when one key is read far
 * more than any other. Every key lives on one node, so the hot key's reads all meet there unless it is
 * copied to more nodes or kept for a moment on the app servers themselves. Initial estimates.
 */
export const LOOKUPS_PER_SECOND = 500_000;
/** Share of all lookups that ask for the one hot key. */
export const HOT_SHARE = 0.2;
/** What one cache node answers per second. */
export const NODE_CAPACITY = 100_000;
/** App servers asking the cache; with a local copy, each fetches the hot key once a second. */
export const APP_SERVERS = 50;

export interface NodeLoads {
  /** Lookups a second on a node that holds the hot key, and on one that does not. */
  hottest: number;
  others: number;
  /** Nodes that hold the hot key. */
  holders: number;
  overloaded: boolean;
}

export function spreadLoad(nodes: number, copies: number, keptLocally: boolean): NodeLoads {
  const holders = Math.min(copies, nodes);
  const hot = keptLocally ? APP_SERVERS : LOOKUPS_PER_SECOND * HOT_SHARE;
  const others = (LOOKUPS_PER_SECOND * (1 - HOT_SHARE)) / nodes;
  const hottest = others + hot / holders;
  return { hottest, others, holders, overloaded: hottest > NODE_CAPACITY };
}
