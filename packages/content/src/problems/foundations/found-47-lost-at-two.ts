import { ProblemSchema } from "@sdi/schema";
import { cache, design } from "../foundations-designs";
import { clients, database, edge, server } from "../parts";

const lognormal = (medianMs: number, p99Ms: number) => ({ kind: "lognormal" as const, medianMs, p99Ms });

/**
 * A shop on a restored database: customers -> shop -> db, and gap -> reader -> orders -> replayer -> db, which puts
 * the lost orders back. Optionally with a cache for the shop, and a copy that takes over after this many seconds.
 */
const restoredShop = (
  replayerCores: number,
  {
    cacheItems,
    takeOverAfterSeconds,
    gap = 1200,
  }: { cacheItems?: number; takeOverAfterSeconds?: number; gap?: number } = {},
) => {
  const db = {
    ...database(4),
    maxConnections: 200,
    readTime: lognormal(1.5, 6),
    writeTime: lognormal(5, 20),
  };
  const copied = takeOverAfterSeconds !== undefined;
  return design(
    [
      { ...clients(900), id: "customers" },
      { ...clients(gap), id: "gap", writeShare: 1 },
      { ...server("shop", 4), queueCapacity: 200, serviceTime: lognormal(1, 4) },
      { ...server("reader", 2), queueCapacity: 200, serviceTime: lognormal(0.5, 2) },
      db,
      { id: "orders", type: "queue" as const, maxDepth: 100_000 },
      { id: "replayer", type: "worker" as const, cores: replayerCores, serviceTime: lognormal(1, 4) },
      ...(cacheItems ? [cache(cacheItems)] : []),
      ...(copied ? [{ ...db, id: "standby", takeOverAfterSeconds }] : []),
    ],
    [
      edge("customers", "shop"),
      edge("shop", "db"),
      edge("gap", "reader"),
      edge("reader", "orders"),
      edge("orders", "replayer"),
      edge("replayer", "db"),
      ...(cacheItems ? [edge("shop", "cache")] : []),
      ...(copied ? [edge("db", "standby")] : []),
    ],
  );
};

/** A minute and a half in which 12,000 lost orders are read from the log within ten seconds. */
const replay = (name: string, customers: number) => ({
  name,
  durationSeconds: 90,
  warmupSeconds: 5,
  events: [
    { clients: "customers", atSeconds: 0, requestsPerSecond: customers },
    { clients: "gap", atSeconds: 0, requestsPerSecond: 0 },
    { clients: "gap", atSeconds: 10, requestsPerSecond: 1200 },
    { clients: "gap", atSeconds: 20, requestsPerSecond: 0 },
  ],
});

/** Three minutes without a gap to fill; when the database `fails`, it is gone from the first minute nearly to the end. */
const nextNight = (name: string, fails: boolean) => ({
  name,
  durationSeconds: 180,
  warmupSeconds: 15,
  events: [
    { clients: "customers", atSeconds: 0, requestsPerSecond: 900 },
    { clients: "gap", atSeconds: 0, requestsPerSecond: 0 },
  ],
  outages: fails ? [{ node: "db", atSeconds: 60, durationSeconds: 115 }] : [],
});

export const LOST_AT_TWO = ProblemSchema.parse({
  id: "found-47-lost-at-two",
  version: 1,
  title: "The database is lost at 2 am",
  track: "foundations",
  difficulty: 6,
  concepts: ["backups", "backfills", "caching", "load-leveling", "failover"],
  lessons: ["lesson-101-restoring-data", "lesson-77-data-pipelines", "lesson-05-caching"],
  unlockedComponents: ["cache", "worker", "database"],
  phaseTitle: "Fill the gap",
  story: `At 02:00 your shop's database was lost with every record in it. The last backup was made at midnight. It has been restored to a new machine, **db**, and the shop is open again: 900 customers a second are back.

Two hours of orders are still missing. A log of them was found, and a reader puts all 12,000 into the queue **orders** within ten seconds. The **replayer** writes them to the database, and it is in a great hurry: customers see errors, and some of the lost orders fail and are lost again.

Have every order back within 25 seconds, fewer than 1% of them failed. Customers should not notice: a p99 under 30 ms and errors under 1%. Spend at most $640 a month. The check also plays it with 10% more customers.

There are two phases. The shop, the reader, the queue and the restored database stay as they are.`,
  startingDesign: restoredShop(64),
  locks: ["customers", "gap", "shop", "reader", "db", "orders"].map((node) => ({ node })),
  visibleScenario: replay("Filling the gap", 900),
  hiddenScenarios: [replay("With 10% more customers", 990)],
  targets: [
    { metric: "latencyP99Ms", max: 30 },
    { metric: "errorRate", max: 0.01 },
    { metric: "jobErrorRate", max: 0.01 },
    { metric: "jobWaitMs", max: 25_000 },
    { metric: "monthlyCost", max: 640 },
  ],
  hints: [
    "Every core of the replayer has one write open at the database, which has 4 cores. What do 64 of them do to the customers?",
    "With 4 cores in the replayer the customers are fine, but the last order is back after 30 seconds. The database is full. What else is it busy with?",
    "Nine of ten requests of the customers only read, and many read the same products. Who else could answer those?",
  ],
  referenceSolutions: [
    restoredShop(4, { cacheItems: 20_000 }),
    restoredShop(3, { cacheItems: 20_000 }),
    restoredShop(5, { cacheItems: 5000 }),
  ],
  debrief: `Restoring the backup was the easy half. The harder one is putting back what came after it, into a database that customers are already using.

Two things decide how fast that goes. The replayer's cores limit how hard it pushes: too many, and customers wait behind it or are refused. And the database limits how much it can write at all. Pushing harder does not help once it is full, so the way to finish sooner was to take other work off it. A cache for the reads made room for the writes.

A copy that takes over covers a machine that dies. It does not cover a script that deletes the wrong rows, because the copy deletes them as well. So keep both: a copy for failures, and backups with a log of changes for mistakes. With the log you can go back to any moment ([[pointInTimeRecovery|point-in-time recovery]]), and not only to midnight.

If this comes up in an interview, talk about the order of the steps before the machines. Stop further damage, keep what is left of the old database, find out who else has the missing orders, open as early as is safe, and only then fill the gap.`,
  guide: [
    {
      title: "In a great hurry",
      body: `The replayer has 64 cores, so it keeps up to 64 writes open at once. The database can work on 4. In a live run the reader never stops, so watch what this does to the customers.`,
      task: {
        instruction: "Press play and watch the latency and the errors for ten seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 10 },
            { kind: "metric", metric: "latencyP99Ms", above: 80 },
          ],
        },
        feedback: `The customers wait behind the lost orders. When the database runs out of connections, it refuses both. An order the replayer cannot write is lost for the second time.`,
      },
    },
    {
      title: "Would slowing down be enough?",
      body: `With 4 cores, the replayer leaves room for the customers. But 12,000 orders then take about 26 seconds, and 30 on a busier day. The limit is 25.`,
      question: {
        prompt: "Why do 8 cores in the replayer not make it faster?",
        options: [
          {
            text: "The database is already full, so more open writes only wait longer.",
            correct: true,
            explanation:
              "With 4 cores in the replayer, all the room the customers leave is in use. More of them put more writes in front of the customers, and none is done sooner.",
          },
          {
            text: "The reader is too slow to hand the replayer that many of them.",
            correct: false,
            explanation: "The reader has put all 12,000 into the queue after ten seconds.",
          },
          {
            text: "The queue gives the orders out one after another, in their order.",
            correct: false,
            explanation:
              "It hands one to every free core at once. The wait comes after that, at the database.",
          },
        ],
      },
    },
    {
      title: "Make room",
      body: `Customers' reads take more than a third of the database. Most are for the same popular products, so a [[cache]] can answer them, and the database gets that time back for writing.`,
      task: {
        instruction:
          "Set the replayer's **Cores** to 4. Add a cache with room for 20,000 items and connect the shop to it. Let it run for ten seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "worker", field: "cores", atLeast: 3, atMost: 5 },
            { kind: "connection", from: "server", to: "cache", nodes: ["shop"] },
            { kind: "runFor", seconds: 10 },
            { kind: "metric", metric: "latencyP99Ms", below: 30 },
            { kind: "metric", metric: "errorRate", below: 0.01 },
          ],
        },
        feedback: `Customers are answered quickly, and the replayer writes over half as many orders again each second. The queue still grows here, because the live reader never stops. In the check it stops after ten seconds, and the last order is back after about 17. Press **Check solution**.`,
        example: restoredShop(4, { cacheItems: 20_000 }),
      },
    },
  ],
  phases: [
    {
      title: "The next night",
      story: `Every order is back. The next morning somebody asks what happens if the database fails again, and nobody likes the answer.

The check takes **db** away for good after a minute, and also plays a quiet night on which nothing fails. Keep errors under 3% and the p99 under 30 ms in both, for at most $850 a month. The missing orders are done, so the reader and the replayer have nothing left to do.`,
      traffic: { gap: 1 },
      visibleScenario: nextNight("The database fails again", true),
      hiddenScenarios: [nextNight("A quiet night", false)],
      targets: [
        { metric: "latencyP99Ms", max: 30 },
        { metric: "errorRate", max: 0.03 },
        { metric: "monthlyCost", max: 850 },
      ],
      hints: [
        "The cache still answers many reads while the database is gone. Which requests fail?",
        "A second database that db is connected to is a copy of it. What turns the copy into the database?",
        "Look at the copy's **Takes over after** setting. Until it does, about half of all requests fail. How many seconds of that fit into 3% of the run?",
      ],
      referenceSolutions: [
        restoredShop(4, { cacheItems: 20_000, takeOverAfterSeconds: 5, gap: 1 }),
        restoredShop(4, { cacheItems: 20_000, takeOverAfterSeconds: 10, gap: 1 }),
      ],
      guide: [
        {
          title: "A copy that takes over",
          body: `A restore takes hours. A copy that is already running can take over within seconds, which is called a [[failover]].`,
          task: {
            instruction:
              "Add a database with 4 cores and connect **db** to it, which makes it a copy. Set its **Takes over after** to 5 s. Press play, then select db and press **Take it down**. Wait until the errors are gone.",
            done: {
              kind: "all",
              conditions: [
                { kind: "node", type: "database", min: 2 },
                { kind: "connection", from: "database", to: "database" },
                { kind: "setting", type: "database", field: "takeOverAfterSeconds", atLeast: 1, atMost: 10 },
                { kind: "outage", node: "db" },
                { kind: "metric", metric: "errorRate", below: 0.01 },
              ],
            },
            feedback: `For five seconds writes fail, along with the reads that the cache cannot answer. Then the copy is the database, and it has everything. Press **Check solution**.`,
            example: restoredShop(4, { cacheItems: 20_000, takeOverAfterSeconds: 5, gap: 1 }),
          },
        },
        {
          title: "Are the backups still needed?",
          body: `The copy is never more than a moment behind, and takes over by itself. Backups cost money and are hardly ever used.`,
          question: {
            prompt: "Can the nightly backups go?",
            options: [
              {
                text: "No, since a wrong deletion reaches the copy within a moment.",
                correct: true,
                explanation:
                  "The copy repeats every change, mistakes included. Only something that does not follow along can bring the rows back: a backup, best with a log of changes to replay up to the moment before.",
              },
              {
                text: "Yes, since the copy holds everything that a backup would hold.",
                correct: false,
                explanation:
                  "It holds what the database holds now. After a wrong deletion, that is the problem and not the cure.",
              },
              {
                text: "Yes, as long as there are two copies on different machines.",
                correct: false,
                explanation: "Then a faulty script empties three databases instead of two.",
              },
            ],
          },
        },
      ],
    },
  ],
});
