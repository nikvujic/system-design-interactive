import { ProblemSchema } from "@sdi/schema";
import { cache, design } from "../foundations-designs";
import { clients, database, edge, loadBalancer, server, steady } from "../parts";

/**
 * A social network whose posts live in a database split into shards of 2 cores each, behind three
 * 8-core servers. A few posts, a celebrity's, get a large share of all reads. Optionally a cache of
 * this many posts sits in front of the shards.
 */
const celebrityPosts = (rate: number, shards: number, cacheItems?: number) => {
  const ids = ["api-1", "api-2", "api-3"];
  return design(
    [
      { ...clients(rate), popularitySkew: 1.3, writeShare: 0.05 },
      loadBalancer(),
      ...ids.map((id) => server(id, 8)),
      {
        ...database(2),
        shards,
        readTime: { kind: "lognormal" as const, medianMs: 1, p99Ms: 4 },
      },
      ...(cacheItems ? [cache(cacheItems)] : []),
    ],
    [
      edge("users", "lb"),
      ...ids.flatMap((id) => [edge("lb", id), edge(id, "db"), ...(cacheItems ? [edge(id, "cache")] : [])]),
    ],
  );
};

export const ONE_HOT_SHARD = ProblemSchema.parse({
  id: "found-15-one-hot-shard",
  version: 1,
  title: "One hot shard",
  track: "foundations",
  difficulty: 5,
  concepts: ["sharding", "hot-keys", "caching"],
  lessons: ["lesson-13-shard-keys", "lesson-05-caching"],
  unlockedComponents: ["server", "cache"],
  story: `Your social network keeps its posts in a database split into 4 shards, behind three servers, at 4,000 requests a second. A celebrity joined last week, and a handful of posts now get a large share of all reads. One shard is overloaded and refuses requests, while the other three are less than two thirds busy.

Each shard is a 2-core machine, and the team will not change that. Get errors under 0.1% and the p99 under 25 ms, for at most $1,300 a month. The check also runs with 10% more traffic.`,
  startingDesign: celebrityPosts(4000, 4),
  locks: [
    { node: "users", fields: ["dataItems", "popularitySkew", "writeShare"] },
    { node: "db", fields: ["cores", "maxConnections", "readTime", "writeTime"] },
  ],
  visibleScenario: steady("Today's traffic"),
  hiddenScenarios: [steady("10% more traffic", 4400)],
  targets: [
    { metric: "errorRate", max: 0.001 },
    { metric: "latencyP99Ms", max: 25 },
    { metric: "monthlyCost", max: 1300 },
  ],
  hints: [
    "Select the database while it runs. Which shard is full, and why that one?",
    "A post lives on exactly one shard. Does adding shards move the celebrity's posts anywhere?",
    "Most of the hot traffic reads the same few posts. Where else could those reads be answered?",
  ],
  referenceSolutions: [celebrityPosts(4000, 4, 1000), celebrityPosts(4000, 2, 1000)],
  debrief: `This was a [[hotKey|hot key]]. Each post lives on one shard, chosen by its [[shardKey|shard key]], so all reads of the celebrity's posts go to the same shard however many shards there are. More shards spread the other posts thinner, but the hot shard stays nearly full, and the bill grows with every shard.

A [[cache]] in front of the shards answers repeated reads of the same posts, which is exactly what a hot key is: here it answered about 82% of lookups, so the hot shard dropped from full to about a quarter busy. The posts change rarely, and a write removes the post from the cache, so readers still see updates.

Other ways to handle a hot key: copy the hottest items to several shards and spread their reads (at the cost of updating every copy), or split one hot item's data under several keys, such as a celebrity's followers list in parts. Both need the application to know which items are hot; a cache finds out by itself.`,
  guide: [
    {
      title: "One shard does the work",
      body: `First see where the requests fail.`,
      task: {
        instruction: "Press play and select the database.",
        done: { kind: "nodeMetric", type: "database", metric: "utilization", above: 0.99 },
        feedback: `The busiest shard is full and refuses requests, while the other three are under two thirds busy. The celebrity's posts all live on that shard.`,
      },
    },
    {
      title: "More shards?",
      body: `Shards split the data, and more of them gave room in the last sharding problem. Try it here.`,
      task: {
        instruction: "Set the database's shards to 8.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "database", field: "shards", atLeast: 8 },
            { kind: "runFor", seconds: 10 },
          ],
        },
        feedback: `The errors stop, but the hot shard is still about 87% busy while the others sit at 15 to 40%, and it costs $1,700 a month. With 10% more traffic the hot shard would be full again: the celebrity's posts still live on one shard.`,
        example: celebrityPosts(4000, 8),
      },
    },
    {
      title: "Answer the hot reads once",
      body: `Most of the hot shard's work is reading the same few posts again and again. A [[cache]] keeps recently read posts in memory, so repeated reads never reach the shard.`,
      task: {
        instruction:
          "Set the shards back to 4, add a cache, and connect every server to it. A cache of 1,000 posts is plenty.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "database", field: "shards", atMost: 4 },
            { kind: "connection", from: "server", to: "cache", every: true },
            { kind: "metric", metric: "errorRate", below: 0.001 },
          ],
        },
        feedback: `The cache answers about 82% of lookups, and the hot shard drops to about a quarter busy, for about $1,245 a month. Press **Check solution** to replay today's traffic and 10% more.`,
        example: celebrityPosts(4000, 4, 1000),
      },
    },
  ],
});
