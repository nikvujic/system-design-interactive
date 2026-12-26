import { LessonSchema } from "@sdi/schema";
import { clients, edge, loadBalancer, server } from "../../problems/parts";
import { at, design } from "../designs";

/**
 * Map tiles: users 80 ms away request 5,000 tiles a second out of a million, the popular places far
 * more often. Two 16-core tile servers behind a load balancer draw each tile on request in about
 * 40 ms. `origin` decides what the users reach: the load balancer directly, a CDN in front of it, or
 * a CDN in front of object storage holding tiles drawn ahead of time (which is always placed).
 */
const mapTiles = (origin: "servers" | "cdnServers" | "cdnStorage") => {
  const users = {
    ...clients(5000),
    dataItems: 1_000_000,
    popularitySkew: 1.2,
    writeShare: 0,
    networkRoundTripMs: 80,
  };
  const renderer = (id: string) => ({
    ...server(id, 16),
    queueCapacity: 200,
    serviceTime: { kind: "lognormal" as const, medianMs: 40, p99Ms: 150 },
  });
  const store = {
    id: "tile-store",
    type: "object_storage" as const,
    responseTime: { kind: "lognormal" as const, medianMs: 30, p99Ms: 100 },
  };
  const cdn = {
    id: "cdn",
    type: "cdn" as const,
    edgeRoundTripMs: 15,
    cacheableShare: 1,
    capacityItems: 100_000,
    ttlSeconds: 86_400,
  };
  const nodes: object[] = [
    { ...users, ...at(0, 1) },
    { ...loadBalancer(), ...at(2, 1) },
    { ...renderer("tiles-1"), ...at(3, 0.5) },
    { ...renderer("tiles-2"), ...at(3, 1.5) },
    { ...store, ...at(2, 2.4) },
  ];
  const behind = [edge("lb", "tiles-1"), edge("lb", "tiles-2")];
  if (origin === "servers") return design(nodes, [edge("users", "lb"), ...behind]);
  const target = origin === "cdnServers" ? "lb" : "tile-store";
  return design(
    [...nodes, { ...cdn, ...at(1, 1.7) }],
    [edge("users", "cdn"), edge("cdn", target), ...behind],
  );
};

export const MAPS = LessonSchema.parse({
  id: "lesson-62-maps",
  title: "Case study: maps and tiles",
  level: 9,
  summary:
    "Serving a world map to millions: a pyramid of tiles, drawing them on request or ahead of time, popular places from the edge, and routes and live traffic.",
  concepts: ["maps", "cdn", "object-storage", "precomputation", "estimates"],
  unlockedComponents: ["cdn"],
  startingDesign: design([], []),
  steps: [
    {
      title: "A map in tiles",
      body: `A web map does not send the whole world at once. It cuts it into square images, tiles, at every zoom level, and the app loads only the tiles on screen.`,
      widget: "tiles",
      question: {
        prompt: "Why not draw every tile, down to street level, ahead of time?",
        options: [
          {
            text: "Street level alone has tens of billions of tiles, most of which nobody looks at.",
            correct: true,
            explanation:
              "Every level has four times as many tiles as the one above it. The low levels are small enough to draw completely. The deep levels are drawn ahead only where people actually look, and the rest when first requested.",
          },
          {
            text: "Streets change so often that most tiles would be out of date within a few minutes.",
            correct: false,
            explanation: "Roads and buildings change slowly; the cost is the sheer number of tiles.",
          },
          {
            text: "Phones cannot show images drawn beforehand, since every screen has its own size.",
            correct: false,
            explanation: "They show images all the time; the issue is how many there would be.",
          },
        ],
      },
    },
    {
      title: "Drawing tiles on request",
      body: `Here two tile servers draw each tile when it is asked for, about 40 ms of work, for users 80 ms away asking for 5,000 tiles a second.`,
      design: mapTiles("servers"),
      task: {
        instruction: "Press play and look at the error rate.",
        done: { kind: "metric", metric: "errorRate", above: 0.5 },
        feedback: `The servers can draw only a few hundred tiles a second, so most requests are refused and the rest wait in long queues.`,
      },
    },
    {
      title: "Popular places from the edge",
      body: `Most people look at the same cities, so the same tiles are asked for again and again. A tile is the same for everyone, which makes it a perfect file for a [[cdn|CDN]].`,
      task: {
        instruction:
          "Drag a CDN onto the canvas, and replace the connection from users to the load balancer with users to CDN and CDN to load balancer.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connection", from: "clients", to: "cdn" },
            { kind: "connection", from: "cdn", to: "load_balancer" },
            { kind: "metric", metric: "errorRate", below: 0.05 },
          ],
        },
        feedback: `The edge answers about 86% of tile requests in 15 ms and the errors are almost gone. But the servers are still fully busy drawing every tile someone asks for first, so the slowest requests still wait in their queues: the p99 is far over half a second.`,
        example: mapTiles("cdnServers"),
      },
    },
    {
      title: "Draw ahead what people look at",
      body: `The tile store holds tiles drawn ahead of time, in [[objectStorage|object storage]], for the places people actually look at. Object storage answers any number of requests at once.`,
      task: {
        instruction:
          "Remove the connection from the CDN to the load balancer, and connect the CDN to the tile store instead.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connection", from: "cdn", to: "object_storage" },
            { kind: "metric", metric: "latencyP99Ms", below: 300 },
          ],
        },
        feedback: `Misses now fetch a ready tile in about 30 ms instead of waiting for a busy server, and the p99 drops to the trip to the data center and back. Real map services mix both: tiles for popular areas are drawn ahead and kept in storage, and the rare rest are drawn on first request and stored for next time. Many now send map data as vector tiles and let the phone draw them, which also makes zooming smooth.`,
        example: mapTiles("cdnStorage"),
      },
    },
    {
      title: "Finding the route",
      body: `A road network is a graph of hundreds of millions of junctions. A shortest-path search such as Dijkstra's algorithm, run from scratch across a continent, explores millions of junctions for one route.`,
      question: {
        prompt: "How do route planners answer in milliseconds?",
        options: [
          {
            text: "They compute shortcuts between important junctions beforehand, and search among those.",
            correct: true,
            explanation:
              "Precomputing takes hours but is done ahead of time; each query then explores only thousands of junctions. Live traffic adjusts the travel times on top.",
          },
          {
            text: "They keep the routes between all pairs of places in a cache, and only look them up.",
            correct: false,
            explanation:
              "There are far too many pairs of places; shortcuts make every route quick without storing them all.",
          },
          {
            text: "They search all junctions in the usual way, on many fast computers at the same time.",
            correct: false,
            explanation:
              "Exploring millions of junctions per route would still be too slow at millions of routes a minute.",
          },
        ],
      },
    },
    {
      title: "Live traffic",
      body: `Phones with navigation open report their position every few seconds: millions of reports a second worldwide.`,
      question: {
        prompt: 'How do those reports become "traffic is slow on this road"?',
        options: [
          {
            text: "A stream processor matches reports to road segments, and keeps an average speed for each.",
            correct: true,
            explanation:
              "It is the same pattern as counting ad clicks: a stream partitioned by segment, windows of time, and only aggregates kept, which also protects each driver's privacy.",
          },
          {
            text: "Each report is stored in a database, and every route request reads the ones on its way.",
            correct: false,
            explanation:
              "Billions of rows a day queried on every route request would be slow and expensive; routes need per-road averages, not raw points.",
          },
          {
            text: "Drivers report a jam in the app, and a road counts as slow once enough of them have.",
            correct: false,
            explanation: "Some apps do, but most traffic data comes from measured speeds.",
          },
        ],
      },
    },
  ],
});
