import { ProblemSchema } from "@sdi/schema";
import { cache, design } from "../foundations-designs";
import { clients, database, edge, loadBalancer, server, steady } from "../parts";

/**
 * A link shortener's redirects: users 100 ms away click 5,000 popular short links, through a load
 * balancer to two servers that look each link up in a 2-core database. With `cdn`, a CDN with room for
 * that many redirects sits in front; with `cacheItems`, the servers share a cache of that size.
 */
const shortLinks = (rate: number, { cdn, cacheItems }: { cdn?: number; cacheItems?: number } = {}) => {
  const users = { ...clients(rate), dataItems: 5_000, writeShare: 0, networkRoundTripMs: 100 };
  const nodes: object[] = [users, loadBalancer(), server("api-1", 4), server("api-2", 4), database(2)];
  const edges = [edge("lb", "api-1"), edge("lb", "api-2"), edge("api-1", "db"), edge("api-2", "db")];
  if (cacheItems) {
    nodes.push(cache(cacheItems));
    edges.push(edge("api-1", "cache"), edge("api-2", "cache"));
  }
  if (!cdn) return design(nodes, [edge("users", "lb"), ...edges]);
  return design(
    [
      ...nodes,
      {
        id: "cdn",
        type: "cdn" as const,
        edgeRoundTripMs: 15,
        cacheableShare: 1,
        capacityItems: cdn,
        ttlSeconds: 3600,
      },
    ],
    [edge("users", "cdn"), edge("cdn", "lb"), ...edges],
  );
};

export const SHORT_LINKS = ProblemSchema.parse({
  id: "found-17-short-links",
  version: 1,
  title: "A short link goes viral",
  track: "foundations",
  difficulty: 4,
  concepts: ["cdn", "caching", "latency", "bottlenecks"],
  lessons: ["lesson-31-cdn-and-object-storage", "lesson-20-url-shortener"],
  unlockedComponents: ["server", "cache", "cdn"],
  story: `Your link shortener turns short links into redirects to the full address. A campaign made a few thousand of its links popular, and clicks jumped to 5,000 a second. Most of the people clicking are on another continent, 100 ms from your data center. The database, a 2-core machine the team will not change, looks up every link and refuses over a third of the clicks.

A redirect for a given link is the same for everyone. Get errors under 0.1% and the p99 under 50 ms, for at most $800 a month. The check also runs with 10% more traffic.`,
  startingDesign: shortLinks(5000),
  locks: [
    {
      node: "users",
      fields: ["requestsPerSecond", "dataItems", "popularitySkew", "writeShare", "networkRoundTripMs"],
    },
    { node: "db", fields: ["cores", "maxConnections", "readTime", "writeTime"] },
  ],
  visibleScenario: steady("Today's traffic"),
  hiddenScenarios: [steady("10% more traffic", 5500)],
  targets: [
    { metric: "errorRate", max: 0.001 },
    { metric: "latencyP99Ms", max: 50 },
    { metric: "monthlyCost", max: 800 },
  ],
  hints: [
    "Even with no errors at all, how fast can a request be that travels 100 ms there and back?",
    "A cache next to the servers saves the database, but the clicks still make the long trip. What could answer them nearer the users?",
    "A redirect is the same for every user. Put a CDN in front of the load balancer, and let it keep every link.",
  ],
  referenceSolutions: [shortLinks(5000, { cdn: 10_000 }), shortLinks(5000, { cdn: 5_000 })],
  debrief: `Two things held this design back: a database with no room, and a network trip of 100 ms that no server change can shorten. A [[cache]] fixes the first, but every click still crosses the ocean, so the p99 stays well above 100 ms. Adding servers fixes neither.

A [[cdn|CDN]] fixes both. Redirects are the same for everyone, so the edge answers almost every click 15 ms from the user, and the few misses (each link's first click in the hour) are all that reach the servers and the database. The database went from refusing a third of the clicks to almost idle.

Real link shorteners do exactly this, with one catch: a redirect served from the edge never reaches the servers, so click counting has to happen elsewhere, for example from the CDN's own logs.`,
  guide: [
    {
      title: "Two problems",
      body: `First see what fails and how slow the rest is.`,
      task: {
        instruction: "Press play and look at the error rate and latency.",
        done: { kind: "metric", metric: "errorRate", above: 0.1 },
        feedback: `The database refuses over a third of the lookups, and even the requests that succeed take over 100 ms, because the trip alone is 100 ms there and back.`,
      },
    },
    {
      title: "Answer near the users",
      body: `A [[cdn|CDN]] in front of the load balancer answers a redirect it holds from an edge location 15 ms from the users; only misses travel on.`,
      task: {
        instruction:
          "Add a CDN, replace the connection from users to the load balancer with users to CDN and CDN to load balancer, and set the CDN's cacheable share to 1: every redirect is the same for everyone.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connection", from: "clients", to: "cdn" },
            { kind: "connection", from: "cdn", to: "load_balancer" },
            { kind: "setting", type: "cdn", field: "cacheableShare", atLeast: 1 },
            { kind: "metric", metric: "errorRate", below: 0.001 },
          ],
        },
        feedback: `The edge answers almost every click, so the database is nearly idle and requests take about 15 ms. Press **Check solution** to replay today's traffic and 10% more.`,
        example: shortLinks(5000, { cdn: 10_000 }),
      },
    },
  ],
});
