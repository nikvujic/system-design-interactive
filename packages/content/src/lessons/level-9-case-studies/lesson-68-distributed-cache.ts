import { LessonSchema } from "@sdi/schema";
import { clients, database, edge, loadBalancer, server } from "../../problems/parts";
import { cache, design } from "../designs";
import { drawing } from "../drawing";

/**
 * Three servers reading 20,000 items 4,000 times a second, with a cache that holds half of them, or
 * without one after it was lost, and a database with this many cores.
 */
const lostCache = (cached: boolean, databaseCores: number) => {
  const ids = ["api-1", "api-2", "api-3"];
  return design(
    [
      { ...clients(4000), dataItems: 20_000, writeShare: 0.02 },
      loadBalancer(),
      ...ids.map((id) => server(id, 6)),
      database(databaseCores),
      ...(cached ? [cache(10_000)] : []),
    ],
    [
      edge("users", "lb"),
      ...ids.flatMap((id) => [edge("lb", id), edge(id, "db"), ...(cached ? [edge(id, "cache")] : [])]),
    ],
  );
};

export const DISTRIBUTED_CACHE = LessonSchema.parse({
  id: "lesson-68-distributed-cache",
  title: "Case study: a distributed cache",
  level: 9,
  summary:
    "A cache too large for one machine: sizing it, finding a key's machine, a key that everybody wants, losing a machine without losing the database, and how long an old value may live.",
  concepts: ["distributed-cache", "consistent-hashing", "hot-keys", "replication", "ttl"],
  unlockedComponents: [],
  startingDesign: drawing(`
      service a 0,0 App servers
      data c 1.4,0 Cache: 2 TB
      a > c : 500,000 a second
      data m 1.4,1.2 One machine
      note 2.2,1 128 GB of memory for data, 100,000 lookups a second.
    `),
  steps: [
    {
      title: "More than one machine can hold",
      body: `"Design a distributed cache": many app servers share a fast store in memory, with commands to get, set and delete a value by its key. It must hold 2 TB and answer 500,000 lookups a second, each in about a millisecond. One machine here has 128 GB of memory for data and answers 100,000 lookups a second.`,
      question: {
        prompt: "How many machines does it take, and what decides it?",
        options: [
          {
            text: "At least 16, decided by the memory they need.",
            correct: true,
            explanation:
              "2 TB / 128 GB is 16, while the lookups alone would need only 5. Plan for some more than that, so the cache still fits when a machine is lost. Asking which limit comes first is the point of the estimate.",
          },
          {
            text: "5, decided by the lookups they have to answer.",
            correct: false,
            explanation:
              "Five machines could answer that many lookups, but they hold 640 GB, a third of the data.",
          },
          {
            text: "1, with a disk for whatever does not fit.",
            correct: false,
            explanation:
              "Reading from disk takes far longer than a lookup in memory, and one machine could answer only a fifth of the lookups.",
          },
        ],
      },
    },
    {
      title: "Finding the right machine",
      body: `Each key lives on one machine. The app servers need to know which, without asking around on every lookup, and machines come and go.`,
      design: drawing(`
          service a 0,1 App server
          data m1 1.4,0 Cache machine 1
          data m2 1.4,1 Cache machine 2
          data m3 1.4,2 Cache machine 16
          a > m1 : product:8812?
          a > m2 : product:8812?
          a > m3 : product:8812?
          note 2.2,0.7 It is on one of the 16, and there is a millisecond for the whole lookup.
        `),
      question: {
        prompt: "How should an app server find the machine for a key?",
        options: [
          {
            text: "Work it out from the key, with consistent hashing over a shared list of machines.",
            correct: true,
            explanation:
              "Finding the machine takes no extra trip. With [[consistentHashing|consistent hashing]], adding or losing one machine of sixteen moves about a sixteenth of the keys; the rest stay where they are.",
          },
          {
            text: "Hash the key, divide by the number of machines, and take the remainder as its number.",
            correct: false,
            explanation:
              "That finds it too, but when the number changes, nearly every key moves at once. The cache is as good as empty, and the database gets all the lookups.",
          },
          {
            text: "Ask a central directory for every lookup, which knows where each key is stored.",
            correct: false,
            explanation:
              "That adds a trip to every lookup, and the directory itself would have to answer 500,000 questions a second.",
          },
        ],
      },
    },
    {
      title: "When everybody wants one key",
      body: `A single product goes viral, and a fifth of all lookups ask for its key. Hashing spreads the keys over the machines, but this is one key.

Try adding cache nodes in the diagram first, then the other two controls.`,
      widget: "hotKey",
      question: {
        prompt: "Why do more cache nodes not help the overloaded one?",
        options: [
          {
            text: "The hot key still lives on one node, and all of its lookups go there.",
            correct: true,
            explanation:
              "More nodes only take away the other keys. A [[hotKey|hot key]] needs more places that can answer it: copies on several nodes, or, simplest, on every app server for a second, which turns 100,000 lookups into 50.",
          },
          {
            text: "The new nodes are empty at first, so they cannot answer anything yet.",
            correct: false,
            explanation: "They are, but they fill up in a while. This overload stays.",
          },
          {
            text: "The app servers do not know about the new nodes, and never ask them.",
            correct: false,
            explanation:
              "They do, from the shared list. Look at the nodes without the hot key: their load does go down.",
          },
        ],
      },
    },
    {
      title: "A machine dies",
      body: `One of the machines stops. Its keys, a sixteenth or so of the cache, are gone. Every lookup for them now misses and goes to the database.`,
      design: drawing(`
          service a 0,1 App servers
          data m1 1.4,0 15 machines: fine
          data m2 1.4,1 Machine 16: stopped
          data d 1.4,2 Database
          a > m1 : most lookups
          a > m2 : 31,000 a second
          a > d : and now?
          note 2.2,1.8 Usually answers only a few thousand lookups a second.
        `),
      question: {
        prompt: "What protects the database in that moment?",
        options: [
          {
            text: "A second copy that takes over, and only one fetch at a time for each missing item.",
            correct: true,
            explanation:
              "The copy keeps most of the hits. Without one, the misses come as a [[cacheStampede|stampede]], and fetching each item once at a time ([[requestCoalescing|request coalescing]]) keeps a popular one from reaching the database a thousand times. Copies cost memory, so some systems accept the misses instead and size the database for them.",
          },
          {
            text: "Nothing has to: what is lost from a cache can always be read from the database again.",
            correct: false,
            explanation:
              "It can, from the database, which is sized for a few misses and now gets a sixteenth of all lookups at once: over 30,000 a second.",
          },
          {
            text: "A copy of the cache on disk, from which the machine starts once it is back again.",
            correct: false,
            explanation:
              "Until it is back, every lookup for its keys still misses. A disk copy helps a machine start full again, not while it is gone.",
          },
        ],
      },
    },
    {
      title: "Old values",
      body: `Someone changes a product's price. The database has the new one; the cache, and perhaps some app servers, still have the old one.`,
      design: drawing(`
          user e 0,0.7 New price: $45
          service a 1,0.7 App server
          data d 2.4,0 Database: $45
          data c 2.4,1.4 Cache: $50
          e > a
          a > d : saves it
          a > c : ?
          note 0,1.5 Some app servers also keep $50 in their own memory.
        `),
      question: {
        prompt: "What should the cache promise about old values?",
        options: [
          {
            text: "They are usually gone at once, and after a short time at the latest.",
            correct: true,
            explanation:
              "A write to the database also deletes the key from the cache. Deleting is safer than updating, since two writers could otherwise leave the older value in place. Deletes can get lost and local copies do not hear of them, so a time to live ([[ttl|TTL]]) puts an upper limit on how long any value stays wrong.",
          },
          {
            text: "There are none: the cache always has the same value as the database.",
            correct: false,
            explanation:
              "That would need the cache and the database to change together on every write, which costs the speed the cache is there for. Where a stale value does real harm, such as a balance being charged, read the database.",
          },
          {
            text: "Nothing: whoever needs the right price has to wait until it appears.",
            correct: false,
            explanation:
              "Without any limit, a wrong price could stay for days. An upper limit is cheap and makes the behavior something others can plan with.",
          },
        ],
      },
    },
    {
      title: "Lose the cache",
      body: `How much does the database depend on the cache? Here the cache answers about nine lookups in ten, and a 2-core database handles the rest with ease. To see the worst case, take away all of the cache rather than a sixteenth.`,
      design: lostCache(true, 2),
      task: {
        instruction:
          "Press play and look at how busy the database is. Then select the cache and delete it, and watch the database again.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connectionBetween", from: "api-1", to: "cache", exists: false },
            { kind: "connectionBetween", from: "api-2", to: "cache", exists: false },
            { kind: "connectionBetween", from: "api-3", to: "cache", exists: false },
            { kind: "metric", metric: "errorRate", above: 0.15 },
          ],
        },
        feedback: `About a quarter of the requests fail, and the rest take more than ten times as long. The cache was there to make reads fast, but without anyone deciding it, the design came to rely on it: the database was sized for the misses. Many teams find this out during their first cache outage.`,
        example: lostCache(false, 2),
      },
    },
    {
      title: "The price of not needing it",
      body: `There are two ways out: make losing the cache unlikely, with a copy of each key on a second machine, or make it harmless, with a database that can take every lookup.`,
      task: {
        instruction:
          "Leave the cache out, and give the database enough cores to serve all requests without errors.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connectionBetween", from: "api-1", to: "cache", exists: false },
            { kind: "connectionBetween", from: "api-2", to: "cache", exists: false },
            { kind: "connectionBetween", from: "api-3", to: "cache", exists: false },
            { kind: "setting", type: "database", field: "cores", atLeast: 3 },
            { kind: "metric", metric: "errorRate", below: 0.001 },
          ],
        },
        feedback: `Three cores are just enough; four leave some room. At this size that is cheap insurance: $120 a month for cores that are idle while the cache works. At 500,000 lookups a second it would take a database more than a hundred times larger, which is why large systems keep copies of the cache instead, and test what happens when a part of it is gone.`,
        example: lostCache(false, 4),
      },
    },
  ],
});
