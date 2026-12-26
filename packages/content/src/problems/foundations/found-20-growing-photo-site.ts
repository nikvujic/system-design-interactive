import { ProblemSchema } from "@sdi/schema";
import { cache, design } from "../foundations-designs";
import { clients, database, edge, loadBalancer, server, steady } from "../parts";

/**
 * A photo site that grows through three phases: users at `rate` requests a second (a tenth of them
 * writes) reaching one server, or a load balancer and `servers` 4-core servers, all using a 4-core
 * database split into `shards`, optionally with a cache of `cacheItems` in front.
 */
const photoSite = (
  rate: number,
  servers: number,
  { cacheItems, shards = 1 }: { cacheItems?: number; shards?: number } = {},
) => {
  const db = { ...database(4), shards };
  if (servers === 1)
    return design([clients(rate), server("api", 4), db], [edge("users", "api"), edge("api", "db")]);
  const ids = Array.from({ length: servers }, (_, i) => `api-${i + 1}`);
  const nodes: object[] = [clients(rate), loadBalancer(), ...ids.map((id) => server(id, 4)), db];
  const edges = [edge("users", "lb"), ...ids.flatMap((id) => [edge("lb", id), edge(id, "db")])];
  if (cacheItems) {
    nodes.push(cache(cacheItems));
    edges.push(...ids.map((id) => edge(id, "cache")));
  }
  return design(nodes, edges);
};

export const GROWING_PHOTO_SITE = ProblemSchema.parse({
  id: "found-20-growing-photo-site",
  version: 1,
  title: "Growing a photo site",
  track: "foundations",
  difficulty: 6,
  concepts: ["horizontal-scaling", "caching", "sharding", "capacity-planning"],
  lessons: ["lesson-05-caching", "lesson-42-sharding"],
  unlockedComponents: ["server", "load_balancer", "cache"],
  phaseTitle: "Launch",
  story: `You are launching a photo site. One 4-core server talks to a 4-core database, and the database machine is the biggest the team will buy. On launch day, 1,500 requests a second arrive, a tenth of them uploads and edits.

This problem has three phases, and each one builds on the design that passed the one before. For the launch: errors under 0.1% and the p99 under 25 ms, for at most $700 a month. The check also runs with 10% more traffic.`,
  startingDesign: photoSite(1500, 1),
  locks: [
    { node: "users", fields: ["requestsPerSecond", "dataItems", "popularitySkew", "writeShare"] },
    { node: "db", fields: ["cores", "maxConnections", "readTime", "writeTime"] },
  ],
  visibleScenario: steady("Launch day"),
  hiddenScenarios: [steady("10% more traffic", 1650)],
  targets: [
    { metric: "errorRate", max: 0.001 },
    { metric: "latencyP99Ms", max: 25 },
    { metric: "monthlyCost", max: 700 },
  ],
  hints: [
    "Press play and select the server. How busy is it, and what happens with 10% more traffic?",
    "Another server only helps if requests reach it: put a load balancer in front.",
  ],
  referenceSolutions: [photoSite(1500, 2), photoSite(1500, 3)],
  debrief: `The site grew through three classic steps. At launch, one server was the limit, and [[scalingOut|scaling out]] behind a [[loadBalancer|load balancer]] fixed it. With growth, the database became the bottleneck: a [[cache]] took most of the reads off it, while more servers handled the requests. On the front page, the writes alone were more than one database machine could take, which no cache can absorb, so the data was split into [[sharding|shards]], each taking its share of the writes.

Each step fixed the part that was full at that moment, and only that. Real systems grow the same way: measure, find the [[bottleneck]], fix it, and measure again, rather than building for a traffic level they may never see.`,
  guide: [
    {
      title: "Find out what is full",
      body: `Before adding anything, see which part is the limit.`,
      task: {
        instruction: "Press play and let the simulation run for a few seconds.",
        done: { kind: "runFor", seconds: 5 },
        feedback: `The server is close to its limit while the database has room. It copes on average, but short bursts queue up, and 10% more traffic leaves nothing spare.`,
      },
    },
    {
      title: "Share the requests",
      body: `A second server only helps if requests reach it, so a load balancer goes in front of both.`,
      task: {
        instruction:
          "Add a load balancer and a second server. Connect users to the load balancer, the load balancer to both servers, and both servers to the database; remove the old connection from users to api.",
        done: {
          kind: "all",
          conditions: [
            { kind: "node", type: "server", min: 2 },
            { kind: "connection", from: "clients", to: "load_balancer" },
            { kind: "connection", from: "load_balancer", to: "server", every: true },
            { kind: "connection", from: "server", to: "database", every: true },
          ],
        },
        feedback: `Each server now gets half the requests and stays well below its limit. Press **Check solution**.`,
        example: photoSite(1500, 2),
      },
    },
  ],
  phases: [
    {
      title: "Growth",
      story: `The site caught on: traffic grew to 5,000 requests a second, still a tenth of them writes. Your design from the launch still runs, but not well.

Keep errors under 0.1% and the p99 under 25 ms, now for at most $1,200 a month. The database machine still cannot grow. The check also runs with 10% more traffic.`,
      traffic: { users: 5000 },
      visibleScenario: steady("Today's traffic"),
      hiddenScenarios: [steady("10% more traffic", 5500)],
      targets: [
        { metric: "errorRate", max: 0.001 },
        { metric: "latencyP99Ms", max: 25 },
        { metric: "monthlyCost", max: 1200 },
      ],
      hints: [
        "Select the database while it runs. Is it the servers that are full now?",
        "Most requests read the same popular photos. What could answer those reads before they reach the database?",
      ],
      referenceSolutions: [
        photoSite(5000, 4, { cacheItems: 10_000 }),
        photoSite(5000, 5, { cacheItems: 10_000 }),
      ],
      guide: [
        {
          title: "Keep popular photos close",
          body: `At 5,000 requests a second, two servers are too few, and once enough servers keep up, the database fills up as well: most of its work is reading the same popular photos. A cache answers those reads before they reach it.`,
          task: {
            instruction:
              "Add servers until there are four, connected like the others. Then add a cache and connect every server to it.",
            done: {
              kind: "all",
              conditions: [
                { kind: "node", type: "server", min: 4 },
                { kind: "connection", from: "server", to: "cache", every: true },
                { kind: "connection", from: "server", to: "database", every: true },
              ],
            },
            feedback: `The cache takes most of the reads, so the database has room again, and four servers share the requests. Press **Check solution**.`,
            example: photoSite(5000, 4, { cacheItems: 10_000 }),
          },
        },
      ],
    },
    {
      title: "The front page",
      story: `A photo of yours made the front page of a huge news site: 12,000 requests a second, still a tenth of them writes. That is 1,200 writes a second, every one of which must reach the database.

Keep errors under 0.1% and the p99 under 25 ms, for at most $2,000 a month. The database machine still cannot grow. The check also runs with 10% more traffic.`,
      traffic: { users: 12000 },
      visibleScenario: steady("Front page traffic"),
      hiddenScenarios: [steady("10% more traffic", 13200)],
      targets: [
        { metric: "errorRate", max: 0.001 },
        { metric: "latencyP99Ms", max: 25 },
        { metric: "monthlyCost", max: 2000 },
      ],
      hints: [
        "The cache cannot take writes. How much of the database's time do 1,200 writes a second use?",
        "One machine cannot take all the writes. Can the data, and so the writes, be split over several?",
      ],
      referenceSolutions: [
        photoSite(12000, 10, { cacheItems: 10_000, shards: 2 }),
        photoSite(12000, 9, { cacheItems: 50_000, shards: 2 }),
      ],
      guide: [
        {
          title: "Split the writes",
          body: `A cache cannot take writes: all 1,200 a second reach the database, at about 2.2 ms each, along with the reads the cache misses. Together that is more than its 4 cores should carry. Splitting the data into shards gives each machine only its share.`,
          task: {
            instruction:
              "Add servers until there are ten, each connected like the others, and set the database to 2 shards.",
            done: {
              kind: "all",
              conditions: [
                { kind: "node", type: "server", min: 10 },
                { kind: "setting", type: "database", field: "shards", atLeast: 2 },
              ],
            },
            feedback: `Each shard takes about half the writes and half the missed reads. Press **Check solution**.`,
            example: photoSite(12000, 10, { cacheItems: 10_000, shards: 2 }),
          },
        },
      ],
    },
  ],
});
