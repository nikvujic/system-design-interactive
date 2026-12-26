import { ProblemSchema } from "@sdi/schema";
import { cache, design } from "../foundations-designs";
import { clients, database, edge, loadBalancer, server, steady } from "../parts";

/**
 * A news site whose article pages take an expensive query to build (about 40 ms): three servers
 * look each page up in a cache that keeps it for 10 seconds, so headlines stay fresh, before asking
 * the database. A handful of articles get most of the reads.
 */
const newsSite = (
  rate: number,
  databaseCores: number,
  onMiss: "every_request_fetches" | "first_request_fetches" = "every_request_fetches",
) => {
  const ids = ["api-1", "api-2", "api-3"];
  return design(
    [
      { ...clients(rate), dataItems: 2000, popularitySkew: 1.3, writeShare: 0 },
      loadBalancer(),
      ...ids.map((id) => server(id, 4)),
      { ...cache(10_000), ttlSeconds: 10, onMiss },
      {
        ...database(databaseCores),
        readTime: { kind: "lognormal" as const, medianMs: 40, p99Ms: 120 },
      },
    ],
    [edge("users", "lb"), ...ids.flatMap((id) => [edge("lb", id), edge(id, "cache"), edge(id, "db")])],
  );
};

export const EVERY_TEN_SECONDS = ProblemSchema.parse({
  id: "found-13-every-ten-seconds",
  version: 1,
  title: "Every ten seconds",
  track: "foundations",
  difficulty: 5,
  concepts: ["caching", "cache-stampede", "request-coalescing", "ttl"],
  lessons: ["lesson-22-cache-writes"],
  unlockedComponents: ["server", "cache"],
  story: `Your news site serves 3,000 page views a second, and a few top stories get most of them. Building an article page takes the database about 40 ms, so the servers keep each page in a cache for 10 seconds; editors need the headlines to be no more than 10 seconds old, so that time to live must stay.

The cache answers almost every view, yet about every ten seconds the site stalls, some views fail, and the database is overloaded for a few seconds. Get errors under 0.1% and the p99 under 100 ms, for at most $1,000 a month. The check also runs with 10% more traffic.`,
  startingDesign: newsSite(3000, 8),
  locks: [
    { node: "users", fields: ["dataItems", "popularitySkew", "writeShare"] },
    { node: "cache", fields: ["ttlSeconds"] },
    { node: "db", fields: ["maxConnections", "readTime", "writeTime"] },
  ],
  visibleScenario: steady("Today's traffic"),
  hiddenScenarios: [steady("10% more traffic", 3300)],
  targets: [
    { metric: "errorRate", max: 0.001 },
    { metric: "latencyP99Ms", max: 100 },
    { metric: "monthlyCost", max: 1000 },
  ],
  hints: [
    "Watch the database for 20 seconds. Is it busy all the time, or in bursts? How far apart are they?",
    "When the top story expires, how many requests for it arrive during the 40 ms it takes to build again?",
    "Each of those requests runs the same query. Does each of them need to?",
  ],
  referenceSolutions: [newsSite(3000, 8, "first_request_fetches")],
  debrief: `This was a [[cacheStampede|cache stampede]]. The top story gets hundreds of views a second, and all its copies expire at once every 10 seconds (its [[ttl|TTL]]). For the 40 ms it takes to build the page again, every view misses, and each one runs the same query: dozens of identical, expensive queries arrive together, the database queues them, the build takes longer, and even more views pile up. That is why the trouble came in bursts, though the cache answered almost every view on average.

[[requestCoalescing|Request coalescing]] lets only the first miss for an item fetch it, while the others wait for that answer. Each server now runs one query per expired page instead of dozens. A database twice the size would also absorb the bursts, but it costs much more and only hides the problem until traffic grows.

Other common fixes: refresh a popular item shortly before it expires (early or probabilistic refresh), keep serving the old copy while one request rebuilds it (stale-while-revalidate), or take a lock in the cache so only one server rebuilds it. Adding random jitter to the TTL helps when many different items were stored together and would expire together; it does not help one very hot item. In this simulation, coalescing happens on each server separately, so three servers still send up to three queries per expired page.`,
  guide: [
    {
      title: "Bursts, not a steady load",
      body: `On average the cache answers almost every view. Watch what happens over time.`,
      task: {
        instruction: "Press play and watch the latency and the database for 15 seconds.",
        done: { kind: "metric", metric: "latencyP99Ms", above: 200 },
        feedback: `The p99 jumps to hundreds of milliseconds and some views fail, though between bursts the database is only about half busy. The bursts come when the top stories expire, every 10 seconds.`,
      },
    },
    {
      title: "One query is enough",
      body: `When the top story expires, every view of it misses until the page is built again, and each view sends its own 40 ms query. At hundreds of views a second, that is dozens of identical queries at once: a [[cacheStampede|cache stampede]]. [[requestCoalescing|Request coalescing]] makes the other views wait for the first query instead.`,
      task: {
        instruction: "Select the cache and set **On a miss** to *First request fetches*.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "cache", field: "onMiss", equals: "first_request_fetches" },
            { kind: "metric", metric: "latencyP99Ms", below: 100 },
            { kind: "runFor", seconds: 12 },
          ],
        },
        feedback: `The bursts shrink to a brief bump: each server builds an expired page once, and the views that arrive meanwhile wait for it. Same machines, same $886 a month. Press **Check solution**.`,
        example: newsSite(3000, 8, "first_request_fetches"),
      },
    },
    {
      title: "Other ways out",
      body: `Coalescing is one fix. There are others, and some do not work here.`,
      question: {
        prompt: "Why would random jitter on the TTL not fix this site's bursts?",
        options: [
          {
            text: "The bursts come from one very popular item, and jitter only spreads out many items.",
            correct: true,
            explanation:
              "Jitter helps when many items were stored at the same moment and would all expire together. Here a single top story causes most of each burst, and its views still all miss at the moment it expires.",
          },
          {
            text: "Jitter makes some TTLs longer, so headlines would be more than 10 seconds old.",
            correct: false,
            explanation:
              "Jitter can vary the TTL downward only, keeping every item under 10 seconds old. The trouble is that it does nothing for one hot item.",
          },
          {
            text: "The cache is too small, so items are dropped long before their TTL has run out.",
            correct: false,
            explanation:
              "The cache has room for 10,000 pages and the site has 2,000 articles, so nothing is dropped for lack of space.",
          },
        ],
      },
    },
  ],
});
