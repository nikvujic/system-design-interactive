import { LessonSchema } from "@sdi/schema";
import { edge } from "../../problems/parts";
import { cache, sharedDatabase } from "../designs";

/** The shared database with a cache of this size that every server uses. */
const cachedDatabase = (
  capacityItems: number,
  clientSettings: { popularitySkew?: number; writeShare?: number } = {},
) =>
  sharedDatabase({
    ...clientSettings,
    extraNodes: [cache(capacityItems)],
    extraEdges: ["api-1", "api-2", "api-3"].map((id) => edge(id, "cache")),
  });

/**
 * How a cache's hit rate grows with its size, measured in the simulator: `cachedDatabase` with each
 * size in `CACHE_CURVE_SIZES`, seed 1, over the last 10 seconds of a 90-second run. The content tests
 * measure it again.
 */
const HIT_RATE_BY_CACHE_SIZE = {
  title: "Hit rate as the cache gets bigger",
  caption:
    "The design from this lesson, measured in the simulator after 90 seconds of traffic, longer than the practice run here, because a big cache takes a while to fill. The data holds 100,000 items.",
  x: { label: "Cache size", unit: "thousand items" },
  y: { label: "Hit rate", unit: "%" },
  points: [
    { x: 1, y: 41 },
    { x: 2, y: 49 },
    { x: 5, y: 60 },
    { x: 10, y: 67 },
    { x: 20, y: 74 },
    { x: 50, y: 83 },
  ],
};

export const CACHE_HIT_RATE = LessonSchema.parse({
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
});
