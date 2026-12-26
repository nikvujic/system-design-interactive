import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, edge, steady } from "../parts";

/**
 * The first problems of the Foundations track. Each teaches one idea; the numbers were chosen so the
 * starting design misses its targets and the reference solutions pass every scenario with every seed,
 * which the content tests check.
 */
/**
 * A shop's 1,000 product images, loaded by users 150 ms from the data center straight from object
 * storage, or with `cdn` through a CDN 15 ms from them with that cacheable share and size.
 */
const worldImages = (rate: number, cdn?: { cacheableShare: number; capacityItems: number }) => {
  const users = {
    ...clients(rate),
    dataItems: 1_000,
    writeShare: 0,
    networkRoundTripMs: 150,
  };
  const images = {
    id: "images",
    type: "object_storage" as const,
    responseTime: { kind: "lognormal" as const, medianMs: 30, p99Ms: 100 },
  };
  if (!cdn) return design([users, images], [edge("users", "images")]);
  return design(
    [users, { id: "cdn", type: "cdn" as const, edgeRoundTripMs: 15, ttlSeconds: 3600, ...cdn }, images],
    [edge("users", "cdn"), edge("cdn", "images")],
  );
};

export const IMAGES_ABROAD = ProblemSchema.parse({
  id: "found-16-images-abroad",
  version: 1,
  title: "Images for faraway customers",
  track: "foundations",
  difficulty: 3,
  concepts: ["cdn", "latency", "object-storage"],
  lessons: ["lesson-31-cdn-and-object-storage"],
  unlockedComponents: ["cdn"],
  story: `Your shop's 1,000 product images live in object storage in a data center 150 ms from most of your customers, and pages load them 3,000 times a second. Storage answers in about 30 ms, but every image also makes the long trip, and pages feel slow.

The images and the customers stay where they are. Get the p99 of an image request under 60 ms and errors under 0.1%, for at most $100 a month. The check also runs with 10% more traffic.`,
  startingDesign: worldImages(3000),
  locks: [
    {
      node: "users",
      fields: ["requestsPerSecond", "dataItems", "popularitySkew", "writeShare", "networkRoundTripMs"],
    },
    { node: "images" },
  ],
  visibleScenario: steady("Today's traffic"),
  hiddenScenarios: [steady("10% more traffic", 3300)],
  targets: [
    { metric: "errorRate", max: 0.001 },
    { metric: "latencyP99Ms", max: 60 },
    { metric: "monthlyCost", max: 100 },
  ],
  hints: [
    "Press play: how much of each request's time is the storage, and how much the distance?",
    "Faster storage cannot shorten the trip. What could answer from close to the customers?",
    "A product image is the same for every customer. How much of what the CDN sees may it keep?",
  ],
  referenceSolutions: [
    worldImages(3000, { cacheableShare: 1, capacityItems: 1_000 }),
    worldImages(3000, { cacheableShare: 1, capacityItems: 10_000 }),
  ],
  debrief: `Distance was the problem, not the storage. A [[cdn|CDN]] answers from an edge location near the customers, so an image it holds takes the 15 ms trip to the edge instead of 150 ms to the data center and back.

The p99 is the hard part: it only drops once almost every request is a hit. The CDN starts out assuming 80% of files are the same for everyone, and then one request in five would still make the long trip, holding the p99 over 200 ms however big the edge is. Product images are identical for every customer, so all of them can be kept. With room for all 1,000 and an hour's time to live, each image misses only the first time it is asked for in that hour.

The same design also takes almost all the load off the origin, which is why CDNs usually cut the bill as well, though data delivered is what they charge for and this cost model leaves that out.`,
  guide: [
    {
      title: "Where the time goes",
      body: `First see what an image request costs.`,
      task: {
        instruction: "Press play and look at the latency tiles.",
        done: { kind: "metric", metric: "latencyP99Ms", above: 150 },
        feedback: `Half the requests take about 180 ms: 150 for the trip and about 30 for the storage. No storage setting can shorten the trip.`,
      },
    },
    {
      title: "An edge near the customers",
      body: `A [[cdn|CDN]] keeps copies of files in locations near the users and answers from there.`,
      task: {
        instruction:
          "Drag a CDN onto the canvas. Replace the connection from users to images with users to CDN and CDN to images.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connection", from: "clients", to: "cdn" },
            { kind: "connection", from: "cdn", to: "object_storage" },
            { kind: "nodeMetric", type: "cdn", metric: "hitRate", above: 0.5 },
          ],
        },
        feedback: `Most requests now take 15 ms, but the p99 is still over 200 ms: the CDN answers only about 80% of them.`,
        example: worldImages(3000, { cacheableShare: 0.8, capacityItems: 10_000 }),
      },
    },
    {
      title: "Every image can be kept",
      body: `The CDN may keep only the share of files that are the same for every user, its **cacheable share**, which starts at 80%.`,
      task: {
        instruction: "Select the CDN and set its cacheable share to 1.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "cdn", field: "cacheableShare", atLeast: 1 },
            { kind: "metric", metric: "latencyP99Ms", below: 60 },
          ],
        },
        feedback: `Nearly every request is a hit now, and the p99 drops to the trip to the edge plus a little. Press **Check solution** to replay today's traffic and 10% more.`,
        example: worldImages(3000, { cacheableShare: 1, capacityItems: 10_000 }),
      },
    },
  ],
});
