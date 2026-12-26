import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, database, edge, loadBalancer, server } from "../parts";

/**
 * A shop to run failure drills on: shoppers -> lb -> two servers -> database and reviews, and buyers -> checkout ->
 * database and mailer. With `senders`, a worker with that many cores sends the mails from a queue.
 */
const drillShop = (
  options: { checks?: object; reviews?: object; senders?: number; mails?: object; mailer?: object } = {},
) => {
  const { senders } = options;
  const shop = (id: string, cores: number) => ({
    ...server(id, cores),
    queueCapacity: 50,
    maxInProgress: 100,
    serviceTime: { kind: "lognormal" as const, medianMs: 3, p99Ms: 12 },
  });
  return design(
    [
      { ...clients(600), id: "shoppers", writeShare: 0 },
      { ...clients(20), id: "buyers", writeShare: 1 },
      { ...loadBalancer(), ...options.checks },
      shop("shop-1", 4),
      shop("shop-2", 4),
      shop("checkout", 2),
      { ...database(2), maxConnections: 200 },
      {
        id: "reviews",
        type: "external_service" as const,
        responseTime: { kind: "lognormal" as const, medianMs: 50, p99Ms: 150 },
        ...options.reviews,
      },
      ...(senders
        ? [
            { id: "mails", type: "queue" as const, maxDepth: 10_000, ...options.mails },
            {
              id: "sender",
              type: "worker" as const,
              cores: senders,
              serviceTime: { kind: "lognormal" as const, medianMs: 2, p99Ms: 8 },
            },
          ]
        : []),
      {
        id: "mailer",
        type: "external_service" as const,
        responseTime: { kind: "lognormal" as const, medianMs: 200, p99Ms: 800 },
        ...options.mailer,
      },
    ],
    [
      edge("shoppers", "lb"),
      edge("lb", "shop-1"),
      edge("lb", "shop-2"),
      edge("shop-1", "db"),
      edge("shop-2", "db"),
      edge("shop-1", "reviews"),
      edge("shop-2", "reviews"),
      edge("buyers", "checkout"),
      edge("checkout", "db"),
      ...(senders
        ? [edge("checkout", "mails"), edge("mails", "sender"), edge("sender", "mailer")]
        : [edge("checkout", "mailer")]),
    ],
  );
};

/** Health checks every second, and reviews that pages wait 200 ms for, go without, and stop asking for. */
const CHECKED = { healthCheckIntervalMs: 1000, unhealthyAfter: 2 };
const SPARED = { timeoutMs: 200, onFailure: "go_without" as const, breakerFailures: 20 };

/** Three drills in turn, half a minute each: a server crashes, the reviews answer slowly, the mailer is down. */
const drillsInTurn = {
  name: "Three drills in turn",
  durationSeconds: 200,
  warmupSeconds: 10,
  outages: [
    { node: "shop-1", atSeconds: 30.5, durationSeconds: 30 },
    { node: "reviews", atSeconds: 80, durationSeconds: 30, slowerBy: 30 },
    { node: "mailer", atSeconds: 130, durationSeconds: 30 },
  ],
};

const twoAtOnce = {
  name: "A crash while reviews are slow",
  durationSeconds: 200,
  warmupSeconds: 10,
  outages: [
    { node: "reviews", atSeconds: 60, durationSeconds: 30, slowerBy: 30 },
    { node: "shop-1", atSeconds: 65.5, durationSeconds: 20 },
  ],
};

export const THREE_DRILLS = ProblemSchema.parse({
  id: "found-46-three-drills",
  version: 1,
  title: "Three drills and an open shop",
  track: "foundations",
  difficulty: 8,
  concepts: [
    "failure-drills",
    "health-checks",
    "circuit-breakers",
    "graceful-degradation",
    "background-work",
  ],
  lessons: ["lesson-89-load-tests-and-drills", "lesson-25-timeouts-and-breakers", "lesson-45-bulkheads"],
  unlockedComponents: ["queue", "worker"],
  story: `Your shop has never had a real outage, so nobody knows what one would do. Next week there will be drills, half a minute each: the server **shop-1** crashes, the **reviews** service answers 30 times slower, and the **mailer**, which sends the order confirmations, goes down. The shop stays open meanwhile.

Over the whole run, keep errors under 0.7% and the p99 under 250 ms. At most 25% of the pages may go without reviews. Every buyer gets a confirmation: it may come late, by no more than a minute, but fewer than 1% may be lost.

The check plays the three drills in turn. Then it plays the harder case, in which shop-1 crashes while the reviews are slow.

The servers and the database stay as they are. You can change the load balancer, how the shop treats its calls, and the way to the mailer. Each component's Inspect tab lets you hold a drill of your own.`,
  startingDesign: drillShop(),
  locks: [
    { node: "shoppers" },
    { node: "buyers" },
    { node: "shop-1" },
    { node: "shop-2" },
    { node: "checkout" },
    { node: "db" },
    { node: "reviews", fields: ["rateLimitPerSecond", "failureShare"] },
    { node: "mailer", fields: ["rateLimitPerSecond", "failureShare", "onFailure"] },
  ],
  visibleScenario: drillsInTurn,
  hiddenScenarios: [twoAtOnce],
  targets: [
    { metric: "errorRate", max: 0.007 },
    { metric: "latencyP99Ms", max: 250 },
    { metric: "wentWithoutShare", max: 0.25 },
    { metric: "jobErrorRate", max: 0.01 },
    { metric: "jobWaitMs", max: 60_000 },
  ],
  hints: [
    "Hold one drill at a time and fix what it shows before you go on to the next. Who fails when shop-1 is down, and how would the load balancer know?",
    "The three parts matter differently. A page can do without reviews. A confirmation cannot be left out, but it can wait. What does each of the two allow?",
    "With both servers up, a short wait for the reviews is affordable. With one server left, 600 pages a second that wait 200 ms each need 120 places, and it has 100. How can pages avoid the wait?",
  ],
  referenceSolutions: [
    drillShop({ checks: CHECKED, reviews: SPARED, senders: 10 }),
    drillShop({
      checks: { ejectAfterErrors: 5, ejectForSeconds: 10 },
      reviews: { ...SPARED, timeoutMs: 300 },
      senders: 10,
    }),
    drillShop({ checks: CHECKED, reviews: { ...SPARED, timeoutMs: 150, breakerFailures: 10 }, senders: 8 }),
  ],
  debrief: `Three failures, and each needed another answer, because the parts are needed in different ways.

A **server** can be replaced by its twin, so the load balancer has to notice the crash and send everyone to the other one. How fast it notices decides how many requests fail. **Reviews** are nice to have, so pages stop waiting for them and go without. A **confirmation** must arrive, but not at once, so it waits in a [[messageQueue|queue]] until the mailer is back. For every part of a system, ask which of these it is: replaceable, optional, or able to wait. A part that is none of them, like the database here, is where the next money should go.

The harder case shows why passing each drill alone is not enough. A timeout of 200 ms is fine with two servers. With one, the same wait fills all of its places, and only a [[circuitBreaker|circuit breaker]] saves the pages. Real outages rarely come one at a time either, since one failure pushes load onto the parts that are left.

In a real [[failureDrill|failure drill]] you write down beforehand what you expect, start small, and have a way to stop at once. The most useful result is a wrong expectation.`,
  guide: [
    {
      title: "The first drill",
      body: `Start with the plainest failure. There are two servers, so losing one should not matter much.`,
      task: {
        instruction:
          "Press play and wait a few seconds. Then select shop-1 and, in the Inspect tab, press **Crash it**. Watch the errors.",
        done: {
          kind: "all",
          conditions: [
            { kind: "outage", node: "shop-1" },
            { kind: "metric", metric: "errorRate", above: 0.3 },
          ],
        },
        feedback: `Nearly half of all requests fail for as long as the server is down. The load balancer keeps sending every second page to a server that is not there, because nobody told it to look.`,
      },
    },
    {
      title: "Notice the crash",
      body: `With a [[healthCheck|health check]], the load balancer asks each server regularly whether it is well, and leaves out one that fails several times in a row.`,
      task: {
        instruction:
          "Select lb. Set **Health check every** to 1000 ms and **Out after failed checks** to 2. Then crash shop-1 again, if it is not down now, and wait until the errors are gone.",
        done: {
          kind: "all",
          conditions: [
            {
              kind: "setting",
              type: "load_balancer",
              field: "healthCheckIntervalMs",
              atLeast: 1,
              atMost: 1000,
            },
            { kind: "outage", node: "shop-1" },
            { kind: "metric", metric: "errorRate", below: 0.007 },
          ],
        },
        feedback: `For about two seconds pages still fail, and then shop-2 takes them all. That is most of what this drill costs, and rarer checks would make it more.`,
        example: drillShop({ checks: CHECKED }),
      },
    },
    {
      title: "Slow is worse than down",
      body: `Bring shop-1 back. The reviews service will not go down in the second drill. It will answer, only much too late, and every page waits for it.

A page without reviews is still a page. So give up on them early, and after a run of failures stop asking for a while, with a [[circuitBreaker|circuit breaker]].`,
      task: {
        instruction:
          'Select reviews. Set **Callers give up after** to 200 ms, **When a call fails** to "Go without", and **Circuit breaker after** to 20 failures. Then press **Slow it down** in its Inspect tab, and see that the shop stays up.',
        done: {
          kind: "all",
          conditions: [
            {
              kind: "setting",
              type: "external_service",
              node: "reviews",
              field: "timeoutMs",
              atLeast: 100,
              atMost: 500,
            },
            {
              kind: "setting",
              type: "external_service",
              node: "reviews",
              field: "onFailure",
              equals: "go_without",
            },
            {
              kind: "setting",
              type: "external_service",
              node: "reviews",
              field: "breakerFailures",
              atLeast: 3,
              atMost: 100,
            },
            { kind: "outage", node: "reviews", slow: true },
            { kind: "metric", metric: "errorRate", below: 0.007 },
            { kind: "metric", metric: "latencyP99Ms", below: 1200 },
          ],
        },
        feedback: `Pages lose their reviews and nothing else. After 20 failures in a row the servers stop asking, and try a single call every five seconds to see whether it is worth asking again.`,
        example: drillShop({ checks: CHECKED, reviews: SPARED }),
      },
    },
    {
      title: "Two at once",
      body: `Take the breaker away for a moment. 600 pages a second each wait 200 ms before they give up on the reviews, and each server has room for 100 open pages.`,
      question: {
        prompt: "Is the timeout enough on its own?",
        options: [
          {
            text: "With two servers yes. When one crashes at the same time, no.",
            correct: true,
            explanation:
              "600 × 0.2 = 120 pages are open at any time ([[littlesLaw|Little's law]]). Two servers have 200 places, one has 100. With the breaker, most pages do not wait at all, so one server is enough even then.",
          },
          {
            text: "Yes, with one server or two, since it limits every wait.",
            correct: false,
            explanation:
              "It limits how long a page is open, not how many are. 120 open pages do not fit in the one server that is left after a crash.",
          },
          {
            text: "No, not even with two servers, since too many pages are open.",
            correct: false,
            explanation: "The two servers have 200 places together, and 120 pages are open at any time.",
          },
        ],
      },
    },
    {
      title: "Late, but not lost",
      body: `The third drill takes the mailer down. Now the checkout waits for the mail before it tells the buyer that the order went through. Going without is no answer here, since everyone should get a confirmation. But nobody has to wait for it.`,
      task: {
        instruction:
          "Remove the connection from checkout to mailer. Connect checkout to a new queue, the queue to a new worker with 10 cores, and the worker to mailer. Then select mailer and press **Take it down**.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connection", from: "server", to: "queue", nodes: ["checkout"] },
            { kind: "connection", from: "queue", to: "worker" },
            { kind: "connection", from: "worker", to: "external_service" },
            { kind: "connectionBetween", from: "checkout", to: "mailer", exists: false },
            { kind: "runs" },
            { kind: "outage", node: "mailer" },
            { kind: "metric", metric: "errorRate", below: 0.007 },
          ],
        },
        feedback: `Buyers finish their orders as if nothing had happened, and the mails pile up in the queue. Bring the mailer back and they go out within seconds. Press **Check solution** to play all the drills.`,
        example: drillShop({ checks: CHECKED, reviews: SPARED, senders: 10 }),
      },
    },
  ],
});
