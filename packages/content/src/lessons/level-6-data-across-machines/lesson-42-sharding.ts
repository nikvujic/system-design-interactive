import { LessonSchema } from "@sdi/schema";
import { clients, database, edge, loadBalancer, server } from "../../problems/parts";
import { design } from "../designs";

/**
 * A shop where half of 3,000 requests a second are writes, over 1,000 items, through three servers
 * to a 2-core database split into this many shards.
 */
const shardedShop = (shards: number, popularitySkew = 1) => {
  const ids = ["api-1", "api-2", "api-3"];
  return design(
    [
      { ...clients(3000), dataItems: 1000, popularitySkew, writeShare: 0.5 },
      loadBalancer(),
      ...ids.map((id) => server(id, 4)),
      { ...database(2), shards },
    ],
    [edge("users", "lb"), ...ids.flatMap((id) => [edge("lb", id), edge(id, "db")])],
  );
};

export const SHARDING = LessonSchema.parse({
  id: "lesson-42-sharding",
  title: "Splitting a database into shards",
  level: 6,
  summary:
    "Sharing writes across several databases by splitting the data, and why one very popular item still overloads its shard.",
  concepts: ["sharding", "write-scaling", "hot-keys"],
  unlockedComponents: ["clients", "server", "load_balancer", "database"],
  startingDesign: shardedShop(1),
  steps: [
    {
      title: "Too many writes for one database",
      body: `This shop's database gets 3,000 requests a second, and half of them change data: orders, carts, stock. Its 2 cores cannot keep up.`,
      task: {
        instruction: "Press play and select the database.",
        done: { kind: "metric", metric: "errorRate", above: 0.1 },
        feedback: `About half the requests fail, and the database is fully busy. [[readReplica|Read replicas]] would not save it: half the work is writes, which go to the primary, and every replica has to apply them as well.`,
      },
    },
    {
      title: "Split the data",
      body: `[[sharding|Sharding]] splits the data across several databases, called shards, each with its own cores. Each item lives on exactly one shard, chosen from its key, so a request only goes to the shard holding its item. Writes are shared out as well as reads.`,
      task: {
        instruction: "Select the database and set shards to 4.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "database", field: "shards", atLeast: 3 },
            { kind: "metric", metric: "errorRate", below: 0.001 },
          ],
        },
        feedback: `Every request succeeds, and each shard does part of the work. The small columns on the database show each shard's load, and they are not equal: one is about 77% busy, the others between 40% and 55%. The most popular items take a large share of the requests, and each one lives on a single shard. Two of the busiest happen to share the first shard.`,
        example: shardedShop(4),
      },
    },
    {
      title: "One very popular item",
      body: `Now imagine one product goes viral. The clients' **popularity skew** sets how much the most popular items stand out: at 1.5, the single most popular item gets about 39% of all requests.`,
      task: {
        instruction: "Select the users and set popularity skew to 1.5, keeping 4 shards.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "clients", field: "popularitySkew", atLeast: 1.4 },
            { kind: "nodeMetric", type: "database", metric: "utilization", above: 0.95 },
          ],
        },
        feedback: `The shard holding that item is full and refuses requests, while the other three sit at a quarter to a half busy. The database as a whole has plenty of spare capacity; it is in the wrong place. One busy item like this is called a [[hotKey|hot key]].`,
        example: shardedShop(4, 1.5),
      },
    },
    {
      title: "More shards?",
      body: `Adding shards spreads the other items more thinly. Try it.`,
      task: {
        instruction: "Set shards to 8.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "database", field: "shards", atLeast: 8 },
            { kind: "nodeMetric", type: "database", metric: "utilization", above: 0.9 },
          ],
        },
        feedback: `Twice the cost, and the hot shard is still about 96% busy while most others are under a quarter busy. All requests for one item go to one shard, so no number of shards can split that item's traffic.`,
        example: shardedShop(8, 1.5),
      },
    },
    {
      title: "What does help",
      body: `A hot key needs its own treatment. A [[cache]] in front can answer most reads of the item without reaching the shard. A key whose writes are the problem, such as a like counter, can be split into several keys (likes-1 to likes-10, spread across shards) that are added up when read. And the choice of [[shardKey|shard key]] decides how likely hot keys are in the first place, which the next lesson explores.`,
      question: {
        prompt: "A celebrity's profile is read so often that its shard is overloaded. What helps most?",
        options: [
          {
            text: "Cache the profile, so most reads never reach the shard.",
            correct: true,
            explanation:
              "Reads of one item are exactly what a cache is good at: the item stays in memory and the shard sees only the few reads that miss.",
          },
          {
            text: "Double the number of shards, so each one gets half of the reads.",
            correct: false,
            explanation: "The profile still lives on one shard, which still gets every read of it.",
          },
          {
            text: "Give every shard more cores, so the busy one can keep up.",
            correct: false,
            explanation:
              "That would work, but it pays for extra cores on every shard to help the one that is hot. Caching the item costs far less.",
          },
        ],
      },
    },
  ],
});
