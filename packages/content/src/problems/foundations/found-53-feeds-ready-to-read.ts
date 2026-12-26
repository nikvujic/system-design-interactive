import { ProblemSchema } from "@sdi/schema";
import { cache, design } from "../foundations-designs";
import { clients, database, edge, server } from "../parts";

/**
 * A social app: readers -> feed -> db, which gathers each feed when it is asked for, and writers -> post -> db. With
 * `builderCores`, each new post also goes through a queue to workers that write it into ready-made feeds, which the
 * feed server then reads.
 */
const socialApp = (
  options: { builderCores?: number; databaseCores?: number; readReplicas?: number; cacheItems?: number } = {},
) => {
  const lognormal = (medianMs: number, p99Ms: number) => ({ kind: "lognormal" as const, medianMs, p99Ms });
  const { builderCores, cacheItems } = options;
  return design(
    [
      { ...clients(800), id: "readers", dataItems: 500_000, popularitySkew: 0, writeShare: 0 },
      { ...clients(20), id: "writers", writeShare: 1 },
      { ...server("feed", 4), queueCapacity: 200, serviceTime: lognormal(1, 4) },
      { ...server("post", 2), queueCapacity: 200, serviceTime: lognormal(1, 4) },
      {
        ...database(options.databaseCores ?? 8, options.readReplicas),
        maxConnections: 200,
        readTime: lognormal(20, 60),
        writeTime: lognormal(3, 12),
      },
      ...(cacheItems ? [cache(cacheItems)] : []),
      ...(builderCores
        ? [
            { id: "new-posts", type: "queue" as const, maxDepth: 100_000 },
            {
              id: "feed-builder",
              type: "worker" as const,
              cores: builderCores,
              serviceTime: lognormal(100, 400),
            },
            {
              id: "feeds",
              type: "nosql_database" as const,
              machines: 3,
              copies: 2,
              cores: 1,
              maxConnections: 200,
              readConsistency: "one" as const,
              writeConsistency: "one" as const,
              readTime: lognormal(1, 5),
              writeTime: lognormal(1, 5),
            },
          ]
        : []),
    ],
    [
      edge("readers", "feed"),
      edge("writers", "post"),
      edge("post", "db"),
      ...(cacheItems ? [edge("feed", "cache")] : []),
      ...(builderCores
        ? [
            edge("feed", "feeds"),
            edge("post", "new-posts"),
            edge("new-posts", "feed-builder"),
            edge("feed-builder", "feeds"),
          ]
        : [edge("feed", "db")]),
    ],
  );
};

/** An evening in short, in which posts come three times as fast for 15 seconds. */
const evening = (name: string, readers: number, posts: number) => ({
  name,
  durationSeconds: 90,
  warmupSeconds: 10,
  events: [
    { clients: "readers", atSeconds: 0, requestsPerSecond: readers },
    { clients: "writers", atSeconds: 0, requestsPerSecond: 20 },
    { clients: "writers", atSeconds: 30, requestsPerSecond: posts },
    { clients: "writers", atSeconds: 45, requestsPerSecond: 20 },
  ],
});

export const FEEDS_READY_TO_READ = ProblemSchema.parse({
  id: "found-53-feeds-ready-to-read",
  version: 1,
  title: "Forty readers for every post",
  track: "foundations",
  difficulty: 6,
  concepts: ["fanout", "background-work", "denormalization", "nosql", "read-scaling"],
  lessons: ["lesson-26-news-feed", "lesson-28-indexes-and-models", "lesson-10-background-work"],
  unlockedComponents: ["queue", "worker", "nosql_database", "cache", "database"],
  story: `"Design a news feed" is one of the oldest interview questions, and it is about one choice: when is a feed put together?

Yours is put together when somebody opens it. The database looks up whom the reader follows, collects their latest posts, and sorts them. That takes about 22 ms of a core. 800 readers a second open their feed, and 20 posts a second are written. The database is full, and more than half of the feeds fail to load.

Keep errors under 0.1% and the p99 under 50 ms, for at most $1,100 a month. A new post has to begin its way into the feeds within 10 seconds. The check plays an evening in which posts come three times as fast for a while, and the same with 10% more of everything.

The two servers and the time a feed takes to gather stay as they are.`,
  startingDesign: socialApp(),
  locks: [
    { node: "readers" },
    { node: "writers" },
    { node: "feed" },
    { node: "post" },
    { node: "db", fields: ["maxConnections"] },
  ],
  visibleScenario: evening("An evening", 800, 60),
  hiddenScenarios: [evening("A busier evening", 880, 66)],
  targets: [
    { metric: "latencyP99Ms", max: 50 },
    { metric: "errorRate", max: 0.001 },
    { metric: "jobWaitMs", max: 10_000 },
    { metric: "monthlyCost", max: 1100 },
  ],
  hints: [
    "How many cores do 800 feeds a second need, at 22 ms each? And how often does a feed change between two readings?",
    "For every post that is written, forty feeds are read. On which side should the work be done?",
    "Keep a ready-made feed for each person in a store that is quick to read by key. Who writes a new post into them, and does the author have to wait for that?",
  ],
  referenceSolutions: [6, 7, 8].map((builderCores) => socialApp({ builderCores })),
  debrief: `The same work was done again for each reading, forty times for every post written. Now it is done once, when the post is written, and reading is a single lookup. This is called [[fanout|fan-out]] on write. It pays off because feeds are read far more often than they change.

The author does not wait for it. The post is saved, the rest goes into a [[messageQueue|queue]], and the feeds are up to date a moment later. Nobody can tell whether a friend's post is two seconds old or three. The feeds are copies, so if they are lost they can be built again from the posts, which stay in the database.

A cache in front of the database would not have done it. Every feed belongs to one person, so there is hardly a second reader to profit from a saved answer.

Then the interviewer asks about the star with 50 million followers. One post would mean 50 million writes. So their posts are left out of the ready-made feeds, and added when a feed is opened: a few lookups that are the same for everyone, and easy to cache. Most real systems use both ways, chosen by the number of followers. The simulation counts one piece of work for each post, and leaves the stars to you.`,
  guide: [
    {
      title: "Gathered again and again",
      body: `Each time a feed is opened, the database gathers it from the beginning, even if nothing has changed since the last time.`,
      task: {
        instruction: "Press play and look at the database for ten seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 10 },
            { kind: "nodeMetric", type: "database", metric: "utilization", above: 0.95 },
            { kind: "metric", metric: "errorRate", above: 0.3 },
          ],
        },
        feedback: `800 feeds a second at about 22 ms each would keep 18 cores busy, and there are 8. More cores would do, at more than $1,000 a month, and each new reader would need more of them.`,
      },
    },
    {
      title: "When to do the work",
      body: `A person opens their feed many times a day. Of all the people they follow, only a few write something in between.`,
      question: {
        prompt: "Why not simply keep each feed in a cache for a minute?",
        options: [
          {
            text: "Hardly anyone opens the same feed twice within a minute.",
            correct: true,
            explanation:
              "A cache pays off when many ask for the same thing. Every feed has only one reader, so almost all requests would still go to the database.",
          },
          {
            text: "A feed that is up to a minute old would be wrong.",
            correct: false,
            explanation:
              "Nobody would mind. A feed may be a little behind, which is what makes the way out possible.",
          },
          {
            text: "Feeds are too large to be kept in a cache.",
            correct: false,
            explanation: "A feed is a list of a few hundred post numbers, which is a few kilobytes.",
          },
        ],
      },
    },
    {
      title: "Ready before they are asked for",
      body: `Keep a feed for each person in a store that is quick to read by key. When a post is written, workers add it to the feeds of the author's followers.`,
      task: {
        instruction:
          "Remove the connection from **feed** to **db**. Add a NoSQL database with 3 machines of 1 core and 2 copies, and connect feed to it. Then add a queue and a worker with 6 cores: connect **post** to the queue, the queue to the worker, and the worker to the NoSQL database. Let it run for ten seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connection", from: "server", to: "nosql_database", nodes: ["feed"] },
            { kind: "connectionBetween", from: "feed", to: "db", exists: false },
            { kind: "connection", from: "server", to: "queue", nodes: ["post"] },
            { kind: "connection", from: "queue", to: "worker" },
            { kind: "connection", from: "worker", to: "nosql_database", every: true },
            { kind: "runFor", seconds: 10 },
            { kind: "metric", metric: "errorRate", below: 0.001 },
            { kind: "metric", metric: "latencyP99Ms", below: 50 },
          ],
        },
        feedback: `A feed opens within a few milliseconds. The database only saves posts now and is nearly idle, so it could be smaller. Press **Check solution**.`,
        example: socialApp({ builderCores: 6 }),
      },
    },
    {
      title: "The star",
      body: `Most people have a few hundred followers. One has 50 million, and writes ten posts a day.`,
      question: {
        prompt: "What do you do with their posts?",
        options: [
          {
            text: "Leave them out of the feeds, and add them when a feed is opened.",
            correct: true,
            explanation:
              "It is a few lookups for each reading, and their answers are the same for all 50 million, so a cache holds them. Most real systems fan out for ordinary people and gather for stars.",
          },
          {
            text: "Write them into all 50 million feeds, like the posts of others.",
            correct: false,
            explanation:
              "At 100,000 writes a second, one post takes more than eight minutes, and everybody else's posts wait behind it.",
          },
          {
            text: "Go back to gathering every feed at the time it is opened.",
            correct: false,
            explanation: "That gives up the gain for everyone because of a handful of people.",
          },
        ],
      },
    },
  ],
});
