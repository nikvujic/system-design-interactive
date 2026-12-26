import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, database, edge, loadBalancer, peak, server, steady } from "../parts";

/**
 * A shop whose servers save every order in a database that writes about 600 orders a second and
 * takes at most 12 connections. Without workers the servers write directly; with them, the servers
 * queue each order and the workers save it.
 */
const flashSale = (rate: number, workerCores?: number[]) => {
  const workers = (workerCores ?? []).map((cores, i) => ({
    id: `worker-${i + 1}`,
    type: "worker" as const,
    cores,
    serviceTime: { kind: "lognormal" as const, medianMs: 2, p99Ms: 8 },
  }));
  const servers = ["api-1", "api-2"];
  return design(
    [
      { ...clients(rate), writeShare: 1 },
      loadBalancer(),
      ...servers.map((id) => server(id, 4)),
      {
        ...database(4),
        maxConnections: 12,
        writeTime: { kind: "lognormal" as const, medianMs: 6, p99Ms: 15 },
      },
      ...(workerCores ? [{ id: "orders", type: "queue" as const, maxDepth: 100_000 }] : []),
      ...workers,
    ],
    [
      edge("users", "lb"),
      ...servers.flatMap((id) => [edge("lb", id), edge(id, workerCores ? "orders" : "db")]),
      ...workers.flatMap((worker) => [edge("orders", worker.id), edge(worker.id, "db")]),
    ],
  );
};

export const FLASH_SALE = ProblemSchema.parse({
  id: "found-10-flash-sale",
  version: 1,
  title: "Survive the flash sale",
  track: "foundations",
  difficulty: 4,
  concepts: ["queues", "background-work", "load-leveling", "connection-limits"],
  lessons: ["lesson-10-background-work", "lesson-09-connection-limits"],
  unlockedComponents: ["queue", "worker"],
  story: `Your shop takes about 200 orders a second. Two servers check each order and save it in the database, which can write about 600 orders a second and accepts at most 12 connections at a time. Tomorrow there is a flash sale: for 10 seconds, about 1,000 orders a second. In a test run, one order in five failed during the sale.

The database cannot change. Accept every order (error rate under 0.1%, p99 under 50 ms), save every order (under 0.1% of saves may fail), and save each one within 10 seconds of it being placed, for at most $1,000 a month. Besides the sale, the check plays ordinary traffic and a longer sale of 15 seconds at 900 orders a second. The traffic slider lets you try the sale.`,
  startingDesign: flashSale(200),
  locks: [{ node: "users", fields: ["dataItems", "popularitySkew", "writeShare"] }, { node: "db" }],
  visibleScenario: peak("Flash sale", 1000, 10, 200),
  hiddenScenarios: [steady("Ordinary traffic", 200), peak("A longer sale", 900, 15, 200)],
  targets: [
    { metric: "errorRate", max: 0.001 },
    { metric: "latencyP99Ms", max: 50 },
    { metric: "jobErrorRate", max: 0.001 },
    { metric: "jobWaitMs", max: 10_000 },
    { metric: "monthlyCost", max: 1000 },
  ],
  hints: [
    "Drag the traffic slider to 1,000 orders a second. Which component turns orders away?",
    "Does the customer have to wait until the order is in the database, or only until it is safely received?",
    "Workers write at the pace the database can take. How many writes can it have in progress at once?",
  ],
  referenceSolutions: [flashSale(200, [8]), flashSale(200, [4, 4]), flashSale(200, [12])],
  debrief: `During the sale, orders arrived faster than the database could write them, so it ran out of connections and refused the rest. A [[messageQueue|message queue]] lets the servers accept each order at once and leave the write for later, so the spike becomes a [[backlog]] that workers work through at the database's pace. This is often called load leveling: the database sees a steady stream instead of the spike.

The database decides how fast the backlog drains. Beyond about 6 worker cores, more workers do not save orders any sooner, because the database is already writing as fast as it can. Past 12 cores the workers start losing orders: each core holds a database connection while it writes, and the 13th connection is refused. The customer was already told the order went through, so a failed save is worse than an error at checkout. Real queues redeliver failed jobs, which turns lost orders into retries, but sizing workers to what the database accepts keeps them from failing in the first place.`,
  guide: [
    {
      title: "The sale",
      body: `First see what goes wrong when the sale starts.`,
      task: {
        instruction: "Press play, then drag the traffic slider under the canvas to 1,000 orders a second.",
        done: { kind: "metric", metric: "errorRate", above: 0.01 },
        feedback: `The database can write about 600 orders a second. At 1,000, writes pile up until all 12 connections are busy, and every order beyond that is refused, so the customer sees an error.`,
        example: flashSale(1000),
      },
    },
    {
      title: "Accept now, save later",
      body: `The customer needs to know the order was received, not that it is already in the database. Put a queue between the servers and the database: the servers hand each order to the queue and answer at once.`,
      task: {
        instruction:
          "Add a queue, connect both servers to it, and delete the connections from the servers to the database.",
        done: { kind: "connection", from: "server", to: "queue", every: true },
        feedback: `Orders now go to the queue. Nothing takes them out yet, so the design cannot run; the next step adds the workers that save them.`,
        example: flashSale(1000, []),
      },
    },
    {
      title: "Save at the database's pace",
      body: `A worker takes orders from the queue and writes them to the database, one per core at a time. Each core holds a database connection while it writes, so the cores together must stay within the database's 12 connections.`,
      task: {
        instruction:
          "Add a worker, connect the queue to it and it to the database, and give it 8 cores. Keep the traffic at 1,000 orders a second.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connection", from: "queue", to: "worker" },
            { kind: "connection", from: "worker", to: "database" },
            { kind: "setting", type: "worker", field: "cores", atLeast: 6, atMost: 12 },
            { kind: "metric", metric: "errorRate", below: 0.001 },
            { kind: "metric", metric: "jobErrorRate", below: 0.001 },
          ],
        },
        feedback: `No order fails now, at checkout or when it is saved: the servers answer in a few milliseconds, and the queue grows during the sale while the workers save about 600 orders a second. After the sale the backlog drains within seconds. Press **Check solution** to replay both sales.`,
        example: flashSale(1000, [8]),
      },
    },
  ],
});
