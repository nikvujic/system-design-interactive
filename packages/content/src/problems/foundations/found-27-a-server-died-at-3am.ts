import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, edge, loadBalancer, server } from "../parts";

/** An API on servers of 4 cores behind a load balancer, 2,000 requests a second; `api-1` and `api-2` come first. */
const crashSafe = (
  servers: number,
  checks: { healthCheckIntervalMs?: number; unhealthyAfter?: number } = {},
) => {
  const ids = Array.from({ length: servers }, (_, i) => `api-${i + 1}`);
  return design(
    [
      { ...clients(2000), writeShare: 0 },
      { ...loadBalancer(), ...checks },
      ...ids.map((id) => server(id, 4)),
    ],
    [edge("users", "lb"), ...ids.map((id) => edge("lb", id))],
  );
};

/** Two minutes in which one server crashes, at a moment between two health checks, and is down for a while. */
const serverCrash = (
  name: string,
  requestsPerSecond: number,
  node: string,
  atSeconds: number,
  durationSeconds = 30,
) => ({
  name,
  durationSeconds: 120,
  warmupSeconds: 10,
  events: [{ atSeconds: 0, requestsPerSecond }],
  outages: [{ node, atSeconds, durationSeconds }],
});

export const A_SERVER_DIED_AT_3AM = ProblemSchema.parse({
  id: "found-27-a-server-died-at-3am",
  version: 1,
  title: "A server died at 3am",
  track: "foundations",
  difficulty: 5,
  concepts: ["redundancy", "health-checks", "load-balancing"],
  lessons: ["lesson-70-server-crashes"],
  unlockedComponents: ["server"],
  story: `Your API runs on two servers behind a load balancer, so that one can fail without taking the service down. Last night one did fail, at 3am, and for half a minute users got errors anyway: far more than half of them.

The check plays two minutes in which a server crashes for 30 seconds: api-1, api-2 for longer, and api-1 again with 10% more traffic. Keep errors under 0.5% and the p99 under 25 ms.

The two servers stay as they are, but you can add servers and change the load balancer. Select a server to find a button that crashes it while you watch.`,
  startingDesign: crashSafe(2),
  locks: [{ node: "users" }, { node: "api-1" }, { node: "api-2" }],
  visibleScenario: serverCrash("api-1 crashes", 2000, "api-1", 40.5),
  hiddenScenarios: [
    serverCrash("api-2 crashes for longer", 2000, "api-2", 30.7, 45),
    serverCrash("api-1 crashes with 10% more traffic", 2200, "api-1", 40.5),
  ],
  targets: [
    { metric: "errorRate", max: 0.005 },
    { metric: "latencyP99Ms", max: 25 },
  ],
  hints: [
    "Press play, crash api-1 and look at the load balancer. Does it know?",
    "Health checks find a crashed server. Until they do, it still gets its share, so how often should they run?",
    "With health checks, look at the server that is left. How many requests a second can one server of 4 cores finish?",
  ],
  referenceSolutions: [
    crashSafe(3, { healthCheckIntervalMs: 1000 }),
    crashSafe(3, { healthCheckIntervalMs: 500 }),
  ],
  debrief: `Two servers were not [[redundancy|redundant]] in either of the two ways that count.

The load balancer did not notice the crash. Without [[healthCheck|health checks]] it kept sending every other request to a server that was gone. With checks every second, two failures in a row take a crashed server out after one to two seconds. Checks every 5 seconds, a common default, would leave it in for up to ten seconds. Checking more often finds a crash sooner, and failing just one check would be quicker still, but then a single slow answer from a busy, healthy server takes it out too, and its load lands on the others.

And one server could not carry the load alone. At 2,000 requests a second each server was about 60% busy, so the one left had to do 120% of what it could. Redundancy means N+1: enough servers that the load still fits with one of them gone. Three servers at 40% each become two at 60%. That spare capacity costs a server's price every month, for the one night it is needed.

Real crashes add one more delay: a replacement server takes a minute or more to start. Until then, the remaining servers carry the load, which is why the spare has to be running already.`,
  guide: [
    {
      title: "Crash a server",
      body: `Two servers share the traffic. See what happened last night.`,
      task: {
        instruction:
          "Press play and let it run for a few seconds. Then select api-1 and, in the Inspect tab, press Crash it.",
        done: {
          kind: "all",
          conditions: [
            { kind: "outage", type: "server" },
            { kind: "metric", metric: "errorRate", above: 0.2 },
          ],
        },
        feedback: `Half of all requests fail. The load balancer still sends every other request to api-1, which refuses them, so the server that is left never gets the chance to serve them. It is not even busy.`,
      },
    },
    {
      title: "Check that servers answer",
      body: `A [[healthCheck|health check]] is a small request the load balancer sends each server at a fixed interval. A server that fails a set number of checks in a row gets no more traffic until it passes one again.`,
      task: {
        instruction:
          'Select the load balancer and set "Health check every" to 1,000 ms. Crash api-1 again if it is not down.',
        done: {
          kind: "all",
          conditions: [
            {
              kind: "setting",
              type: "load_balancer",
              field: "healthCheckIntervalMs",
              atLeast: 100,
              atMost: 2000,
            },
            { kind: "outage", type: "server" },
          ],
        },
        feedback: `Within two seconds api-1 is out of rotation: the load balancer shows it. But errors are still high, and the latency rises. All 2,000 requests a second now go to api-2, and its queue is full.`,
        example: crashSafe(2, { healthCheckIntervalMs: 1000 }),
      },
    },
    {
      title: "One server alone",
      body: `Each server has 4 cores, and a request takes about 2.4 ms on average.`,
      question: {
        prompt: "How many requests a second can one server finish, and what does that mean here?",
        options: [
          {
            text: "About 1,650, less than the 2,000 it gets alone, so it is overloaded for now.",
            correct: true,
            explanation:
              "4 cores ÷ 2.4 ms ≈ 1,650 a second. Two servers had room for the traffic, but neither has room for all of it.",
          },
          {
            text: "About 4,000, so it should cope, and the errors come from the health checks.",
            correct: false,
            explanation:
              "Health checks cost the servers nothing here. A core finishes about 400 requests a second (1 ÷ 2.4 ms), so 4 cores finish about 1,650.",
          },
          {
            text: "About 400, since a server works on one request at a time, so most of them fail.",
            correct: false,
            explanation:
              "Each of its 4 cores works on its own request, so it finishes about four times that.",
          },
        ],
      },
    },
    {
      title: "One more than enough",
      body: `[[redundancy|Redundancy]] needs spare capacity: enough servers that the load still fits when one is gone. With three, the two that are left share 2,000 requests a second.`,
      task: {
        instruction:
          "Add a third server, connect the load balancer to it, and crash api-1 again if it is not down.",
        done: {
          kind: "all",
          conditions: [
            { kind: "node", type: "server", min: 3 },
            { kind: "outage", type: "server" },
            { kind: "metric", metric: "errorRate", below: 0.005 },
            { kind: "metric", metric: "latencyP99Ms", below: 25 },
          ],
        },
        feedback: `A server is down and users barely notice: the checks took it out within two seconds, and the other two have room for its share. Bring it back and it is put back into rotation after one passed check. Press **Check solution**.`,
        example: crashSafe(3, { healthCheckIntervalMs: 1000 }),
      },
    },
  ],
});
