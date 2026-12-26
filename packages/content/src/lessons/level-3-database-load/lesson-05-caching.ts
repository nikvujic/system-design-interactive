import { LessonSchema } from "@sdi/schema";
import { edge } from "../../problems/parts";
import { cache, sharedDatabase } from "../designs";

const withCache = sharedDatabase({
  extraNodes: [cache(10_000)],
  extraEdges: ["api-1", "api-2", "api-3"].map((id) => edge(id, "cache")),
});

export const CACHING = LessonSchema.parse({
  id: "lesson-05-caching",
  title: "Caching",
  level: 3,
  summary: "Taking reads off a database by keeping popular data close at hand.",
  concepts: ["cache", "cache-aside", "hit-rate"],
  unlockedComponents: ["clients", "server", "load_balancer", "database", "cache"],
  startingDesign: sharedDatabase({}),
  steps: [
    {
      title: "Most data is read again and again",
      body: `The database here is overloaded again. Most of its work is reads, and on most sites a small part of the data is asked for over and over: the front page, popular products, a well-known profile.

A [[cache]] is a fast store that keeps copies of data that was read recently, so it does not have to come from the database every time.`,
      task: {
        instruction: "Drag a cache onto the canvas.",
        done: { kind: "node", type: "cache" },
        feedback: `The cache is ready, but no server uses it yet.`,
        example: sharedDatabase({ extraNodes: [cache(10_000)] }),
      },
    },
    {
      title: "Check the cache first",
      body: `Servers use the cache in a pattern called [[cacheAside|cache-aside]]: for a read, a server looks in the cache first. If the data is there, a [[cacheHit|cache hit]], it answers right away. If not, it reads the database and stores the answer in the cache for next time.

Writes still go to the database, and they remove the changed data from the cache so nobody reads an old copy.`,
      task: {
        instruction: "Connect every server to the cache.",
        done: { kind: "connection", from: "server", to: "cache", every: true },
        feedback: `Every server now checks the cache before the database. A server that is not connected would keep sending all its reads to the database.`,
        example: withCache,
      },
    },
    {
      title: "Hit rate",
      body: `The [[hitRate|hit rate]] is the share of lookups that find their data in the cache. Every hit is a query the database does not have to answer.`,
      task: {
        instruction: "Press play and wait until the cache's hit rate is above 50% and the errors are gone.",
        done: {
          kind: "all",
          conditions: [
            { kind: "nodeMetric", type: "cache", metric: "hitRate", above: 0.5 },
            { kind: "metric", metric: "errorRate", below: 0.001 },
          ],
        },
        feedback: `The cache holds only a tenth of the data, yet it answers about two thirds of the lookups, because a few items are much more popular than the rest. The database still gets every write and every miss, so it stays busy, but within its limit. For under $30 a month, the cache did what a database twice the size would have.`,
      },
    },
  ],
});
