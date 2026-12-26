import type { NosqlDatabaseNode } from "@sdi/schema";
import { LessonSchema } from "@sdi/schema";
import { clients, edge, server } from "../../problems/parts";
import { design } from "../designs";

/**
 * 3,000 cart requests a second, 40% of them writes, in a NoSQL database with three copies of each cart. On
 * three machines each does every write and is overloaded; on six each is about 77% busy.
 */
const cartStore = (settings: Partial<Omit<NosqlDatabaseNode, "id" | "type">> = {}) =>
  design(
    [
      { ...clients(3000), writeShare: 0.4, dataItems: 10_000, popularitySkew: 0.6 },
      { ...server("api", 16), queueCapacity: 500, serviceTime: { kind: "constant" as const, ms: 0.5 } },
      {
        id: "carts",
        type: "nosql_database" as const,
        machines: 6,
        copies: 3,
        cores: 2,
        maxConnections: 200,
        readConsistency: "quorum" as const,
        writeConsistency: "quorum" as const,
        readTime: { kind: "lognormal" as const, medianMs: 1, p99Ms: 5 },
        writeTime: { kind: "lognormal" as const, medianMs: 1, p99Ms: 5 },
        ...settings,
      },
    ],
    [edge("users", "api"), edge("api", "carts")],
  );

export const NOSQL = LessonSchema.parse({
  id: "lesson-75-nosql",
  title: "SQL or NoSQL",
  level: 6,
  summary:
    "What a key-value NoSQL database gives up to spread data over many machines, and how the number of copies a read asks and a write waits for decides what a failed or slow machine does to users.",
  concepts: ["nosql", "quorums", "consistency", "availability"],
  unlockedComponents: [],
  startingDesign: cartStore({ machines: 3 }),
  steps: [
    {
      title: "What it gives up",
      body: `A relational (SQL) database answers any question about its data: join orders to customers, sum last month's sales, change two tables in one [[transaction]]. That is easiest with all the data on one machine, and all its writes go to one primary.

A [[nosqlDatabase|NoSQL database]] of the key-value kind promises less. It reads and writes one item by its key, and in return it can put every item on any of many machines.`,
      question: {
        prompt: "Which of these fits a key-value NoSQL database best?",
        options: [
          {
            text: "Shopping carts: huge numbers of them, each read and written on its own by the shopper's id.",
            correct: true,
            explanation:
              "Every request knows its key and touches one item, so requests spread over machines and nothing is missed by having no joins.",
          },
          {
            text: "Bookkeeping: every payment moves money between two accounts, and reports sum them in new ways each month.",
            correct: false,
            explanation:
              "Changing two accounts together calls for a transaction, and new kinds of reports need queries across items. A relational database gives both.",
          },
          {
            text: "A shop's back office with a few hundred orders a day, searched by date, customer or product.",
            correct: false,
            explanation:
              "One relational database carries this load easily, and its queries are what the work needs. Many machines would solve a problem the shop does not have.",
          },
        ],
      },
    },
    {
      title: "More machines, more writes",
      body: `Here 3,000 cart requests a second, 40% of them writes, go to a NoSQL database with three copies of each cart. With only three machines, every machine holds every cart and does every write, and about 40% of requests fail.`,
      task: {
        instruction: 'Press play, then select the database and set "Machines" to 6.',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "nosql_database", field: "machines", atLeast: 5 },
            { kind: "runFor", seconds: 8 },
            { kind: "metric", metric: "errorRate", below: 0.01 },
          ],
        },
        feedback: `Nothing fails, and each machine is about 77% busy. A cart is still on three machines, but each machine now holds half of the carts, so it does half of the writes. [[readReplica|Read replicas]] cannot do this: each of them repeats every write.`,
        example: cartStore(),
      },
    },
    {
      title: "Lose a machine",
      body: `With many machines, one of them failing is ordinary. Reads here ask two copies and writes wait for two: a [[quorum]] of three. The card shows it as "R 2 · W 2 of 3".`,
      task: {
        instruction: 'With the database selected, press "Take machine 1 down".',
        done: {
          kind: "all",
          conditions: [
            { kind: "outage", node: "carts" },
            { kind: "runFor", seconds: 12 },
            { kind: "metric", metric: "errorRate", below: 0.01 },
          ],
        },
        feedback: `Users notice nothing. Every cart has at least two copies left, which is enough, and nothing had to take over: there is no primary to replace. The machines that share carts with machine 1 now answer its reads too and are up to about 90% busy, so leave room for that.`,
      },
    },
    {
      title: "Waiting for all of them",
      body: `The same database, with one change: reads ask a single copy, and to keep them up to date, writes now wait for all three. Each read is less work, so the machines are less busy.`,
      design: cartStore({ readConsistency: "one", writeConsistency: "all" }),
      task: {
        instruction: 'Press play, then "Take machine 1 down" again.',
        done: {
          kind: "all",
          conditions: [
            { kind: "outage", node: "carts" },
            { kind: "runFor", seconds: 12 },
            { kind: "metric", metric: "errorRate", above: 0.1 },
          ],
        },
        feedback: `About 20% of requests fail. Half of the carts have a copy on machine 1, and no write to those can be saved by all three copies, so half of the writes fail until it is back. Reads carry on, from the copies that are left.`,
      },
    },
    {
      title: "Wait for fewer",
      body: `Leave machine 1 down. These writes do not need every copy to be safe; two saved copies already survive losing one more machine.`,
      task: {
        instruction: 'Set "Writes wait for" to "A quorum".',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "nosql_database", field: "writeConsistency", equals: "quorum" },
            { kind: "outage", node: "carts" },
            { kind: "runFor", seconds: 12 },
            { kind: "metric", metric: "errorRate", below: 0.01 },
          ],
        },
        feedback: `The writes work again. The database keeps the ones machine 1 misses and hands them over when it returns. But reads still ask one copy, and 1 + 2 is not more than 3.`,
        example: cartStore({ readConsistency: "one", writeConsistency: "quorum" }),
      },
    },
    {
      title: "The copy that is behind",
      body: `A machine that is slow is harder than one that is gone: it still answers, but it saves writes late. A read that asks only that copy gets the old cart, a [[staleRead|stale read]].`,
      design: cartStore({ readConsistency: "one", writeConsistency: "quorum" }),
      task: {
        instruction: 'Press play, then select the database and press "Slow machine 1 down".',
        done: {
          kind: "all",
          conditions: [
            { kind: "outage", node: "carts", slow: true },
            { kind: "nodeMetric", type: "nosql_database", metric: "staleReadShare", above: 0.005 },
          ],
        },
        feedback: `Over 1% of reads return an old cart: an item the shopper just added is missing. Nothing fails, so an error chart would not show it.`,
      },
    },
    {
      title: "Ask enough copies",
      body: `Leave machine 1 slow. A write is confirmed once two of the three copies have it, so at any moment one copy may still be behind.`,
      task: {
        instruction: 'Set "Reads ask" so that no read can miss a confirmed write.',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "nosql_database", field: "writeConsistency", equals: "quorum" },
            { kind: "outage", node: "carts", slow: true },
            { kind: "runFor", seconds: 12 },
            { kind: "nodeMetric", type: "nosql_database", metric: "staleReadShare", below: 0.0001 },
          ],
        },
        feedback: `No read is out of date: 2 + 2 is more than 3, so every read asks at least one copy with the latest write. It is not free. Each read is now work for two machines, and one that asks the slow machine still waits for it, which is why the slowest requests take over a second.`,
        example: cartStore(),
      },
    },
    {
      title: "Which one?",
      body: `Many systems use both kinds: a relational database for what needs transactions and queries, and a NoSQL one for the few kinds of data with very high traffic by key.`,
      question: {
        prompt:
          "A new product expects a few hundred requests a second and its features change weekly. What is a sound start?",
        options: [
          {
            text: "One relational database, moving a kind of data out when its traffic by key outgrows it.",
            correct: true,
            explanation:
              "One machine carries far more than this, and free-form queries help most while features change. Data with a clear key and heavy traffic can move later.",
          },
          {
            text: "A NoSQL database from the first day, since it scales further than one machine.",
            correct: false,
            explanation:
              "It pays now for growth that may never come: each new question about the data needs its own key or its own copy, worked out in advance.",
          },
          {
            text: "Either of them: both do the same, and only the syntax of the queries differs.",
            correct: false,
            explanation:
              "They promise different things. Joins and transactions across items on one side, and spreading writes over machines and losing one unnoticed on the other.",
          },
        ],
      },
    },
  ],
});
