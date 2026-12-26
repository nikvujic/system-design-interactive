import { ProblemSchema } from "@sdi/schema";
import { keyValueShop } from "../foundations-designs";
import { steady } from "../parts";

/** 4,000 product page requests a second, over half of them for one product. */
const launchShop = (store: object, cacheItems?: number) =>
  keyValueShop(
    { requestsPerSecond: 4000, writeShare: 0.05, popularitySkew: 1.8 },
    { machines: 6, copies: 3, ...store },
    cacheItems,
  );

export const EVERYONE_WANTS_ONE_PRODUCT = ProblemSchema.parse({
  id: "found-38-everyone-wants-one-product",
  version: 1,
  title: "Everyone wants one product",
  track: "foundations",
  difficulty: 5,
  concepts: ["nosql", "hot-keys", "caching", "quorums"],
  lessons: ["lesson-75-nosql", "lesson-42-sharding", "lesson-05-caching"],
  unlockedComponents: ["cache"],
  story: `Your product pages come from a NoSQL database of six machines, with three copies of each product. A new phone goes on sale today, and over half of all requests are for that one product. Requests fail, although half of the machines have little to do.

Keep errors under 1% and the p99 under 30 ms, with no more than 0.1% of reads returning an old price, for less than $1,100 a month. The check also runs with 10% more traffic.

The machines come in one size, and three copies stay. You can change how many machines there are and how many copies must answer, and add a cache.`,
  startingDesign: launchShop({}),
  locks: [
    { node: "users" },
    { node: "api" },
    { node: "store", fields: ["cores", "copies", "maxConnections", "readTime", "writeTime", "location"] },
  ],
  visibleScenario: steady("Launch day", 4000),
  hiddenScenarios: [steady("10% more traffic", 4400)],
  targets: [
    { metric: "errorRate", max: 0.01 },
    { metric: "latencyP99Ms", max: 30 },
    { metric: "staleReadShare", max: 0.001 },
    { metric: "monthlyCost", max: 1100 },
  ],
  hints: [
    "Press play and look at the database's machines on its card. Which are full, and how many copies does a product have?",
    "Which machines would the phone's requests go to if there were twice as many?",
    "95% of requests are reads. What if they never reached the database, or if each were work for one machine instead of two?",
  ],
  referenceSolutions: [
    launchShop({}, 1000),
    launchShop({ readConsistency: "one", writeConsistency: "all" }),
    launchShop({ machines: 4 }, 1000),
  ],
  debrief: `This is a hot partition. A database that spreads items over machines spreads the traffic only as evenly as the traffic is spread over items. One very popular item stays on the machines that hold it, here three, however many others there are: even 24 machines would leave those three nearly full.

What helps is less work per read of the [[hotKey|hot key]]. A cache answers nearly all of its reads before they reach the database, and lets the database shrink. Asking one copy instead of two halves the work of a read, and stays correct if writes wait for all three copies, since 1 + 3 is more than 3. That suits data that is read far more than it is written, at the price that writes fail while any copy is down. Asking one copy without changing the writes is just as fast, but shows some shoppers an old price.

When the hot item is written a lot, neither helps. Then its data has to be split, such as a counter kept in ten parts that are added up when read. The problem "Thousands want the last pair" is about that.`,
  guide: [
    {
      title: "Full and idle at once",
      body: `Six machines, and requests fail.`,
      task: {
        instruction: "Press play and compare the machines on the database's card.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 5 },
            { kind: "nodeMetric", type: "nosql_database", metric: "utilization", above: 0.95 },
            { kind: "metric", metric: "errorRate", above: 0.05 },
          ],
        },
        feedback: `Three machines are full and the other three are not. The phone's three copies are on the full ones, and over half of all requests ask two of them.`,
      },
    },
    {
      title: "More machines?",
      body: `More machines helped when the traffic was spread over many carts.`,
      question: {
        prompt: "What would going from 6 to 12 machines do for the phone's requests?",
        options: [
          {
            text: "Almost nothing: the phone would still be on three machines, all of them full.",
            correct: true,
            explanation:
              "New machines take over other products, which frees a little room on the full ones. The phone's own requests stay where its copies are.",
          },
          {
            text: "It would halve the work on each machine, since twice as many share the requests.",
            correct: false,
            explanation:
              "It would if every product were equally popular. An item is on three machines however many there are.",
          },
          {
            text: "It would give the phone six copies instead of three, so each has half the work.",
            correct: false,
            explanation: "The number of copies is a separate setting, and stays at three.",
          },
        ],
      },
    },
    {
      title: "Answer it earlier",
      body: `Nearly all of these requests read the same few products. A cache fits that well: the more popular an item, the more often it is already there.`,
      task: {
        instruction:
          "Add a cache and connect the server to it. Run for a while, then press **Check solution**.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connection", from: "server", to: "cache" },
            { kind: "runs" },
            { kind: "runFor", seconds: 10 },
            { kind: "metric", metric: "errorRate", below: 0.01 },
          ],
        },
        feedback: `The cache answers most reads, and no machine is close to full. Press **Check solution**. Afterwards, try it without the cache: reads that ask one copy and writes that wait for all.`,
        example: launchShop({}, 1000),
      },
    },
  ],
});
