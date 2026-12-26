import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, edge, loadBalancer, server, steady } from "../parts";

/**
 * `requestsPerSecond` from users anywhere, behind a DNS in front of two regions: east with three servers
 * and west with one, each finishing about 1,650 requests a second. East's DNS weight is `eastWeight`.
 */
const unevenShop = (routing: "failover" | "weighted" = "failover", eastWeight = 1, westServers = 1) => {
  const east = ["east-1", "east-2", "east-3"];
  const west = Array.from({ length: westServers }, (_, i) => `west-${i + 1}`);
  return design(
    [
      { ...clients(4800), writeShare: 0 },
      {
        id: "dns",
        type: "dns" as const,
        routing,
        healthCheckIntervalMs: 5000,
        unhealthyAfter: 2,
        ttlSeconds: 30,
      },
      { ...loadBalancer(), id: "lb-east", healthCheckIntervalMs: 1000, dnsWeight: eastWeight },
      ...east.map((id) => server(id, 4)),
      { ...loadBalancer(), id: "lb-west", healthCheckIntervalMs: 1000 },
      ...west.map((id) => server(id, 4)),
    ],
    [
      edge("users", "dns"),
      edge("dns", "lb-east"),
      edge("dns", "lb-west"),
      ...east.map((id) => edge("lb-east", id)),
      ...west.map((id) => edge("lb-west", id)),
    ],
  );
};

export const REGIONS_OF_DIFFERENT_SIZES = ProblemSchema.parse({
  id: "found-32-regions-of-different-sizes",
  version: 1,
  title: "Regions of different sizes",
  track: "foundations",
  difficulty: 5,
  concepts: ["regions", "dns", "load-balancing"],
  lessons: ["lesson-47-regions"],
  unlockedComponents: ["server"],
  story: `Your shop runs in two regions: east with three servers and west with one, kept as a backup. The DNS sends everyone to east while it passes its checks, so east is nearly full and its p99 keeps creeping up, while west sits idle.

Keep the p99 under 15 ms and errors under 1%, for less than $600 a month, on a usual day of 4,800 requests a second and on a busier one with 5,200. The check also plays the busier day.

The servers stay as they are. You can change the DNS and the load balancers.`,
  startingDesign: unevenShop(),
  locks: [{ node: "users" }, { node: "east-1" }, { node: "east-2" }, { node: "east-3" }, { node: "west-1" }],
  visibleScenario: steady("A usual day", 4800),
  hiddenScenarios: [steady("A busier day", 5200)],
  targets: [
    { metric: "latencyP99Ms", max: 15 },
    { metric: "errorRate", max: 0.01 },
    { metric: "monthlyCost", max: 600 },
  ],
  hints: [
    "Press play and compare how busy the servers in east and west are.",
    "Which DNS routing shares users out between regions that both pass their checks?",
    "A region's share follows its DNS weight, set on its load balancer. East has three servers to west's one.",
  ],
  referenceSolutions: [unevenShop("weighted", 3), unevenShop("weighted", 4)],
  debrief: `A backup region that only waits is paid for and does nothing. With [[weightedRouting|weighted routing]], the DNS shares users out among the regions that pass its checks, each in proportion to its weight, so both regions work and each has room. If one fails its checks, its share goes to the others.

Weights should follow capacity: east has three servers to west's one, so a weight of 3 to 1 gives every server the same load. Equal weights would send half of everyone to west's single server, which cannot carry it.

Two things to remember. Users keep a DNS answer for its time to live, so a change of weights spreads over that time, not at once. And if west were the backup for east's failure, sharing traffic does not change how much room it needs then: one server cannot carry the whole shop. Weights spread the load; they do not add capacity. The same weights can also send a new region a small share first, as a [[canaryRelease|canary]].`,
  guide: [
    {
      title: "One region does all the work",
      body: `Each server has 4 cores and finishes about 1,650 requests a second.`,
      task: {
        instruction: "Press play and let it run for ten seconds. Look at how busy each server is.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 10 },
            { kind: "nodeMetric", type: "server", metric: "utilization", above: 0.9 },
          ],
        },
        feedback: `East's three servers are over 90% busy, and west-1 gets nothing. A request that waits in a queue is a slow request, so the p99 is over the target.`,
      },
    },
    {
      title: "Shares that fit",
      body: `With weighted routing, each region that passes its checks gets users in proportion to its DNS weight.`,
      question: {
        prompt: "What weights should east and west have?",
        options: [
          {
            text: "3 for east and 1 for west, so that each server gets the same share.",
            correct: true,
            explanation:
              "East then takes 3,600 requests a second, 1,200 per server, and west 1,200: each server about 72% busy.",
          },
          {
            text: "1 for east and 1 for west, so that both regions are treated the same.",
            correct: false,
            explanation:
              "West would get 2,400 requests a second on one server that finishes about 1,650. It would fail the rest.",
          },
          {
            text: "2 for east and 1 for west, so that west is not left with too little.",
            correct: false,
            explanation:
              "West would get 1,600 requests a second, about 96% of what its server can do, so its queue and the p99 would grow.",
          },
        ],
      },
    },
    {
      title: "Share the users out",
      body: `The weight is a setting of each region's entry, here its load balancer.`,
      task: {
        instruction:
          'Select the DNS and set "Routing" to Weighted. Then select lb-east and set its "DNS weight" to 3. Run for a while, then press **Check solution**.',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "dns", field: "routing", equals: "weighted" },
            { kind: "setting", type: "load_balancer", field: "dnsWeight", atLeast: 3 },
            { kind: "runFor", seconds: 10 },
            { kind: "metric", metric: "latencyP99Ms", below: 15 },
          ],
        },
        feedback: `The DNS card shows the split, lb-east 75% and lb-west 25%, and every server is about as busy as the others. Press **Check solution**.`,
        example: unevenShop("weighted", 3),
      },
    },
  ],
});
