/**
 * What it takes to show a live stream's comments to everyone watching. Every viewer keeps a
 * connection open to one of the connection servers, which pushes comments down it. The limits of one
 * server are initial estimates.
 */
export const CONNECTIONS_PER_SERVER = 100_000;
export const SENDS_PER_SERVER = 1_000_000;
export const COMMENT_BYTES = 200;
/** Comments a second a person can roughly follow, when only some are shown. */
export const READABLE_PER_SECOND = 10;

export interface Delivery {
  /** Messages pushed to all viewers together, per second. */
  sendsPerSecond: number;
  gigabitsPerSecond: number;
  /** Connection servers needed, for the open connections or for the sends, whichever takes more. */
  servers: number;
  limitedBy: "connections" | "sends";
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
  return {
    sendsPerSecond,
    gigabitsPerSecond: (viewers * shown * COMMENT_BYTES * 8) / 1e9,
    servers: Math.max(forConnections, forSends),
    limitedBy: forSends > forConnections ? "sends" : "connections",
  };
}
