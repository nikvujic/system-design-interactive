import { ProblemSchema } from "@sdi/schema";
import { balanced, single } from "../foundations-designs";
import { server, steady } from "../parts";

export const BIGGER_OR_MORE = ProblemSchema.parse({
  id: "found-02-bigger-or-more",
  version: 1,
  title: "Bigger box or more boxes?",
  track: "foundations",
  difficulty: 2,
  concepts: ["vertical-scaling", "horizontal-scaling", "cost"],
  lessons: ["lesson-03-load-balancing", "lesson-08-queues"],
  unlockedComponents: ["server", "load_balancer"],
  story: `Traffic is now about 3,000 requests per second, spread over two 4-core servers. Nothing fails, but the slowest requests are getting slow, and finance has capped the bill at $300 a month.

Get the [[p99]] latency under 12 ms without errors and within the budget. A third server would push the bill over it, so think about how the work is shared. Expect traffic up to 5% higher in the check.`,
  startingDesign: balanced(3000, [server("api-1", 4), server("api-2", 4)]),
  locks: [{ node: "users" }],
  visibleScenario: steady("Today's traffic"),
  hiddenScenarios: [steady("5% more traffic", 3150)],
  targets: [
    { metric: "latencyP99Ms", max: 12 },
    { metric: "errorRate", max: 0.001 },
    { metric: "monthlyCost", max: 300 },
  ],
  hints: [
    "What do you pay for besides the servers' cores?",
    "When one server has a queue and the other has a free core, does the free core help?",
    "Try one server with all the cores you can afford, and no load balancer.",
  ],
  referenceSolutions: [single(3000, 9)],
  debrief: `Two 4-core servers and one 8-core server have the same number of cores, but they do not behave the same. With two servers, a request can wait in one queue while a core on the other server sits idle. With one server, any free core takes the next request. Pooling the cores keeps queues shorter, so the slowest requests get faster. Dropping the load balancer also frees enough budget for a ninth core.

The catch is that one big machine has a ceiling and is a [[singlePointOfFailure|single point of failure]]: if it goes down, everything does. Real systems weigh that against the efficiency, and usually keep at least two servers for that reason.`,
  guide: [
    {
      title: "Find out what is wrong",
      body: `Before changing anything, see where the problem is. Press play and look at each component and at the tiles under the canvas.`,
      task: {
        instruction: "Press play and let the simulation run for a few seconds.",
        done: { kind: "runFor", seconds: 5 },
        feedback: `Nothing fails, but both servers are about 90% busy and the p99 is around 13.5 ms. At that level a request often arrives while all 4 cores of its server are taken, and it waits, even when the other server has a core free.`,
      },
    },
    {
      title: "Pool the cores",
      body: `Round robin picks a server for each request without knowing whether that server is free. One server with all 8 cores avoids that: whichever core is free takes the next request.`,
      task: {
        instruction:
          "Replace the two servers with a single 8-core server that the users connect to directly. The load balancer can go too.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "server", field: "cores", atLeast: 8 },
            { kind: "connection", from: "clients", to: "server" },
          ],
        },
        feedback: `The same 8 cores and the same traffic, yet the p99 drops to about 11 ms, because no request waits while a core sits free elsewhere. Removing the load balancer saves $20 a month as well.`,
        example: single(3000, 8),
      },
    },
    {
      title: "Spend the savings",
      body: `11 ms leaves little room under the 12 ms target, and the check also runs with 5% more traffic. The money saved pays for one more core.`,
      task: {
        instruction: "Give the server a ninth core.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "server", field: "cores", atLeast: 9 },
            { kind: "metric", metric: "latencyP99Ms", below: 10 },
          ],
        },
        feedback: `At 9 cores the server is about 80% busy and the p99 is under 9 ms, for $270 a month. Press **Check solution**. Keep the trade-off in mind: one machine is a [[singlePointOfFailure|single point of failure]].`,
        example: single(3000, 9),
      },
    },
  ],
});
