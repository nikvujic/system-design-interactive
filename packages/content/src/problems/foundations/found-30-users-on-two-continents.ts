import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, edge, loadBalancer, server } from "../parts";

/**
 * An app with 600 requests a second from North America and 400 from Europe, behind a DNS in front of a
 * region in North America with four servers. With `europeServers`, a second region in Europe (or at
 * `europeLocation`) with that many. Each server finishes about 340 requests a second.
 */
const twoContinentApp = (
  options: {
    routing?: "failover" | "nearest";
    europeServers?: number;
    europeLocation?: string;
    europeFirst?: boolean;
  } = {},
) => {
  const slow = { serviceTime: { kind: "lognormal" as const, medianMs: 10, p99Ms: 40 } };
  const na = ["na-1", "na-2", "na-3", "na-4"];
  const eu = Array.from({ length: options.europeServers ?? 0 }, (_, i) => `eu-${i + 1}`);
  const europe = eu.length > 0;
  const targets = europe ? (options.europeFirst ? ["lb-eu", "lb-na"] : ["lb-na", "lb-eu"]) : ["lb-na"];
  return design(
    [
      { ...clients(600), id: "users-na", writeShare: 0, location: "north_america" },
      { ...clients(400), id: "users-eu", writeShare: 0, location: "europe" },
      {
        id: "dns",
        type: "dns" as const,
        routing: options.routing ?? "failover",
        healthCheckIntervalMs: 10_000,
        unhealthyAfter: 3,
        ttlSeconds: 60,
      },
      { ...loadBalancer(), id: "lb-na", healthCheckIntervalMs: 1000, location: "north_america" },
      ...na.map((id) => ({ ...server(id, 4), ...slow })),
      ...(europe
        ? [
            {
              ...loadBalancer(),
              id: "lb-eu",
              healthCheckIntervalMs: 1000,
              location: options.europeLocation ?? "europe",
            },
          ]
        : []),
      ...eu.map((id) => ({ ...server(id, 4), ...slow })),
    ],
    [
      edge("users-na", "dns"),
      edge("users-eu", "dns"),
      ...targets.map((id) => edge("dns", id)),
      ...na.map((id) => edge("lb-na", id)),
      ...eu.map((id) => edge("lb-eu", id)),
    ],
  );
};

/** Two minutes of traffic from each continent. */
const twoContinentTraffic = (name: string, northAmerica: number, europe: number) => ({
  name,
  durationSeconds: 120,
  warmupSeconds: 15,
  events: [
    { atSeconds: 0, clients: "users-na", requestsPerSecond: northAmerica },
    { atSeconds: 0, clients: "users-eu", requestsPerSecond: europe },
  ],
});

export const USERS_ON_TWO_CONTINENTS = ProblemSchema.parse({
  id: "found-30-users-on-two-continents",
  version: 1,
  title: "Users on two continents",
  track: "foundations",
  difficulty: 6,
  concepts: ["regions", "dns", "latency"],
  lessons: ["lesson-47-regions"],
  unlockedComponents: ["load_balancer", "server"],
  story: `Your app runs in one region in North America, and it has found users in Europe: 400 of its 1,000 requests a second now come from there. Americans find it quick. Europeans find it sluggish, and they are right: every one of their requests crosses the Atlantic and back.

Keep the p99 under 80 ms for everyone and errors under 1%, for less than $950 a month. The check also plays a European evening, when Europe sends 650 requests a second.

The North American region stays as it is. You can add a region in Europe and change the DNS.`,
  startingDesign: twoContinentApp(),
  locks: [
    { node: "users-na" },
    { node: "users-eu" },
    { node: "lb-na" },
    { node: "na-1" },
    { node: "na-2" },
    { node: "na-3" },
    { node: "na-4" },
  ],
  visibleScenario: twoContinentTraffic("A usual day", 600, 400),
  hiddenScenarios: [
    twoContinentTraffic("Evening in Europe", 600, 650),
    twoContinentTraffic("A busier day", 660, 440),
  ],
  targets: [
    { metric: "latencyP99Ms", max: 80 },
    { metric: "errorRate", max: 0.01 },
    { metric: "monthlyCost", max: 950 },
  ],
  hints: [
    "Press play and look at the p99. How far do the European users' requests travel, and where to?",
    "Servers closer to Europe are a region of their own: a load balancer with servers behind it, connected from the DNS. Look at the new load balancer's Location.",
    "A DNS that fails over sends everyone to one region. Which routing sends each user to the region nearest them?",
    "In a European evening, 650 requests a second at about 12 ms each keep about 8 cores busy.",
  ],
  referenceSolutions: [
    twoContinentApp({ routing: "nearest", europeServers: 3 }),
    twoContinentApp({ routing: "nearest", europeServers: 3, europeFirst: true }),
  ],
  debrief: `Distance is latency that no server can remove. A round trip between North America and Europe takes about 90 ms however fast the servers are, so the only way to make Europeans' requests quick is to serve them from Europe.

That takes two things. A region in Europe, sized for Europe's own peak, which comes at a different hour from North America's. And a DNS that knows where users are: with [[latencyRouting|latency-based routing]] it answers each user with the nearest region that passes its checks, so it still fails over when a region goes down, at the price of the long trip until it is back.

The servers are the easy part. A real app also needs its data near its users, or each request still crosses the ocean to the database. Serving both continents all the time is an [[activeActive|active-active]] setup, with data copied between regions or each user's records kept in a home region.`,
  guide: [
    {
      title: "Far from Europe",
      body: `Everyone reaches the region in North America. Americans are about 20 ms away from it, Europeans about 90.`,
      task: {
        instruction: "Press play and look at the p99 latency.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 5 },
            { kind: "metric", metric: "latencyP99Ms", above: 100 },
          ],
        },
        feedback: `The p99 is well over 100 ms: the European requests, 40% of all, each spend about 90 ms just traveling.`,
      },
    },
    {
      title: "A region in Europe",
      body: `A region is drawn as its own load balancer with servers behind it. Each server has 4 cores, and a request takes about 12 ms on average.`,
      task: {
        instruction:
          'Add a load balancer and set its "Location" to Europe. Add two servers behind it, and connect the DNS to the new load balancer.',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "load_balancer", field: "location", equals: "europe" },
            { kind: "connection", from: "load_balancer", to: "server", every: true },
            { kind: "node", type: "server", min: 6 },
            { kind: "runs" },
          ],
        },
        feedback: `Nothing changes yet: the DNS fails over, so it sends everyone to its first region while that one passes its checks.`,
        example: twoContinentApp({ europeServers: 2 }),
      },
    },
    {
      title: "Send users to the nearest region",
      body: `With nearest routing, the DNS answers each user with the closest region that passes its checks.`,
      task: {
        instruction: 'Select the DNS and set "Routing" to Nearest region. Run for a while.',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "dns", field: "routing", equals: "nearest" },
            { kind: "runFor", seconds: 10 },
            { kind: "metric", metric: "latencyP99Ms", below: 80 },
          ],
        },
        feedback: `Each continent is now served next door, and the p99 falls from about 125 ms to about 60.`,
        example: twoContinentApp({ routing: "nearest", europeServers: 2 }),
      },
    },
    {
      title: "Europe's evening",
      body: `In a European evening, Europe sends 650 requests a second, all to the European region now.`,
      question: {
        prompt: "How many servers does the European region need for its evening?",
        options: [
          {
            text: "Three: with 650 requests a second, two would be nearly full, and three about 65%.",
            correct: true,
            explanation:
              "650 × 0.012 s ≈ 7.8 busy cores. Two servers have 8, so requests would queue and the p99 would climb. Three leave room.",
          },
          {
            text: "Two: North America takes over whatever the two in Europe are too busy to answer.",
            correct: false,
            explanation:
              "The DNS sends users elsewhere only when a region fails its checks. A busy region still passes them, so its users wait there.",
          },
          {
            text: "Four: Europe should have the same number as North America, to be treated alike.",
            correct: false,
            explanation: "It works, but costs one idle server more than needed, and goes over the budget.",
          },
        ],
      },
    },
    {
      title: "Room for the evening",
      body: `Give the European region its third server.`,
      task: {
        instruction: "Add a third server behind the European load balancer. Then press **Check solution**.",
        done: {
          kind: "all",
          conditions: [
            { kind: "node", type: "server", min: 7 },
            { kind: "connection", from: "load_balancer", to: "server", every: true },
            { kind: "runs" },
          ],
        },
        feedback: `Europe now has room for its evening. Press **Check solution**.`,
        example: twoContinentApp({ routing: "nearest", europeServers: 3 }),
      },
    },
  ],
});
