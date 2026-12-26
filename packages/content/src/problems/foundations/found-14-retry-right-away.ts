import { ProblemSchema } from "@sdi/schema";
import { balanced } from "../foundations-designs";
import { peak, server } from "../parts";

/**
 * A mobile app's users at 1,500 requests a second, behind a load balancer with two 4-core servers.
 * The app retries a failed request `retries` times, with the given wait and backoff.
 */
const mobileApp = (
  rate: number,
  retries: number,
  retryDelayMs: number,
  retryBackoff: "fixed" | "exponential" | "exponential_with_jitter",
) => {
  const app = balanced(rate, [server("api-1", 4), server("api-2", 4)]);
  return {
    ...app,
    nodes: app.nodes.map((node) =>
      (node as { id: string }).id === "users"
        ? { ...node, writeShare: 0, retries, retryDelayMs, retryBackoff }
        : node,
    ),
  };
};

export const RETRY_RIGHT_AWAY = ProblemSchema.parse({
  id: "found-14-retry-right-away",
  version: 1,
  title: "Retry right away",
  track: "foundations",
  difficulty: 4,
  concepts: ["retries", "exponential-backoff", "jitter", "overload"],
  lessons: ["lesson-14-retries"],
  unlockedComponents: ["server", "load_balancer"],
  story: `Your mobile app sends 1,500 requests a second to two servers, which are about half busy. When a push notification goes out, everyone opens the app at once: for one second, 6,000 requests arrive. About 3% of the minute's requests fail, all in that second, though the app already tries each failed request three more times.

The app retries right away, 10 ms after a failure. Change how it retries so that under 0.1% of requests fail, for at most $300 a month. The check also runs with 10% more traffic.`,
  startingDesign: mobileApp(1500, 3, 10, "fixed"),
  locks: [{ node: "users", fields: ["dataItems", "popularitySkew", "writeShare"] }],
  visibleScenario: peak("Push notification", 6000, 1, 1500),
  hiddenScenarios: [peak("Push notification, 10% more traffic", 6600, 1, 1650)],
  targets: [
    { metric: "errorRate", max: 0.001 },
    { metric: "monthlyCost", max: 300 },
  ],
  hints: [
    "During the busy second, the servers are full. What happens to a request tried again 10 ms later?",
    "The servers have spare room again right after the busy second. How long would a retry have to wait to land there?",
    "Select the users and look at the retry settings. How far apart could three retries be spread?",
  ],
  referenceSolutions: [
    mobileApp(1500, 3, 500, "exponential"),
    mobileApp(1500, 3, 1000, "exponential_with_jitter"),
    mobileApp(1500, 4, 500, "exponential_with_jitter"),
  ],
  debrief: `A [[retry]] only helps if it arrives when the server has room. Retrying 10 ms after a failure, in the middle of a busy second, meets the same full servers: all three retries fail, and each one adds another request to the overload. The app sent up to four times the traffic and saved almost nobody.

[[exponentialBackoff|Exponential backoff]] waits longer before each try, here half a second, then one, then two. The busy second is over by then, and the servers, about half busy normally, have room to answer the retries. The price is latency: a request that needed retries took seconds, which is why the check had no latency target this time.

[[jitter|Jitter]] makes each wait random. It matters most when many clients fail at the same instant, for example when a server restarts: without it, they all come back at the same moment and fail again together. Here the failures were spread across the busy second anyway, so plain backoff already spread the retries. Real clients usually also cap retries with a [[retryBudget|retry budget]], so that during a long outage they stop adding load, and only retry requests that are safe to repeat ([[idempotency]]).`,
  guide: [
    {
      title: "Retries that change nothing",
      body: `The practice run keeps the traffic steady, so the busy second only happens when you press **Check solution**. Look at the app's settings first.`,
      task: {
        instruction: "Select the users and find the Retries, Retry delay and Backoff settings.",
        done: { kind: "runFor", seconds: 3 },
        feedback: `Three retries, 10 ms apart. During the busy second the servers are full for the whole second, so a request that fails is tried again three times within 30 ms, and fails every time.`,
      },
    },
    {
      title: "Wait out the busy second",
      body: `The servers are about half busy normally, so they have room right after the spike. A retry that waits long enough lands there. [[exponentialBackoff|Exponential backoff]] doubles the wait each time: half a second, one second, two seconds.`,
      task: {
        instruction: "Set the retry delay to 500 ms and the backoff to Exponential.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "clients", field: "retryDelayMs", atLeast: 300 },
            { kind: "setting", type: "clients", field: "retryBackoff", equals: "exponential" },
          ],
        },
        feedback: `The retries now arrive after the busy second, spread over a few seconds of spare room. Press **Check solution** to replay the push notification.`,
        example: mobileApp(1500, 3, 500, "exponential"),
      },
    },
    {
      title: "When retries make things worse",
      body: `Here the servers had room after the spike. That is not always so.`,
      question: {
        prompt:
          "A database is down for a minute and every app retries with backoff. What else limits the harm?",
        options: [
          {
            text: "A retry budget: once retries pass a share of the traffic, failures return at once.",
            correct: true,
            explanation:
              "During a long outage, every retry fails anyway. A retry budget caps the extra load, so the database is not met by a wave of retries when it comes back.",
          },
          {
            text: "More retries for each request, so that it has more chances to get through.",
            correct: false,
            explanation:
              "Every retry during the outage fails and adds load. More retries multiply the traffic just when the system is weakest.",
          },
          {
            text: "A shorter delay between retries, so that requests succeed as soon as it is back.",
            correct: false,
            explanation:
              "Shorter waits pack more retries into the outage and bring them back together, which can knock the database over again as it recovers.",
          },
        ],
      },
    },
  ],
});
