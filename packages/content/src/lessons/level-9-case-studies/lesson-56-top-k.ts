import { LessonSchema } from "@sdi/schema";
import { clients, database, edge, loadBalancer, server } from "../../problems/parts";
import { at, cache, design } from "../designs";
import { drawing } from "../drawing";

/**
 * Everyone loading the same top-100 list, 2,000 times a second, through two servers. Working the list
 * out takes the 4-core database about 50 ms. A cache sits beside the servers: unconnected unless
 * `cached`, with the given time to live and behavior on a miss.
 */
const topList = (
  cached: boolean,
  ttlSeconds = 0,
  onMiss: "every_request_fetches" | "first_request_fetches" = "every_request_fetches",
) => {
  const ids = ["api-1", "api-2"];
  // Saved places, so the cache sits by the servers before anything is connected to it.
  const places: Record<string, [number, number]> = {
    users: [0, 0.5],
    lb: [1, 0.5],
    "api-1": [2, 0],
    "api-2": [2, 1],
    cache: [3, -0.5],
    db: [3, 1],
  };
  const nodes = [
    { ...clients(2000), dataItems: 1, writeShare: 0 },
    loadBalancer(),
    ...ids.map((id) => server(id, 4)),
    { ...cache(10), ttlSeconds, onMiss },
    { ...database(4), readTime: { kind: "lognormal" as const, medianMs: 50, p99Ms: 150 } },
  ].map((node) => ({ ...node, ...at(...places[node.id]!) }));
  return design(nodes, [
    edge("users", "lb"),
    ...ids.flatMap((id) => [edge("lb", id), ...(cached ? [edge(id, "cache")] : []), edge(id, "db")]),
  ]);
};

export const TOP_K = LessonSchema.parse({
  id: "lesson-56-top-k",
  title: "Case study: leaderboards and top K",
  level: 9,
  summary:
    "Ranking millions of players and finding the most played songs in a huge stream: sorted sets, top lists merged from shards, and counting approximately to save memory.",
  concepts: ["leaderboards", "top-k", "sorted-sets", "count-min-sketch", "hyperloglog", "sharding"],
  unlockedComponents: [],
  startingDesign: drawing(`
      user p 0,0 Player: 5,210 points
      service s 1.2,0 Game service
      data d 2.4,0 50 million scores
      p > s : what is my rank?
      s > d : count the higher ones
      note 2.4,0.8 9,981 points, 9,980, 9,978, 9,978, 9,975, and 1.2 million more before this player.
    `),
  steps: [
    {
      title: "Your rank among millions",
      body: `A game shows each of its 50 million players their rank: "you are number 1,204,577". With scores in a database table, a rank is "count the players with a higher score than mine".`,
      question: {
        prompt: "Why does that query struggle when millions of players ask often?",
        options: [
          {
            text: "It counts everyone with a higher score, which reads a large part of the index.",
            correct: true,
            explanation:
              "An index finds where a score sits quickly, but counting everything above it still walks that part of the index. A [[sortedSet|sorted set]] keeps counts inside its structure, so a rank takes a few steps however many players are ahead.",
          },
          {
            text: "It sorts the whole table each time, since a database cannot keep scores in order.",
            correct: false,
            explanation: "Sorting is not the problem; counting millions of rows on every request is.",
          },
          {
            text: "It locks the scores while it counts, so that no game can be saved meanwhile.",
            correct: false,
            explanation:
              "Reading does not have to block saving. What takes long is counting millions of rows for every player who asks.",
          },
        ],
      },
    },
    {
      title: "Splitting the leaderboard",
      body: `One sorted set in memory holds tens of millions of players, but a bigger game may split them over 10 shards by player id, each with its own sorted set.`,
      design: drawing(`
          service s 0,1 Overall top 10?
          data a 1.4,0 Shard 1: 5 million
          data b 1.4,1 Shard 2: 5 million
          data c 1.4,2 Shard 10: 5 million
          s > a
          s > b
          s > c
          note 2.2,0.7 Players are split by id, so the best ones can be on any shard.
        `),
      question: {
        prompt: "How do you get the overall top 10?",
        options: [
          {
            text: "Take the top 10 of each shard, and keep the best 10 of those 100.",
            correct: true,
            explanation:
              "Any player in the overall top 10 is in the top 10 of their own shard, so the merge cannot miss anyone. A player's exact overall rank is harder: it needs the count above their score from every shard.",
          },
          {
            text: "Find the shard with the best player, and take the top 10 from it.",
            correct: false,
            explanation:
              "Shards are split by player id, not by score, so every shard holds some of the best players.",
          },
          {
            text: "Take the best player of each shard, which makes 10 players.",
            correct: false,
            explanation:
              "Two of the best ten players may well sit on the same shard; one per shard would miss the second.",
          },
        ],
      },
    },
    {
      title: "The most played songs",
      body: `A music service wants its top songs of the last hour, from billions of plays a day across tens of millions of songs. An exact counter per song for every hour adds up to a lot of memory, and most songs are played rarely. A [[countMinSketch|count-min sketch]] keeps a small table of counters instead, and a short list of the songs with the highest estimates.

The diagram feeds 50,000 plays of 5,000 songs into a sketch.`,
      widget: "countMin",
      question: {
        prompt: "Which shape finds the real top 5 here, with fewer counters than songs?",
        options: [
          {
            text: "500 counters in each of 2 rows, a fifth of one per song.",
            correct: true,
            explanation:
              "Each estimate is a few percent high at most, because few plays share each counter, and taking the smallest of two rows removes most of the rest. The popular songs stand far enough apart that the order comes out right.",
          },
          {
            text: "20 counters in a single row, which is as small as possible.",
            correct: false,
            explanation:
              "Every counter collects plays of about 250 songs, so estimates come out double or triple and the order goes wrong.",
          },
          {
            text: "None of them: only exact counting can find the top songs.",
            correct: false,
            explanation:
              "An estimate that is never too low and rarely much too high is enough to rank songs that are far more popular than the rest.",
          },
        ],
      },
    },
    {
      title: "How many different listeners?",
      body: `The service also shows each song's number of different listeners today. A play count is one counter, but counting different people means remembering who has already been counted: a set of every listener id, which for a hit song is millions of ids. A [[hyperLogLog|HyperLogLog]] estimates the number in a few kilobytes instead. It hashes each id and keeps, in each of its registers, the longest run of leading zeros it has seen; long runs are rare, so they reveal how many different ids went by.

In the diagram every listener plays the song twice; pick the number of listeners and the number of registers.`,
      widget: "hyperLogLog",
      question: {
        prompt: "What counts a million different listeners to within about 2%?",
        options: [
          {
            text: "4,096 registers: about 3 kB, where a list takes 8 MB.",
            correct: true,
            explanation:
              "The typical error is about 1.04 divided by the square root of the register count, 1.6% for 4,096 registers, whether the song has a thousand listeners or a billion. A listener who plays again changes nothing, and two days' sketches merge by taking each register's larger value.",
          },
          {
            text: "16 registers: the fewer there are, the faster it is.",
            correct: false,
            explanation:
              "With 16 registers the typical error is about 26%; a single unlucky hash moves the estimate a lot.",
          },
          {
            text: "A register for each listener, or else some are missed.",
            correct: false,
            explanation:
              "That is as big as the list of ids. The register count sets the accuracy, not the number of listeners.",
          },
        ],
      },
    },
    {
      title: "The last hour, every minute",
      body: `"Top songs of the last hour" changes every minute, as new plays come in and old ones drop out of the hour.`,
      design: drawing(`
          data m0 0,0 12:00: 81,000 plays
          data m1 0.8,0 12:01: 79,500 plays
          data m59 1.6,0 12:59: 84,100 plays
          data m60 2.4,0 13:00: 85,000 plays
          note 0,0.8 At 13:01 this minute is no longer part of the last hour.
          note 1.15,0.8 And 57 more minutes in between.
          note 2.4,0.8 This one has just been added.
        `),
      question: {
        prompt: "How can the service keep it up to date cheaply?",
        options: [
          {
            text: "Keep one sketch for each minute, and add up the last 60 of them.",
            correct: true,
            explanation:
              "Each minute, the newest sketch joins the sum and the oldest leaves it. Sketches of the same shape add up counter by counter, so a window of any length is a sum of small sketches. Where exact numbers matter, such as royalties, a batch job counts precisely afterwards.",
          },
          {
            text: "Build a new sketch every minute, from all plays of the last hour.",
            correct: false,
            explanation:
              "That reads an hour of plays sixty times an hour; per-minute sketches read each play once.",
          },
          {
            text: "Keep a single sketch, and subtract the plays that are over an hour old.",
            correct: false,
            explanation:
              "That would need every play of the hour kept to subtract it later, which is the memory the sketch was meant to save.",
          },
        ],
      },
    },
    {
      title: "Everyone wants the same list",
      body: `The game's front page shows the top 100 players to everyone, 2,000 times a second. Working the list out is a heavy query: about 50 ms of the database's time.`,
      design: topList(false),
      task: {
        instruction: "Press play.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 3 },
            { kind: "metric", metric: "errorRate", above: 0.5 },
          ],
        },
        feedback: `Nearly every request fails. 2,000 queries a second at 50 ms each would keep 100 cores busy, and the database has 4. Yet every one of those queries works out the same list.`,
      },
    },
    {
      title: "Keep the list for a second",
      body: `Nobody minds if the top 100 is a second old. A cache can keep the list, and its time to live says how old it may get before the next request works it out again.`,
      task: {
        instruction:
          'Connect api-1 and api-2 to the cache, then select the cache and set "Time to live" to 1 second.',
        done: {
          kind: "all",
          conditions: [
            { kind: "connectionBetween", from: "api-1", to: "cache", exists: true },
            { kind: "connectionBetween", from: "api-2", to: "cache", exists: true },
            { kind: "setting", type: "cache", field: "ttlSeconds", atLeast: 1, atMost: 2 },
            { kind: "runFor", seconds: 5 },
            { kind: "metric", metric: "errorRate", below: 0.01 },
          ],
        },
        feedback: `Errors are gone and the typical request takes 2 ms, but the p99 is still in the hundreds of milliseconds. Each second the list expires, and every request in the next 50 ms misses at once and asks the database for the same list: a small [[cacheStampede|stampede]], once a second.`,
        example: topList(true, 1),
      },
    },
    {
      title: "One query per refresh",
      body: `With [[requestCoalescing|request coalescing]], only the first request that misses works the list out, and the others wait for its answer.`,
      task: {
        instruction: 'Select the cache and set "On a miss" to First request fetches.',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "cache", field: "onMiss", equals: "first_request_fetches" },
            { kind: "setting", type: "cache", field: "ttlSeconds", atLeast: 1, atMost: 2 },
            { kind: "runFor", seconds: 5 },
            { kind: "metric", metric: "latencyP99Ms", below: 100 },
          ],
        },
        feedback: `The database now works the list out about twice a second, once for each server, and the p99 falls to about 50 ms: only the requests that arrive during a refresh wait for it. Real leaderboards often go one step further and have a background job refresh the list every second, so no request ever waits.`,
        example: topList(true, 1, "first_request_fetches"),
      },
    },
  ],
});
