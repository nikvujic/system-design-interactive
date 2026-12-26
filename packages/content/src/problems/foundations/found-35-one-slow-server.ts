import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, edge, loadBalancer, server } from "../parts";

/** 1,200 requests a second through a load balancer that checks every second to two 4-core servers. */
const slowServerShop = (balancer: object = {}) =>
  design(
    [
      { ...clients(1200), writeShare: 0 },
      { ...loadBalancer(), healthCheckIntervalMs: 1000, ...balancer },
      server("api-1", 4),
      server("api-2", 4),
    ],
    [edge("users", "lb"), edge("lb", "api-1"), edge("lb", "api-2")],
  );

/** A minute and a half in which one server works ten times as slowly for 40 seconds. */
const slowServerMinutes = (name: string, node: string, requestsPerSecond: number) => ({
  name,
  durationSeconds: 90,
  warmupSeconds: 10,
  events: [{ atSeconds: 0, requestsPerSecond }],
  outages: [{ node, atSeconds: 30, durationSeconds: 40, slowerBy: 10 }],
});

export const ONE_SLOW_SERVER = ProblemSchema.parse({
  id: "found-35-one-slow-server",
  version: 1,
  title: "One slow server",
  track: "foundations",
  difficulty: 5,
  concepts: ["health-checks", "load-balancing", "redundancy"],
  lessons: ["lesson-70-server-crashes"],
  unlockedComponents: ["server"],
  story: `Your two servers sit behind a load balancer that checks every second that each one answers. Last week one of them got slow, ten times slower, for most of a minute: a failing disk, the team thinks. It kept answering its health checks, so it kept getting half of all requests, and almost a fifth of them failed.

Keep errors under 1% and the p99 under 30 ms, even while one server is slow. The check plays a minute and a half in which api-1 is ten times slower for 40 seconds, and the same with api-2 and 10% more traffic.

The servers stay as they are. You can change the load balancer.`,
  startingDesign: slowServerShop(),
  locks: [{ node: "users" }, { node: "api-1" }, { node: "api-2" }],
  visibleScenario: slowServerMinutes("api-1 gets slow", "api-1", 1200),
  hiddenScenarios: [slowServerMinutes("api-2 gets slow, on a busier day", "api-2", 1320)],
  targets: [
    { metric: "errorRate", max: 0.01 },
    { metric: "latencyP99Ms", max: 30 },
  ],
  hints: [
    "Press play, select api-1 and press Slow it down. Why do the health checks not take it out?",
    "The load balancer sees the answers to the requests it sends. What could it learn from a run of errors?",
    "Least connections sends a slow server less, but every request it still sends waits a long time. Which setting takes the server out instead?",
  ],
  referenceSolutions: [slowServerShop({ ejectAfterErrors: 5 }), slowServerShop({ ejectAfterErrors: 1 })],
  debrief: `A slow server is harder to catch than a crashed one. It still answers its [[healthCheck|health checks]], so it stays in rotation, and its share of requests fills its queue and fails, or waits so long that it might as well have.

[[outlierDetection|Outlier detection]] watches the answers to real requests instead: a server that answers several in a row with an error is taken out for a while, then given another chance. Here that keeps nearly every request on the healthy server and the p99 around 12 ms.

Least connections helps too, by sending the slow server fewer requests, but those few still wait for it, so the p99 stays near 50 ms. And the count must be of errors in a row but not too many: a slow server still finishes some requests between its errors, which reset a high count before it is ever reached.`,
  guide: [
    {
      title: "Slow, not down",
      body: `The load balancer checks each server every second and takes it out after two failed checks.`,
      task: {
        instruction: "Press play. Select api-1 and, in the Inspect tab, press Slow it down.",
        done: {
          kind: "all",
          conditions: [
            { kind: "outage", node: "api-1", slow: true },
            { kind: "metric", metric: "errorRate", above: 0.1 },
          ],
        },
        feedback: `api-1 still answers its health checks, so it keeps getting half of the requests. Ten times slower, it can finish only a fraction of them: its queue fills, and the rest are turned away.`,
      },
    },
    {
      title: "Out for its errors",
      body: `Outlier detection takes a server out after it answers several requests in a row with an error.`,
      task: {
        instruction:
          'Select the load balancer and set "Out after errors in a row" to 5. Slow api-1 again if it is back to normal. Then press **Check solution**.',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "load_balancer", field: "ejectAfterErrors", atLeast: 1, atMost: 10 },
            { kind: "outage", node: "api-1", slow: true },
            { kind: "metric", metric: "errorRate", below: 0.01 },
          ],
        },
        feedback: `Within a moment of its queue filling, api-1 is out for 10 seconds; it comes back, fails again and goes out again. Nearly every request now goes to api-2, which has room for all of them. Press **Check solution**.`,
        example: slowServerShop({ ejectAfterErrors: 5 }),
      },
    },
  ],
});
