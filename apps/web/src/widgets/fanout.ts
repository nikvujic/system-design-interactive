/** How a news feed is assembled: copied to followers on each post, gathered on each feed load, or both. */
export type FanoutStrategy = "push" | "pull" | "hybrid";

/** The app the widget sizes. The numbers are illustrative assumptions, stated in the lesson. */
export const FEED_APP = {
  users: 10_000_000,
  followsPerUser: 200,
  postsPerUserPerDay: 2,
  feedLoadsPerUserPerDay: 20,
  /** A celebrity's followers, and how many celebrities a typical user follows. */
  celebrityFollowers: 5_000_000,
  celebritiesFollowed: 5,
} as const;

const SECONDS_PER_DAY = 86_400;

export interface FanoutCost {
  postsPerSecond: number;
  feedLoadsPerSecond: number;
  /** Feed entries written per second, on average. */
  writesPerSecond: number;
  /** Timelines or posts looked up per second to assemble feeds. */
  readsPerSecond: number;
  /** Feed entries written by one celebrity post. */
  celebrityPostWrites: number;
}

/**
 * The average work per second of each strategy. Push writes each post into every follower's feed and
 * reads one feed per load; pull writes each post once and reads every followed account per load;
 * hybrid pushes ordinary accounts' posts and pulls only celebrities' posts at read time.
 */
export function fanoutCost(strategy: FanoutStrategy): FanoutCost {
  const app = FEED_APP;
  const postsPerSecond = (app.users * app.postsPerUserPerDay) / SECONDS_PER_DAY;
  const feedLoadsPerSecond = (app.users * app.feedLoadsPerUserPerDay) / SECONDS_PER_DAY;
  switch (strategy) {
    case "push":
      return {
        postsPerSecond,
        feedLoadsPerSecond,
        writesPerSecond: postsPerSecond * app.followsPerUser,
        readsPerSecond: feedLoadsPerSecond,
        celebrityPostWrites: app.celebrityFollowers,
      };
    case "pull":
      return {
        postsPerSecond,
        feedLoadsPerSecond,
        writesPerSecond: postsPerSecond,
        readsPerSecond: feedLoadsPerSecond * app.followsPerUser,
        celebrityPostWrites: 1,
      };
    case "hybrid":
      return {
        postsPerSecond,
        feedLoadsPerSecond,
        writesPerSecond: postsPerSecond * (app.followsPerUser - app.celebritiesFollowed),
        readsPerSecond: feedLoadsPerSecond * (1 + app.celebritiesFollowed),
        celebrityPostWrites: 1,
      };
  }
}
