import { type Lesson, LessonSchema } from "@sdi/schema";
import { sharedDatabase, withCache } from "./designs";

/** Level 3: Taking load off the database. */
export const DATABASE_LOAD: Lesson[] = [
  {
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
  },
  {
    id: "lesson-06-read-replicas",
    title: "Read replicas",
    level: 3,
    summary: "Copies of a database that share the reads, and the delay that comes with them.",
    concepts: ["read-replicas", "replication-lag", "stale-reads"],
    unlockedComponents: ["clients", "server", "load_balancer", "database"],
    startingDesign: sharedDatabase({}),
    steps: [
      {
        title: "Copies that answer reads",
        body: `Another way to take reads off a database is to copy it. A [[readReplica|read replica]] is a copy of the database that answers reads. All writes still go to the main database, called the **primary**, which passes each change on to every replica.

Nine in ten requests here only read, so replicas could take most of the load.`,
        task: {
          instruction:
            "Select the database, set its read replicas to 1, and watch the error rate for a few seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "database", field: "readReplicas", atLeast: 1 },
              { kind: "runFor", seconds: 8 },
            ],
          },
          feedback: `Surprisingly, it got worse. The single replica takes every read and also has to apply every write the primary passes on. That is more work than the primary did on its own, so it turns away even more.`,
          example: sharedDatabase({ replicas: 1 }),
        },
      },
      {
        title: "Enough replicas",
        body: `Replicas share the reads between them, but each one still applies every write. More replicas means less reading work for each.`,
        task: {
          instruction: "Add replicas until the errors stop.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "database", field: "readReplicas", atLeast: 2 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `With three replicas each answers a third of the reads and the errors are gone. Look at the cost: each replica costs as much as the primary, which is why a cache is often the cheaper fix when the same data is read again and again.`,
          example: sharedDatabase({ replicas: 3 }),
        },
      },
      {
        title: "Slightly out of date",
        body: `A change reaches the replicas a moment after the primary takes it. That delay is [[replicationLag|replication lag]]. A read that arrives at a replica during it gets the old value: a [[staleRead|stale read]].`,
        task: {
          instruction: "Keep the simulation running and look at the stale reads on the database.",
          done: { kind: "nodeMetric", type: "database", metric: "staleReadShare", above: 0 },
          feedback: `A small share of reads, about 1 to 2%, returns data that a write has just changed. For a product page that is fine; for a bank balance after a transfer it may not be, so real systems send reads that must be current to the primary.`,
        },
      },
    ],
  },
].map((lesson) => LessonSchema.parse(lesson));
