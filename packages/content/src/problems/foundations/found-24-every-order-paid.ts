import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, edge, peak, server } from "../parts";

/**
 * A shop that charges each order through a payment provider that takes about 360 ms, accepts 100 calls a
 * second and fails one in ten. Without `queued`, the server calls it while the customer waits; with it,
 * the server queues the charge and a worker makes the call, with the queue's retries.
 */
const orderPayments = (rate: number, queued?: { workerCores: number; retries: number }) =>
  design(
    [
      { ...clients(rate), writeShare: 0 },
      server("api", 4),
      ...(queued
        ? [
            { id: "orders", type: "queue" as const, maxDepth: 100_000, retries: queued.retries },
            {
              id: "worker-1",
              type: "worker" as const,
              cores: queued.workerCores,
              serviceTime: { kind: "lognormal" as const, medianMs: 5, p99Ms: 15 },
            },
          ]
        : []),
      {
        id: "payments",
        type: "external_service" as const,
        responseTime: { kind: "lognormal" as const, medianMs: 300, p99Ms: 1200 },
        rateLimitPerSecond: 100,
        failureShare: 0.1,
      },
    ],
    [
      edge("users", "api"),
      ...(queued
        ? [edge("api", "orders"), edge("orders", "worker-1"), edge("worker-1", "payments")]
        : [edge("api", "payments")]),
    ],
  );

export const EVERY_ORDER_PAID = ProblemSchema.parse({
  id: "found-24-every-order-paid",
  version: 1,
  title: "Every order gets paid",
  track: "foundations",
  difficulty: 7,
  concepts: ["external-services", "background-work", "retries", "rate-limits", "load-leveling"],
  lessons: ["lesson-41-backpressure", "lesson-10-background-work"],
  unlockedComponents: ["queue", "worker"],
  story: `Your shop charges each order through a payment provider, a service run by another company, while the customer waits. The provider is not great: it fails one call in ten, accepts at most 100 a second, and takes a third of a second or more. Normally 50 orders arrive a second. When a sale starts, 250 a second do, for 10 seconds.

Customers must get their answer fast, p99 under 50 ms, with under 0.1% errors. Telling them "order received, we will confirm the payment" is fine, as long as fewer than 5 in 1,000 payments are given up and none waits more than a minute to be tried, retries included. Spend at most $1,250 a month. The check plays the start of a sale, and one with 10% more orders; the traffic slider lets you try it.`,
  startingDesign: orderPayments(50),
  locks: [
    { node: "users", fields: ["dataItems", "popularitySkew", "writeShare"] },
    { node: "api" },
    { node: "payments", fields: ["rateLimitPerSecond", "failureShare", "onFailure"] },
  ],
  visibleScenario: peak("The sale starts", 250, 10, 50, 180),
  hiddenScenarios: [peak("10% more orders", 275, 10, 50, 180)],
  targets: [
    { metric: "errorRate", max: 0.001 },
    { metric: "latencyP99Ms", max: 50 },
    { metric: "jobErrorRate", max: 0.005 },
    { metric: "jobWaitMs", max: 60_000 },
    { metric: "monthlyCost", max: 1250 },
  ],
  hints: [
    "The customer waits for the provider. What if the server only wrote down that the order must be paid?",
    "One call in ten fails. How many fail twice in a row? Three times? Look at the queue's settings.",
    "Too many workers push the sale onto the provider, which refuses the extra calls. Each core makes about 2.7 calls a second: how many stay just under 100?",
  ],
  referenceSolutions: [
    orderPayments(50, { workerCores: 34, retries: 3 }),
    orderPayments(50, { workerCores: 34, retries: 2 }),
  ],
  debrief: `Three problems, and one queue that helps with all of them. The customer no longer waits for a slow provider, because the server only records the work. A failed call is not a lost payment, because the job is tried again: with three retries, only one in 10,000 fails every time. And the sale does not reach the provider all at once, because the workers can only make so many calls at a time, and the rest wait where nothing is lost.

The parts depend on each other. With too many workers, the provider refuses calls by the hundred, and the retries are used up on refusals instead of real failures. With too few, the retries add to a backlog that is already late.

Two things a real shop needs are not simulated. A call can succeed and its answer get lost, and the retry then charges the customer again, unless every try carries the same [[idempotency|idempotency key]]. And a payment that fails every try must not vanish: it goes to a [[deadLetterQueue|dead-letter queue]], where someone sees it, and the customer is told.`,
  guide: [
    {
      title: "Find out what hurts",
      body: `Even on a quiet day, customers see the provider's troubles directly.`,
      task: {
        instruction: "Press play and watch the error rate and latency.",
        done: { kind: "metric", metric: "errorRate", above: 0.05 },
        feedback: `One order in ten fails, and the slowest customers wait over a second. Every weakness of the provider is now a weakness of the shop.`,
      },
    },
    {
      title: "Write it down, pay later",
      body: `The server can put each charge on a queue and answer at once. A worker then makes the call.`,
      task: {
        instruction:
          "Add a queue and a worker, and give the worker 34 cores. Connect api to the queue, the queue to the worker, and the worker to payments; remove the connection from api to payments.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connection", from: "server", to: "queue" },
            { kind: "connection", from: "queue", to: "worker" },
            { kind: "connection", from: "worker", to: "external_service", every: true },
            { kind: "metric", metric: "errorRate", below: 0.001 },
            { kind: "metric", metric: "latencyP99Ms", below: 50 },
          ],
        },
        feedback: `Customers get an answer in milliseconds, and no request fails. But look at the worker: one payment in ten still fails, and now nobody notices.`,
        example: orderPayments(50, { workerCores: 34, retries: 0 }),
      },
    },
    {
      title: "Try again",
      body: `A failed payment can go back to the queue and be tried again a little later.`,
      task: {
        instruction: "Select the queue and set its retries to 3.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "queue", field: "retries", atLeast: 2 },
            { kind: "metric", metric: "jobErrorRate", below: 0.02 },
          ],
        },
        feedback: `A payment is now lost only when it fails four times in a row, about one in 10,000.`,
        example: orderPayments(50, { workerCores: 34, retries: 3 }),
      },
    },
    {
      title: "Why 34 cores?",
      body: `A core is held for about 0.36 seconds per call, so it makes about 2.7 calls a second, and 34 make about 93. During a sale the rest of the orders wait in the queue.`,
      question: {
        prompt: "What would 64 cores do when a sale starts?",
        options: [
          {
            text: "Push the sale onto the provider, which refuses all above 100 calls a second.",
            correct: true,
            explanation:
              "A refused call fails at once and frees its core for the next one, so the worker keeps up with all 250 orders a second and the queue holds back nothing. Press **Check solution** with 34, then try 64 to see the difference.",
          },
          {
            text: "Finish the payments of the sale in about half of the time that 34 cores take.",
            correct: false,
            explanation:
              "The provider decides the speed: it accepts 100 calls a second, however many are made.",
          },
          {
            text: "Nothing different from now, except that the workers would cost twice as much.",
            correct: false,
            explanation:
              "That holds on a quiet day, when the cores above those in use sit idle. In a sale they all make calls.",
          },
        ],
      },
    },
  ],
});
