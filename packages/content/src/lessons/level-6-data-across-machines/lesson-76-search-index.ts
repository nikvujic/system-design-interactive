import { LessonSchema } from "@sdi/schema";
import { productSearch } from "../designs";

export const SEARCH_INDEX = LessonSchema.parse({
  id: "lesson-76-search-index",
  title: "Search beside the database",
  level: 6,
  summary:
    "Why searching by words overloads a database, what a search index takes off it, and why its results can be behind: shards, copies and the lag during a large import.",
  concepts: ["search", "inverted-index", "indexing-lag", "sharding"],
  unlockedComponents: ["search_index"],
  startingDesign: productSearch(),
  steps: [
    {
      title: "A different kind of read",
      body: `Reading one product by its id takes a database well under a millisecond, because an [[index]] leads straight to the row. A search such as "waterproof jacket" has no id to look up.`,
      question: {
        prompt:
          "Why does an ordinary index on the product name not help a search for a word in the middle of it?",
        options: [
          {
            text: "It is sorted by the start of the name, so names with the word are all over it.",
            correct: true,
            explanation:
              "Like a phone book when you only know the first name. A search needs a structure that goes from each word to the items containing it: an [[invertedIndex|inverted index]].",
          },
          {
            text: "Databases shorten long text in an index, so words at the end of a name are lost.",
            correct: false,
            explanation: "They store it without trouble. Finding rows by a word inside it is what is slow.",
          },
          {
            text: "It does help, since the database can just jump to the word wherever it stands.",
            correct: false,
            explanation:
              "That works only for words the name starts with, since the index is sorted by the start of the name.",
          },
        ],
      },
    },
    {
      title: "Searches on the database",
      body: `This shop gets 400 requests a second. About a quarter of them are searches, and the database reads through its rows for each, about 45 ms of work instead of less than one.`,
      task: {
        instruction: "Press play and watch the database and the error rate.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 10 },
            { kind: "nodeMetric", type: "database", metric: "utilization", above: 0.95 },
            { kind: "metric", metric: "errorRate", above: 0.1 },
          ],
        },
        feedback: `The database is full, and requests of every kind fail, not only searches: a quarter of the traffic is nearly all of the work. Users who only open a product page wait behind the searches.`,
      },
    },
    {
      title: "An index of its own",
      body: `A [[searchIndex|search index]] keeps an inverted index on separate machines. The server sends searches to it and everything else to the database. It holds a copy of the products, so the database must pass every change on to it.`,
      task: {
        instruction:
          "Add a search index. Connect the server to it, for the searches, and the database to it, for the changes. Then press play.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connection", from: "server", to: "search_index" },
            { kind: "connection", from: "database", to: "search_index" },
            { kind: "runs" },
            { kind: "runFor", seconds: 8 },
            { kind: "metric", metric: "errorRate", below: 0.01 },
            { kind: "metric", metric: "latencyP99Ms", below: 60 },
          ],
        },
        feedback: `Nothing fails, and the database is down to about 6% busy. The card shows how far the index is behind the database: next to nothing, since it works in the few changes as they come.`,
        example: productSearch({}),
      },
    },
    {
      title: "The import",
      body: `Sellers now upload their catalogs: 1,200 requests a second, 60% of them writes. The database takes this easily, but the index must work every one of those changes in between searches.`,
      design: productSearch({}, { rate: 1200, writeShare: 0.6 }),
      task: {
        instruction: "Press play and watch how far the search index is behind.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 10 },
            { kind: "nodeMetric", type: "search_index", metric: "searchLagMs", above: 1000 },
          ],
        },
        feedback: `Both shards are full, and a product saved now is not found for more than a second: the [[searchLag|search lag]]. Changes are never refused, so they wait in line together with the searches, which get slow too and start to fail.`,
      },
    },
    {
      title: "Shards or copies?",
      body: `Two ways to give the index more machines: split it into more **shards**, or keep more **copies** of each shard. A search asks one copy of every shard. A change goes to every copy of the one shard that holds the item.`,
      task: {
        instruction:
          "Double the machines so that the index keeps up with the import. Try both ways if you like.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "search_index", field: "shards", atLeast: 3 },
            { kind: "runFor", seconds: 10 },
            { kind: "nodeMetric", type: "search_index", metric: "searchLagMs", below: 500 },
            { kind: "nodeMetric", type: "search_index", metric: "utilization", below: 0.85 },
            { kind: "metric", metric: "errorRate", below: 0.01 },
          ],
        },
        feedback: `Four shards each get a quarter of the changes, and each search is split four ways, so the lag is gone. Two copies of two shards cost the same and still fall behind: every copy repeats every change of its shard. Copies are for many searches, and for losing a machine; shards are for much data and many changes.`,
        example: productSearch({ shards: 4 }, { rate: 1200, writeShare: 0.6 }),
      },
    },
    {
      title: "Not found, though it is saved",
      body: `Even a healthy index is a moment behind, often about a second in real systems, which gather changes and make them searchable together.`,
      question: {
        prompt:
          'A seller saves a new product, goes back to "My products", which uses the search index, and does not see it. What is the best fix?',
        options: [
          {
            text: "Read a seller's own list from the database, and keep the index for shoppers.",
            correct: true,
            explanation:
              "A list by seller has a key, so the database answers it quickly and always has the latest. Shoppers do not know about the new product yet, so a second's delay does not confuse them.",
          },
          {
            text: "Make every save wait until the search index has worked the change in.",
            correct: false,
            explanation:
              "Saving would then be as slow as the index, and would fail whenever the index is down, although the product was stored safely.",
          },
          {
            text: "Add more copies of each shard, so that the index takes in changes sooner.",
            correct: false,
            explanation: "Copies answer more searches. None of them makes a change visible sooner.",
          },
        ],
      },
    },
  ],
});
