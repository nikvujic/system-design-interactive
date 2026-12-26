import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, edge, loadBalancer, server } from "../parts";

/**
 * A shop in two regions behind DNS: east with four servers takes everyone, and west waits with
 * `westServers`. Each server finishes about 340 requests a second.
 */
const twoRegionShop = (
  dns: { healthCheckIntervalMs?: number; unhealthyAfter?: number; ttlSeconds?: number } = {},
  westServers = 1,
) => {
  const slow = { serviceTime: { kind: "lognormal" as const, medianMs: 10, p99Ms: 40 } };
  const east = ["east-1", "east-2", "east-3", "east-4"];
  const west = Array.from({ length: westServers }, (_, i) => `west-${i + 1}`);
  return design(
    [
      { ...clients(900), writeShare: 0 },
      {
        id: "dns",
        type: "dns" as const,
        healthCheckIntervalMs: 30_000,
        unhealthyAfter: 3,
        ttlSeconds: 300,
        ...dns,
      },
      { ...loadBalancer(), id: "lb-east", healthCheckIntervalMs: 1000 },
      ...east.map((id) => ({ ...server(id, 4), ...slow })),
      { ...loadBalancer(), id: "lb-west", healthCheckIntervalMs: 1000 },
      ...west.map((id) => ({ ...server(id, 4), ...slow })),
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

/** Seven minutes in which every server in east crashes for a while. */
const eastOutage = (name: string, requestsPerSecond: number, atSeconds: number, durationSeconds: number) => ({
  name,
  durationSeconds: 420,
  warmupSeconds: 20,
  events: [{ atSeconds: 0, requestsPerSecond }],
  outages: ["east-1", "east-2", "east-3", "east-4"].map((node) => ({ node, atSeconds, durationSeconds })),
});

export const SURVIVE_A_REGION_OUTAGE = ProblemSchema.parse({
  id: "found-29-survive-a-region-outage",
  version: 1,
  title: "Survive a region outage",
  track: "foundations",
  difficulty: 6,
  concepts: ["regions", "failover", "dns", "redundancy"],
  lessons: ["lesson-47-regions", "lesson-70-server-crashes"],
  unlockedComponents: ["server"],
  story: `Your shop runs in two regions. A DNS sends everyone to east, where four servers do the work, and to west only if east stops answering. West has one server, kept running just in case. Last month east went down for a few minutes, and the shop was down for far longer.

The check plays seven minutes in which all of east's servers crash for four minutes, at different moments, and once with 10% more traffic. Users may lose at most about half a minute of service in all: keep errors under 8% and the p99 under 100 ms, for less than $1,200 a month.

East stays as it is. You can change the DNS and add servers to west.`,
  startingDesign: twoRegionShop(),
  locks: [
    { node: "users" },
    { node: "lb-east" },
    { node: "east-1" },
    { node: "east-2" },
    { node: "east-3" },
    { node: "east-4" },
    { node: "west-1", fields: ["cores", "queueCapacity", "serviceTime"] },
  ],
  visibleScenario: eastOutage("East goes down", 900, 60.5, 240),
  hiddenScenarios: [
    eastOutage("East goes down later", 900, 90.3, 200),
    eastOutage("East goes down on a busier day", 990, 60.5, 240),
  ],
  targets: [
    { metric: "errorRate", max: 0.08 },
    { metric: "latencyP99Ms", max: 100 },
    { metric: "monthlyCost", max: 1200 },
  ],
  hints: [
    "Press play and crash all four east servers. How long until the DNS sends new users west, and how long until everyone gets there?",
    "Two DNS settings decide how fast users move: how soon it notices, and how long devices keep its old answer.",
    "Once everyone is in west, how many servers does it take to carry 990 requests a second, at about 12 ms each on 4 cores?",
  ],
  referenceSolutions: [
    twoRegionShop({ healthCheckIntervalMs: 5000, unhealthyAfter: 2, ttlSeconds: 30 }, 4),
    twoRegionShop({ healthCheckIntervalMs: 5000, unhealthyAfter: 1, ttlSeconds: 20 }, 4),
  ],
  debrief: `A backup region only helps if users reach it soon, and if it can carry them when they do.

Three delays add up before a user is served again. The DNS has to notice: with checks every 30 seconds and three failures needed, that took up to a minute and a half. Then users' devices keep the old answer for its [[dnsTtl|time to live]], here five minutes. Checks every 5 seconds, two failures and a 30-second TTL bring the whole move down to about 40 seconds, half of it with users failing on average.

And the backup was too small. A standby region is a [[redundancy]] question at the scale of a region: one server cannot carry what four did. Running a full copy that waits idle is expensive, which is why many companies run both regions at once and split users between them ([[activeActive|active-active]]): then each region needs room for the other's users, rather than a whole idle copy. Either way, the spare capacity has to exist before the outage, because a region failure is exactly when every other customer of the provider is trying to start servers in the other regions too.`,
  guide: [
    {
      title: "Lose east",
      body: `The DNS checks east every 30 seconds and switches after three failed checks. Users' devices keep its answer for five minutes.`,
      task: {
        instruction:
          "Press play. Then crash east-1, east-2, east-3 and east-4: select each and press Crash it in the Inspect tab.",
        done: {
          kind: "all",
          conditions: [
            { kind: "outage", node: "east-1" },
            { kind: "outage", node: "east-2" },
            { kind: "outage", node: "east-3" },
            { kind: "outage", node: "east-4" },
            { kind: "metric", metric: "errorRate", above: 0.5 },
          ],
        },
        feedback: `Every request fails. It takes the DNS up to a minute and a half to notice, and then users move west only as their cached answers run out, over five minutes. And the ones who arrive find one server for 900 requests a second.`,
      },
    },
    {
      title: "Notice sooner, move faster",
      body: `How fast users move depends on how often the DNS checks, how many failures it waits for, and the [[dnsTtl|time to live]] of its answer.`,
      task: {
        instruction:
          'Select the DNS. Set "Health check every" to 5,000 ms, "Switch after failed checks" to 2 and "Time to live" to 30 s.',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "dns", field: "healthCheckIntervalMs", atMost: 5000 },
            { kind: "setting", type: "dns", field: "unhealthyAfter", atMost: 2 },
            { kind: "setting", type: "dns", field: "ttlSeconds", atMost: 30 },
          ],
        },
        feedback: `Now users reach west within about 40 seconds of the outage. But most of them still fail there: west-1 can finish about 340 requests a second.`,
        example: twoRegionShop({ healthCheckIntervalMs: 5000, unhealthyAfter: 2, ttlSeconds: 30 }),
      },
    },
    {
      title: "How big a backup?",
      body: `Each server has 4 cores, and a request takes about 12 ms on average.`,
      question: {
        prompt: "How many servers does west need, so that it can carry a busier day without slowing down?",
        options: [
          {
            text: "Four: three would be fully busy with 990 requests a second, four about 75%.",
            correct: true,
            explanation:
              "990 × 0.012 s ≈ 12 busy cores. Three servers have exactly that many, so requests would queue and the p99 would climb. Four leave room, as east's four did.",
          },
          {
            text: "Two: a backup has to work for a few minutes only, until east is back.",
            correct: false,
            explanation:
              "For those minutes, it carries everyone. Two servers finish about 680 requests a second, so a quarter would fail.",
          },
          {
            text: "Eight: twice as many as east has, to be safe on the busiest days as well.",
            correct: false,
            explanation: "It works, but costs four idle servers more than needed, and goes over the budget.",
          },
        ],
      },
    },
    {
      title: "A backup that can carry everyone",
      body: `West needs as much room as east has.`,
      task: {
        instruction:
          "Add servers to west until it has four, each connected from lb-west. Crash the east servers again if they are back, and wait about 45 seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "node", type: "server", min: 8 },
            { kind: "outage", node: "east-1" },
            { kind: "outage", node: "east-2" },
            { kind: "outage", node: "east-3" },
            { kind: "outage", node: "east-4" },
            { kind: "runFor", seconds: 45 },
            { kind: "metric", metric: "errorRate", below: 0.01 },
            { kind: "metric", metric: "latencyP99Ms", below: 100 },
          ],
        },
        feedback: `East is gone and the shop works: everyone is in west, and west has room. Bring east back, and users return as their answers run out. Press **Check solution**.`,
        example: twoRegionShop({ healthCheckIntervalMs: 5000, unhealthyAfter: 2, ttlSeconds: 30 }, 4),
      },
    },
  ],
});
