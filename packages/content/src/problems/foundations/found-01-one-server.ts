import { ProblemSchema } from "@sdi/schema";
import { balanced, single } from "../foundations-designs";
import { loadBalancer, server, steady, withUnconnected } from "../parts";

export const ONE_SERVER = ProblemSchema.parse({
  id: "found-01-one-server",
  version: 1,
  title: "One server isn't enough",
  track: "foundations",
  difficulty: 1,
  concepts: ["horizontal-scaling", "load-balancing"],
  lessons: ["lesson-03-load-balancing", "lesson-01-capacity"],
  unlockedComponents: ["server", "load_balancer"],
  story: `Your app was mentioned in a popular newsletter, and traffic jumped to about 2,000 requests per second. Everything still runs on the single server you started with, and users are seeing errors.

Get the [[errorRate|error rate]] under 0.1% and keep the slowest requests fast, within a budget of $300 a month. Traffic may run up to 10% higher than today, and your design will be checked against that too.`,
  startingDesign: single(2000, 4),
  locks: [{ node: "users" }],
  visibleScenario: steady("Today's traffic"),
  hiddenScenarios: [steady("10% more traffic", 2200)],
  targets: [
    { metric: "errorRate", max: 0.001 },
    { metric: "latencyP99Ms", max: 20 },
    { metric: "monthlyCost", max: 300 },
  ],
  hints: [
    "Press play and look at the server. How busy is it, and what happens to requests when its queue is full?",
    "One machine has a limit. Could the work be shared between more than one?",
    "A [[loadBalancer|load balancer]] can send each request to the next server in turn.",
  ],
  referenceSolutions: [balanced(2000, [server("api-1", 4), server("api-2", 4)]), single(2000, 8)],
  debrief: `A server can only finish so many requests per second: its [[capacity]]. Once requests arrive faster than that, they wait in its [[queue]], and when the queue is full the rest are turned away as errors.

You fixed it either by adding servers behind a load balancer ([[scalingOut|scaling out]]) or by giving the server more cores ([[scalingUp|scaling up]]). Real services usually scale out, because a fleet of servers can keep growing and survives losing one of them. The next problem compares the two more closely.`,
  guide: [
    {
      title: "Find out what is wrong",
      body: `Before changing anything, see where the problem is. Press play and look at each component and at the tiles under the canvas.`,
      task: {
        instruction: "Press play and let the simulation run for a few seconds.",
        done: { kind: "runFor", seconds: 5 },
        feedback: `The server is at 100% and about 16% of requests fail. Its 4 cores can finish about 1,670 requests per second; of the 2,000 arriving each second, the rest are turned away once its [[queue]] is full. The p99 is near 70 ms because the requests that do get in wait in a full queue.`,
      },
    },
    {
      title: "Two ways to add capacity",
      body: `You can give the server more cores ([[scalingUp|scaling up]]) or add servers that share the traffic ([[scalingOut|scaling out]]). Both fit the budget here.

This walkthrough scales out, which is how most services grow: a fleet of servers can keep growing and survives losing a machine. Sharing traffic takes a [[loadBalancer|load balancer]] in front of the servers.`,
      task: {
        instruction: "Add a load balancer from the Components tab.",
        done: { kind: "node", type: "load_balancer" },
        feedback: `The load balancer is on the canvas, but requests only travel along connections, so nothing goes through it yet.`,
        example: withUnconnected(single(2000, 4), loadBalancer()),
      },
    },
    {
      title: "Put it in front",
      body: `Users can send to only one place. The connection from users to the server has to make way for one to the load balancer.`,
      task: {
        instruction:
          "Delete the connection from users to the server, connect users to the load balancer, and connect the load balancer to the server.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connection", from: "clients", to: "load_balancer" },
            { kind: "connection", from: "load_balancer", to: "server" },
          ],
        },
        feedback: `Requests now pass through the load balancer. With one server behind it nothing has changed yet: that server still gets every request.`,
        example: balanced(2000, [server("api", 4)]),
      },
    },
    {
      title: "Share the work",
      body: `With a second server behind it, the load balancer sends each request to the next server in turn.`,
      task: {
        instruction: "Add a second server and connect the load balancer to it.",
        done: {
          kind: "all",
          conditions: [
            { kind: "node", type: "server", min: 2 },
            { kind: "metric", metric: "errorRate", below: 0.001 },
            { kind: "metric", metric: "latencyP99Ms", below: 20 },
          ],
        },
        feedback: `Each server now gets about 1,000 requests per second and is about 60% busy. The errors are gone and the p99 is around 8 ms, for $260 a month. Press **Check solution** to run the design against both scenarios, including the one with 10% more traffic.`,
        example: balanced(2000, [server("api", 4), server("api-2", 4)]),
      },
    },
  ],
});
