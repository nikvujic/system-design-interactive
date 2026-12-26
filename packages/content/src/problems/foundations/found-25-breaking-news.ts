import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, database, edge, loadBalancer, server } from "../parts";

/** Requests a second from a news site's three groups of users. */
type NewsTraffic = { readers: number; abroad: number; commenters: number };

/**
 * A news site of 5,000 articles: readers nearby, readers abroad 180 ms away, and commenters, who only
 * write. With `servers`, they reach that many 4-core servers (behind a load balancer if there are
 * several) and a database; with `cdn`, readers go through a CDN that may keep every article. Without
 * servers nothing is connected yet.
 */
const newspaper = (
  traffic: NewsTraffic,
  { servers = 0, cdn = false, databaseCores = 2, shards = 1 } = {},
) => {
  const ids = Array.from({ length: servers }, (_, i) => `api-${i + 1}`);
  const group = (id: keyof NewsTraffic, networkRoundTripMs: number, writeShare: number) => ({
    ...clients(traffic[id]),
    id,
    dataItems: 5000,
    networkRoundTripMs,
    writeShare,
  });
  const origin = servers > 1 ? "lb" : "api-1";
  const entrance = cdn ? "cdn" : origin;
  return design(
    [
      group("readers", 10, 0),
      group("abroad", 180, 0),
      group("commenters", 10, 1),
      ...(cdn
        ? [
            {
              id: "cdn",
              type: "cdn" as const,
              edgeRoundTripMs: 15,
              cacheableShare: 1,
              capacityItems: 10_000,
              ttlSeconds: 3600,
            },
          ]
        : []),
      ...(servers > 1 ? [loadBalancer()] : []),
      ...ids.map((id) => server(id, 4)),
      { ...database(databaseCores), shards },
    ],
    servers === 0
      ? []
      : [
          edge("readers", entrance),
          edge("abroad", entrance),
          edge("commenters", origin),
          ...(cdn ? [edge("cdn", origin)] : []),
          ...(servers > 1 ? ids.map((id) => edge("lb", id)) : []),
          ...ids.map((id) => edge(id, "db")),
        ],
  );
};

/** A minute of steady news traffic; the first 20 seconds are left out while a CDN fills. */
const newsMinute = (name: string, traffic: NewsTraffic) => ({
  name,
  durationSeconds: 60,
  warmupSeconds: 20,
  events: Object.entries(traffic).map(([clients, requestsPerSecond]) => ({
    atSeconds: 0,
    clients,
    requestsPerSecond,
  })),
});

const LOCAL_NEWS: NewsTraffic = { readers: 800, abroad: 2, commenters: 5 };
const NEWS_ABROAD: NewsTraffic = { readers: 800, abroad: 1500, commenters: 10 };
const BREAKING_TRAFFIC: NewsTraffic = { readers: 6000, abroad: 6000, commenters: 1500 };

export const BREAKING_NEWS = ProblemSchema.parse({
  id: "found-25-breaking-news",
  version: 1,
  title: "Breaking news",
  track: "foundations",
  difficulty: 7,
  concepts: ["building-from-scratch", "cdn", "latency", "write-scaling", "capacity-planning"],
  lessons: ["lesson-31-cdn-and-object-storage", "lesson-42-sharding"],
  unlockedComponents: ["server", "load_balancer", "cache", "cdn"],
  phaseTitle: "The local paper",
  story: `You build the website of a small newspaper, from nothing. There are 5,000 articles in a 2-core database. Readers nearby open 800 a second, a handful of people read from abroad, and a few write comments.

This problem has three phases, and each one builds on the design that passed the one before. For the start: connect all three groups of users, with errors under 0.1% and the p99 under 50 ms, for at most $300 a month. The check also runs with 10% more traffic.`,
  startingDesign: newspaper(LOCAL_NEWS),
  locks: [
    { node: "readers" },
    { node: "abroad" },
    { node: "commenters" },
    { node: "db", fields: ["maxConnections"] },
  ],
  visibleScenario: newsMinute("An ordinary day", LOCAL_NEWS),
  hiddenScenarios: [newsMinute("10% more traffic", { readers: 880, abroad: 2, commenters: 6 })],
  targets: [
    { metric: "errorRate", max: 0.001 },
    { metric: "latencyP99Ms", max: 50 },
    { metric: "monthlyCost", max: 300 },
  ],
  hints: [
    "Users cannot reach a database directly. What goes in between?",
    "A request keeps a core busy for about 2.4 ms. How many cores do 800 a second need, with some room?",
  ],
  referenceSolutions: [newspaper(LOCAL_NEWS, { servers: 1 })],
  debrief: `Three phases, three different limits. At the start, a single server was plenty, and anything more would have been paid for and not used.

Then distance became the problem. The server had room to grow, but no server is fast enough to make a 180 ms trip shorter. A [[cdn|CDN]] keeps the articles near the readers, and as a bonus takes nearly all reading off the server. It only works that well because an article is the same for everyone, and because there was room for all of them: with one article in fifty still coming from far away, the slowest 1% of readers would notice.

When the story broke, twelve thousand readers a second hardly mattered, since the CDN answered them. The comments did. They are writes, so no cache can answer them, and copies of the database would each have to apply every one. Only more room for writing helps: a larger database, or one split into [[sharding|shards]]. It is worth asking early which part of a system's traffic is writing, because that part is the hardest to make room for in a hurry.`,
  guide: [
    {
      title: "One server is enough",
      body: `800 requests a second, at about 2.4 ms of work each, keep about 2 cores busy. A server with 4 cores has room for that and for a busy moment.`,
      task: {
        instruction:
          "Add a server. Connect readers, abroad and commenters to it, and the server to the database. Then press play.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connection", from: "clients", to: "server", every: true },
            { kind: "connection", from: "server", to: "database", every: true },
            { kind: "metric", metric: "errorRate", below: 0.001 },
            { kind: "metric", metric: "latencyP99Ms", below: 50 },
          ],
        },
        feedback: `Everything is answered within a few milliseconds plus the trip, at about half of what the server can do, for $240 a month. Press **Check solution**.`,
        example: newspaper(LOCAL_NEWS, { servers: 1 }),
      },
    },
  ],
  phases: [
    {
      title: "Readers abroad",
      story: `Your reporting on the region is being shared around the world: 1,500 requests a second now come from readers abroad, 180 ms away.

They should not have to wait for the distance. Keep errors under 0.1% and get the p99 of everyone together under 100 ms, still for at most $300 a month. An article is the same for every reader. The check also runs with 10% more traffic.`,
      traffic: NEWS_ABROAD,
      visibleScenario: newsMinute("Read around the world", NEWS_ABROAD),
      hiddenScenarios: [newsMinute("10% more traffic", { readers: 880, abroad: 1650, commenters: 11 })],
      targets: [
        { metric: "errorRate", max: 0.001 },
        { metric: "latencyP99Ms", max: 100 },
        { metric: "monthlyCost", max: 300 },
      ],
      hints: [
        "A second server stops the errors. Does it change how far away the readers are?",
        "A CDN answers near the readers, but only what it may keep and has room for. Look at its settings: which articles are the same for everyone, and how many are there?",
      ],
      referenceSolutions: [newspaper(NEWS_ABROAD, { servers: 1, cdn: true })],
      guide: [
        {
          title: "Bring the articles closer",
          body: `The 180 ms are spent traveling, so only a shorter trip helps. A [[cdn|CDN]] keeps copies of the articles at places near the readers. Comments are writes, which it passes on, so the commenters can stay connected to the server.`,
          task: {
            instruction:
              "Add a CDN. Connect readers and abroad to it instead of to the server, and the CDN to the server. Every article is the same for everyone, so set its cacheable share to 1. Then let it run for half a minute while the CDN fills; at 5× speed that takes a few seconds.",
            done: {
              kind: "all",
              conditions: [
                { kind: "connection", from: "clients", to: "cdn", nodes: ["readers", "abroad"] },
                { kind: "connection", from: "cdn", to: "server" },
                { kind: "setting", type: "cdn", field: "cacheableShare", atLeast: 1 },
                { kind: "metric", metric: "errorRate", below: 0.001 },
                // The p99 stays near 200 until the CDN holds nearly every article, after about 30 seconds.
                { kind: "runFor", seconds: 35 },
                { kind: "metric", metric: "latencyP99Ms", below: 150 },
              ],
            },
            feedback: `Once the CDN holds the articles, nearly every reader is answered in 15 ms, wherever they are, and the server has little left to do. The first seconds were slow, while each article still had to make the long trip once. Press **Check solution**.`,
            example: newspaper(NEWS_ABROAD, { servers: 1, cdn: true }),
          },
        },
      ],
    },
    {
      title: "The story breaks",
      story: `You broke a story the whole world is talking about. Readers nearby and abroad now open 6,000 articles a second each, and 1,500 comments a second come in.

Keep errors under 0.1% and the p99 under 100 ms, for at most $700 a month. The check also runs with 10% more traffic.`,
      traffic: BREAKING_TRAFFIC,
      visibleScenario: newsMinute("The story breaks", BREAKING_TRAFFIC),
      hiddenScenarios: [newsMinute("10% more traffic", { readers: 6600, abroad: 6600, commenters: 1650 })],
      targets: [
        { metric: "errorRate", max: 0.001 },
        { metric: "latencyP99Ms", max: 100 },
        { metric: "monthlyCost", max: 700 },
      ],
      hints: [
        "Twelve thousand articles a second, and the CDN answers them. What does it pass on?",
        "A comment takes the database about 2.2 ms to write. How many cores do 1,500 a second keep busy?",
        "Would a copy of the database help, if every copy has to write every comment too?",
      ],
      referenceSolutions: [
        newspaper(BREAKING_TRAFFIC, { servers: 2, cdn: true, databaseCores: 5 }),
        newspaper(BREAKING_TRAFFIC, { servers: 2, cdn: true, shards: 3 }),
      ],
      guide: [
        {
          title: "Make room for writing",
          body: `The CDN answers the readers, so what reaches the server is mostly comments: 1,500 a second, as much as 4 cores can do. Each is a write that keeps a database core busy for about 2.2 ms, so together they need more than 3 cores, and the database has 2.`,
          task: {
            instruction:
              "Give the database 5 cores, which keeps the design under $700 a month. Add a second server and a load balancer: connect the CDN and the commenters to the load balancer, the load balancer to both servers, and both servers to the database.",
            done: {
              kind: "all",
              conditions: [
                { kind: "node", type: "server", min: 2 },
                { kind: "connection", from: "load_balancer", to: "server", every: true },
                { kind: "connection", from: "server", to: "database", every: true },
                // More cores and more shards both make room, so ask for the room itself.
                { kind: "nodeMetric", type: "database", metric: "utilization", below: 0.86 },
                { kind: "metric", metric: "errorRate", below: 0.001 },
              ],
            },
            feedback: `The servers share the comments, and the database keeps up with writing them. Three shards of 2 cores would do as well. Press **Check solution**.`,
            example: newspaper(BREAKING_TRAFFIC, { servers: 2, cdn: true, databaseCores: 5 }),
          },
        },
      ],
    },
  ],
});
