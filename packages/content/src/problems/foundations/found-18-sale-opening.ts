import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, edge, loadBalancer, server, steady } from "../parts";

/**
 * A ticket sale's opening minute: users send `rate` requests a second through an API gateway with this
 * rate limit (0: none) to a load balancer and two 4-core servers, which finish about 3,300 a second.
 */
const saleOpening = (rate: number, rateLimitPerSecond: number) =>
  design(
    [
      { ...clients(rate), writeShare: 0 },
      { id: "gateway", type: "api_gateway" as const, rateLimitPerSecond, burst: 200, overheadMs: 1 },
      loadBalancer(),
      server("api-1", 4),
      server("api-2", 4),
    ],
    [edge("users", "gateway"), edge("gateway", "lb"), edge("lb", "api-1"), edge("lb", "api-2")],
  );

export const SALE_OPENING = ProblemSchema.parse({
  id: "found-18-sale-opening",
  version: 1,
  title: "Fast for the ones who get in",
  track: "foundations",
  difficulty: 3,
  concepts: ["rate-limiting", "load-shedding", "latency", "capacity"],
  lessons: ["lesson-21-rate-limiting"],
  unlockedComponents: ["server"],
  story: `Tickets for a stadium tour go on sale, and 4,000 requests a second hit your API gateway. Behind it, two servers can finish about 3,300 a second. The queues fill, every page takes ages, and some requests fail anyway.

The budget for the sale is $300 a month, so there is no money for another server. The product team agrees that up to 40% of visitors may be told to try again in a moment, as long as everyone who gets in has a fast page: a p99 under 20 ms. The check also runs with 10% more traffic.`,
  startingDesign: saleOpening(4000, 0),
  locks: [{ node: "users", fields: ["requestsPerSecond", "dataItems", "popularitySkew", "writeShare"] }],
  visibleScenario: steady("Sale opening"),
  hiddenScenarios: [steady("10% more traffic", 4400)],
  targets: [
    { metric: "errorRate", max: 0.4 },
    { metric: "latencyP99Ms", max: 20 },
    { metric: "monthlyCost", max: 300 },
  ],
  hints: [
    "Press play and select a server: how full are its queue and cores, and what does that do to latency?",
    "The servers will be full whatever you do. Where could the extra requests be turned away before they reach them?",
    "Set the gateway's rate limit just under what the servers can finish. Too low turns away more than the 40% allowed when traffic grows.",
  ],
  referenceSolutions: [saleOpening(4000, 3000), saleOpening(4000, 3100)],
  debrief: `With no limit, the servers take everything they can, so their queues stay full and every request waits in line: half the pages take about 60 ms and the p99 over 70, while about one request in six fails anyway when the queues have no room.

A [[rateLimiting|rate limit]] at the gateway, just under what the servers can finish, keeps their queues nearly empty. The requests let through take a few milliseconds; the rest are refused at once, at almost no cost, and can be shown a "try again shortly" page. This is [[loadShedding|load shedding]] at the front door.

The limit has to sit in a narrow band. Above about 3,200 a second the queues build again and the p99 climbs; below about 2,650, more than 40% of people are turned away once traffic grows by 10%. A third server would have avoided refusals altogether, at $405 a month. Real ticket sites add a waiting room on top, so the people turned away keep their place instead of hammering the refresh button.`,
  guide: [
    {
      title: "Full queues",
      body: `First see what the rush does to the servers.`,
      task: {
        instruction: "Press play and select one of the servers.",
        done: { kind: "nodeMetric", type: "server", metric: "utilization", above: 0.95 },
        feedback: `Both servers are full and their queues stay full, so every page waits in line and the p99 is over 70 ms, while about one request in six fails anyway.`,
      },
    },
    {
      title: "Turn the extra away at the door",
      body: `The [[apiGateway|API gateway]] can refuse requests over a rate limit before they reach a server.`,
      task: {
        instruction: "Select the gateway and set its rate limit to 3,000 requests a second.",
        done: {
          kind: "all",
          conditions: [
            {
              kind: "setting",
              type: "api_gateway",
              field: "rateLimitPerSecond",
              atLeast: 2800,
              atMost: 3200,
            },
            { kind: "metric", metric: "latencyP99Ms", below: 20 },
          ],
        },
        feedback: `About a quarter of the requests are refused at once, and the servers, about 90% busy, keep their queues nearly empty: pages take a few milliseconds again. Press **Check solution** to replay the opening and 10% more.`,
        example: saleOpening(4000, 3000),
      },
    },
  ],
});
