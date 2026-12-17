import { type Lesson, LessonSchema } from "@sdi/schema";
import { cachedDatabase, design, HIT_RATE_BY_CACHE_SIZE, limitedDatabase, queued, single } from "./designs";

/** Level 4: Limits and trade-offs. */
export const LIMITS: Lesson[] = [
  {
    id: "lesson-07-cache-hit-rate",
    title: "What decides a cache's hit rate",
    level: 4,
    summary: "Why some caches answer most reads and others hardly help: size, popularity and writes.",
    concepts: ["hit-rate", "cache-size", "popularity", "invalidation"],
    unlockedComponents: ["clients", "server", "load_balancer", "database", "cache"],
    startingDesign: cachedDatabase(1000),
    steps: [
      {
        title: "A cache that is too small",
        body: `This is the overloaded database from the caching lesson, with a cache in front of it. But this cache has room for only 1,000 of the 100,000 data items.`,
        task: {
          instruction: "Press play and look at the cache's hit rate and at the database.",
          done: { kind: "runFor", seconds: 5 },
          feedback: `The cache answers only about 4 in 10 lookups. With so little room it can keep just the most popular items; everything else is pushed out to make space, so most reads still reach the database. The database is saturated and some requests fail.`,
        },
      },
      {
        title: "More room",
        body: `A bigger cache keeps more items, so more lookups find what they need.`,
        task: {
          instruction: "Select the cache and raise its capacity to 10,000 items.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "cache", field: "capacityItems", atLeast: 10_000 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `The [[hitRate|hit rate]] climbs to about two thirds and the database drops below its limit. Watch the hit rate at the very start of a run: it begins low and rises, because a new cache is empty and the first request for each item always misses. A cache that restarts empty sends every read to the database until it has filled again.`,
          example: cachedDatabase(10_000),
        },
      },
      {
        title: "Bigger still?",
        body: `A bigger cache keeps more of the less popular items. But each item it adds is asked for less often than the ones it already holds, so every step up in size buys less than the one before.

Going from 1,000 to 10,000 items adds over 25 points of hit rate; going from 10,000 to 50,000 adds about 16, for five times the memory.`,
        figure: HIT_RATE_BY_CACHE_SIZE,
      },
      {
        title: "How popular is popular?",
        body: `The clients' **popularity skew** sets how concentrated requests are. Around 1, as here, a few items get most requests, which is typical for product pages, posts or profiles. Near 0, every item is about as likely as any other, like lookups of random ids.`,
        task: {
          instruction: "Select the users and lower their popularity skew to 0.6.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "clients", field: "popularitySkew", atMost: 0.7 },
              { kind: "runFor", seconds: 8 },
            ],
          },
          feedback: `The hit rate falls to about a quarter. With requests spread over many more items, the 10,000 the cache holds are asked for far less often. The database overloads and errors return. A cache pays off when some data is much more popular than the rest.`,
          example: cachedDatabase(10_000, { popularitySkew: 0.6 }),
        },
      },
      {
        title: "Writes empty the cache",
        body: `When a request changes an item, the server writes it to the database and removes the old copy from the cache, so nobody reads stale data. The next read of that item misses.`,
        task: {
          instruction:
            "Set the popularity skew back to 1, then raise the write share to 0.3: three requests in ten change data.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "clients", field: "popularitySkew", atLeast: 1 },
              { kind: "setting", type: "clients", field: "writeShare", atLeast: 0.3 },
              { kind: "runFor", seconds: 8 },
            ],
          },
          feedback: `The hit rate drops below half and errors climb steeply. Every write goes to the database, and each one also empties a cached item, which sends the next read there too. Caches suit data that is read far more often than it changes; a write-heavy system needs other tools.`,
          example: cachedDatabase(10_000, { writeShare: 0.3 }),
        },
      },
    ],
  },
  {
    id: "lesson-22-cache-writes",
    title: "Caching writes and expiry",
    level: 4,
    summary:
      "Write-through, write-back and cache-aside, why caches delete instead of update, and what expiry is for.",
    concepts: ["write-through", "write-back", "ttl", "cache-stampede"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "Three ways to handle writes",
        body: `The caching lessons used [[cacheAside|cache-aside]]: the application reads from the cache first, and on a write it updates the database and removes the item from the cache. Two other approaches are common. With [[writeThrough|write-through]], each write updates the cache and the database together. With [[writeBack|write-back]], a write goes only to the cache, which passes it to the database later in the background.`,
        question: {
          prompt: "Which approach can lose recent writes if the cache crashes?",
          options: [
            {
              text: "Write-back",
              correct: true,
              explanation:
                "Writes waiting in the cache have not reached the database yet, so a crash loses them. In exchange, writes are as fast as the cache, and repeated writes to one item reach the database once.",
            },
            {
              text: "Write-through",
              correct: false,
              explanation:
                "Each write reaches the database before it counts, so a cache crash only loses copies.",
            },
            {
              text: "Cache-aside",
              correct: false,
              explanation:
                "Writes go to the database; the cache only ever holds copies, which can be read again.",
            },
          ],
        },
      },
      {
        title: "Delete, don't update",
        body: `On a write, cache-aside removes the cached item instead of writing the new value into the cache. That looks wasteful: the next read has to fetch it again.`,
        question: {
          prompt: "Why delete the cached item rather than update it?",
          options: [
            {
              text: "Two writes at once can update the database and the cache in different orders, leaving the old value in the cache; deleting cannot leave a wrong value behind.",
              correct: true,
              explanation:
                "If write A reaches the database before B, but B updates the cache before A, the cache keeps A's older value indefinitely. A deleted item is simply missing, and the next read loads whatever the database holds.",
            },
            {
              text: "Caches cannot change an item once it is stored.",
              correct: false,
              explanation:
                "Caches can overwrite items freely; the reason is the ordering of concurrent writes.",
            },
            {
              text: "Deleting is faster than writing.",
              correct: false,
              explanation:
                "The two cost about the same. Deleting is chosen because it stays correct when writes overlap.",
            },
          ],
        },
      },
      {
        title: "Expiry as a safety net",
        body: `Cached items usually also get a [[ttl|TTL]]: after a set time, such as five minutes, they expire on their own.`,
        question: {
          prompt:
            "A team deletes a product's cached price on every update and also gives it a 5-minute TTL. Why both?",
          options: [
            {
              text: "If a delete is ever missed, for example when a server crashes between updating the database and deleting the item, the stale price lasts at most five minutes.",
              correct: true,
              explanation:
                "Deleting keeps the cache fresh in the normal case; the TTL bounds how long any mistake can last. It also clears out items nobody reads any more.",
            },
            {
              text: "The TTL is what keeps the price up to date; the delete is extra.",
              correct: false,
              explanation:
                "With only the TTL, every update would be invisible for up to five minutes. The delete makes updates visible at once.",
            },
            {
              text: "Caches require a TTL on every item.",
              correct: false,
              explanation: "Most caches allow items without one; the TTL is a deliberate safety net.",
            },
          ],
        },
      },
      {
        title: "When a popular item expires",
        body: `Expiry has its own danger: an item that thousands of requests read every second disappears at one instant.`,
        question: {
          prompt:
            "A very popular cached item expires, and thousands of requests miss at the same moment. What should be done?",
          options: [
            {
              text: "Let one request reload the item while the others wait for it or keep using the old copy, or refresh popular items shortly before they expire.",
              correct: true,
              explanation:
                "Otherwise every one of those requests queries the database for the same item at once, a [[thunderingHerd|thundering herd]] often called a cache stampede, which can overload it.",
            },
            {
              text: "Nothing: the database answers each miss once.",
              correct: false,
              explanation:
                "Each of the thousands of missing requests asks the database separately, all at the same moment.",
            },
            {
              text: "Remove the TTL from all items.",
              correct: false,
              explanation:
                "That gives up the safety net for every item to protect a few popular ones; coalescing the reloads protects them without that cost.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-08-queues",
    title: "Queues: waiting or failing",
    level: 4,
    summary:
      "What a server's queue is for, why a bigger one cannot fix overload, and why failing fast helps.",
    concepts: ["queues", "overload", "load-shedding", "bursts"],
    unlockedComponents: ["clients", "server"],
    startingDesign: single(2500, 4),
    steps: [
      {
        title: "Overloaded",
        body: `This server gets 2,500 [[rps|requests per second]] but can finish only about 1,670. Requests that find every core busy wait in its [[queue]], which has room for 100.`,
        task: {
          instruction: "Press play and look at the error rate and at the p50 under the latency tile.",
          done: { kind: "runFor", seconds: 5 },
          feedback: `A third of requests fail, and even the ones that succeed take about 60 ms, where 2 ms would be normal. The queue is always full, so every request that gets in waits behind 100 others.`,
        },
      },
      {
        title: "A bigger queue?",
        body: `If requests fail because the queue is full, a bigger queue sounds like the fix.`,
        task: {
          instruction: "Select the server and raise its queue size to 1,000, then watch for a few seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "server", field: "queueCapacity", atLeast: 1000 },
              { kind: "runFor", seconds: 8 },
            ],
          },
          feedback: `Just as many requests fail, and the rest now take about 600 ms. Requests still arrive faster than the server finishes them, so any queue fills up; a bigger one only makes everyone wait longer before the same failures. Real users would give up and retry, adding even more load.`,
          example: queued(2500, 1000),
        },
      },
      {
        title: "Fail fast",
        body: `The opposite choice is a short queue: when the server is overloaded, it turns extra requests away at once. This is [[loadShedding|load shedding]].`,
        task: {
          instruction: "Lower the queue size to 20.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "server", field: "queueCapacity", atMost: 20 },
              { kind: "runFor", seconds: 8 },
            ],
          },
          feedback: `The error rate is the same, but the requests that get in now take about 13 ms. A quick error is better than a slow one: the user's app can show a message or try again, and everyone the server does accept gets a fast answer.`,
          example: queued(2500, 20),
        },
      },
      {
        title: "Too short",
        body: `A queue has a real job too. Requests arrive at random moments, so even a server with spare capacity sometimes gets a clump of them at once. The queue holds the clump for a moment instead of refusing it.

Here is the same server at normal traffic, 1,300 requests per second, with room for only 10 requests in its queue.`,
        design: queued(1300, 10),
        task: {
          instruction: "Press play and watch the error rate for a few seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "runFor", seconds: 8 },
              { kind: "metric", metric: "errorRate", above: 0.001 },
            ],
          },
          feedback: `Some requests fail, although the server is only about 78% busy on average: now and then a clump finds every core busy and all 10 places taken.`,
        },
      },
      {
        title: "Room for bursts",
        body: `The queue should be long enough to ride out the normal clumps, and no longer.`,
        task: {
          instruction: "Raise the queue size to 50 and watch the errors stop.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "server", field: "queueCapacity", atLeast: 50 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `With a little room, nothing fails. That is the balance: a queue smooths out short bursts, but it cannot absorb more traffic than the server can handle. For that, only more capacity helps, and a short queue keeps the overload from slowing down everyone else.`,
          example: single(1300, 4),
        },
      },
    ],
  },
  {
    id: "lesson-09-connection-limits",
    title: "Limits besides busy cores",
    level: 4,
    summary: "How a component that is far from busy can still turn requests away, and why the limit exists.",
    concepts: ["connection-limits", "connection-pools", "bottlenecks"],
    unlockedComponents: ["clients", "server", "load_balancer", "database"],
    startingDesign: limitedDatabase(5),
    steps: [
      {
        title: "Failing while half idle",
        body: `So far, a component failed when its cores were all busy. Here the database has 4 cores and plenty of spare time, yet something is wrong.`,
        task: {
          instruction:
            "Press play, then select the database and look at how busy it is and what it turns away.",
          done: { kind: "runFor", seconds: 5 },
          feedback: `The database is only a little over half busy, yet it refuses close to 200 queries a second, and about 6% of requests fail. Its cores are not the limit: its **max connections** is. It accepts only 5 queries at once, running or waiting, and refuses the rest, so a short clump of queries is enough to hit the limit.`,
        },
      },
      {
        title: "Why the limit exists",
        body: `Every open connection costs a database memory and some work to manage, and too many of them at once make it slower for everyone. So databases cap their connections, and servers share a few reusable ones through a [[connectionPool|connection pool]] rather than opening one per request.

The cap has to fit the traffic, though. Too low, and the database turns work away while it has time to spare.`,
        task: {
          instruction: "Raise the database's max connections to 20.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "database", field: "maxConnections", atLeast: 20 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `The errors are gone, and the database is no busier than before: it simply stopped refusing work it could do. When something fails, check every limit along the way, not only how busy it is. The [[bottleneck]] is whatever runs out first.`,
          example: limitedDatabase(20),
        },
      },
    ],
  },
].map((lesson) => LessonSchema.parse(lesson));
