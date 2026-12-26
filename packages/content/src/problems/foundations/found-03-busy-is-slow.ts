import { ProblemSchema } from "@sdi/schema";
import { balanced } from "../foundations-designs";
import { server, steady } from "../parts";

export const BUSY_IS_SLOW = ProblemSchema.parse({
  id: "found-03-busy-is-slow",
  version: 1,
  title: "Why is p99 so bad at 85% busy?",
  track: "foundations",
  difficulty: 2,
  concepts: ["utilization", "queueing", "latency-percentiles"],
  lessons: ["lesson-02-latency", "lesson-08-queues"],
  unlockedComponents: ["server", "load_balancer"],
  story: `Your two servers are about 85% busy. Nothing is failing, and there seems to be spare room, yet the slowest 1% of requests take noticeably longer than a request needs to be processed.

Bring the [[p99]] latency under 10 ms, with no errors and a budget of $400 a month. The check also runs with about 5% more traffic.`,
  startingDesign: balanced(2850, [server("api-1", 4), server("api-2", 4)]),
  locks: [{ node: "users" }],
  visibleScenario: steady("Today's traffic"),
  hiddenScenarios: [steady("5% more traffic", 3000)],
  targets: [
    { metric: "latencyP99Ms", max: 10 },
    { metric: "errorRate", max: 0.001 },
    { metric: "monthlyCost", max: 400 },
  ],
  hints: [
    "Open the charts and compare [[latency]] with how busy the servers are ([[utilization]]).",
    "At 85% busy, how often does a new request find every core taken?",
    "Lower the load on each server: more servers, or more cores per server.",
  ],
  referenceSolutions: [
    balanced(2850, [server("api-1", 4), server("api-2", 4), server("api-3", 4)]),
    balanced(2850, [server("api-1", 5), server("api-2", 5)]),
  ],
  debrief: `Requests do not arrive evenly; they come in random clumps. The busier a server is, the more often a clump finds every core taken, and those requests wait. Waiting grows slowly at first and then very quickly as a server approaches full, which is why latency suffers long before 100%.

That is why real services plan for headroom and usually aim to keep servers well below full during normal traffic. The cost of that headroom is the price of fast, predictable responses.`,
  guide: [
    {
      title: "Find out what is wrong",
      body: `Before changing anything, see where the problem is. Press play and look at each component and at the tiles under the canvas.`,
      task: {
        instruction: "Press play and let the simulation run for a few seconds.",
        done: { kind: "runFor", seconds: 5 },
        feedback: `Both servers are about 85% busy and the p99 is just over 10 ms, while a typical request (the [[p50]]) takes about 3 ms. Nothing fails, but the slowest requests spend more time waiting than being processed.`,
      },
    },
    {
      title: "Make room",
      body: `Waiting grows quickly as a server gets close to full. To bring the p99 down, make each server less busy: add a server, or add cores. Both fit the $400 budget; this walkthrough adds a server.`,
      task: {
        instruction: "Add a third server and connect the load balancer to it.",
        done: {
          kind: "all",
          conditions: [
            { kind: "node", type: "server", min: 3 },
            { kind: "metric", metric: "latencyP99Ms", below: 10 },
            { kind: "metric", metric: "errorRate", below: 0.001 },
          ],
        },
        feedback: `Each server is now under 60% busy and the p99 is about 8 ms, close to what processing alone takes. That headroom costs $120 a month more, $380 in total. Press **Check solution**.`,
        example: balanced(2850, [server("api-1", 4), server("api-2", 4), server("api-3", 4)]),
      },
    },
  ],
});
