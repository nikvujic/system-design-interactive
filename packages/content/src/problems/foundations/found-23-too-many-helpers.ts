import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, edge, peak, server } from "../parts";

/**
 * A shop that queues an email for every order; workers with `workerCores` cores each hand them to an
 * email provider that takes about 190 ms an email and accepts at most 100 a second.
 */
const orderEmails = (workerCores: number[]) => {
  const ids = workerCores.map((_, i) => `worker-${i + 1}`);
  return design(
    [
      { ...clients(60), writeShare: 0 },
      server("api", 4),
      { id: "emails", type: "queue" as const, maxDepth: 100_000 },
      ...ids.map((id, i) => ({
        id,
        type: "worker" as const,
        cores: workerCores[i]!,
        serviceTime: { kind: "lognormal" as const, medianMs: 10, p99Ms: 30 },
      })),
      {
        id: "provider",
        type: "external_service" as const,
        responseTime: { kind: "lognormal" as const, medianMs: 180, p99Ms: 400 },
        rateLimitPerSecond: 100,
      },
    ],
    [
      edge("users", "api"),
      edge("api", "emails"),
      ...ids.flatMap((id) => [edge("emails", id), edge(id, "provider")]),
    ],
  );
};

export const TOO_MANY_HELPERS = ProblemSchema.parse({
  id: "found-23-too-many-helpers",
  version: 1,
  title: "Too many helpers",
  track: "foundations",
  difficulty: 5,
  concepts: ["external-services", "rate-limits", "background-work", "load-leveling"],
  lessons: ["lesson-10-background-work", "lesson-21-rate-limiting"],
  unlockedComponents: ["worker"],
  story: `Your shop sends a confirmation email for every order, normally 60 a second. The server puts each email on a queue, and a worker hands them to an email provider, a service run by another company, one per core at a time. After the last sale, when orders jumped to 300 a second for 10 seconds, hundreds of customers never got their email.

The provider accepts at most 100 emails a second and refuses the rest, and a refused email is lost. Lose fewer than 1 in 1,000, with no email waiting more than 30 seconds, for at most $800 a month. The check plays that sale again, and one with 10% more orders; the traffic slider lets you try it.`,
  startingDesign: orderEmails([64]),
  locks: [
    { node: "users", fields: ["dataItems", "popularitySkew", "writeShare"] },
    { node: "api" },
    { node: "emails" },
    { node: "provider", fields: ["rateLimitPerSecond", "failureShare", "timeoutMs", "onFailure"] },
  ],
  visibleScenario: peak("The sale", 300, 10, 60, 120),
  hiddenScenarios: [peak("10% more orders", 330, 10, 60, 120)],
  targets: [
    { metric: "jobErrorRate", max: 0.001 },
    { metric: "jobWaitMs", max: 30_000 },
    { metric: "monthlyCost", max: 800 },
  ],
  hints: [
    "Raise the traffic to 300 for a few seconds and watch the provider's card. Who turns the emails away?",
    "The queue could hold the rush, but it stays nearly empty. Why?",
    "Each core sends one email about every 0.2 seconds. How many cores together send just under 100 a second?",
  ],
  referenceSolutions: [orderEmails([18]), orderEmails([9, 9])],
  debrief: `More workers usually means more done. Not here: the slowest part is a service you do not control, and it refuses whatever comes too fast. With 64 cores the worker emptied the queue at once and pushed the whole rush onto the provider, which threw two thirds of it away.

With about 18 cores, the worker cannot send faster than the provider accepts, so the rush stays where nothing is lost: in the [[queue]]. The last email goes out about 25 seconds later, which nobody minds. The number follows from [[littlesLaw|Little's law]]: emails a second = emails being sent at once / time each takes.

Limiting how many calls run at once works as long as the provider's speed is steady. If it suddenly answers twice as fast, the same workers send twice as many, so real systems also count calls per second on their own side ([[rateLimiting|rate limiting]]), and put a refused email back on the queue to try again later instead of dropping it. This problem fixes the queue's settings; in the Sandbox you can give it retries and see.`,
  guide: [
    {
      title: "Find where emails are lost",
      body: `On a normal day everything works. Press play, then drag the traffic slider to 300, as in the sale.`,
      task: {
        instruction: "Press play, then raise the traffic to 300 and watch the provider.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "clients", field: "requestsPerSecond", atLeast: 250 },
            { kind: "metric", metric: "jobErrorRate", above: 0.2 },
          ],
        },
        feedback: `The queue is nearly empty, because the worker takes every email at once and sends it on. The provider accepts 100 a second and refuses the rest. Those emails are gone.`,
        example: {
          ...orderEmails([64]),
          nodes: orderEmails([64]).nodes.map((node) =>
            (node as { id: string }).id === "users" ? { ...node, requestsPerSecond: 300 } : node,
          ),
        },
      },
    },
    {
      title: "How fast does the worker send?",
      body: `Preparing an email and waiting for the provider keeps a core for about 0.2 seconds, so each core sends about 5 a second.`,
      question: {
        prompt: "How many cores keep the worker just below 100 emails a second?",
        options: [
          {
            text: "About 18",
            correct: true,
            explanation:
              "18 cores at about 4.7 a second each send some 85 a second: below the limit, and still above the 60 of a normal day.",
          },
          {
            text: "About 10",
            correct: false,
            explanation:
              "Ten cores send fewer than 50 a second, less than the 60 that arrive on a normal day, so the queue would grow forever.",
          },
          {
            text: "About 64",
            correct: false,
            explanation:
              "That is what you have now: up to 300 a second, of which the provider refuses two thirds.",
          },
        ],
      },
    },
    {
      title: "Let the queue hold the rush",
      body: `With fewer cores the worker falls behind during the sale, on purpose. The emails wait in the queue, where they are safe.`,
      task: {
        instruction: "Select the worker and give it 18 cores. Set the traffic back to 60 if you raised it.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "worker", field: "cores", atLeast: 17, atMost: 20 },
            { kind: "setting", type: "clients", field: "requestsPerSecond", atMost: 80 },
            { kind: "metric", metric: "jobErrorRate", below: 0.001 },
          ],
        },
        feedback: `Nothing is refused now, even in a rush: try the slider again and watch the queue fill and drain. Press **Check solution**.`,
        example: orderEmails([18]),
      },
    },
  ],
});
