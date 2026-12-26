import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, edge, loadBalancer, server, steady } from "../parts";

/**
 * Apps that give up after 300 ms and retry twice, sending `rate` requests a second through a load
 * balancer to two 4-core servers (about 3,300 a second together), each queueing up to `queueCapacity`.
 */
const impatientApps = (rate: number, queueCapacity: number) =>
  design(
    [
      { ...clients(rate), writeShare: 0, timeoutMs: 300, retries: 2 },
      loadBalancer(),
      { ...server("api-1", 4), queueCapacity },
      { ...server("api-2", 4), queueCapacity },
    ],
    [edge("users", "lb"), edge("lb", "api-1"), edge("lb", "api-2")],
  );

export const BUSY_DOING_NOTHING = ProblemSchema.parse({
  id: "found-19-busy-doing-nothing",
  version: 1,
  title: "Busy doing nothing",
  track: "foundations",
  difficulty: 4,
  concepts: ["timeouts", "retries", "queues", "load-shedding"],
  lessons: ["lesson-25-timeouts-and-breakers", "lesson-14-retries"],
  unlockedComponents: ["server"],
  story: `Traffic has crept up to 3,500 requests a second, a little more than your two servers can finish. Their apps give up on a request after 300 ms and try again, twice. The servers are completely busy, yet almost every request fails.

There is no budget for another server. Get errors under 12% and the p99 under 400 ms, for at most $300 a month. The check also runs with about 6% more traffic.`,
  startingDesign: impatientApps(3500, 1000),
  locks: [
    {
      node: "users",
      fields: [
        "requestsPerSecond",
        "dataItems",
        "popularitySkew",
        "writeShare",
        "timeoutMs",
        "retries",
        "retryDelayMs",
        "retryBackoff",
      ],
    },
  ],
  visibleScenario: steady("Today's traffic"),
  hiddenScenarios: [steady("About 6% more traffic", 3700)],
  targets: [
    { metric: "errorRate", max: 0.12 },
    { metric: "latencyP99Ms", max: 400 },
    { metric: "monthlyCost", max: 300 },
  ],
  hints: [
    "Select a server while it runs. How long does a request wait in its queue, compared with how long the app waits?",
    "A request still in the queue when its app gives up is work done for nobody, and its retry joins the queue too.",
    "How many waiting requests can a server finish within 300 ms? Make the queue no longer than that.",
  ],
  referenceSolutions: [impatientApps(3500, 100), impatientApps(3500, 50)],
  debrief: `The servers never stopped working: they finished about 3,300 requests a second the whole time. But with up to 1,000 requests waiting in each queue, a request waited far longer than the 300 ms its app was willing to wait. By the time a server got to it, the app had given up and sent a retry, which joined the back of the same queue. The servers spent all their time on answers nobody was waiting for: busy, and useless.

A shorter queue fixes it. A server finishes about 1,650 requests a second, so a queue of 100 empties in about 60 ms, well inside the [[timeout]]. Requests that do not fit are refused at once, and their retries a moment later mostly get in. About 5% still fail today, the share of traffic the servers truly cannot finish, instead of nearly all of it.

The rule generalizes: never let work wait longer than its caller will. Some systems go further and drop a request whose caller has already given up, by passing the deadline along with it.`,
  guide: [
    {
      title: "Busy, and failing",
      body: `First see how the servers can be full while almost nothing succeeds.`,
      task: {
        instruction: "Press play and select a server.",
        done: { kind: "metric", metric: "errorRate", above: 0.5 },
        feedback: `Both servers finish about 1,650 requests a second each, yet nearly every request times out: each waits in a long queue past the 300 ms its app allows, so its answer arrives after the app has moved on.`,
      },
    },
    {
      title: "Queues the app will wait for",
      body: `A server finishes about 1,650 requests a second, so a queue of 100 takes about 60 ms to work through.`,
      task: {
        instruction: "Set both servers' queue size to 100.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "server", field: "queueCapacity", atMost: 100 },
            { kind: "metric", metric: "errorRate", below: 0.12 },
          ],
        },
        feedback: `Now requests wait at most about 60 ms, and only the share the servers truly cannot finish fails. Press **Check solution** to replay today's traffic and a little more.`,
        example: impatientApps(3500, 100),
      },
    },
  ],
});
