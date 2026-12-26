import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const CACHE_WRITES = LessonSchema.parse({
  id: "lesson-22-cache-writes",
  title: "Caching writes and expiry",
  level: 4,
  summary:
    "Write-through, write-back and cache-aside, why caches delete instead of update, and what expiry is for.",
  concepts: ["write-through", "write-back", "ttl", "cache-stampede"],
  unlockedComponents: [],
  startingDesign: drawing(`
      service aside 0,0 Cache-aside
      data db1 1,0 Database
      data c1 2,0 Cache
      aside > db1 : 1 write
      db1 > c1 : 2 delete the copy
      service through 0,1.2 Write-through
      data c2 1,1 Cache
      data db2 1,1.7 Database
      through > c2 : at the same time
      through > db2 : at the same time
      service back 0,2.9 Write-back
      data c3 1,2.9 Cache
      data db3 2,2.9 Database
      back > c3 : 1 write, done
      c3 > db3 : 2 some time later
    `),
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
      design: drawing(`
          service one 0,0 Server 1: price 10
          service two 0,1.5 Server 2: price 12
          data db 1.5,0.2 Database
          data cache 1.5,1.3 Cache
          one > db : sets 10
          two > db : sets 12
          two > cache : sets 12
          one > cache : sets 10
          note 2.4,0.6 Both change the same price at nearly the same moment, each in both places.
        `),
      question: {
        prompt: "Why delete the cached item rather than update it?",
        options: [
          {
            text: "Two writes at once can reach the cache in the wrong order and leave the old value there.",
            correct: true,
            explanation:
              "If write A reaches the database before B, but B updates the cache before A, the cache keeps A's older value indefinitely. A deleted item is simply missing, and the next read loads whatever the database holds.",
          },
          {
            text: "Caches cannot change an item once it is stored, so it has to be removed and added again.",
            correct: false,
            explanation:
              "Caches can overwrite items freely; the reason is the ordering of concurrent writes.",
          },
          {
            text: "Deleting is faster than writing, so the request that saves the change finishes sooner.",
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
      design: drawing(`
          service api 0,0 Server
          data db 1,-0.6 Database: $12
          data cache 1,0.7 Cache: $10
          api > db : 1 saves the new price
          api > cache : 2 should delete it
          note 2,0.5 Readers get whatever is in here, right or wrong.
        `),
      question: {
        prompt:
          "A team deletes a product's cached price on every update and also gives it a 5-minute TTL. Why both?",
        options: [
          {
            text: "If a delete is ever missed, such as in a crash, the old price lasts five minutes at most.",
            correct: true,
            explanation:
              "Deleting keeps the cache fresh in the normal case; the TTL bounds how long any mistake can last. It also clears out items nobody reads any more.",
          },
          {
            text: "The TTL is what keeps the price up to date; the delete only frees memory a little earlier.",
            correct: false,
            explanation:
              "With only the TTL, every update would be invisible for up to five minutes. The delete makes updates visible at once.",
          },
          {
            text: "Caches require a TTL on every item, so the team had to pick some number of minutes.",
            correct: false,
            explanation: "Most caches allow items without one; the TTL is a deliberate safety net.",
          },
        ],
      },
    },
    {
      title: "When a popular item expires",
      body: `Expiry has its own danger: an item that thousands of requests read every second disappears at one instant.`,
      design: drawing(`
          user users 0,0 Thousands of readers
          service api 1,0 Servers
          data cache 2.1,-0.7 Cache
          data db 2.1,0.7 Database
          users > api : 5,000 a second
          api > cache : not there any more
          api > db : 5,000 a second?
          note 0.9,-1.7 12:00:00 the item expires. Until then the cache answered every one of these reads.
        `),
      question: {
        prompt:
          "A very popular cached item expires, and thousands of requests miss at the same moment. What should be done?",
        options: [
          {
            text: "Let one request reload the item, while the others wait for it or use the old copy.",
            correct: true,
            explanation:
              "Otherwise every one of those requests queries the database for the same item at once, a [[thunderingHerd|thundering herd]] often called a cache stampede, which can overload it.",
          },
          {
            text: "Nothing: the database answers each miss once, and after that the item is cached again.",
            correct: false,
            explanation:
              "Each of the thousands of missing requests asks the database separately, all at the same moment.",
          },
          {
            text: "Remove the TTL from all items, so that nothing popular can ever expire at a bad moment.",
            correct: false,
            explanation:
              "That gives up the safety net for every item to protect a few popular ones; coalescing the reloads protects them without that cost.",
          },
        ],
      },
    },
  ],
});
