import { ProblemSchema } from "@sdi/schema";
import { balanced } from "../foundations-designs";
import { server, steady } from "../parts";

export const ROUND_ROBIN = ProblemSchema.parse({
  id: "found-04-round-robin",
  version: 1,
  title: "Round robin isn't fair",
  track: "foundations",
  difficulty: 3,
  concepts: ["load-balancing", "least-connections"],
  lessons: ["lesson-03-load-balancing"],
  unlockedComponents: ["load_balancer"],
  story: `Your team inherited two servers of different sizes: an old 2-core machine and a newer 6-core one. They have 8 cores between them, more than enough for 2,000 requests per second, yet about 8% of requests fail.

The servers are what they are, and the budget is spent, so you cannot add or resize machines. Get the error rate under 0.1% and the p99 latency under 20 ms. The check also runs with 10% more traffic.`,
  startingDesign: balanced(2000, [server("small", 2), server("large", 6)]),
  locks: [{ node: "users" }, { node: "small" }, { node: "large" }],
  visibleScenario: steady("Today's traffic"),
  hiddenScenarios: [steady("10% more traffic", 2200)],
  targets: [
    { metric: "errorRate", max: 0.001 },
    { metric: "latencyP99Ms", max: 20 },
    { metric: "monthlyCost", max: 270 },
  ],
  hints: [
    "Press play. Which server is in trouble, and how much traffic does each one get?",
    "Round robin gives every server the same share, whatever its size.",
    "Select the load balancer and look at its algorithm.",
  ],
  referenceSolutions: [balanced(2000, [server("small", 2), server("large", 6)], "least_connections")],
  debrief: `[[roundRobin|Round robin]] sends each server the next request in turn, so both servers got half the traffic. Half was more than the small server could finish, while the large one sat mostly idle.

[[leastConnections|Least connections]] sends each request to the server with the fewest requests in progress. A server that falls behind builds up requests in progress, so it automatically gets fewer new ones. Real load balancers offer the same choice, plus weighted versions that also account for each server's size.`,
  guide: [
    {
      title: "Find out what is wrong",
      body: `Before changing anything, see where the problem is. Press play and look at each component and at the tiles under the canvas.`,
      task: {
        instruction: "Press play and let the simulation run for a few seconds.",
        done: { kind: "runFor", seconds: 5 },
        feedback: `The small server is at 100% and turns requests away, while the large one is under 40% busy. [[roundRobin|Round robin]] gives each server half the traffic, 1,000 requests per second, but the small server can finish only about 840.`,
      },
    },
    {
      title: "Share by how busy, not in turn",
      body: `A load balancer can also pick the server with the fewest requests in progress: [[leastConnections|least connections]]. A server that falls behind has more requests in progress, so it gets fewer new ones.`,
      task: {
        instruction: "Select the load balancer and change its algorithm to least connections.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "load_balancer", field: "algorithm", equals: "least_connections" },
            { kind: "metric", metric: "errorRate", below: 0.001 },
          ],
        },
        feedback: `The small server still works hard, but it now gets only about as many requests as it can finish, and the large one takes the rest. The errors are gone without spending anything. Press **Check solution**.`,
        example: balanced(2000, [server("small", 2), server("large", 6)], "least_connections"),
      },
    },
  ],
});
