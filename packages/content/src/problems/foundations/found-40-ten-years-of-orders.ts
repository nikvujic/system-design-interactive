import { ProblemSchema } from "@sdi/schema";
import { historyLoad } from "../../lessons/designs";

/** A minute and a half in which 10,000 old orders are exported within ten seconds. */
const historyBurst = (name: string, customers: number) => ({
  name,
  durationSeconds: 90,
  warmupSeconds: 5,
  events: [
    { clients: "customers", atSeconds: 0, requestsPerSecond: customers },
    { clients: "history", atSeconds: 0, requestsPerSecond: 0 },
    { clients: "history", atSeconds: 10, requestsPerSecond: 1000 },
    { clients: "history", atSeconds: 20, requestsPerSecond: 0 },
  ],
});

export const TEN_YEARS_OF_ORDERS = ProblemSchema.parse({
  id: "found-40-ten-years-of-orders",
  version: 1,
  title: "Ten years of orders",
  track: "foundations",
  difficulty: 5,
  concepts: ["backfills", "background-work", "load-leveling", "data-engineering"],
  lessons: ["lesson-77-data-pipelines", "lesson-10-background-work"],
  unlockedComponents: ["worker"],
  story: `Your shop moves its old orders into the database customers use. An exporter reads them from the old system in bursts of 10,000 rows and puts them in a queue, and four loaders write them to the database. During each burst the shop becomes slow, some customers see errors, and about half of the old orders are never written.

Load each burst without the customers noticing: a p99 under 30 ms and errors under 1%, for customers and for loaded rows alike. The next burst comes soon, so no row may wait longer than 30 seconds. The check plays a minute and a half with one burst, and the same with 10% more customers.

The shop, the exporter, the queue and the database stay as they are. You can change the loaders.`,
  startingDesign: historyLoad(4, 16),
  locks: ["customers", "history", "shop", "exporter", "db", "rows"].map((node) => ({ node })),
  visibleScenario: historyBurst("A burst of old orders", 900),
  hiddenScenarios: [historyBurst("The same on a busier day", 990)],
  targets: [
    { metric: "latencyP99Ms", max: 30 },
    { metric: "errorRate", max: 0.01 },
    { metric: "jobErrorRate", max: 0.01 },
    { metric: "jobWaitMs", max: 30_000 },
  ],
  hints: [
    "Press play and select the database. How many cores do the loaders have together, and how many has the database?",
    "Every loader core can have one write open at the database. What do the customers' queries do behind 64 of them?",
    "A single core is gentle, but too slow to finish in time. Try a few cores in between.",
  ],
  referenceSolutions: [historyLoad(1, 4), historyLoad(1, 3), historyLoad(2, 2)],
  debrief: `Loading the past is work without a customer waiting for it, so it should only use what the customers leave over. The shop needs about half of the database. Sixty-four loader cores send it 64 writes at a time: the customers' queries wait behind them, and once the database runs out of connections, it refuses rows and customers alike.

The number of loader cores is the throttle. With 3 or 4 the database always has a customer's query near the front, and the queue holds the rest of the burst for about 20 seconds. With 1 the customers are just as happy, but the last rows wait for over a minute.

The same applies to any [[backfill]]. Give it a limit you can change while it runs, watch the customers' latency rather than the job's speed, and make it safe to stop and start again. More loaders would only help if the database had room for them.`,
  guide: [
    {
      title: "Two kinds of work, one database",
      body: `Customers and loaders share the database. In a live run the exporter does not stop, so watch what the loaders do to the customers.`,
      task: {
        instruction: "Press play and watch the latency and the database for ten seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 10 },
            { kind: "metric", metric: "latencyP99Ms", above: 60 },
          ],
        },
        feedback: `The database is full, although the shop needs only half of it. The rest, and more, goes to old orders.`,
      },
    },
    {
      title: "Which way?",
      body: `The rows must be written soon, and right now half of them fail.`,
      question: {
        prompt: "What would adding loaders do?",
        options: [
          {
            text: "More rows would fail, since the database is already full.",
            correct: true,
            explanation:
              "The database limits how fast rows are written. Beyond that, each extra loader core only adds a write that waits, in front of a customer.",
          },
          {
            text: "The rows would be written faster, and the work done sooner.",
            correct: false,
            explanation: "Only while the database has room, and it has none left.",
          },
          {
            text: "Nothing, since the queue holds the rows until there is room.",
            correct: false,
            explanation:
              "The queue holds what the loaders have not taken yet. More loaders take more at once, and pass the pressure on to the database.",
          },
        ],
      },
    },
    {
      title: "Slower, but not too slow",
      body: `Each loader core has one write open at a time, so the cores decide how hard the loaders push.`,
      task: {
        instruction:
          "Remove loaders until one is left and set its **Cores** to 4. Watch the latency for ten seconds, then press **Check solution**.",
        done: {
          kind: "all",
          conditions: [
            { kind: "node", type: "worker", max: 1 },
            { kind: "setting", type: "worker", field: "cores", atLeast: 3, atMost: 6 },
            { kind: "runFor", seconds: 10 },
            { kind: "metric", metric: "latencyP99Ms", below: 30 },
            { kind: "metric", metric: "errorRate", below: 0.01 },
          ],
        },
        feedback: `The customers are fine. The rows pile up in the queue here because the live exporter never stops; in the check a burst ends after ten seconds, and the loader works through it in time. Press **Check solution**.`,
        example: historyLoad(1, 4),
      },
    },
  ],
});
