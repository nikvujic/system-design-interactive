import { ProblemSchema } from "@sdi/schema";
import { cache, design } from "../foundations-designs";
import { clients, database, edge, server } from "../parts";

/** Users -> api, which asks a cache first and then a database with these settings. */
const cachedSite = (databaseChanges: object = {}, cacheChanges: object = {}) => {
  const lognormal = (medianMs: number, p99Ms: number) => ({ kind: "lognormal" as const, medianMs, p99Ms });
  return design(
    [
      {
        ...clients(2000),
        dataItems: 200_000,
        popularitySkew: 0.9,
        writeShare: 0.02,
        timeoutMs: 1000,
        retries: 2,
        retryDelayMs: 100,
      },
      { ...server("api", 6), queueCapacity: 500, serviceTime: lognormal(1, 4) },
      { ...cache(150_000), ...cacheChanges },
      {
        ...database(4),
        maxConnections: 200,
        readTime: lognormal(4, 16),
        writeTime: lognormal(5, 20),
        ...databaseChanges,
      },
    ],
    [edge("users", "api"), edge("api", "cache"), edge("api", "db")],
  );
};

/** With an empty cache at the start, every second of the run counts. */
const minute = (name: string, warmupSeconds: number, requestsPerSecond = 2000) => ({
  name,
  durationSeconds: 60,
  warmupSeconds,
  events: [{ atSeconds: 0, requestsPerSecond }],
});

export const THE_CACHE_CAME_BACK_EMPTY = ProblemSchema.parse({
  id: "found-52-the-cache-came-back-empty",
  version: 1,
  title: "The cache came back empty",
  track: "foundations",
  difficulty: 4,
  concepts: ["caching", "capacity-planning", "read-replicas", "bottlenecks"],
  lessons: ["lesson-07-cache-hit-rate", "lesson-05-caching", "lesson-06-read-replicas"],
  unlockedComponents: ["server", "load_balancer"],
  story: `"And what happens when your cache fails?" is what interviewers ask as soon as you have drawn one.

Your site gets 2,000 requests a second. A cache answers most of them, and the database, with 4 cores, keeps up with the rest. Last week the cache was restarted after an update. It came back within a second, but empty. The site slowed down, requests were refused, and it was some time before everything was well again.

Next time, nobody should notice. The check starts with an empty cache and counts from the first second: errors under 1% and a p99 under 200 ms, for at most $1,000 a month. It also plays a normal minute, and an empty cache with 10% more requests.

You can change the settings of the cache and the database.`,
  startingDesign: cachedSite(),
  locks: [{ node: "users" }, { node: "api" }, { node: "cache", fields: ["capacityItems"] }],
  visibleScenario: minute("An empty cache", 0),
  hiddenScenarios: [minute("A normal minute", 40), minute("An empty cache on a busier day", 0, 2200)],
  targets: [
    { metric: "errorRate", max: 0.01 },
    { metric: "latencyP99Ms", max: 200 },
    { metric: "monthlyCost", max: 1000 },
  ],
  hints: [
    "Start a run and watch the database in the first seconds, when the cache holds nothing. How many requests reach it?",
    "Request coalescing helps when many ask for the same item at once. Here people ask for 200,000 different ones.",
    "With one read replica, who answers the reads: the database and the replica, or the replica alone?",
  ],
  referenceSolutions: [cachedSite({ cores: 9 }), cachedSite({ readReplicas: 2 }), cachedSite({ cores: 10 })],
  debrief: `A good cache hides how small the database behind it has become. Traffic grows, the cache absorbs it, and nobody notices that the database could no longer carry the site without it. Then the cache restarts. The same happens when its keys change in a release, or when many entries expire at the same moment.

Here the database got enough room to carry the first seconds alone. Most of that room is idle for the rest of the year, and it is still the simplest answer. One read replica alone changes nothing: it takes over all the reads, with as many cores as the database had for them.

Others are cheaper, and need more work. Let users in slowly, and turn some away at the door until the cache has filled. Fill the cache with the most popular items before it gets any traffic. Split it over several machines, so that a restart empties only a part of it. Restart these one at a time. Or keep an old copy that may be used in an emergency.

So when you draw a cache in an interview, say what happens without it. Either the database can carry the load for a while, or the cache has become a part that must not fail, and needs copies like any other.`,
  guide: [
    {
      title: "The first seconds",
      body: `Every run starts with an empty cache, just like the site after the restart. At first, each request has to go to the database.`,
      task: {
        instruction:
          "Press play and watch the database and the cache's hit rate for fifteen seconds. Slow the run down if it is too quick.",
        done: { kind: "runFor", seconds: 15 },
        feedback: `The database was full at once and refused requests, while the hit rate climbed. The trouble goes on for about half a minute, until the cache answers enough of the requests. By then thousands of people have seen an error.`,
      },
    },
    {
      title: "Which setting helps?",
      body: `There are 200,000 different items. A few are asked for often, and most only now and then.`,
      question: {
        prompt: "Would it help to let only the first request for a missing item fetch it?",
        options: [
          {
            text: "Hardly, since most of the missing requests are for different items.",
            correct: true,
            explanation:
              "[[requestCoalescing|Request coalescing]] saves the database from fetching one item many times over. That is the answer when a single popular item expires. When everything is missing, most fetches are for items that nobody else is asking for at that moment.",
          },
          {
            text: "Yes, since the database then gets each of the items only once.",
            correct: false,
            explanation:
              "It gets nearly all of them only once anyway. There are 200,000, and they come faster than it can read.",
          },
          {
            text: "No, it would make things worse, since more requests would have to wait.",
            correct: false,
            explanation:
              "Those would have waited for the same item in any case. It does no harm. It only does not solve this.",
          },
        ],
      },
    },
    {
      title: "Room for the bad minute",
      body: `2,000 reads a second at about 5 ms each would need 10 cores if none came from the cache. But the popular items are back within the first seconds, so somewhat fewer are enough.`,
      task: {
        instruction: "Give the database 9 cores and let it run for ten seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "database", field: "cores", atLeast: 8 },
            { kind: "runFor", seconds: 10 },
            { kind: "metric", metric: "errorRate", below: 0.001 },
          ],
        },
        feedback: `The database is busy for the first seconds, and nobody notices. Half a minute later it is less than half busy, which is the price of this answer. Press **Check solution**.`,
        example: cachedSite({ cores: 9 }),
      },
    },
  ],
});
