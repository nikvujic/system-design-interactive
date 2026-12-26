import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, edge, server, steady } from "../parts";

/**
 * A shop's payment events, 600 a second keyed by customer, published by a server to a stream of
 * `partitions` read by `readers` workers of `cores` cores; recording a payment takes about 9 ms.
 */
const paymentEvents = (partitions: number, readers: number, cores = 2) => {
  const ids = Array.from({ length: readers }, (_, i) => `reader-${i + 1}`);
  return design(
    [
      { ...clients(600), writeShare: 0, dataItems: 50_000, popularitySkew: 0.8 },
      { ...server("api", 4), serviceTime: { kind: "constant" as const, ms: 0.5 } },
      { id: "payments", type: "stream" as const, partitions },
      ...ids.map((id) => ({
        id,
        type: "worker" as const,
        cores,
        serviceTime: { kind: "lognormal" as const, medianMs: 8, p99Ms: 25 },
      })),
    ],
    [edge("users", "api"), edge("api", "payments"), ...ids.map((id) => edge("payments", id))],
  );
};

export const PAYMENTS_IN_ORDER = ProblemSchema.parse({
  id: "found-34-payments-in-order",
  version: 1,
  title: "Payments in order",
  track: "foundations",
  difficulty: 5,
  concepts: ["event-log", "partitions", "background-work"],
  lessons: ["lesson-61-message-log", "lesson-10-background-work"],
  unlockedComponents: ["worker"],
  story: `Every payment in your shop becomes an event, 600 a second. A customer's payments must be recorded in the order they happened, so they go through a stream keyed by customer rather than a queue. Recording one takes about 9 ms. The stream has 2 partitions, read by two workers of 2 cores each, and payments now wait minutes to be recorded.

Keep the longest wait for a payment to be recorded under 1 second and errors under 1%, for less than $500 a month. The check also runs with 10% more payments.

The users and the server stay as they are. You can change the stream and the readers.`,
  startingDesign: paymentEvents(2, 2),
  locks: [{ node: "users" }, { node: "api" }],
  visibleScenario: steady("Today's payments", 600),
  hiddenScenarios: [steady("10% more payments", 660)],
  targets: [
    { metric: "jobWaitMs", max: 1000 },
    { metric: "errorRate", max: 0.01 },
    { metric: "monthlyCost", max: 500 },
  ],
  hints: [
    "Press play and look at the stream's partitions and the readers. How busy are the readers?",
    "A partition is read one event at a time. How many events a second can one partition get through at about 9 ms each?",
    "Each partition being read keeps one reader core busy. Enough partitions need enough cores too.",
  ],
  referenceSolutions: [paymentEvents(8, 4), paymentEvents(8, 2, 4), paymentEvents(8, 8, 1)],
  debrief: `A stream keeps each key's events in order because one partition is read one event at a time. The price is that a partition's speed is fixed: at about 9 ms an event, one gets through about 110 a second. 600 a second need at least 6 partitions, and 8 leave room for a busier day and for some customers paying more than others.

Partitions alone are not enough: each partition being read keeps a reader's core busy, so the readers need about as many cores as there are partitions in use. Readers beyond the partitions, or partitions beyond the cores, wait.

Real streams make the partition count hard to change later, because a key's partition depends on it, and changing it reshuffles which partition holds each customer. That is why streams are often given more partitions than they need at first.`,
  guide: [
    {
      title: "Falling behind",
      body: `Two partitions, each read by one of two workers with 2 cores.`,
      task: {
        instruction: "Press play and watch the stream and the readers for ten seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 10 },
            { kind: "nodeMetric", type: "worker", metric: "utilization", below: 0.6 },
          ],
        },
        feedback: `The stream falls further behind every second, yet each reader is only about half busy: one core each reads its partition one event at a time, and the other waits. Two partitions get through about 220 payments a second of the 600.`,
      },
    },
    {
      title: "Readers or partitions?",
      body: `Adding readers is the first thing that comes to mind.`,
      question: {
        prompt: "What would adding four more readers do, with the stream still at 2 partitions?",
        options: [
          {
            text: "Nothing: both partitions have a reader already, so the new ones would have no work.",
            correct: true,
            explanation:
              "The partitions cap the readers. The stream needs more partitions first, and then enough reader cores for them.",
          },
          {
            text: "It would triple the payments recorded, as six readers do three times the work of two.",
            correct: false,
            explanation: "Only two readers would have partitions; the rest would wait for nothing.",
          },
          {
            text: "It would mix up each customer's payments, as several readers would take them in turn.",
            correct: false,
            explanation:
              "A customer's payments stay in one partition, read in order by one reader, however many readers there are.",
          },
        ],
      },
    },
    {
      title: "Partitions and cores",
      body: `About 110 payments a second per partition, and one reader core per partition being read.`,
      task: {
        instruction:
          'Select the stream and set "Partitions" to 8. Then add readers until there are four of 2 cores (select a reader and press Duplicate), all connected from the stream. Run for a while, then press **Check solution**.',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "stream", field: "partitions", atLeast: 6 },
            { kind: "node", type: "worker", min: 3 },
            { kind: "connection", from: "stream", to: "worker", every: true },
            { kind: "runs" },
            { kind: "runFor", seconds: 10 },
            { kind: "nodeMetric", type: "stream", metric: "oldestJobAgeMs", below: 1000 },
          ],
        },
        feedback: `Each reader now has two partitions and a core for each, and the stream keeps up: no payment waits more than a fraction of a second. Press **Check solution**.`,
        example: paymentEvents(8, 4),
      },
    },
  ],
});
