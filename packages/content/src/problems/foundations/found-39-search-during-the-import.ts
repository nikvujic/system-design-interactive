import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, database, edge, server } from "../parts";

/**
 * A marketplace: 500 shoppers' requests a second, 40% of them searches, and sellers who change 50 products a
 * second, on one server with a database. With `index`, a search index the database feeds answers the searches.
 */
const marketplace = (index?: object, databaseCores = 4) =>
  design(
    [
      {
        ...clients(500),
        id: "shoppers",
        writeShare: 0,
        searchShare: 0.4,
        dataItems: 50_000,
        popularitySkew: 0.8,
      },
      { ...clients(50), id: "sellers", writeShare: 1, dataItems: 50_000, popularitySkew: 0 },
      { ...server("api", 8), queueCapacity: 500 },
      { ...database(databaseCores), id: "products" },
      ...(index
        ? [
            {
              id: "search",
              type: "search_index" as const,
              shards: 2,
              copies: 1,
              cores: 2,
              maxConnections: 100,
              searchTime: { kind: "lognormal" as const, medianMs: 10, p99Ms: 40 },
              indexTime: { kind: "lognormal" as const, medianMs: 4, p99Ms: 15 },
              ...index,
            },
          ]
        : []),
    ],
    [
      edge("shoppers", "api"),
      edge("sellers", "api"),
      edge("api", "products"),
      ...(index ? [edge("api", "search"), edge("products", "search")] : []),
    ],
  );

/** A minute in which sellers import catalogs for 20 seconds: `imported` changes a second instead of 50. */
const catalogImport = (name: string, shoppers: number, imported: number) => ({
  name,
  durationSeconds: 60,
  warmupSeconds: 10,
  events: [
    { atSeconds: 0, clients: "shoppers", requestsPerSecond: shoppers },
    { atSeconds: 0, clients: "sellers", requestsPerSecond: 50 },
    { atSeconds: 20, clients: "sellers", requestsPerSecond: imported },
    { atSeconds: 40, clients: "sellers", requestsPerSecond: 50 },
  ],
});

export const SEARCH_DURING_THE_IMPORT = ProblemSchema.parse({
  id: "found-39-search-during-the-import",
  version: 1,
  title: "Search during the import",
  track: "foundations",
  difficulty: 5,
  concepts: ["search", "indexing-lag", "sharding"],
  lessons: ["lesson-76-search-index", "lesson-60-search"],
  unlockedComponents: ["search_index"],
  story: `Your marketplace added a search box, and it is popular: 40% of shoppers' requests are searches. The database reads through all products for each one, and now most requests fail, searches or not.

Sellers also import whole catalogs. For 20 seconds the changes jump from 50 a second to 800, and what they add should be found soon.

Keep errors under 1% and the p99 under 60 ms, with every change searchable within 1 second, for less than $1,250 a month. The check plays a minute with such an import, and the same with 10% more traffic.

The users and the server stay as they are, though you can raise the sellers' traffic to try the import. You can resize the database and add a search index.`,
  startingDesign: marketplace(),
  locks: [
    { node: "shoppers" },
    // Their rate may be raised to try the import; the check sets it itself.
    {
      node: "sellers",
      fields: [
        "writeShare",
        "searchShare",
        "dataItems",
        "popularitySkew",
        "networkRoundTripMs",
        "timeoutMs",
        "retries",
        "retryDelayMs",
        "retryBackoff",
        "location",
      ],
    },
    { node: "api" },
    { node: "products", fields: ["readTime", "writeTime", "searchTime", "location"] },
  ],
  visibleScenario: catalogImport("A catalog import", 500, 800),
  hiddenScenarios: [catalogImport("A catalog import with 10% more traffic", 550, 880)],
  targets: [
    { metric: "errorRate", max: 0.01 },
    { metric: "latencyP99Ms", max: 60 },
    { metric: "searchLagMs", max: 1000 },
    { metric: "monthlyCost", max: 1250 },
  ],
  hints: [
    "Press play. What share of the requests are searches, and what share of the database's work?",
    "A search index takes the searches off the database. It needs two connections: one for the searches, one for the changes.",
    "Select the sellers and set their requests per second to 800 to see the import. Which gets each machine fewer changes: more shards, or more copies of each?",
  ],
  referenceSolutions: [
    marketplace({ shards: 5 }),
    marketplace({ shards: 6 }),
    marketplace({ shards: 2, cores: 4 }),
  ],
  debrief: `Searching is a different kind of work from reading a row by its key, and one database doing both lets the slow kind crowd out the quick kind. A [[searchIndex|search index]] separates them. A bigger database would also survive, but each search would still read through every row, so the slowest requests stay above 100 ms.

An index has to be sized for its changes as well as its searches. During the import each change must be worked in by every copy of its shard, so copies do not help it keep up: two shards with three copies each cost as much as six shards and still fall seconds behind. More shards, or bigger machines, share the changes out.

A real import is often slowed down on purpose or sent through a queue, so that searches stay quick while the new products appear over some minutes. That is a choice about what users should notice: slower searches, or later results.`,
  guide: [
    {
      title: "A quarter of the work?",
      body: `Shoppers send 500 requests a second and 40% of them search. The database answers everything.`,
      task: {
        instruction: "Press play and watch the database.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 8 },
            { kind: "nodeMetric", type: "database", metric: "utilization", above: 0.95 },
            { kind: "metric", metric: "errorRate", above: 0.3 },
          ],
        },
        feedback: `The database is full. A search takes it about 45 ms and a read less than one, so the searches are nearly all of its work, and everything else waits behind them.`,
      },
    },
    {
      title: "Searches of their own",
      body: `A search index answers searches from an [[invertedIndex|inverted index]] on its own machines. The database passes it each change after saving it.`,
      task: {
        instruction:
          "Add a search index. Connect the server to it for the searches, and the database to it for the changes. Then press play.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connection", from: "server", to: "search_index" },
            { kind: "connection", from: "database", to: "search_index" },
            { kind: "runs" },
            { kind: "runFor", seconds: 8 },
            { kind: "metric", metric: "errorRate", below: 0.01 },
          ],
        },
        feedback: `Between imports this is enough: no errors, and the index is about two thirds busy. An import brings 16 times the changes.`,
        example: marketplace({}),
      },
    },
    {
      title: "Room for the import",
      body: `During the import there are 800 changes a second, about 5 ms of work each on every copy of the item's shard.`,
      question: {
        prompt: "The index has two shards with one copy each. Which change lets it take in the most changes?",
        options: [
          {
            text: "Six shards with one copy each.",
            correct: true,
            explanation:
              "Each machine then works in a sixth of the changes instead of half, and does a smaller part of each search.",
          },
          {
            text: "Two shards with three copies each.",
            correct: false,
            explanation:
              "The same number of machines, but each still works in half of the changes, since every copy of a shard needs them all.",
          },
          {
            text: "A higher limit on connections.",
            correct: false,
            explanation: "That lets more searches wait in line. The machines do no more work than before.",
          },
        ],
      },
    },
    {
      title: "More shards",
      body: `The same number of machines does more when each has its own part of the data.`,
      task: {
        instruction:
          "Set the index's \"Shards\" to 6. You can raise the sellers' traffic to try the import yourself. Then press **Check solution**.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "search_index", field: "shards", atLeast: 5 },
            { kind: "runs" },
          ],
        },
        feedback: `Each machine now has a sixth of the products to search and to keep up to date. Press **Check solution**.`,
        example: marketplace({ shards: 6 }),
      },
    },
  ],
});
