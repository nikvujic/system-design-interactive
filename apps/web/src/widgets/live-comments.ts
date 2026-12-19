/**
 * What it takes to show a live stream's comments to everyone watching. Every viewer keeps a
 * connection open to one of the connection servers, which pushes comments down it. The limits of one
 * server are initial estimates.
 */
export const CONNECTIONS_PER_SERVER = 100_000;
export const SENDS_PER_SERVER = 1_000_000;
export const GIGABITS_PER_SERVER = 20;
export const COMMENT_BYTES = 200;
/** Comments a second a person can roughly follow, when only some are shown. */
export const READABLE_PER_SECOND = 10;

export interface Delivery {
  /** Messages pushed to all viewers together, per second. */
  sendsPerSecond: number;
  gigabitsPerSecond: number;
  /** Connection servers needed: for the open connections, the sends or the data, whichever takes most. */
  servers: number;
  limitedBy: "connections" | "sends" | "data";
}

export function deliver(
  viewers: number,
  commentsPerSecond: number,
  /** Collect the comments of each second and push them as one message. */
  batched: boolean,
  /** Show each viewer at most `READABLE_PER_SECOND` comments a second. */
  sampled: boolean,
): Delivery {
  const shown = sampled ? Math.min(commentsPerSecond, READABLE_PER_SECOND) : commentsPerSecond;
  const sendsPerSecond = viewers * (batched ? Math.min(1, shown) : shown);
  const forConnections = Math.ceil(viewers / CONNECTIONS_PER_SERVER);
  const forSends = Math.ceil(sendsPerSecond / SENDS_PER_SERVER);
  const gigabitsPerSecond = (viewers * shown * COMMENT_BYTES * 8) / 1e9;
  const forData = Math.ceil(gigabitsPerSecond / GIGABITS_PER_SERVER);
  const servers = Math.max(forConnections, forSends, forData);
  return {
    sendsPerSecond,
    gigabitsPerSecond,
    servers,
    limitedBy: servers === forConnections ? "connections" : servers === forSends ? "sends" : "data",
  };
}
