import { LessonSchema } from "@sdi/schema";
import { design } from "../designs";
import { drawing } from "../drawing";

export const CACHE_EVICTION = LessonSchema.parse({
  id: "lesson-91-cache-eviction",
  title: "What a full cache throws away",
  level: 4,
  summary:
    "Why a cache has to choose what to give up, how the usual rules choose, which traffic fools each of them, and what the numbers of a full cache say.",
  concepts: ["caching", "eviction"],
  unlockedComponents: [],
  startingDesign: design([], []),
  steps: [
    {
      title: "Something has to go",
      body: `A cache is smaller than the data behind it. Once it is full, every new item pushes out an old one, and the rule that picks it is the [[evictionPolicy|eviction policy]]. The most common one drops the item that has gone unused the longest: **least recently used**, or LRU.

The diagram plays twelve reads through a cache with room for three items. Start with "One favorite", and compare "Oldest first" with "Least recently used".`,
      widget: "eviction",
      question: {
        prompt: "Why does dropping the oldest item do worse here?",
        options: [
          {
            text: "It drops A for having come in first, although A is read all the time.",
            correct: true,
            explanation:
              "Age says nothing about use. LRU counts each read as a fresh start, so A stays, and only the items nobody came back for are dropped.",
          },
          {
            text: "It drops two items at a time, so there is always an empty place that nobody uses.",
            correct: false,
            explanation: "Both rules drop exactly one item for each new one. They differ in which.",
          },
          {
            text: "It has to note when each item came in, which leaves less room for the items themselves.",
            correct: false,
            explanation: "Every rule gets the same three places.",
          },
        ],
      },
    },
    {
      title: "A job that reads everything",
      body: `At night, a job goes through all products once, to build a file for a partner. It reads them through the same cache as the shop. In the diagram, choose "A job reads everything once".`,
      widget: "eviction",
      question: {
        prompt: "A and B are read again and again, and LRU still loses them. Why?",
        options: [
          {
            text: "The job's items are all newer, so A and B become the ones unused the longest.",
            correct: true,
            explanation:
              "Each of the job's items is read once and never again, and together they push out everything useful. Counting reads instead, **least frequently used** or LFU, keeps A and B. Simpler still: let such a job read past the cache.",
          },
          {
            text: "The job reads A and B as well, which uses up the turns they had left in the cache.",
            correct: false,
            explanation:
              "It reads each product once at most. The trouble is all the others: while it runs, they look fresher than A and B.",
          },
          {
            text: "LRU cannot hold items that are read more than once, since it counts each read as new.",
            correct: false,
            explanation: "It holds them well as long as they are read again soon.",
          },
        ],
      },
    },
    {
      title: "Yesterday's favorites",
      body: `In the diagram, choose "Interest moves on". A and B were popular in the morning. From then on, everybody wants C and D.`,
      widget: "eviction",
      question: {
        prompt: "Counting reads now does worst. What goes wrong?",
        options: [
          {
            text: "A and B keep the counts they earned earlier, so C and D push each other out.",
            correct: true,
            explanation:
              "A count remembers for too long, and the newest item always has the lowest one. Real caches that count let old counts fade, or keep a small part of the cache for newcomers, where they can prove themselves.",
          },
          {
            text: "C and D are read too rarely to be worth keeping, so the cache is right to drop them.",
            correct: false,
            explanation:
              "They are the only items still being read. Their counts never get to grow, because each is dropped before its next read.",
          },
          {
            text: "Counting takes memory of its own, so there is room for fewer items than before.",
            correct: false,
            explanation:
              "A small counter for each item is cheap. The rule fails here because of what it remembers.",
          },
        ],
      },
    },
    {
      title: "Large and small",
      body: `A cache has 1 GB of memory. A finished report of 100 MB is read ten times an hour. A product takes 1 KB and is read once an hour on average.`,
      design: drawing(`
  data c 0,0.7 Cache: 1 GB
  files r 1.4,0 Report: 100 MB
  files p 1.4,1.4 Product: 1 KB
  c > r : read 10 times an hour
  c > p : read once an hour
`),
      question: {
        prompt: "The cache is full. Is the report worth its place?",
        options: [
          {
            text: "No: 100,000 products fit in the same space and bring far more hits an hour.",
            correct: true,
            explanation:
              "What counts is hits for each megabyte, not for each item. Many caches refuse items above a size for this reason. Large files that are worth keeping belong on a disk or in a CDN.",
          },
          {
            text: "Yes: it is read ten times as often as a product, so it brings ten times the hits.",
            correct: false,
            explanation:
              "Per item, it is. But it takes the room of 100,000 products, and each of those is read too.",
          },
          {
            text: "Yes: it takes long to build again, and saving slow work is what a cache is for.",
            correct: false,
            explanation:
              "That is a good reason to store the finished report somewhere, such as in object storage. Memory is the most expensive place for it.",
          },
        ],
      },
    },
    {
      title: "Expired, or thrown out",
      body: `Items leave a cache in two ways: their [[ttl|time to live]] runs out, or they are pushed out to make room. Here items may live for an hour. The monitoring shows that an item is thrown out after about 40 seconds on average.`,
      design: drawing(`
  service a 0,0.7 App servers
  data c 1.2,0.7 Cache: always full
  data d 2.4,0.7 Database
  a > c : allowed: one hour
  c > d : out after 40 seconds
`),
      question: {
        prompt: "The team wants a better hit rate and suggests a time to live of two hours. What happens?",
        options: [
          {
            text: "Nothing, since hardly any item lives long enough to expire.",
            correct: true,
            explanation:
              "The cache is far too small for what goes through it. More memory helps, or keeping items out that are read only once. Watch both numbers: how many items expire, and how many are pushed out.",
          },
          {
            text: "Items stay twice as long, so more reads find them and the hit rate goes up.",
            correct: false,
            explanation:
              "They would, if they left because they expired. They leave after 40 seconds because something else needs the room.",
          },
          {
            text: "The cache runs out of memory, since it has to hold twice as many items at once.",
            correct: false,
            explanation: "It is full already and stays full. The memory in use does not change.",
          },
        ],
      },
    },
    {
      title: "Things that must not go",
      body: `An app keeps finished pages and the sessions of signed-in users in one cache, which drops what has gone unused the longest. On busy days, users complain that they are signed out while they read a long article.`,
      design: drawing(`
  user u 0,0.7 Reader
  service a 1,0.7 App servers
  data c 2.2,0.7 Pages and sessions
  u > a
  a > c : on busy days: full
`),
      question: {
        prompt: "What is the best fix?",
        options: [
          {
            text: "Keep the sessions in a store of their own, with enough room and nothing thrown out.",
            correct: true,
            explanation:
              "A page can be made again; a session that is gone cannot. The two need different promises, so they need different places. A store that must not lose anything should refuse new items when it is full, and warn long before that.",
          },
          {
            text: "Drop pages at random instead, so that a long read is no longer held against a session.",
            correct: false,
            explanation:
              "Then sessions would be dropped at random as well. The rule does not know which of the two it is looking at.",
          },
          {
            text: "Give the sessions a longer time to live, so that they last through a long article.",
            correct: false,
            explanation:
              "They do not expire, they are pushed out. The time to live does not protect an item from that.",
          },
        ],
      },
    },
  ],
});
