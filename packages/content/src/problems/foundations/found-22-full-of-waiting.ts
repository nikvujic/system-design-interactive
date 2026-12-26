import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, edge, loadBalancer, server, steady } from "../parts";

/**
 * A shop whose servers send each order to a payment provider and wait for its answer: one server per
 * entry in `cores`, behind a load balancer if there are several, each with room for 100 open requests.
 */
const ticketShop = (rate: number, cores: number[]) => {
  const ids = cores.map((_, i) => `api-${i + 1}`);
  const balanced = ids.length > 1;
  return design(
    [
      { ...clients(rate), writeShare: 0 },
      ...(balanced ? [loadBalancer()] : []),
      ...ids.map((id, i) => ({ ...server(id, cores[i]!), maxInProgress: 100 })),
      {
        id: "payments",
        type: "external_service" as const,
        responseTime: { kind: "lognormal" as const, medianMs: 600, p99Ms: 3000 },
      },
    ],
    [
      ...(balanced ? [edge("users", "lb"), ...ids.map((id) => edge("lb", id))] : [edge("users", "api-1")]),
      ...ids.map((id) => edge(id, "payments")),
    ],
  );
};

export const FULL_OF_WAITING = ProblemSchema.parse({
  id: "found-22-full-of-waiting",
  version: 1,
  title: "Full of waiting",
  track: "foundations",
  difficulty: 5,
  concepts: ["external-services", "littles-law", "horizontal-scaling", "capacity-planning"],
  lessons: ["lesson-25-timeouts-and-breakers", "lesson-45-bulkheads"],
  unlockedComponents: ["server", "load_balancer"],
  story: `Your ticket shop sends each order to a payment provider, a service run by another company, and answers the customer when the provider does. The provider takes about 600 ms, and sometimes a few seconds. At 200 orders a second, a third of them are refused, although the 8-core server is only a few percent busy.

Each of your servers, whatever its size, can have 100 requests open at once. Get errors under 0.1% with a p99 under 4 seconds, for at most $200 a month. The provider will not get faster. The check also runs with 10% more orders.`,
  startingDesign: ticketShop(200, [8]),
  locks: [
    { node: "users" },
    { node: "payments", fields: ["rateLimitPerSecond", "failureShare", "onFailure"] },
  ],
  visibleScenario: steady("Today's orders"),
  hiddenScenarios: [steady("10% more orders", 220)],
  targets: [
    { metric: "errorRate", max: 0.001 },
    { metric: "latencyP99Ms", max: 4000 },
    { metric: "monthlyCost", max: 200 },
  ],
  hints: [
    "Press play and select the server. Which of its limits is full: cores, or open requests?",
    "How many orders are open at any moment, if 200 arrive each second and each stays for about three quarters of a second?",
    "The server pays for 8 cores and uses a fraction of one. What does it take to get room for more open requests instead?",
  ],
  referenceSolutions: [ticketShop(200, [2, 2]), ticketShop(200, [1, 1, 1])],
  debrief: `The number of requests open at once is how many arrive per second times how long each one stays, whatever the system does in between. This is known as [[littlesLaw|Little's law]]. Here, 200 orders a second, each staying about 0.76 seconds, keep about 150 open, more than one server's 100.

Two things that look like fixes are not. More cores speed up work, but these requests are not being worked on, they are waiting. And a short timeout frees room only by failing orders the provider would have accepted. Small servers side by side give room to wait for less than the price of one large one.

Real servers differ in how much a waiting request costs: with a thread each, a few hundred is typical; servers built on asynchronous input and output keep tens of thousands open. The other way out is to not make the customer wait at all: accept the order, queue the payment for a [[worker]], and confirm by email.`,
  guide: [
    {
      title: "Find out what is full",
      body: `Orders are refused by a server that is nearly idle. Something other than its cores has run out.`,
      task: {
        instruction: "Press play and watch the server's card for a few seconds.",
        done: { kind: "runFor", seconds: 5 },
        feedback: `The cores are a few percent busy, but the server has 100 requests open, its limit, and its queue is full too. Nearly all of them wait for the provider.`,
      },
    },
    {
      title: "Count the waiting",
      body: `200 orders arrive each second, and each stays about 0.76 seconds, mostly waiting: about 150 are open at any moment.`,
      question: {
        prompt: "What makes room for 150 open orders?",
        options: [
          {
            text: "A second server: two have room for 200.",
            correct: true,
            explanation:
              "Each server brings its own 100. Since the cores are nearly idle, both can be much smaller than the one you have.",
          },
          {
            text: "Twice the cores.",
            correct: false,
            explanation:
              "Waiting uses no cores, so they would stay idle, and the limit on open requests stays 100.",
          },
          {
            text: "Giving up on the provider after 1 second.",
            correct: false,
            explanation:
              "That shortens the wait, but about a quarter of the provider's answers take longer than a second, and those orders would fail.",
          },
        ],
      },
    },
    {
      title: "Two small servers",
      body: `One 8-core server costs $240 a month. Two 2-core servers cost $120 together, plus $20 for a load balancer, and have twice the room.`,
      task: {
        instruction:
          "Give the server 2 cores. Add a second server with 2 cores and a load balancer, connect users to the load balancer, the load balancer to both servers, and both servers to the provider. Remove the old connection from users to the server.",
        done: {
          kind: "all",
          conditions: [
            { kind: "node", type: "server", min: 2 },
            { kind: "connection", from: "clients", to: "load_balancer" },
            { kind: "connection", from: "load_balancer", to: "server", every: true },
            { kind: "connection", from: "server", to: "external_service", every: true },
            { kind: "metric", metric: "errorRate", below: 0.01 },
          ],
        },
        feedback: `About 75 orders are open on each server, and none are refused. Press **Check solution**.`,
        example: ticketShop(200, [2, 2]),
      },
    },
  ],
});
