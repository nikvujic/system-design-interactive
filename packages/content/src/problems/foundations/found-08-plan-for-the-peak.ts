import { ProblemSchema } from "@sdi/schema";
import { balanced, single } from "../foundations-designs";
import { peak, server } from "../parts";

export const PLAN_FOR_THE_PEAK = ProblemSchema.parse({
  id: "found-08-plan-for-the-peak",
  version: 1,
  title: "Plan for the peak",
  track: "foundations",
  difficulty: 3,
  concepts: ["peak-traffic", "capacity-planning", "queues"],
  lessons: ["lesson-08-queues", "lesson-18-estimates"],
  unlockedComponents: ["server", "load_balancer"],
  story: `Your app runs on one 4-core server, about 1,200 requests per second on an ordinary day, and the server copes easily. But every hour a notification goes out to all users, and for a few seconds traffic jumps to about 2,000 requests per second.

Keep the error rate under 0.1% and the [[p99]] under 25 ms through the whole hour, peaks included, for at most $220 a month. The check replays a 4-second peak at 2,000 requests per second, and a longer 6-second one at 2,200. The traffic slider lets you try the peak in the practice run.`,
  startingDesign: single(1200, 4),
  locks: [{ node: "users", fields: ["dataItems", "popularitySkew", "writeShare"] }],
  visibleScenario: peak("Hourly peak", 2000, 4),
  hiddenScenarios: [peak("A longer, higher peak", 2200, 6)],
  targets: [
    { metric: "errorRate", max: 0.001 },
    { metric: "latencyP99Ms", max: 25 },
    { metric: "monthlyCost", max: 220 },
  ],
  hints: [
    "Drag the traffic slider to 2,000 requests per second. What happens to the server?",
    "A bigger queue could hold the extra requests until the peak passes. How long would they wait?",
    "The server needs enough capacity for the peak, not for the average.",
  ],
  referenceSolutions: [single(1200, 6), balanced(1200, [server("api-1", 3), server("api-2", 3)])],
  debrief: `On an average day the server had plenty of room, but capacity has to match the busiest moments, not the average ones. During the peak, requests arrived faster than 4 cores could finish them, the [[queue]] filled within a second, and the rest failed.

A much bigger queue would have kept every request, but the ones that arrived during the peak would have waited most of a second, which ruins the p99. The design that works keeps spare capacity for most of the hour. Real systems also add machines automatically when traffic rises, but a new machine takes minutes to start, far longer than a spike of a few seconds, so short peaks still need capacity that is already running.`,
  guide: [
    {
      title: "An ordinary moment",
      body: `Start with what most of the hour looks like.`,
      task: {
        instruction: "Press play and let the simulation run for a few seconds.",
        done: { kind: "runFor", seconds: 5 },
        feedback: `At 1,200 requests per second the server is about 72% busy, nothing fails, and the p99 is around 10 ms. Judged by an ordinary moment, this design is fine.`,
      },
    },
    {
      title: "The peak",
      body: `Now try the moment that matters: the hourly peak.`,
      task: {
        instruction: "Drag the traffic slider under the canvas to 2,000 requests per second and watch.",
        done: { kind: "metric", metric: "errorRate", above: 0.01 },
        feedback: `The server can finish about 1,670 requests a second, so at 2,000 it falls behind at once: the queue fills within a second and requests start failing. In the real peak this lasts only a few seconds, but that is enough to miss the targets.`,
        example: single(2000, 4),
      },
    },
    {
      title: "Why not a bigger queue?",
      body: `A queue big enough to hold every extra request would mean no errors. But the requests that arrive during the peak would wait behind all the others, most of a second in the 4-second peak and over a second in the longer one. The p99 of the whole hour would be far over 25 ms. The [[queue]] lesson shows this in more detail.`,
    },
    {
      title: "Size for the peak",
      body: `The server needs to keep up with the peak itself: 2,200 requests a second in the longer one, which is a little over 5 cores of work. Leave some room on top, or the slowest requests will still wait.`,
      task: {
        instruction:
          "Give the server 6 cores: enough for the longer peak at 2,200 with a little room. The errors stop at 2,000 requests per second.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "server", field: "cores", atLeast: 6 },
            { kind: "metric", metric: "errorRate", below: 0.001 },
          ],
        },
        feedback: `With 6 cores the server is about 80% busy at the peak and under half busy for the rest of the hour. That idle capacity is the price of getting through the peak, for $180 a month. Press **Check solution**; it replays the peaks whatever the slider shows.`,
        example: single(2000, 6),
      },
    },
  ],
});
