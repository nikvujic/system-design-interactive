import { ProblemSchema } from "@sdi/schema";
import { cache, design } from "../foundations-designs";
import { clients, edge, server } from "../parts";

/** A shop on the day a limited shoe goes on sale: shoppers look around, and every buyer lowers the same stock. */
const shoeSale = (database: Record<string, unknown> = {}, cacheItems = 0) =>
  design(
    [
      { ...clients(1500), id: "shoppers", writeShare: 0.02 },
      { ...clients(300), id: "buyers", dataItems: 1, popularitySkew: 0, writeShare: 1 },
      { ...server("shop", 8), queueCapacity: 200 },
      {
        id: "db",
        type: "database" as const,
        cores: 4,
        maxConnections: 200,
        readTime: { kind: "lognormal" as const, medianMs: 0.5, p99Ms: 2.5 },
        writeTime: { kind: "lognormal" as const, medianMs: 2, p99Ms: 6 },
        rowLockMs: 4,
        ...database,
      },
      ...(cacheItems > 0 ? [cache(cacheItems)] : []),
    ],
    [
      edge("shoppers", "shop"),
      edge("buyers", "shop"),
      edge("shop", "db"),
      ...(cacheItems > 0 ? [edge("shop", "cache")] : []),
    ],
  );

/** A minute of the sale with this many buyers a second. */
const saleMinute = (name: string, buyers: number) => ({
  name,
  durationSeconds: 60,
  warmupSeconds: 10,
  events: [{ atSeconds: 0, clients: "buyers", requestsPerSecond: buyers }],
});

export const THE_LAST_PAIR = ProblemSchema.parse({
  id: "found-44-the-last-pair",
  version: 1,
  title: "Thousands want the last pair",
  track: "foundations",
  difficulty: 5,
  concepts: ["row-locks", "overselling", "hot-keys", "connection-limits"],
  lessons: ["lesson-15-lost-updates", "lesson-50-tickets"],
  unlockedComponents: ["cache"],
  story: `A limited shoe goes on sale at noon. 300 people a second press Buy, and each order takes one pair off the same stock row. The database never sells more than there is, because it changes a row for one order at a time. But almost half of all requests fail, also those of people who only look at other products, and the database is mostly idle.

Keep errors under 1% and the p99 under 30 ms for less than $500 a month. The check also runs with 450 buyers a second.

The order's transaction is already as short as it can be: it keeps the row locked for 4 ms after its work. The shop's server stays as it is. You can change the database and add a cache.`,
  startingDesign: shoeSale(),
  locks: [
    { node: "shoppers" },
    { node: "buyers" },
    { node: "shop" },
    { node: "db", fields: ["readTime", "writeTime", "rowLockMs", "location"] },
  ],
  visibleScenario: saleMinute("The sale", 300),
  hiddenScenarios: [saleMinute("450 buyers a second", 450)],
  targets: [
    { metric: "errorRate", max: 0.01 },
    { metric: "latencyP99Ms", max: 30 },
    { metric: "monthlyCost", max: 500 },
  ],
  hints: [
    "Press play and select the database. How busy is it, and what are its connections doing?",
    "An order keeps the stock row for about 6 ms. How many orders can one row take in a second?",
    "Orders wait because they all change the same row. Does the stock of one shoe have to be a single row?",
  ],
  referenceSolutions: [
    shoeSale({ rowsPerItem: 10 }),
    shoeSale({ rowsPerItem: 6 }),
    shoeSale({ rowsPerItem: 10, cores: 2 }, 10_000),
  ],
  debrief: `A row lock is what keeps the stock right, and also what limits the sale. An order holds the row for about 6 ms, so one row takes about 160 orders a second. The other 140 join a line that only grows. Each of them holds a connection while it waits, and once all 200 are taken the database refuses everybody, including people who only want to read.

None of the usual answers touches that. More cores have nothing to do, a shard keeps the row whole, and more connections make the line longer instead of faster. A cache or read replicas get the shoppers out of the way, but the buyers still fail.

Splitting the stock does help. Ten rows with a tenth of the pairs each take ten orders at once, and since every row still refuses to go below zero, the shop cannot oversell. The price comes at the end: one row can be empty while another has pairs left, so an order has to look further before it says "sold out", and the number shown to shoppers is a sum. So use as many rows as the rush needs, not as many as possible.

Two other ways are common. Orders can go into a queue that one worker takes in batches, lowering the stock once for a hundred orders, if buyers can wait a moment for their answer. And whatever does not need the row, above all a call to a payment provider, belongs outside the transaction: a lock held for a payment of 300 ms would let 3 orders a second through.`,
  guide: [
    {
      title: "Idle, and refusing",
      body: `Nearly half of the requests fail. Look at what the database is short of.`,
      task: {
        instruction:
          "Press play and select the database. Compare **Busy**, **Connections** and **Waiting for a row**.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 5 },
            { kind: "nodeMetric", type: "database", metric: "waitingForRow", above: 100 },
            { kind: "metric", metric: "errorRate", above: 0.2 },
          ],
        },
        feedback: `The cores have little to do, but every connection is taken, nearly all of them by orders waiting for the shoe's stock row. New requests are refused, whatever they want.`,
      },
    },
    {
      title: "One order at a time",
      body: `To take a pair off the stock safely, an order [[rowLock|locks the row]], checks that the stock is above zero, lowers it, and saves. That takes about 2 ms of work, and the row stays locked 4 ms more while the change is saved.`,
      question: {
        prompt: "How many orders a second can the shoe's row take, and what would 16 cores change?",
        options: [
          {
            text: "About 160, and with 16 cores still about 160.",
            correct: true,
            explanation:
              "Each order has the row to itself for about 6 ms, and 1,000 / 6 is about 160. The other cores can work on other rows, but not on this one.",
          },
          {
            text: "About 160, and with 16 cores about 640.",
            correct: false,
            explanation:
              "Cores work side by side on different rows. Orders for the same row still go one after another.",
          },
          {
            text: "About 2,000, since the 4 cores need 2 ms for each.",
            correct: false,
            explanation:
              "That holds for writes to different rows. Here every order wants the same one, and only one at a time can have it.",
          },
        ],
      },
    },
    {
      title: "More than one row",
      body: `The stock of one shoe does not have to be one number. It can be ten rows with a tenth of the pairs each, and an order takes a pair from any of them.`,
      task: {
        instruction: "Select the database, set **Rows per item** to 10, and watch for ten seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "database", field: "rowsPerItem", atLeast: 5 },
            { kind: "connectionBetween", from: "shop", to: "db", exists: true },
            { kind: "runs" },
            { kind: "runFor", seconds: 10 },
            { kind: "metric", metric: "errorRate", below: 0.01 },
            { kind: "metric", metric: "latencyP99Ms", below: 30 },
          ],
        },
        feedback: `Each row now gets about 30 orders a second, far from its limit. Orders hardly wait, connections are free again, and the shoppers get their pages.`,
        example: shoeSale({ rowsPerItem: 10 }),
      },
    },
    {
      title: "The end of the stock",
      body: `With the stock in ten rows, they do not run out at the same moment. An order picks a row and finds it empty.`,
      question: {
        prompt: "What should the shop do?",
        options: [
          {
            text: "Try the other rows, and say it is sold out only when all are empty.",
            correct: true,
            explanation:
              "Every row refuses to go below zero, so nothing is oversold, and no pair is left behind. It costs a few more tries for the last pairs, which is why nobody uses a thousand rows. Press **Check solution**.",
          },
          {
            text: "Say that the shoe is sold out, since this order's row has none left.",
            correct: false,
            explanation: "Other rows may still have pairs. The shop would turn buyers away with stock left.",
          },
          {
            text: "Let the row go below zero, since the total is still above it.",
            correct: false,
            explanation:
              "Two orders can each see the same last pair in the total and both take it. A sale is only safe if the row an order changes has a pair to give.",
          },
        ],
      },
    },
  ],
});
