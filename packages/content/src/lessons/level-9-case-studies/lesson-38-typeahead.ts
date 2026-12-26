import { LessonSchema } from "@sdi/schema";
import { clients, edge, loadBalancer, server } from "../../problems/parts";
import { at, design } from "../designs";
import { drawing } from "../drawing";

/**
 * Search suggestions: users 80 ms away send 7,000 requests a second, one per typed character, for 100,000
 * prefixes of which the short ones are asked for far more often. Two 4-core servers hold the trie. The CDN
 * in front of them is always placed; `throughCdn` decides whether the users reach it.
 */
const suggestions = (throughCdn: boolean) =>
  design(
    [
      {
        ...clients(7000),
        dataItems: 100_000,
        popularitySkew: 1.1,
        writeShare: 0,
        networkRoundTripMs: 80,
        ...at(0, 1),
      },
      {
        id: "cdn",
        type: "cdn" as const,
        edgeRoundTripMs: 15,
        cacheableShare: 1,
        capacityItems: 20_000,
        ttlSeconds: 3600,
        ...at(1, 0),
      },
      { ...loadBalancer(), ...at(2, 1) },
      { ...server("trie-1", 4), ...at(3, 0.5) },
      { ...server("trie-2", 4), ...at(3, 1.5) },
    ],
    [edge("users", throughCdn ? "cdn" : "lb"), edge("cdn", "lb"), edge("lb", "trie-1"), edge("lb", "trie-2")],
  );

export const TYPEAHEAD = LessonSchema.parse({
  id: "lesson-38-typeahead",
  title: "Case study: search suggestions",
  level: 9,
  summary:
    "Suggesting completions on every keystroke within tens of milliseconds, from counts computed offline.",
  concepts: ["case-study", "tries", "precomputation", "caching", "sharding", "interviews"],
  unlockedComponents: [],
  startingDesign: drawing(`
      app p 0,0.8 Someone types "pizza"
      service s 1.6,0.8 Suggestions
      p > s : p, pi, piz, pizz, pizza
      note 2.4,0.4 After each key: the five most popular searches that begin this way.
      note 0,1.6 10 million people, 10 searches a day each, about 6 characters a search.
    `),
  steps: [
    {
      title: "A request per keystroke",
      body: `"Design search suggestions": as someone types, show the five most popular searches starting with what they have typed. Suppose 10 million people search 10 times a day, typing about 6 characters each time.`,
      question: {
        prompt: "Roughly how many suggestion requests is that per second, on average?",
        options: [
          {
            text: "About 7,000: a search takes about 6 keystrokes.",
            correct: true,
            explanation:
              "100 million searches × 6 keystrokes is 600 million requests a day, and 600,000,000 ÷ 86,400 ≈ 7,000 a second, with peaks a few times higher. Apps usually wait until typing pauses for 100 ms or so before asking, which removes many of these requests.",
          },
          {
            text: "About 1,200: there is one for each of the searches.",
            correct: false,
            explanation: "That counts searches, but suggestions are fetched as each character is typed.",
          },
          {
            text: "About 70,000: there are 600 million of them a day.",
            correct: false,
            explanation: "That is ten times too many: 600 million a day is about 7,000 a second.",
          },
        ],
      },
    },
    {
      title: "Answering from a prefix tree",
      body: `Suggestions come from a **trie**, a tree where each step down adds one character, so the node for "pi" leads to "piz", "pic" and so on. Finding a prefix's node takes one step per character typed.`,
      design: drawing(`
          data p 0,1 p
          data pi 1,0.5 pi
          data pa 1,1.6 pa
          data piz 2,0 piz
          data pic 2,1 pic
          data par 2,2 par
          p > pi : + i
          p > pa : + a
          pi > piz : + z
          pi > pic : + c
          pa > par : + r
          note 0.95,-0.5 Top five here: pizza, pizza near me, picnic, pizzeria, pilates.
        `),
      question: {
        prompt:
          "Why store the top five completions in every node, instead of searching below the node on each request?",
        options: [
          {
            text: "Below a short prefix lie millions of searches, far too many to rank on every keystroke.",
            correct: true,
            explanation:
              "Precomputing the answer for every node makes a request a short walk plus reading five stored entries. It costs memory and a rebuild whenever popularity changes, which is the trade this design makes.",
          },
          {
            text: "A trie cannot be searched below a node, so whatever is needed has to be stored in it.",
            correct: false,
            explanation: "It can; that is just slow when the part below is huge.",
          },
          {
            text: "It saves memory, since the parts of the trie below the five best can then be left out.",
            correct: false,
            explanation: "Storing five entries per node uses more memory, not less; it buys speed.",
          },
        ],
      },
    },
    {
      title: "Keeping popularity up to date",
      body: `Every search is logged. Popularity is the number of times each search was made recently.`,
      design: drawing(`
          user u 0,0 Searches
          logs l 1.06,0 Log of searches
          data t 2.41,0 The trie being used
          u > l : 1,200 a second
          l > t : how, and how often?
          note 2.41,0.8 7,000 suggestions a second are read from here.
        `),
      question: {
        prompt: "How should the trie learn about new searches?",
        options: [
          {
            text: "Count the searches in batches, such as hourly, and swap in a new trie.",
            correct: true,
            explanation:
              "Serving machines only read, which keeps them fast and simple. Suggestions an hour old are fine for most searches; trending topics can get a separate, faster path that counts only the last few minutes.",
          },
          {
            text: "Update the counts in the trie on every search, so that it is always right.",
            correct: false,
            explanation:
              "That is over a thousand writes a second, each changing the stored top five of every node along the path, on the same machines that must answer in milliseconds.",
          },
          {
            text: "Build it once with great care, since popular searches rarely change.",
            correct: false,
            explanation: "News, seasons and new products change what people search for every day.",
          },
        ],
      },
    },
    {
      title: "Caching the short prefixes",
      body: `Answers change only when a new trie is built, so they can be cached, in the browser and on a [[cdn|CDN]], until the next build.`,
      design: drawing(`
          app b 0,0 Browser
          cdn c 1,0 CDN
          service s 2,0 Suggestions
          b > c : "p"? "pi"? "piz"?
          c > s : only if not kept
          note 0,0.8 There are 26 prefixes of one letter, 676 of two, and 17,576 of three.
        `),
      question: {
        prompt: "Which requests gain most from caching?",
        options: [
          {
            text: "Those for one and two letters: they are few, and nearly every search starts with one.",
            correct: true,
            explanation:
              "With a few dozen letters there are only about a thousand two-character prefixes, and every typed search passes through them, so their [[hitRate|hit rate]] is very high. Long prefixes are many and rarely repeated.",
          },
          {
            text: "Those for long prefixes: they take the longest to look up, so a hit saves the most.",
            correct: false,
            explanation:
              "A lookup takes one step per character, which is quick either way; long prefixes are too varied to be found in a cache often.",
          },
          {
            text: "None of them: suggestions depend on the user, so no two people get the same answer.",
            correct: false,
            explanation:
              "Basic suggestions are the same for everyone who typed the same prefix; that is what makes them cacheable. Personalized ones are added on top.",
          },
        ],
      },
    },
    {
      title: "Splitting the trie",
      body: `The trie outgrows one machine, so it is [[sharding|sharded]] by prefix.`,
      design: drawing(`
          service s 0,1 Suggestions
          data a 1.4,0 Shard for "a"
          data d 1.4,1 Shard for "s"
          data x 1.4,2 Shard for "x"
          s > a
          s > d : shoes, sofa, sushi, ...
          s > x : xylophone
          note 2.2,0.7 One shard for each first letter.
        `),
      question: {
        prompt: "What goes wrong with one shard per first letter?",
        options: [
          {
            text: 'Far more searches start with "s" than with "x", so a few shards do most of the work.',
            correct: true,
            explanation:
              'As with any [[shardKey|shard key]], the split has to follow the data. Shards are given ranges of prefixes sized by measured traffic, such as "sa–sh" on one and "x–z" on another.',
          },
          {
            text: 'A prefix such as "st" could be found on two shards, and the answers would have to be merged.',
            correct: false,
            explanation: "Each prefix starts with exactly one letter, so it belongs to exactly one shard.",
          },
          {
            text: "Nothing: with 26 shards, each of them gets about one twenty-sixth of all the searches.",
            correct: false,
            explanation:
              "It is a common first idea, and the uneven load is the flaw an interviewer will look for.",
          },
        ],
      },
    },
    {
      title: "Seven thousand keystrokes a second",
      body: `Here are the 7,000 requests a second from the start, for 100,000 different prefixes. The users are 80 ms away, and two servers hold the trie. A [[cdn|CDN]] is ready, but nobody is sent to it yet.`,
      design: suggestions(false),
      task: {
        instruction: "Press play and watch the two servers and the latency.",
        done: {
          kind: "all",
          conditions: [
            { kind: "metric", metric: "errorRate", above: 0.3 },
            { kind: "nodeMetric", type: "server", metric: "utilization", above: 0.95 },
          ],
        },
        feedback: `The servers can answer about 3,400 requests a second, so more than half are refused. Those that get through take about 140 ms, of which 80 are the trip: about as long as it takes to type the next character.`,
      },
    },
    {
      title: "Answer near the keyboard",
      body: `The same prefix has the same answer for everyone until the next trie is built, so a copy at the edge is as good as the original.`,
      task: {
        instruction:
          "Remove the connection from users to lb, and connect users to the CDN instead. Watch its hit rate climb.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connection", from: "clients", to: "cdn" },
            { kind: "nodeMetric", type: "cdn", metric: "hitRate", above: 0.8 },
            { kind: "metric", metric: "errorRate", below: 0.001 },
          ],
        },
        feedback: `Within seconds the CDN has the prefixes everybody types, and it soon answers nearly nine requests in ten, in 15 ms. Only the rare, longer prefixes still make the trip, and the same two servers now have time to spare. The CDN holds a fifth of the prefixes; what matters is that it is the right fifth.`,
        example: suggestions(true),
      },
    },
  ],
});
