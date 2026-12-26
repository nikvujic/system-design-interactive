import { type Problem, ProblemSchema } from "@sdi/schema";
import { countedInWindows, historyLoad, shopWithReports } from "../lessons/designs";
import { clients, database, edge, loadBalancer, peak, server, steady, withUnconnected } from "./parts";

const design = (nodes: object[], edges: object[]) => ({ schemaVersion: 2, nodes, edges });

/** Behind a load balancer: clients -> lb -> each server. */
const balanced = (rate: number, servers: object[], algorithm?: "round_robin" | "least_connections") =>
  design(
    [clients(rate), loadBalancer(algorithm), ...servers],
    [edge("users", "lb"), ...servers.map((s) => edge("lb", (s as { id: string }).id))],
  );

const single = (rate: number, cores: number) =>
  design([clients(rate), server("api", cores)], [edge("users", "api")]);

/** A cache with room for this many items. */
const cache = (capacityItems: number) => ({
  id: "cache",
  type: "cache" as const,
  capacityItems,
  maxConnections: 10_000,
  lookupTime: { kind: "constant" as const, ms: 0.01 },
});

/** Users and a small database with nothing between them, for a design built from scratch. */
const usersAndDatabase = (rate: number) => design([clients(rate), database(2)], []);

/** Users -> one server -> the database, optionally with a cache every server uses. */
const oneServerWithData = (rate: number, cores: number, cacheItems?: number) =>
  design(
    [clients(rate), server("api", cores), database(2), ...(cacheItems ? [cache(cacheItems)] : [])],
    [edge("users", "api"), edge("api", "db"), ...(cacheItems ? [edge("api", "cache")] : [])],
  );

/** Three servers sharing a 4-core database that allows this many queries at once. */
const limitedDatabase = (rate: number, maxConnections: number) => {
  const ids = ["api-1", "api-2", "api-3"];
  return design(
    [clients(rate), loadBalancer(), ...ids.map((id) => server(id, 4)), { ...database(4), maxConnections }],
    [edge("users", "lb"), ...ids.flatMap((id) => [edge("lb", id), edge(id, "db")])],
  );
};

/** Photo uploads at 60 a second: a fast server hands each resize to a queue, taken by workers of these core counts. */
const thumbnails = (workerCores: number[]) =>
  design(
    [
      { ...clients(60), writeShare: 0 },
      server("api", 4),
      { id: "jobs", type: "queue" as const, maxDepth: 100_000 },
      ...workerCores.map((cores, i) => ({
        id: `worker-${i + 1}`,
        type: "worker" as const,
        cores,
        serviceTime: { kind: "lognormal" as const, medianMs: 40, p99Ms: 160 },
      })),
    ],
    [
      edge("users", "api"),
      edge("api", "jobs"),
      ...workerCores.map((_, i) => edge("jobs", `worker-${i + 1}`)),
    ],
  );

/**
 * A shop whose servers save every order in a database that writes about 600 orders a second and
 * takes at most 12 connections. Without workers the servers write directly; with them, the servers
 * queue each order and the workers save it.
 */
const flashSale = (rate: number, workerCores?: number[]) => {
  const workers = (workerCores ?? []).map((cores, i) => ({
    id: `worker-${i + 1}`,
    type: "worker" as const,
    cores,
    serviceTime: { kind: "lognormal" as const, medianMs: 2, p99Ms: 8 },
  }));
  const servers = ["api-1", "api-2"];
  return design(
    [
      { ...clients(rate), writeShare: 1 },
      loadBalancer(),
      ...servers.map((id) => server(id, 4)),
      {
        ...database(4),
        maxConnections: 12,
        writeTime: { kind: "lognormal" as const, medianMs: 6, p99Ms: 15 },
      },
      ...(workerCores ? [{ id: "orders", type: "queue" as const, maxDepth: 100_000 }] : []),
      ...workers,
    ],
    [
      edge("users", "lb"),
      ...servers.flatMap((id) => [edge("lb", id), edge(id, workerCores ? "orders" : "db")]),
      ...workers.flatMap((worker) => [edge("orders", worker.id), edge(worker.id, "db")]),
    ],
  );
};

/**
 * A chat service where half the requests send a message, which the database must write. The
 * database is the largest machine on offer (8 cores, locked); copies and shards are the levers.
 */
const chatMessages = (rate: number, { replicas = 0, shards = 1 } = {}) => {
  const ids = ["api-1", "api-2", "api-3"];
  return design(
    [
      { ...clients(rate), writeShare: 0.5 },
      loadBalancer(),
      ...ids.map((id) => server(id, 8)),
      { ...database(8, replicas), shards },
    ],
    [edge("users", "lb"), ...ids.flatMap((id) => [edge("lb", id), edge(id, "db")])],
  );
};

/**
 * A social app where one request in five saves a change to someone's profile: three servers and a
 * database of `cores` cores with `replicas` read replicas.
 */
const profiles = (rate: number, cores: number, replicas: number) => {
  const ids = ["api-1", "api-2", "api-3"];
  return design(
    [
      { ...clients(rate), writeShare: 0.2 },
      loadBalancer(),
      ...ids.map((id) => server(id, 4)),
      database(cores, replicas),
    ],
    [edge("users", "lb"), ...ids.flatMap((id) => [edge("lb", id), edge(id, "db")])],
  );
};

/**
 * A news site whose article pages take an expensive query to build (about 40 ms): three servers
 * look each page up in a cache that keeps it for 10 seconds, so headlines stay fresh, before asking
 * the database. A handful of articles get most of the reads.
 */
const newsSite = (
  rate: number,
  databaseCores: number,
  onMiss: "every_request_fetches" | "first_request_fetches" = "every_request_fetches",
) => {
  const ids = ["api-1", "api-2", "api-3"];
  return design(
    [
      { ...clients(rate), dataItems: 2000, popularitySkew: 1.3, writeShare: 0 },
      loadBalancer(),
      ...ids.map((id) => server(id, 4)),
      { ...cache(10_000), ttlSeconds: 10, onMiss },
      {
        ...database(databaseCores),
        readTime: { kind: "lognormal" as const, medianMs: 40, p99Ms: 120 },
      },
    ],
    [edge("users", "lb"), ...ids.flatMap((id) => [edge("lb", id), edge(id, "cache"), edge(id, "db")])],
  );
};

/**
 * A mobile app's users at 1,500 requests a second, behind a load balancer with two 4-core servers.
 * The app retries a failed request `retries` times, with the given wait and backoff.
 */
const mobileApp = (
  rate: number,
  retries: number,
  retryDelayMs: number,
  retryBackoff: "fixed" | "exponential" | "exponential_with_jitter",
) => {
  const app = balanced(rate, [server("api-1", 4), server("api-2", 4)]);
  return {
    ...app,
    nodes: app.nodes.map((node) =>
      (node as { id: string }).id === "users"
        ? { ...node, writeShare: 0, retries, retryDelayMs, retryBackoff }
        : node,
    ),
  };
};

/**
 * A social network whose posts live in a database split into shards of 2 cores each, behind three
 * 8-core servers. A few posts, a celebrity's, get a large share of all reads. Optionally a cache of
 * this many posts sits in front of the shards.
 */
const celebrityPosts = (rate: number, shards: number, cacheItems?: number) => {
  const ids = ["api-1", "api-2", "api-3"];
  return design(
    [
      { ...clients(rate), popularitySkew: 1.3, writeShare: 0.05 },
      loadBalancer(),
      ...ids.map((id) => server(id, 8)),
      {
        ...database(2),
        shards,
        readTime: { kind: "lognormal" as const, medianMs: 1, p99Ms: 4 },
      },
      ...(cacheItems ? [cache(cacheItems)] : []),
    ],
    [
      edge("users", "lb"),
      ...ids.flatMap((id) => [edge("lb", id), edge(id, "db"), ...(cacheItems ? [edge(id, "cache")] : [])]),
    ],
  );
};

const withDatabase = (rate: number, replicas: number) =>
  design(
    [
      clients(rate),
      loadBalancer(),
      server("api-1", 4),
      server("api-2", 4),
      server("api-3", 4),
      database(2, replicas),
    ],
    [edge("users", "lb"), ...["api-1", "api-2", "api-3"].flatMap((id) => [edge("lb", id), edge(id, "db")])],
  );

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

/**
 * Apps that give up after 300 ms and retry twice, sending `rate` requests a second through a load
 * balancer to two 4-core servers (about 3,300 a second together), each queueing up to `queueCapacity`.
 */
const impatientApps = (rate: number, queueCapacity: number) =>
  design(
    [
      { ...clients(rate), writeShare: 0, timeoutMs: 300, retries: 2 },
      loadBalancer(),
      { ...server("api-1", 4), queueCapacity },
      { ...server("api-2", 4), queueCapacity },
    ],
    [edge("users", "lb"), edge("lb", "api-1"), edge("lb", "api-2")],
  );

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

/**
 * A programming contest site: submissions at `rate` a second go through an api server into a queue,
 * and `judges` workers with 16 cores run each against its tests, about 2 s of one core.
 */
const contest = (rate: number, judges: number) => {
  const ids = Array.from({ length: judges }, (_, i) => `judge-${i + 1}`);
  return design(
    [
      { ...clients(rate), writeShare: 0 },
      server("api", 4),
      { id: "submissions", type: "queue" as const, maxDepth: 100_000 },
      ...ids.map((id) => ({
        id,
        type: "worker" as const,
        cores: 16,
        serviceTime: { kind: "lognormal" as const, medianMs: 2000, p99Ms: 6000 },
      })),
    ],
    [edge("users", "api"), edge("api", "submissions"), ...ids.map((id) => edge("submissions", id))],
  );
};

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

/**
 * A shop that queues an email for every order; workers with `workerCores` cores each hand them to an
 * email provider that takes about 190 ms an email and accepts at most 100 a second.
 */
const orderEmails = (workerCores: number[]) => {
  const ids = workerCores.map((_, i) => `worker-${i + 1}`);
  return design(
    [
      { ...clients(60), writeShare: 0 },
      server("api", 4),
      { id: "emails", type: "queue" as const, maxDepth: 100_000 },
      ...ids.map((id, i) => ({
        id,
        type: "worker" as const,
        cores: workerCores[i]!,
        serviceTime: { kind: "lognormal" as const, medianMs: 10, p99Ms: 30 },
      })),
      {
        id: "provider",
        type: "external_service" as const,
        responseTime: { kind: "lognormal" as const, medianMs: 180, p99Ms: 400 },
        rateLimitPerSecond: 100,
      },
    ],
    [
      edge("users", "api"),
      edge("api", "emails"),
      ...ids.flatMap((id) => [edge("emails", id), edge(id, "provider")]),
    ],
  );
};

/**
 * A shop that charges each order through a payment provider that takes about 360 ms, accepts 100 calls a
 * second and fails one in ten. Without `queued`, the server calls it while the customer waits; with it,
 * the server queues the charge and a worker makes the call, with the queue's retries.
 */
const orderPayments = (rate: number, queued?: { workerCores: number; retries: number }) =>
  design(
    [
      { ...clients(rate), writeShare: 0 },
      server("api", 4),
      ...(queued
        ? [
            { id: "orders", type: "queue" as const, maxDepth: 100_000, retries: queued.retries },
            {
              id: "worker-1",
              type: "worker" as const,
              cores: queued.workerCores,
              serviceTime: { kind: "lognormal" as const, medianMs: 5, p99Ms: 15 },
            },
          ]
        : []),
      {
        id: "payments",
        type: "external_service" as const,
        responseTime: { kind: "lognormal" as const, medianMs: 300, p99Ms: 1200 },
        rateLimitPerSecond: 100,
        failureShare: 0.1,
      },
    ],
    [
      edge("users", "api"),
      ...(queued
        ? [edge("api", "orders"), edge("orders", "worker-1"), edge("worker-1", "payments")]
        : [edge("api", "payments")]),
    ],
  );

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
const BREAKING_NEWS: NewsTraffic = { readers: 6000, abroad: 6000, commenters: 1500 };

/**
 * A shop whose product pages ask another company's service for suggestions: one server with room for 100
 * open pages. `calls` is how the shop treats those calls; by default it waits for as long as it takes.
 */
const suggestionShop = (
  calls: {
    timeoutMs?: number;
    onFailure?: "fail_request" | "go_without";
    breakerFailures?: number;
    breakerOpenMs?: number;
  } = {},
) =>
  design(
    [
      { ...clients(700), writeShare: 0 },
      { ...server("shop", 4), queueCapacity: 50, maxInProgress: 100 },
      {
        id: "suggestions",
        type: "external_service" as const,
        responseTime: { kind: "lognormal" as const, medianMs: 60, p99Ms: 200 },
        ...calls,
      },
    ],
    [edge("users", "shop"), edge("shop", "suggestions")],
  );

/** Two minutes of shop traffic during which the suggestions service is down for 20 seconds. */
const suggestionsOutage = (name: string, requestsPerSecond: number) => ({
  name,
  durationSeconds: 130,
  warmupSeconds: 10,
  events: [{ atSeconds: 0, requestsPerSecond }],
  outages: [{ node: "suggestions", atSeconds: 40, durationSeconds: 20 }],
});

/** An API on servers of 4 cores behind a load balancer, 2,000 requests a second; `api-1` and `api-2` come first. */
const crashSafe = (
  servers: number,
  checks: { healthCheckIntervalMs?: number; unhealthyAfter?: number } = {},
) => {
  const ids = Array.from({ length: servers }, (_, i) => `api-${i + 1}`);
  return design(
    [
      { ...clients(2000), writeShare: 0 },
      { ...loadBalancer(), ...checks },
      ...ids.map((id) => server(id, 4)),
    ],
    [edge("users", "lb"), ...ids.map((id) => edge("lb", id))],
  );
};

/** Two minutes in which one server crashes, at a moment between two health checks, and is down for a while. */
const serverCrash = (
  name: string,
  requestsPerSecond: number,
  node: string,
  atSeconds: number,
  durationSeconds = 30,
) => ({
  name,
  durationSeconds: 120,
  warmupSeconds: 10,
  events: [{ atSeconds: 0, requestsPerSecond }],
  outages: [{ node, atSeconds, durationSeconds }],
});

/** A server group for an office app whose requests take about 100 ms; each server finishes about 34 a second. */
const officeApp = (
  scaling: { targetUtilization?: number; minServers?: number; maxServers?: number } = {},
  requestsPerSecond = 60,
) =>
  design(
    [
      { ...clients(requestsPerSecond), writeShare: 0 },
      {
        id: "web",
        type: "server_group" as const,
        cores: 4,
        queueCapacity: 100,
        serviceTime: { kind: "lognormal" as const, medianMs: 100, p99Ms: 400 },
        minServers: 2,
        maxServers: 10,
        targetUtilization: 0.9,
        bootSeconds: 30,
        ...scaling,
      },
    ],
    [edge("users", "web")],
  );

/** Fifteen minutes: quiet, a climb to the morning peak, the peak, and quiet again. */
const officeMorning = (name: string, peak: number, climbSeconds: number) => ({
  name,
  durationSeconds: 900,
  warmupSeconds: 30,
  events: [
    { atSeconds: 0, requestsPerSecond: 60 },
    { atSeconds: 180, requestsPerSecond: peak, rampSeconds: climbSeconds },
    { atSeconds: 600, requestsPerSecond: 60, rampSeconds: 60 },
  ],
});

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

/**
 * An app on two continents, 500 requests a second from each with one write in ten, each sent to its
 * nearest region of two servers. The database is in North America; its copy in Europe answers the
 * European servers' reads and passes their writes on, and can take over after `takeOverAfterSeconds`.
 */
const copiedDatabase = (
  replication: "asynchronous" | "synchronous" = "asynchronous",
  takeOverAfterSeconds = 0,
) => {
  const region = (name: string, location: string) => [
    { ...loadBalancer(), id: `lb-${name}`, healthCheckIntervalMs: 1000, location },
    server(`${name}-1`, 4),
    server(`${name}-2`, 4),
  ];
  const db = (id: string, location: string) => ({ ...database(8), id, maxConnections: 400, location });
  return design(
    [
      { ...clients(500), id: "users-na", location: "north_america" },
      { ...clients(500), id: "users-eu", location: "europe" },
      {
        id: "dns",
        type: "dns" as const,
        routing: "nearest" as const,
        healthCheckIntervalMs: 5000,
        unhealthyAfter: 2,
        ttlSeconds: 30,
      },
      ...region("na", "north_america"),
      ...region("eu", "europe"),
      db("db-na", "north_america"),
      { ...db("db-eu", "europe"), replication, takeOverAfterSeconds },
    ],
    [
      edge("users-na", "dns"),
      edge("users-eu", "dns"),
      edge("dns", "lb-na"),
      edge("dns", "lb-eu"),
      ...["na-1", "na-2"].map((id) => edge("lb-na", id)),
      ...["eu-1", "eu-2"].map((id) => edge("lb-eu", id)),
      edge("na-1", "db-na"),
      edge("na-2", "db-na"),
      edge("eu-1", "db-eu"),
      edge("eu-2", "db-eu"),
      edge("db-na", "db-eu"),
    ],
  );
};

/** Three minutes; when the database in North America `fails`, it is down from 40 s nearly to the end. */
const databaseDay = (name: string, fails: boolean) => ({
  name,
  durationSeconds: 180,
  warmupSeconds: 15,
  events: [],
  outages: fails ? [{ node: "db-na", atSeconds: 40, durationSeconds: 135 }] : [],
});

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

/** About 20 ms of work a request, as the internal tool's handlers take. */
const toolWork = { kind: "lognormal" as const, medianMs: 20, p99Ms: 80 };

/** An internal tool's users sending to two 4-core servers behind a load balancer. */
const toolOnServers = (rate: number) =>
  design(
    [
      { ...clients(rate), writeShare: 0 },
      loadBalancer(),
      { ...server("tool-1", 4), serviceTime: toolWork },
      { ...server("tool-2", 4), serviceTime: toolWork },
    ],
    [edge("users", "lb"), edge("lb", "tool-1"), edge("lb", "tool-2")],
  );

/** The tool as one serverless function. */
const toolAsFunction = (rate: number) =>
  design(
    [
      { ...clients(rate), writeShare: 0 },
      { id: "tool", type: "function" as const, serviceTime: toolWork },
    ],
    [edge("users", "tool")],
  );

/** The tool on a server group of `cores`-core servers, from `minServers` to `maxServers`. */
const toolOnGroup = (rate: number, cores: number, minServers: number, maxServers: number) =>
  design(
    [
      { ...clients(rate), writeShare: 0 },
      {
        id: "tool",
        type: "server_group" as const,
        cores,
        queueCapacity: 100,
        serviceTime: toolWork,
        minServers,
        maxServers,
        targetUtilization: 0.7,
        bootSeconds: 90,
      },
    ],
    [edge("users", "tool")],
  );

/**
 * A shop's payment events, 600 a second keyed by customer, published by a server to a stream of
 * `partitions` read by `readers` workers of `cores` cores; recording a payment takes about 9 ms.
 */
const paymentEvents = (partitions: number, readers: number, cores = 2) => {
  const ids = Array.from({ length: readers }, (_, i) => `reader-${i + 1}`);
  return design(
    [
      { ...clients(600), writeShare: 0, dataItems: 50_000, popularitySkew: 0.8 },
      { ...server("api", 4), serviceTime: { kind: "constant" as const, ms: 0.5 } },
      { id: "payments", type: "stream" as const, partitions },
      ...ids.map((id) => ({
        id,
        type: "worker" as const,
        cores,
        serviceTime: { kind: "lognormal" as const, medianMs: 8, p99Ms: 25 },
      })),
    ],
    [edge("users", "api"), edge("api", "payments"), ...ids.map((id) => edge("payments", id))],
  );
};

/** 1,200 requests a second through a load balancer that checks every second to two 4-core servers. */
const slowServerShop = (balancer: object = {}) =>
  design(
    [
      { ...clients(1200), writeShare: 0 },
      { ...loadBalancer(), healthCheckIntervalMs: 1000, ...balancer },
      server("api-1", 4),
      server("api-2", 4),
    ],
    [edge("users", "lb"), edge("lb", "api-1"), edge("lb", "api-2")],
  );

/** A minute and a half in which 10,000 old orders are exported within ten seconds. */
const historyBurst = (name: string, customers: number) => ({
  name,
  durationSeconds: 90,
  warmupSeconds: 5,
  events: [
    { clients: "customers", atSeconds: 0, requestsPerSecond: customers },
    { clients: "history", atSeconds: 0, requestsPerSecond: 0 },
    { clients: "history", atSeconds: 10, requestsPerSecond: 1000 },
    { clients: "history", atSeconds: 20, requestsPerSecond: 0 },
  ],
});

/** A minute and a half in which one server works ten times as slowly for 40 seconds. */
const slowServerMinutes = (name: string, node: string, requestsPerSecond: number) => ({
  name,
  durationSeconds: 90,
  warmupSeconds: 10,
  events: [{ atSeconds: 0, requestsPerSecond }],
  outages: [{ node, atSeconds: 30, durationSeconds: 40, slowerBy: 10 }],
});

/** 2,400 requests a second through a load balancer that checks every second to three 4-core servers in these zones. */
const zonedShop = (zones: ("a" | "b" | "c")[]) =>
  design(
    [
      { ...clients(2400), writeShare: 0 },
      { ...loadBalancer(), healthCheckIntervalMs: 1000 },
      ...zones.map((zone, i) => ({ ...server(`api-${i + 1}`, 4), zone })),
    ],
    [edge("users", "lb"), ...zones.map((_, i) => edge("lb", `api-${i + 1}`))],
  );

/** A minute and a half in which one availability zone fails for 40 seconds. */
const zoneDown = (name: string, zone: "a" | "b" | "c") => ({
  name,
  durationSeconds: 90,
  warmupSeconds: 10,
  events: [{ atSeconds: 0, requestsPerSecond: 2400 }],
  zoneOutages: [{ zone, atSeconds: 30, durationSeconds: 40 }],
});

/** A minute in which one machine of the NoSQL database is down for 25 seconds, at this many requests a second. */
const machineDown = (name: string, requestsPerSecond: number) => ({
  name,
  durationSeconds: 60,
  warmupSeconds: 10,
  events: [{ atSeconds: 0, requestsPerSecond }],
  outages: [{ node: "store", atSeconds: 20, durationSeconds: 25 }],
});

/** Users -> one server -> a NoSQL database, with these settings, and optionally a cache in front of it. */
const keyValueShop = (users: object, store: object, cacheItems?: number) =>
  design(
    [
      { ...clients(2000), dataItems: 10_000, ...users },
      { ...server("api", 8), queueCapacity: 500, serviceTime: { kind: "constant" as const, ms: 0.5 } },
      {
        id: "store",
        type: "nosql_database" as const,
        machines: 4,
        copies: 1,
        cores: 2,
        maxConnections: 200,
        readConsistency: "quorum" as const,
        writeConsistency: "quorum" as const,
        readTime: { kind: "lognormal" as const, medianMs: 1, p99Ms: 5 },
        writeTime: { kind: "lognormal" as const, medianMs: 1, p99Ms: 5 },
        ...store,
      },
      ...(cacheItems === undefined ? [] : [cache(cacheItems)]),
    ],
    [edge("users", "api"), edge("api", "store"), ...(cacheItems === undefined ? [] : [edge("api", "cache")])],
  );

/** 2,000 cart requests a second, 40% of them writes. */
const cartShop = (store: object) => keyValueShop({ writeShare: 0.4, popularitySkew: 0.6 }, store);

/** 4,000 product page requests a second, over half of them for one product. */
const launchShop = (store: object, cacheItems?: number) =>
  keyValueShop(
    { requestsPerSecond: 4000, writeShare: 0.05, popularitySkew: 1.8 },
    { machines: 6, copies: 3, ...store },
    cacheItems,
  );

/**
 * A marketplace: 500 shoppers' requests a second, 40% of them searches, and sellers who change 50 products a
 * second, on one server with a database. With `index`, a search index the database feeds answers the searches.
 */
const marketplace = (index?: object, databaseCores = 4) =>
  design(
    [
      {
        ...clients(500),
        id: "shoppers",
        writeShare: 0,
        searchShare: 0.4,
        dataItems: 50_000,
        popularitySkew: 0.8,
      },
      { ...clients(50), id: "sellers", writeShare: 1, dataItems: 50_000, popularitySkew: 0 },
      { ...server("api", 8), queueCapacity: 500 },
      { ...database(databaseCores), id: "products" },
      ...(index
        ? [
            {
              id: "search",
              type: "search_index" as const,
              shards: 2,
              copies: 1,
              cores: 2,
              maxConnections: 100,
              searchTime: { kind: "lognormal" as const, medianMs: 10, p99Ms: 40 },
              indexTime: { kind: "lognormal" as const, medianMs: 4, p99Ms: 15 },
              ...index,
            },
          ]
        : []),
    ],
    [
      edge("shoppers", "api"),
      edge("sellers", "api"),
      edge("api", "products"),
      ...(index ? [edge("api", "search"), edge("products", "search")] : []),
    ],
  );

/** A minute with this many customers' requests and reports a second. */
const reportsMinute = (name: string, customers: number, reports: number) => ({
  name,
  durationSeconds: 60,
  warmupSeconds: 10,
  events: [
    { atSeconds: 0, clients: "customers", requestsPerSecond: customers },
    { atSeconds: 0, clients: "analysts", requestsPerSecond: reports },
  ],
});

/** A shop on the day a limited shoe goes on sale: shoppers look around, and every buyer lowers the same stock. */
const shoeSale = (database: Record<string, unknown> = {}, cacheItems = 0) =>
  design(
    [
      { ...clients(1500), id: "shoppers", writeShare: 0.02 },
      { ...clients(300), id: "buyers", dataItems: 1, popularitySkew: 0, writeShare: 1 },
      { ...server("shop", 8), queueCapacity: 200 },
      {
        id: "db",
        type: "database" as const,
        cores: 4,
        maxConnections: 200,
        readTime: { kind: "lognormal" as const, medianMs: 0.5, p99Ms: 2.5 },
        writeTime: { kind: "lognormal" as const, medianMs: 2, p99Ms: 6 },
        rowLockMs: 4,
        ...database,
      },
      ...(cacheItems > 0 ? [cache(cacheItems)] : []),
    ],
    [
      edge("shoppers", "shop"),
      edge("buyers", "shop"),
      edge("shop", "db"),
      ...(cacheItems > 0 ? [edge("shop", "cache")] : []),
    ],
  );

/** A minute of the sale with this many buyers a second. */
const saleMinute = (name: string, buyers: number) => ({
  name,
  durationSeconds: 60,
  warmupSeconds: 10,
  events: [{ atSeconds: 0, clients: "buyers", requestsPerSecond: buyers }],
});

/**
 * A payment provider that reports 50 payments a second, waits a second for each answer and sends what was not
 * answered in time again. Every payment is booked in a warehouse system that takes most of a second, refuses more
 * than 100 calls a second and fails one in fifty: by the receiver while the provider waits, or by a worker.
 */
const paymentNews = (booker?: { cores: number; retries?: number; retryDelayMs?: number }) => {
  const { cores = 0, ...retries } = booker ?? {};
  return design(
    [
      {
        ...clients(50),
        id: "provider",
        writeShare: 0,
        timeoutMs: 1000,
        retries: 3,
        retryDelayMs: 1000,
        retryBackoff: "exponential" as const,
      },
      server("receiver", 2),
      ...(booker
        ? [
            { id: "events", type: "queue" as const, maxDepth: 100_000, ...retries },
            {
              id: "booker",
              type: "worker" as const,
              cores,
              serviceTime: { kind: "lognormal" as const, medianMs: 2, p99Ms: 8 },
            },
          ]
        : []),
      {
        id: "warehouse",
        type: "external_service" as const,
        responseTime: { kind: "lognormal" as const, medianMs: 800, p99Ms: 3000 },
        rateLimitPerSecond: 100,
        failureShare: 0.02,
      },
    ],
    [
      edge("provider", "receiver"),
      ...(booker
        ? [edge("receiver", "events"), edge("events", "booker"), edge("booker", "warehouse")]
        : [edge("receiver", "warehouse")]),
    ],
  );
};

/** Four minutes of payments during which the warehouse system is down for half a minute. */
const warehouseOutage = (name: string, requestsPerSecond: number) => ({
  name,
  durationSeconds: 240,
  warmupSeconds: 10,
  events: [{ atSeconds: 0, requestsPerSecond }],
  outages: [{ node: "warehouse", atSeconds: 40, durationSeconds: 30 }],
});

/**
 * A shop to run failure drills on: shoppers -> lb -> two servers -> database and reviews, and buyers -> checkout ->
 * database and mailer. With `senders`, a worker with that many cores sends the mails from a queue.
 */
const drillShop = (
  options: { checks?: object; reviews?: object; senders?: number; mails?: object; mailer?: object } = {},
) => {
  const { senders } = options;
  const shop = (id: string, cores: number) => ({
    ...server(id, cores),
    queueCapacity: 50,
    maxInProgress: 100,
    serviceTime: { kind: "lognormal" as const, medianMs: 3, p99Ms: 12 },
  });
  return design(
    [
      { ...clients(600), id: "shoppers", writeShare: 0 },
      { ...clients(20), id: "buyers", writeShare: 1 },
      { ...loadBalancer(), ...options.checks },
      shop("shop-1", 4),
      shop("shop-2", 4),
      shop("checkout", 2),
      { ...database(2), maxConnections: 200 },
      {
        id: "reviews",
        type: "external_service" as const,
        responseTime: { kind: "lognormal" as const, medianMs: 50, p99Ms: 150 },
        ...options.reviews,
      },
      ...(senders
        ? [
            { id: "mails", type: "queue" as const, maxDepth: 10_000, ...options.mails },
            {
              id: "sender",
              type: "worker" as const,
              cores: senders,
              serviceTime: { kind: "lognormal" as const, medianMs: 2, p99Ms: 8 },
            },
          ]
        : []),
      {
        id: "mailer",
        type: "external_service" as const,
        responseTime: { kind: "lognormal" as const, medianMs: 200, p99Ms: 800 },
        ...options.mailer,
      },
    ],
    [
      edge("shoppers", "lb"),
      edge("lb", "shop-1"),
      edge("lb", "shop-2"),
      edge("shop-1", "db"),
      edge("shop-2", "db"),
      edge("shop-1", "reviews"),
      edge("shop-2", "reviews"),
      edge("buyers", "checkout"),
      edge("checkout", "db"),
      ...(senders
        ? [edge("checkout", "mails"), edge("mails", "sender"), edge("sender", "mailer")]
        : [edge("checkout", "mailer")]),
    ],
  );
};

/** Health checks every second, and reviews that pages wait 200 ms for, go without, and stop asking for. */
const CHECKED = { healthCheckIntervalMs: 1000, unhealthyAfter: 2 };
const SPARED = { timeoutMs: 200, onFailure: "go_without" as const, breakerFailures: 20 };

/** Three drills in turn, half a minute each: a server crashes, the reviews answer slowly, the mailer is down. */
const drillsInTurn = {
  name: "Three drills in turn",
  durationSeconds: 200,
  warmupSeconds: 10,
  outages: [
    { node: "shop-1", atSeconds: 30.5, durationSeconds: 30 },
    { node: "reviews", atSeconds: 80, durationSeconds: 30, slowerBy: 30 },
    { node: "mailer", atSeconds: 130, durationSeconds: 30 },
  ],
};

const twoAtOnce = {
  name: "A crash while reviews are slow",
  durationSeconds: 200,
  warmupSeconds: 10,
  outages: [
    { node: "reviews", atSeconds: 60, durationSeconds: 30, slowerBy: 30 },
    { node: "shop-1", atSeconds: 65.5, durationSeconds: 20 },
  ],
};

/** The votes of a quiz show, counted per round of 10 seconds after this wait. */
const voteCount = (options: { wait?: number; partitions?: number; cores?: number; workers?: number } = {}) =>
  countedInWindows({ ...options, users: "viewers", stream: "votes" });

/** Two minutes of a show, so that ten rounds end after the first 20 seconds, which are left out. */
const showMinutes = (name: string, requestsPerSecond: number) => ({
  name,
  durationSeconds: 120,
  warmupSeconds: 20,
  events: [{ atSeconds: 0, requestsPerSecond }],
});

/**
 * Parcel scans on their way to the tables behind reports: scanners -> server -> queue -> loader. Each scan takes a
 * core about 100 ms. A loader that runs every so many seconds takes 20 seconds to start; 0 is always on.
 */
const parcelScans = (rate: number, cores: number, runEverySeconds = 0, loaders = 1) => {
  const ids = Array.from({ length: loaders }, (_, i) => (loaders === 1 ? "loader" : `loader-${i + 1}`));
  return design(
    [
      { ...clients(rate), id: "scanners", writeShare: 0, popularitySkew: 0 },
      server("api", 2),
      { id: "scans", type: "queue" as const, maxDepth: 200_000 },
      ...ids.map((id) => ({
        id,
        type: "worker" as const,
        cores,
        serviceTime: { kind: "lognormal" as const, medianMs: 90, p99Ms: 240 },
        runEverySeconds,
        startupSeconds: 20,
      })),
    ],
    [edge("scanners", "api"), edge("api", "scans"), ...ids.map((id) => edge("scans", id))],
  );
};

/** An hour with 5 scans a second, and a plane whose parcels pass the scanners within two minutes. */
const planeHour = (name: string, scans: number, atSeconds: number) => ({
  name,
  durationSeconds: 3600,
  warmupSeconds: 600,
  events: [
    { atSeconds: 0, requestsPerSecond: 5 },
    { atSeconds, requestsPerSecond: scans },
    { atSeconds: atSeconds + 120, requestsPerSecond: 5 },
  ],
});

/** A minute in which sellers import catalogs for 20 seconds: `imported` changes a second instead of 50. */
const catalogImport = (name: string, shoppers: number, imported: number) => ({
  name,
  durationSeconds: 60,
  warmupSeconds: 10,
  events: [
    { atSeconds: 0, clients: "shoppers", requestsPerSecond: shoppers },
    { atSeconds: 0, clients: "sellers", requestsPerSecond: 50 },
    { atSeconds: 20, clients: "sellers", requestsPerSecond: imported },
    { atSeconds: 40, clients: "sellers", requestsPerSecond: 50 },
  ],
});

export const FOUNDATIONS: Problem[] = [
  {
    id: "found-01-one-server",
    version: 1,
    title: "One server isn't enough",
    track: "foundations",
    difficulty: 1,
    concepts: ["horizontal-scaling", "load-balancing"],
    lessons: ["lesson-03-load-balancing", "lesson-01-capacity"],
    unlockedComponents: ["server", "load_balancer"],
    story: `Your app was mentioned in a popular newsletter, and traffic jumped to about 2,000 requests per second. Everything still runs on the single server you started with, and users are seeing errors.

Get the [[errorRate|error rate]] under 0.1% and keep the slowest requests fast, within a budget of $300 a month. Traffic may run up to 10% higher than today, and your design will be checked against that too.`,
    startingDesign: single(2000, 4),
    locks: [{ node: "users" }],
    visibleScenario: steady("Today's traffic"),
    hiddenScenarios: [steady("10% more traffic", 2200)],
    targets: [
      { metric: "errorRate", max: 0.001 },
      { metric: "latencyP99Ms", max: 20 },
      { metric: "monthlyCost", max: 300 },
    ],
    hints: [
      "Press play and look at the server. How busy is it, and what happens to requests when its queue is full?",
      "One machine has a limit. Could the work be shared between more than one?",
      "A [[loadBalancer|load balancer]] can send each request to the next server in turn.",
    ],
    referenceSolutions: [balanced(2000, [server("api-1", 4), server("api-2", 4)]), single(2000, 8)],
    debrief: `A server can only finish so many requests per second: its [[capacity]]. Once requests arrive faster than that, they wait in its [[queue]], and when the queue is full the rest are turned away as errors.

You fixed it either by adding servers behind a load balancer ([[scalingOut|scaling out]]) or by giving the server more cores ([[scalingUp|scaling up]]). Real services usually scale out, because a fleet of servers can keep growing and survives losing one of them. The next problem compares the two more closely.`,
    guide: [
      {
        title: "Find out what is wrong",
        body: `Before changing anything, see where the problem is. Press play and look at each component and at the tiles under the canvas.`,
        task: {
          instruction: "Press play and let the simulation run for a few seconds.",
          done: { kind: "runFor", seconds: 5 },
          feedback: `The server is at 100% and about 16% of requests fail. Its 4 cores can finish about 1,670 requests per second; of the 2,000 arriving each second, the rest are turned away once its [[queue]] is full. The p99 is near 70 ms because the requests that do get in wait in a full queue.`,
        },
      },
      {
        title: "Two ways to add capacity",
        body: `You can give the server more cores ([[scalingUp|scaling up]]) or add servers that share the traffic ([[scalingOut|scaling out]]). Both fit the budget here.

This walkthrough scales out, which is how most services grow: a fleet of servers can keep growing and survives losing a machine. Sharing traffic takes a [[loadBalancer|load balancer]] in front of the servers.`,
        task: {
          instruction: "Add a load balancer from the Components tab.",
          done: { kind: "node", type: "load_balancer" },
          feedback: `The load balancer is on the canvas, but requests only travel along connections, so nothing goes through it yet.`,
          example: withUnconnected(single(2000, 4), loadBalancer()),
        },
      },
      {
        title: "Put it in front",
        body: `Users can send to only one place. The connection from users to the server has to make way for one to the load balancer.`,
        task: {
          instruction:
            "Delete the connection from users to the server, connect users to the load balancer, and connect the load balancer to the server.",
          done: {
            kind: "all",
            conditions: [
              { kind: "connection", from: "clients", to: "load_balancer" },
              { kind: "connection", from: "load_balancer", to: "server" },
            ],
          },
          feedback: `Requests now pass through the load balancer. With one server behind it nothing has changed yet: that server still gets every request.`,
          example: balanced(2000, [server("api", 4)]),
        },
      },
      {
        title: "Share the work",
        body: `With a second server behind it, the load balancer sends each request to the next server in turn.`,
        task: {
          instruction: "Add a second server and connect the load balancer to it.",
          done: {
            kind: "all",
            conditions: [
              { kind: "node", type: "server", min: 2 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
              { kind: "metric", metric: "latencyP99Ms", below: 20 },
            ],
          },
          feedback: `Each server now gets about 1,000 requests per second and is about 60% busy. The errors are gone and the p99 is around 8 ms, for $260 a month. Press **Check solution** to run the design against both scenarios, including the one with 10% more traffic.`,
          example: balanced(2000, [server("api", 4), server("api-2", 4)]),
        },
      },
    ],
  },
  {
    id: "found-02-bigger-or-more",
    version: 1,
    title: "Bigger box or more boxes?",
    track: "foundations",
    difficulty: 2,
    concepts: ["vertical-scaling", "horizontal-scaling", "cost"],
    lessons: ["lesson-03-load-balancing", "lesson-08-queues"],
    unlockedComponents: ["server", "load_balancer"],
    story: `Traffic is now about 3,000 requests per second, spread over two 4-core servers. Nothing fails, but the slowest requests are getting slow, and finance has capped the bill at $300 a month.

Get the [[p99]] latency under 12 ms without errors and within the budget. A third server would push the bill over it, so think about how the work is shared. Expect traffic up to 5% higher in the check.`,
    startingDesign: balanced(3000, [server("api-1", 4), server("api-2", 4)]),
    locks: [{ node: "users" }],
    visibleScenario: steady("Today's traffic"),
    hiddenScenarios: [steady("5% more traffic", 3150)],
    targets: [
      { metric: "latencyP99Ms", max: 12 },
      { metric: "errorRate", max: 0.001 },
      { metric: "monthlyCost", max: 300 },
    ],
    hints: [
      "What do you pay for besides the servers' cores?",
      "When one server has a queue and the other has a free core, does the free core help?",
      "Try one server with all the cores you can afford, and no load balancer.",
    ],
    referenceSolutions: [single(3000, 9)],
    debrief: `Two 4-core servers and one 8-core server have the same number of cores, but they do not behave the same. With two servers, a request can wait in one queue while a core on the other server sits idle. With one server, any free core takes the next request. Pooling the cores keeps queues shorter, so the slowest requests get faster. Dropping the load balancer also frees enough budget for a ninth core.

The catch is that one big machine has a ceiling and is a [[singlePointOfFailure|single point of failure]]: if it goes down, everything does. Real systems weigh that against the efficiency, and usually keep at least two servers for that reason.`,
    guide: [
      {
        title: "Find out what is wrong",
        body: `Before changing anything, see where the problem is. Press play and look at each component and at the tiles under the canvas.`,
        task: {
          instruction: "Press play and let the simulation run for a few seconds.",
          done: { kind: "runFor", seconds: 5 },
          feedback: `Nothing fails, but both servers are about 90% busy and the p99 is around 13.5 ms. At that level a request often arrives while all 4 cores of its server are taken, and it waits, even when the other server has a core free.`,
        },
      },
      {
        title: "Pool the cores",
        body: `Round robin picks a server for each request without knowing whether that server is free. One server with all 8 cores avoids that: whichever core is free takes the next request.`,
        task: {
          instruction:
            "Replace the two servers with a single 8-core server that the users connect to directly. The load balancer can go too.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "server", field: "cores", atLeast: 8 },
              { kind: "connection", from: "clients", to: "server" },
            ],
          },
          feedback: `The same 8 cores and the same traffic, yet the p99 drops to about 11 ms, because no request waits while a core sits free elsewhere. Removing the load balancer saves $20 a month as well.`,
          example: single(3000, 8),
        },
      },
      {
        title: "Spend the savings",
        body: `11 ms leaves little room under the 12 ms target, and the check also runs with 5% more traffic. The money saved pays for one more core.`,
        task: {
          instruction: "Give the server a ninth core.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "server", field: "cores", atLeast: 9 },
              { kind: "metric", metric: "latencyP99Ms", below: 10 },
            ],
          },
          feedback: `At 9 cores the server is about 80% busy and the p99 is under 9 ms, for $270 a month. Press **Check solution**. Keep the trade-off in mind: one machine is a [[singlePointOfFailure|single point of failure]].`,
          example: single(3000, 9),
        },
      },
    ],
  },
  {
    id: "found-03-busy-is-slow",
    version: 1,
    title: "Why is p99 so bad at 85% busy?",
    track: "foundations",
    difficulty: 2,
    concepts: ["utilization", "queueing", "latency-percentiles"],
    lessons: ["lesson-02-latency", "lesson-08-queues"],
    unlockedComponents: ["server", "load_balancer"],
    story: `Your two servers are about 85% busy. Nothing is failing, and there seems to be spare room, yet the slowest 1% of requests take noticeably longer than a request needs to be processed.

Bring the [[p99]] latency under 10 ms, with no errors and a budget of $400 a month. The check also runs with about 5% more traffic.`,
    startingDesign: balanced(2850, [server("api-1", 4), server("api-2", 4)]),
    locks: [{ node: "users" }],
    visibleScenario: steady("Today's traffic"),
    hiddenScenarios: [steady("5% more traffic", 3000)],
    targets: [
      { metric: "latencyP99Ms", max: 10 },
      { metric: "errorRate", max: 0.001 },
      { metric: "monthlyCost", max: 400 },
    ],
    hints: [
      "Open the charts and compare [[latency]] with how busy the servers are ([[utilization]]).",
      "At 85% busy, how often does a new request find every core taken?",
      "Lower the load on each server: more servers, or more cores per server.",
    ],
    referenceSolutions: [
      balanced(2850, [server("api-1", 4), server("api-2", 4), server("api-3", 4)]),
      balanced(2850, [server("api-1", 5), server("api-2", 5)]),
    ],
    debrief: `Requests do not arrive evenly; they come in random clumps. The busier a server is, the more often a clump finds every core taken, and those requests wait. Waiting grows slowly at first and then very quickly as a server approaches full, which is why latency suffers long before 100%.

That is why real services plan for headroom and usually aim to keep servers well below full during normal traffic. The cost of that headroom is the price of fast, predictable responses.`,
    guide: [
      {
        title: "Find out what is wrong",
        body: `Before changing anything, see where the problem is. Press play and look at each component and at the tiles under the canvas.`,
        task: {
          instruction: "Press play and let the simulation run for a few seconds.",
          done: { kind: "runFor", seconds: 5 },
          feedback: `Both servers are about 85% busy and the p99 is just over 10 ms, while a typical request (the [[p50]]) takes about 3 ms. Nothing fails, but the slowest requests spend more time waiting than being processed.`,
        },
      },
      {
        title: "Make room",
        body: `Waiting grows quickly as a server gets close to full. To bring the p99 down, make each server less busy: add a server, or add cores. Both fit the $400 budget; this walkthrough adds a server.`,
        task: {
          instruction: "Add a third server and connect the load balancer to it.",
          done: {
            kind: "all",
            conditions: [
              { kind: "node", type: "server", min: 3 },
              { kind: "metric", metric: "latencyP99Ms", below: 10 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `Each server is now under 60% busy and the p99 is about 8 ms, close to what processing alone takes. That headroom costs $120 a month more, $380 in total. Press **Check solution**.`,
          example: balanced(2850, [server("api-1", 4), server("api-2", 4), server("api-3", 4)]),
        },
      },
    ],
  },
  {
    id: "found-04-round-robin",
    version: 1,
    title: "Round robin isn't fair",
    track: "foundations",
    difficulty: 3,
    concepts: ["load-balancing", "least-connections"],
    lessons: ["lesson-03-load-balancing"],
    unlockedComponents: ["load_balancer"],
    story: `Your team inherited two servers of different sizes: an old 2-core machine and a newer 6-core one. They have 8 cores between them, more than enough for 2,000 requests per second, yet about 8% of requests fail.

The servers are what they are, and the budget is spent, so you cannot add or resize machines. Get the error rate under 0.1% and the p99 latency under 20 ms. The check also runs with 10% more traffic.`,
    startingDesign: balanced(2000, [server("small", 2), server("large", 6)]),
    locks: [{ node: "users" }, { node: "small" }, { node: "large" }],
    visibleScenario: steady("Today's traffic"),
    hiddenScenarios: [steady("10% more traffic", 2200)],
    targets: [
      { metric: "errorRate", max: 0.001 },
      { metric: "latencyP99Ms", max: 20 },
      { metric: "monthlyCost", max: 270 },
    ],
    hints: [
      "Press play. Which server is in trouble, and how much traffic does each one get?",
      "Round robin gives every server the same share, whatever its size.",
      "Select the load balancer and look at its algorithm.",
    ],
    referenceSolutions: [balanced(2000, [server("small", 2), server("large", 6)], "least_connections")],
    debrief: `[[roundRobin|Round robin]] sends each server the next request in turn, so both servers got half the traffic. Half was more than the small server could finish, while the large one sat mostly idle.

[[leastConnections|Least connections]] sends each request to the server with the fewest requests in progress. A server that falls behind builds up requests in progress, so it automatically gets fewer new ones. Real load balancers offer the same choice, plus weighted versions that also account for each server's size.`,
    guide: [
      {
        title: "Find out what is wrong",
        body: `Before changing anything, see where the problem is. Press play and look at each component and at the tiles under the canvas.`,
        task: {
          instruction: "Press play and let the simulation run for a few seconds.",
          done: { kind: "runFor", seconds: 5 },
          feedback: `The small server is at 100% and turns requests away, while the large one is under 40% busy. [[roundRobin|Round robin]] gives each server half the traffic, 1,000 requests per second, but the small server can finish only about 840.`,
        },
      },
      {
        title: "Share by how busy, not in turn",
        body: `A load balancer can also pick the server with the fewest requests in progress: [[leastConnections|least connections]]. A server that falls behind has more requests in progress, so it gets fewer new ones.`,
        task: {
          instruction: "Select the load balancer and change its algorithm to least connections.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "load_balancer", field: "algorithm", equals: "least_connections" },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `The small server still works hard, but it now gets only about as many requests as it can finish, and the large one takes the rest. The errors are gone without spending anything. Press **Check solution**.`,
          example: balanced(2000, [server("small", 2), server("large", 6)], "least_connections"),
        },
      },
    ],
  },
  {
    id: "found-05-database",
    version: 1,
    title: "The database is the bottleneck",
    track: "foundations",
    difficulty: 3,
    concepts: ["read-replicas", "bottlenecks"],
    lessons: ["lesson-04-bottlenecks", "lesson-06-read-replicas"],
    unlockedComponents: ["server", "load_balancer"],
    story: `Three servers share one database at 4,000 requests per second, and over a third of requests fail. The database already runs on the largest machine the team can get, so it stays at 2 cores.

Nine in ten requests only read data. Get the error rate under 0.1% and the p99 latency under 25 ms, for at most $900 a month. The check also runs with 5% more traffic.`,
    startingDesign: withDatabase(4000, 0),
    locks: [{ node: "users" }, { node: "db", fields: ["cores"] }],
    visibleScenario: steady("Today's traffic"),
    hiddenScenarios: [steady("5% more traffic", 4200)],
    targets: [
      { metric: "errorRate", max: 0.001 },
      { metric: "latencyP99Ms", max: 25 },
      { metric: "monthlyCost", max: 900 },
    ],
    hints: [
      "Press play. Are the servers busy, or is something else turning requests away?",
      "Adding servers sends even more queries to the same database.",
      "Most requests only read. Could copies of the database answer the reads?",
    ],
    referenceSolutions: [withDatabase(4000, 3)],
    debrief: `The servers had room, but every request needed the database, and it could not answer them all. Adding servers would only have sent it more queries.

[[readReplica|Read replicas]] are copies of the database that answer reads, while the primary keeps taking the writes and copies each change to them. Because every replica also applies every write, a single replica can even make things worse; it takes several to spread the reads enough. The price is a short delay before a replica sees a new write, so a read can return data that just changed. A [[cache]] is often a cheaper way to take reads off a database, which is the next idea in the track.`,
    guide: [
      {
        title: "Find out what is wrong",
        body: `Before changing anything, see where the problem is. Press play and look at each component and at the tiles under the canvas.`,
        task: {
          instruction: "Press play and let the simulation run for a few seconds.",
          done: { kind: "runFor", seconds: 5 },
          feedback: `The servers are about 80% busy, but the database is at 100% and refuses queries, so over a third of requests fail. The database is the [[bottleneck]]; more servers would only send it more queries.`,
        },
      },
      {
        title: "Copies for reading",
        body: `Nine in ten requests only read. A [[readReplica|read replica]] is a copy of the database that answers reads, while the primary keeps taking every write and passes each change on to the replicas.`,
        task: {
          instruction:
            "Select the database, set its read replicas to 1, and watch the error rate for a few seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "database", field: "readReplicas", atLeast: 1 },
              { kind: "runFor", seconds: 8 },
            ],
          },
          feedback: `It got worse: almost half of requests fail. The one replica takes every read and also applies every write, which is more work than the primary did alone.`,
          example: withDatabase(4000, 1),
        },
      },
      {
        title: "Enough copies",
        body: `Replicas share the reads between them, but each still applies every write. More replicas means less reading for each.`,
        task: {
          instruction: "Add replicas until the errors stop.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "database", field: "readReplicas", atLeast: 2 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
              { kind: "metric", metric: "latencyP99Ms", below: 25 },
            ],
          },
          feedback: `With three replicas the errors are gone and the p99 is about 15 ms, for $860 a month. A small share of reads returns data a write has just changed, a [[staleRead|stale read]]; the check does not count those as errors. Press **Check solution**.`,
          example: withDatabase(4000, 3),
        },
      },
    ],
  },
  {
    id: "found-06-cheaper-than-replicas",
    version: 1,
    title: "Cheaper than replicas",
    track: "foundations",
    difficulty: 3,
    concepts: ["caching", "cost", "building-from-scratch"],
    lessons: ["lesson-05-caching", "lesson-07-cache-hit-rate"],
    unlockedComponents: ["server", "load_balancer", "cache"],
    story: `This time you build the backend yourself. All you have is your users, sending about 3,000 requests per second, and a small 2-core database that holds the data. Nine in ten requests only read, and some data is asked for far more often than the rest.

Connect the users to the data with an error rate under 0.1% and a [[p99]] under 25 ms, for at most $475 a month. The database stays at 2 cores, and the check also runs with 5% more traffic.`,
    startingDesign: usersAndDatabase(3000),
    locks: [{ node: "users" }, { node: "db", fields: ["cores"] }],
    visibleScenario: steady("Today's traffic"),
    hiddenScenarios: [steady("5% more traffic", 3150)],
    targets: [
      { metric: "errorRate", max: 0.001 },
      { metric: "latencyP99Ms", max: 25 },
      { metric: "monthlyCost", max: 475 },
    ],
    hints: [
      "Start with something that answers requests and reads the database, and press play. What is the bottleneck?",
      "Read replicas would take reads off the database, but look at what each one costs.",
      "Popular data is read again and again. Where could a copy of it be kept?",
    ],
    referenceSolutions: [
      oneServerWithData(3000, 8, 10_000),
      design(
        [clients(3000), loadBalancer(), server("api-1", 5), server("api-2", 5), database(2), cache(10_000)],
        [
          edge("users", "lb"),
          ...["api-1", "api-2"].flatMap((id) => [edge("lb", id), edge(id, "db"), edge(id, "cache")]),
        ],
      ),
    ],
    debrief: `Without a cache, every read reaches the database, and 2 cores cannot answer 3,000 requests a second. Replicas could share the reads, but each costs as much as the database itself, and every one of them also has to apply every write.

A [[cache]] holding a tenth of the data answered about two thirds of the reads, because a few items are far more popular than the rest. That took enough load off the database for well under the price of one replica. The trade-off: cached data can be briefly out of date, and a cache that empties (after a restart, say) sends every read back to the database at once. Caching is usually the first answer to a read-heavy load for exactly this reason: it is cheap for what it saves.`,
    guide: [
      {
        title: "Connect the users to the data",
        body: `Users cannot talk to a database directly: a server runs the code that answers a request and reads what it needs from the database. Every request here needs data.

3,000 requests per second keep about 7 cores busy, so give the server 8. A load balancer with several smaller servers would work as well.`,
        task: {
          instruction:
            "Add a server, give it 8 cores, and connect the users to it and the server to the database.",
          done: {
            kind: "all",
            conditions: [{ kind: "connection", from: "server", to: "database" }, { kind: "runs" }],
          },
          feedback: `The design can run: requests travel from the users through the server, which reads from the database.`,
          example: oneServerWithData(3000, 8),
        },
      },
      {
        title: "Find the bottleneck",
        body: `Before adding anything else, see where the limit is.`,
        task: {
          instruction: "Press play and look at the server and the database.",
          done: { kind: "runFor", seconds: 5 },
          feedback: `The database is at 100% and turns away about one request in six. It is the [[bottleneck]]: a bigger server would change nothing. Read replicas would help, but each costs as much as the database: even one puts this design over the budget.`,
        },
      },
      {
        title: "Keep popular data close",
        body: `A [[cache]] keeps copies of recently read data in fast memory. The server checks it first and only reads the database when the data is not there ([[cacheAside|cache-aside]]). Writes still go to the database, and remove the old copy from the cache.`,
        task: {
          instruction: "Add a cache and connect every server to it.",
          done: {
            kind: "all",
            conditions: [
              { kind: "connection", from: "server", to: "cache", every: true },
              { kind: "metric", metric: "errorRate", below: 0.001 },
              { kind: "metric", metric: "latencyP99Ms", below: 25 },
            ],
          },
          feedback: `The cache answers about two thirds of the reads, the database drops below its limit, and the errors are gone, for $387 a month. Press **Check solution**.`,
          example: oneServerWithData(3000, 8, 10_000),
        },
      },
    ],
  },
  {
    id: "found-07-refused-while-idle",
    version: 1,
    title: "Refused while idle",
    track: "foundations",
    difficulty: 3,
    concepts: ["connection-limits", "bottlenecks"],
    lessons: ["lesson-09-connection-limits"],
    unlockedComponents: ["server", "load_balancer"],
    story: `Three servers share a 4-core database at 3,000 requests per second. About 6% of requests fail, yet the database's dashboard shows it barely half busy. Someone suggests a bigger database, but the budget is spent: the design must stay within $650 a month, and the database keeps its 4 cores.

Get the error rate under 0.1% and the [[p99]] under 20 ms. The check also runs with 5% more traffic.`,
    startingDesign: limitedDatabase(3000, 5),
    locks: [{ node: "users" }, { node: "db", fields: ["cores", "readReplicas"] }],
    visibleScenario: steady("Today's traffic"),
    hiddenScenarios: [steady("5% more traffic", 3150)],
    targets: [
      { metric: "errorRate", max: 0.001 },
      { metric: "latencyP99Ms", max: 20 },
      { metric: "monthlyCost", max: 650 },
    ],
    hints: [
      "Select the database while the simulation runs. If it is not busy, why would it turn queries away?",
      "Look at every setting of the database, not only its cores.",
      "Max connections is how many queries it accepts at once, running or waiting.",
    ],
    referenceSolutions: [limitedDatabase(3000, 20)],
    debrief: `The database had time to spare, but it accepted only 5 queries at once. Queries arrive in random clumps, so the limit was hit many times a second, and every query over it was refused.

Databases cap their connections for a good reason: each one costs memory and management work, and too many at once slow the database down. Servers share a few reusable connections through a [[connectionPool|connection pool]]. The cap just has to fit the traffic. When something fails, check every limit along the path: the [[bottleneck]] is whatever runs out first, and it is not always the cores.`,
    guide: [
      {
        title: "Find out what is wrong",
        body: `Before changing anything, see where requests fail. Press play, then select the database.`,
        task: {
          instruction: "Press play and let the simulation run for a few seconds.",
          done: { kind: "runFor", seconds: 5 },
          feedback: `The servers are fine, and the database is only a little over half busy, yet it refuses close to 200 queries a second. Something other than its cores is running out.`,
        },
      },
      {
        title: "The limit that runs out",
        body: `A database accepts only so many queries at once, running or waiting for a core: its **max connections**. This one allows 5. Queries arrive in random clumps, so 5 are often in progress at once, and the next one is refused.`,
        task: {
          instruction: "Select the database and raise its max connections to 20.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "database", field: "maxConnections", atLeast: 20 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `The errors are gone without spending anything: the database simply stopped refusing work it had time for. Press **Check solution**.`,
          example: limitedDatabase(3000, 20),
        },
      },
    ],
  },
  {
    id: "found-08-plan-for-the-peak",
    version: 1,
    title: "Plan for the peak",
    track: "foundations",
    difficulty: 3,
    concepts: ["peak-traffic", "capacity-planning", "queues"],
    lessons: ["lesson-08-queues", "lesson-18-estimates"],
    unlockedComponents: ["server", "load_balancer"],
    story: `Your app runs on one 4-core server, about 1,200 requests per second on an ordinary day, and the server copes easily. But every hour a notification goes out to all users, and for a few seconds traffic jumps to about 2,000 requests per second.

Keep the error rate under 0.1% and the [[p99]] under 25 ms through the whole hour, peaks included, for at most $220 a month. The check replays a 4-second peak at 2,000 requests per second, and a longer 6-second one at 2,200. The traffic slider lets you try the peak in the practice run.`,
    startingDesign: single(1200, 4),
    locks: [{ node: "users", fields: ["dataItems", "popularitySkew", "writeShare"] }],
    visibleScenario: peak("Hourly peak", 2000, 4),
    hiddenScenarios: [peak("A longer, higher peak", 2200, 6)],
    targets: [
      { metric: "errorRate", max: 0.001 },
      { metric: "latencyP99Ms", max: 25 },
      { metric: "monthlyCost", max: 220 },
    ],
    hints: [
      "Drag the traffic slider to 2,000 requests per second. What happens to the server?",
      "A bigger queue could hold the extra requests until the peak passes. How long would they wait?",
      "The server needs enough capacity for the peak, not for the average.",
    ],
    referenceSolutions: [single(1200, 6), balanced(1200, [server("api-1", 3), server("api-2", 3)])],
    debrief: `On an average day the server had plenty of room, but capacity has to match the busiest moments, not the average ones. During the peak, requests arrived faster than 4 cores could finish them, the [[queue]] filled within a second, and the rest failed.

A much bigger queue would have kept every request, but the ones that arrived during the peak would have waited most of a second, which ruins the p99. The design that works keeps spare capacity for most of the hour. Real systems also add machines automatically when traffic rises, but a new machine takes minutes to start, far longer than a spike of a few seconds, so short peaks still need capacity that is already running.`,
    guide: [
      {
        title: "An ordinary moment",
        body: `Start with what most of the hour looks like.`,
        task: {
          instruction: "Press play and let the simulation run for a few seconds.",
          done: { kind: "runFor", seconds: 5 },
          feedback: `At 1,200 requests per second the server is about 72% busy, nothing fails, and the p99 is around 10 ms. Judged by an ordinary moment, this design is fine.`,
        },
      },
      {
        title: "The peak",
        body: `Now try the moment that matters: the hourly peak.`,
        task: {
          instruction: "Drag the traffic slider under the canvas to 2,000 requests per second and watch.",
          done: { kind: "metric", metric: "errorRate", above: 0.01 },
          feedback: `The server can finish about 1,670 requests a second, so at 2,000 it falls behind at once: the queue fills within a second and requests start failing. In the real peak this lasts only a few seconds, but that is enough to miss the targets.`,
          example: single(2000, 4),
        },
      },
      {
        title: "Why not a bigger queue?",
        body: `A queue big enough to hold every extra request would mean no errors. But the requests that arrive during the peak would wait behind all the others, most of a second in the 4-second peak and over a second in the longer one. The p99 of the whole hour would be far over 25 ms. The [[queue]] lesson shows this in more detail.`,
      },
      {
        title: "Size for the peak",
        body: `The server needs to keep up with the peak itself: 2,200 requests a second in the longer one, which is a little over 5 cores of work. Leave some room on top, or the slowest requests will still wait.`,
        task: {
          instruction:
            "Give the server 6 cores: enough for the longer peak at 2,200 with a little room. The errors stop at 2,000 requests per second.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "server", field: "cores", atLeast: 6 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `With 6 cores the server is about 80% busy at the peak and under half busy for the rest of the hour. That idle capacity is the price of getting through the peak, for $180 a month. Press **Check solution**; it replays the peaks whatever the slider shows.`,
          example: single(2000, 6),
        },
      },
    ],
  },
  {
    id: "found-09-thumbnails-on-time",
    version: 1,
    title: "Thumbnails on time",
    track: "foundations",
    difficulty: 4,
    concepts: ["background-work", "queues", "bursts"],
    lessons: ["lesson-10-background-work"],
    unlockedComponents: ["worker"],
    story: `Your photo app takes about 60 uploads a second. The server answers each upload in a few milliseconds and puts a resize job on a queue; a worker makes the thumbnails, about 40 ms of work each. Users are complaining that their thumbnails take ages to appear.

Make sure no resize job waits more than 2 seconds for a worker, keep uploads fast (p99 under 20 ms) and nearly error-free, for at most $320 a month. The server and the queue stay as they are. Besides steady traffic, the check plays a 10-second burst of 120 uploads a second, as when a big event ends and everyone posts their photos; the traffic slider lets you try it.`,
    startingDesign: thumbnails([2]),
    locks: [
      { node: "users", fields: ["dataItems", "popularitySkew", "writeShare"] },
      { node: "api" },
      { node: "jobs" },
    ],
    visibleScenario: steady("Steady uploads", 60),
    hiddenScenarios: [peak("A burst of uploads", 120, 10, 60)],
    targets: [
      { metric: "jobWaitMs", max: 2000 },
      { metric: "latencyP99Ms", max: 20 },
      { metric: "errorRate", max: 0.001 },
      { metric: "monthlyCost", max: 320 },
    ],
    hints: [
      "Press play and watch the queue: does the backlog stay put or keep growing?",
      "How many resize jobs can 2 cores finish per second, at about 40 ms each?",
      "Enough for the average is not enough for the burst: during it, 120 jobs arrive every second.",
    ],
    referenceSolutions: [thumbnails([6]), thumbnails([3, 3])],
    debrief: `The users never noticed anything: uploads stayed fast throughout, because the slow work happened behind the queue. That is exactly why a [[backlog]] is dangerous: it shows up in the queue's depth and job wait, not in errors or latency.

Two cores finish about 40 resizes a second, fewer than the 60 arriving, so the backlog grew without end. Four cores keep up with the average, but during the burst 120 jobs arrive each second, and the jobs waiting behind them wait for seconds. Workers have to be sized for bursts, or the time a backlog takes to drain has to be acceptable. Real systems often add workers automatically when the queue grows, but new machines take minutes to start, so a short burst still needs capacity that is already running.`,
    guide: [
      {
        title: "Find out what is wrong",
        body: `Before changing anything, watch the queue. Press play.`,
        task: {
          instruction: "Press play and let the simulation run for a few seconds.",
          done: { kind: "runFor", seconds: 5 },
          feedback: `Uploads are fast, but the queue keeps growing and its oldest job has waited longer every second. Two cores at about 40 ms per resize finish about 40 jobs a second, and 60 arrive.`,
        },
      },
      {
        title: "Keep up with the average",
        body: `Workers can grow independently of the server. A worker with more cores does more resizes at once.`,
        task: {
          instruction: "Select the worker and give it 4 cores.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "worker", field: "cores", atLeast: 4 },
              { kind: "nodeMetric", type: "queue", metric: "queueLength", below: 20 },
            ],
          },
          feedback: `Four cores finish about 80 resizes a second, so at 60 the backlog stays near zero and jobs wait a fraction of a second. Now try the burst: drag the traffic slider to 120 for a few seconds and watch the queue.`,
          example: thumbnails([4]),
        },
      },
      {
        title: "Size for the burst",
        body: `During the burst, 120 uploads arrive each second and four cores finish about 80, so about 40 more jobs pile up every second; over 10 seconds that is around 400 waiting, and the last of them waits several seconds.`,
        task: {
          instruction: "Give the worker 6 cores.",
          done: { kind: "setting", type: "worker", field: "cores", atLeast: 6 },
          feedback: `Six cores finish about 125 resizes a second, more than the burst brings, so no backlog builds even then, for $310 a month. Two 3-core workers would work as well. Press **Check solution**.`,
          example: thumbnails([6]),
        },
      },
    ],
  },
  {
    id: "found-10-flash-sale",
    version: 1,
    title: "Survive the flash sale",
    track: "foundations",
    difficulty: 4,
    concepts: ["queues", "background-work", "load-leveling", "connection-limits"],
    lessons: ["lesson-10-background-work", "lesson-09-connection-limits"],
    unlockedComponents: ["queue", "worker"],
    story: `Your shop takes about 200 orders a second. Two servers check each order and save it in the database, which can write about 600 orders a second and accepts at most 12 connections at a time. Tomorrow there is a flash sale: for 10 seconds, about 1,000 orders a second. In a test run, one order in five failed during the sale.

The database cannot change. Accept every order (error rate under 0.1%, p99 under 50 ms), save every order (under 0.1% of saves may fail), and save each one within 10 seconds of it being placed, for at most $1,000 a month. Besides the sale, the check plays ordinary traffic and a longer sale of 15 seconds at 900 orders a second. The traffic slider lets you try the sale.`,
    startingDesign: flashSale(200),
    locks: [{ node: "users", fields: ["dataItems", "popularitySkew", "writeShare"] }, { node: "db" }],
    visibleScenario: peak("Flash sale", 1000, 10, 200),
    hiddenScenarios: [steady("Ordinary traffic", 200), peak("A longer sale", 900, 15, 200)],
    targets: [
      { metric: "errorRate", max: 0.001 },
      { metric: "latencyP99Ms", max: 50 },
      { metric: "jobErrorRate", max: 0.001 },
      { metric: "jobWaitMs", max: 10_000 },
      { metric: "monthlyCost", max: 1000 },
    ],
    hints: [
      "Drag the traffic slider to 1,000 orders a second. Which component turns orders away?",
      "Does the customer have to wait until the order is in the database, or only until it is safely received?",
      "Workers write at the pace the database can take. How many writes can it have in progress at once?",
    ],
    referenceSolutions: [flashSale(200, [8]), flashSale(200, [4, 4]), flashSale(200, [12])],
    debrief: `During the sale, orders arrived faster than the database could write them, so it ran out of connections and refused the rest. A [[messageQueue|message queue]] lets the servers accept each order at once and leave the write for later, so the spike becomes a [[backlog]] that workers work through at the database's pace. This is often called load leveling: the database sees a steady stream instead of the spike.

The database decides how fast the backlog drains. Beyond about 6 worker cores, more workers do not save orders any sooner, because the database is already writing as fast as it can. Past 12 cores the workers start losing orders: each core holds a database connection while it writes, and the 13th connection is refused. The customer was already told the order went through, so a failed save is worse than an error at checkout. Real queues redeliver failed jobs, which turns lost orders into retries, but sizing workers to what the database accepts keeps them from failing in the first place.`,
    guide: [
      {
        title: "The sale",
        body: `First see what goes wrong when the sale starts.`,
        task: {
          instruction: "Press play, then drag the traffic slider under the canvas to 1,000 orders a second.",
          done: { kind: "metric", metric: "errorRate", above: 0.01 },
          feedback: `The database can write about 600 orders a second. At 1,000, writes pile up until all 12 connections are busy, and every order beyond that is refused, so the customer sees an error.`,
          example: flashSale(1000),
        },
      },
      {
        title: "Accept now, save later",
        body: `The customer needs to know the order was received, not that it is already in the database. Put a queue between the servers and the database: the servers hand each order to the queue and answer at once.`,
        task: {
          instruction:
            "Add a queue, connect both servers to it, and delete the connections from the servers to the database.",
          done: { kind: "connection", from: "server", to: "queue", every: true },
          feedback: `Orders now go to the queue. Nothing takes them out yet, so the design cannot run; the next step adds the workers that save them.`,
          example: flashSale(1000, []),
        },
      },
      {
        title: "Save at the database's pace",
        body: `A worker takes orders from the queue and writes them to the database, one per core at a time. Each core holds a database connection while it writes, so the cores together must stay within the database's 12 connections.`,
        task: {
          instruction:
            "Add a worker, connect the queue to it and it to the database, and give it 8 cores. Keep the traffic at 1,000 orders a second.",
          done: {
            kind: "all",
            conditions: [
              { kind: "connection", from: "queue", to: "worker" },
              { kind: "connection", from: "worker", to: "database" },
              { kind: "setting", type: "worker", field: "cores", atLeast: 6, atMost: 12 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
              { kind: "metric", metric: "jobErrorRate", below: 0.001 },
            ],
          },
          feedback: `No order fails now, at checkout or when it is saved: the servers answer in a few milliseconds, and the queue grows during the sale while the workers save about 600 orders a second. After the sale the backlog drains within seconds. Press **Check solution** to replay both sales.`,
          example: flashSale(1000, [8]),
        },
      },
    ],
  },
  {
    id: "found-11-writes-outgrow-one-database",
    version: 1,
    title: "Writes outgrow one database",
    track: "foundations",
    difficulty: 4,
    concepts: ["sharding", "read-replicas", "write-scaling", "hot-keys"],
    lessons: ["lesson-42-sharding", "lesson-13-shard-keys"],
    unlockedComponents: ["server", "cache"],
    story: `Your chat service handles about 6,000 requests a second, and half of them send a message that the database has to save. The database already runs on the largest machine your provider offers, 8 cores, and it is refusing about one request in fourteen. In the evenings traffic rises to 7,500 requests a second for a while.

The database's machine cannot grow, but you can add copies of it (read replicas) or split its data into shards. Serve both the usual traffic and the evening peak with under 0.1% errors and a p99 under 30 ms, for at most $2,500 a month.`,
    startingDesign: chatMessages(6000),
    locks: [
      { node: "users", fields: ["dataItems", "popularitySkew", "writeShare"] },
      { node: "db", fields: ["cores", "maxConnections", "readTime", "writeTime"] },
    ],
    visibleScenario: peak("Evening peak", 7500, 20, 6000),
    hiddenScenarios: [steady("Usual traffic", 6000)],
    targets: [
      { metric: "errorRate", max: 0.001 },
      { metric: "latencyP99Ms", max: 30 },
      { metric: "monthlyCost", max: 2500 },
    ],
    hints: [
      "Select the database while it runs. How busy would it be with the writes alone, if replicas took every read?",
      "A read replica applies every write the primary makes. Does adding one take any writes off anybody?",
      "Each shard holds part of the data, so each one saves only the messages for its part.",
    ],
    referenceSolutions: [chatMessages(6000, { shards: 2 }), chatMessages(6000, { shards: 3 })],
    debrief: `Writes are what make this database hard to scale. [[readReplica|Read replicas]] take reads off the primary, but every write still goes to the primary, and every replica must apply it too. Here the writes alone keep the primary about 84% busy at 6,000 requests a second, so in the evening it runs out no matter how many replicas there are, and each replica is busy with the same writes before it answers a single read.

[[sharding|Sharding]] splits the data instead: each shard holds some of the conversations and saves only their messages, so two shards each do about half the writes. The split is decided by a [[shardKey|shard key]], here the item a request asks for. It is not perfectly even: the most popular items each live on one shard, which is why one shard is a little busier than the other. With a key where one item takes a large share of the traffic (a [[hotKey|hot key]]), that one shard decides when the database fills up, however many shards there are. Sharding also has costs this simulation does not show: a query that needs data from every shard has to ask all of them, and moving to more shards later means moving data, which is what [[consistentHashing|consistent hashing]] keeps small.`,
    guide: [
      {
        title: "Too many writes",
        body: `First see where the requests fail.`,
        task: {
          instruction: "Press play and select the database.",
          done: { kind: "metric", metric: "errorRate", above: 0.01 },
          feedback: `The database is fully busy and refuses some requests; the servers have room to spare. Its machine cannot grow, so the work has to be spread across more databases.`,
        },
      },
      {
        title: "Copies take reads, not writes",
        body: `Read replicas worked when the database was busy with reads. Try them here.`,
        task: {
          instruction:
            "Give the database 2 read replicas, then drag the traffic slider to 7,500 requests a second.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "database", field: "readReplicas", atLeast: 2 },
              { kind: "metric", metric: "errorRate", above: 0.01 },
            ],
          },
          feedback: `At 6,000 requests a second two replicas just cope, but the primary stays about 84% busy with writes alone. At 7,500 it cannot keep up, and the replicas, which apply every write too, are overloaded as well. More replicas would not change that.`,
          example: chatMessages(7500, { replicas: 2 }),
        },
      },
      {
        title: "Split the data",
        body: `Shards divide the data, so each one saves only the messages it holds. A sharded database cannot have read replicas here, so remove them first.`,
        task: {
          instruction:
            "Set read replicas back to 0 and shards to 2, keeping the traffic at 7,500 requests a second.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "database", field: "readReplicas", atMost: 0 },
              { kind: "setting", type: "database", field: "shards", atLeast: 2 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `Each shard does about half the writes and half the reads, so neither is near full even in the evening, for $1,700 a month. The two shards are not equally busy: the most popular conversations each live on one of them. Press **Check solution** to replay the usual traffic and the peak.`,
          example: chatMessages(7500, { shards: 2 }),
        },
      },
    ],
  },
  {
    id: "found-12-my-change-disappeared",
    version: 1,
    title: "My change disappeared",
    track: "foundations",
    difficulty: 4,
    concepts: ["read-replicas", "replication-lag", "read-your-writes", "vertical-scaling"],
    lessons: ["lesson-06-read-replicas", "lesson-17-replication-modes"],
    unlockedComponents: ["server"],
    story: `People edit their profiles on your social app, reload the page, and see the old version. A few minutes later the change is there. Support gets these complaints every evening, when traffic rises from 3,000 to 4,000 requests a second for a while.

The app serves reads from three read replicas of a 2-core database, and one request in five saves a change. Your provider also offers larger database machines, up to 8 cores. Keep stale reads (reads that return data older than the latest change) under 0.5%, with under 0.1% errors and a p99 under 20 ms, for at most $900 a month.`,
    startingDesign: profiles(3000, 2, 3),
    locks: [
      { node: "users", fields: ["dataItems", "popularitySkew", "writeShare"] },
      { node: "db", fields: ["maxConnections", "readTime", "writeTime"] },
    ],
    visibleScenario: peak("Evening peak", 4000, 20, 3000),
    hiddenScenarios: [steady("Usual traffic", 3000)],
    targets: [
      { metric: "errorRate", max: 0.001 },
      { metric: "latencyP99Ms", max: 20 },
      { metric: "staleReadShare", max: 0.005 },
      { metric: "monthlyCost", max: 900 },
    ],
    hints: [
      "Press play and select the database. How busy are the replicas, and what happens to them at the peak?",
      "Every replica applies every write before it can show it. Can a replica ever be completely up to date?",
      "Who answers reads when a database has no replicas, and how current is that answer?",
    ],
    referenceSolutions: [profiles(3000, 5, 0), profiles(3000, 6, 0), profiles(3000, 8, 0)],
    debrief: `[[readReplica|Read replicas]] are copied to asynchronously: the primary confirms a write and then sends it on, so each replica is always a little behind (its [[replicationLag|replication lag]]). A read that lands in that gap is a [[staleRead|stale read]]. When the replicas are nearly full, changes queue behind reads and the gap grows from milliseconds to hundreds of milliseconds, which is what the evening peak did here. Even replicas with plenty of room never reach zero, because a popular profile can be read in the moment between a write and its copy.

Here the simplest fix was to drop the replicas: one larger primary handles all the traffic, and a primary always returns the latest data. That stops working once one machine is not enough, which is when real systems keep the replicas and give each user [[readYourWrites|read-your-writes]] instead. Common ways: send a user's reads to the primary for a short time after they write, or remember the position of their last write and only read from a replica that has applied it. Other readers may still see old data for a moment, which is usually fine. This simulation sends every read to a replica, so it cannot show those techniques; the guide's last step asks about them.`,
    guide: [
      {
        title: "Some reads are already stale",
        body: `First see how fresh the reads are on a normal day.`,
        task: {
          instruction: "Press play and select the database.",
          done: { kind: "nodeMetric", type: "database", metric: "staleReadShare", above: 0.02 },
          feedback: `About 4% of reads return data older than the latest change. The replicas are over 90% busy, so changes wait in line behind reads before a replica applies them.`,
        },
      },
      {
        title: "The evening peak",
        body: `Each replica applies every write. At 4,000 requests a second that is 800 writes a second, which keeps a 2-core replica 80% busy before it answers a single read.`,
        task: {
          instruction: "Drag the traffic slider to 4,000 requests a second.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "clients", field: "requestsPerSecond", atLeast: 4000 },
              { kind: "nodeMetric", type: "database", metric: "staleReadShare", above: 0.08 },
            ],
          },
          feedback: `The replicas run out of room. Changes wait longer, so the lag grows from about 10 ms to over 300 ms and about a third of reads come back stale. About half the requests fail as well.`,
          example: profiles(4000, 2, 3),
        },
      },
      {
        title: "More copies are not fresher",
        body: `More replicas share out the reads. Try it while the traffic stays at the peak.`,
        task: {
          instruction: "Give the database 5 read replicas.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "database", field: "readReplicas", atLeast: 5 },
              { kind: "metric", metric: "errorRate", above: 0.01 },
            ],
          },
          feedback: `Still about 40% of requests fail and a third of reads are stale, and now it costs $1,100 a month. Replicas share out the reads but not the writes, so every replica stays busy with the same 800 writes a second.`,
          example: profiles(4000, 2, 5),
        },
      },
      {
        title: "One larger primary",
        body: `A primary answers with the latest data, because it is the one that saves every change. The provider offers machines up to 8 cores.`,
        task: {
          instruction: "Set read replicas to 0 and give the database 6 cores, keeping the traffic at 4,000.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "database", field: "readReplicas", atMost: 0 },
              { kind: "setting", type: "database", field: "cores", atLeast: 5 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `No stale reads at all, a p99 of about 10 ms even at the peak, and $740 a month, less than the replicas cost. Press **Check solution** to replay the peak and the usual traffic.`,
          example: profiles(4000, 6, 0),
        },
      },
      {
        title: "When one machine is not enough",
        body: `This works while one machine can take every query. Past that, the replicas come back, and so do stale reads.`,
        question: {
          prompt: "With replicas, how can people at least see their own changes straight away?",
          options: [
            {
              text: "Send each user's reads to the primary for a short time after they save.",
              correct: true,
              explanation: `Right. This gives [[readYourWrites|read-your-writes]] for the person who made the change, at the cost of a little extra load on the primary. Another way is to remember the position of their last write and read only from a replica that has applied it.`,
            },
            {
              text: "Add more replicas, until each has so little to do that the lag is gone.",
              correct: false,
              explanation: `The lag never reaches zero: each replica applies every write after the primary does, so there is always a moment when it is behind.`,
            },
            {
              text: "Repeat the read on the replicas until one of them returns the new value.",
              correct: false,
              explanation: `The app does not know which value is new, so it cannot tell when to stop; and retries add load to replicas that are already behind.`,
            },
          ],
        },
      },
    ],
  },
  {
    id: "found-13-every-ten-seconds",
    version: 1,
    title: "Every ten seconds",
    track: "foundations",
    difficulty: 5,
    concepts: ["caching", "cache-stampede", "request-coalescing", "ttl"],
    lessons: ["lesson-22-cache-writes"],
    unlockedComponents: ["server", "cache"],
    story: `Your news site serves 3,000 page views a second, and a few top stories get most of them. Building an article page takes the database about 40 ms, so the servers keep each page in a cache for 10 seconds; editors need the headlines to be no more than 10 seconds old, so that time to live must stay.

The cache answers almost every view, yet about every ten seconds the site stalls, some views fail, and the database is overloaded for a few seconds. Get errors under 0.1% and the p99 under 100 ms, for at most $1,000 a month. The check also runs with 10% more traffic.`,
    startingDesign: newsSite(3000, 8),
    locks: [
      { node: "users", fields: ["dataItems", "popularitySkew", "writeShare"] },
      { node: "cache", fields: ["ttlSeconds"] },
      { node: "db", fields: ["maxConnections", "readTime", "writeTime"] },
    ],
    visibleScenario: steady("Today's traffic"),
    hiddenScenarios: [steady("10% more traffic", 3300)],
    targets: [
      { metric: "errorRate", max: 0.001 },
      { metric: "latencyP99Ms", max: 100 },
      { metric: "monthlyCost", max: 1000 },
    ],
    hints: [
      "Watch the database for 20 seconds. Is it busy all the time, or in bursts? How far apart are they?",
      "When the top story expires, how many requests for it arrive during the 40 ms it takes to build again?",
      "Each of those requests runs the same query. Does each of them need to?",
    ],
    referenceSolutions: [newsSite(3000, 8, "first_request_fetches")],
    debrief: `This was a [[cacheStampede|cache stampede]]. The top story gets hundreds of views a second, and all its copies expire at once every 10 seconds (its [[ttl|TTL]]). For the 40 ms it takes to build the page again, every view misses, and each one runs the same query: dozens of identical, expensive queries arrive together, the database queues them, the build takes longer, and even more views pile up. That is why the trouble came in bursts, though the cache answered almost every view on average.

[[requestCoalescing|Request coalescing]] lets only the first miss for an item fetch it, while the others wait for that answer. Each server now runs one query per expired page instead of dozens. A database twice the size would also absorb the bursts, but it costs much more and only hides the problem until traffic grows.

Other common fixes: refresh a popular item shortly before it expires (early or probabilistic refresh), keep serving the old copy while one request rebuilds it (stale-while-revalidate), or take a lock in the cache so only one server rebuilds it. Adding random jitter to the TTL helps when many different items were stored together and would expire together; it does not help one very hot item. In this simulation, coalescing happens on each server separately, so three servers still send up to three queries per expired page.`,
    guide: [
      {
        title: "Bursts, not a steady load",
        body: `On average the cache answers almost every view. Watch what happens over time.`,
        task: {
          instruction: "Press play and watch the latency and the database for 15 seconds.",
          done: { kind: "metric", metric: "latencyP99Ms", above: 200 },
          feedback: `The p99 jumps to hundreds of milliseconds and some views fail, though between bursts the database is only about half busy. The bursts come when the top stories expire, every 10 seconds.`,
        },
      },
      {
        title: "One query is enough",
        body: `When the top story expires, every view of it misses until the page is built again, and each view sends its own 40 ms query. At hundreds of views a second, that is dozens of identical queries at once: a [[cacheStampede|cache stampede]]. [[requestCoalescing|Request coalescing]] makes the other views wait for the first query instead.`,
        task: {
          instruction: "Select the cache and set **On a miss** to *First request fetches*.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "cache", field: "onMiss", equals: "first_request_fetches" },
              { kind: "metric", metric: "latencyP99Ms", below: 100 },
              { kind: "runFor", seconds: 12 },
            ],
          },
          feedback: `The bursts shrink to a brief bump: each server builds an expired page once, and the views that arrive meanwhile wait for it. Same machines, same $886 a month. Press **Check solution**.`,
          example: newsSite(3000, 8, "first_request_fetches"),
        },
      },
      {
        title: "Other ways out",
        body: `Coalescing is one fix. There are others, and some do not work here.`,
        question: {
          prompt: "Why would random jitter on the TTL not fix this site's bursts?",
          options: [
            {
              text: "The bursts come from one very popular item, and jitter only spreads out many items.",
              correct: true,
              explanation:
                "Jitter helps when many items were stored at the same moment and would all expire together. Here a single top story causes most of each burst, and its views still all miss at the moment it expires.",
            },
            {
              text: "Jitter makes some TTLs longer, so headlines would be more than 10 seconds old.",
              correct: false,
              explanation:
                "Jitter can vary the TTL downward only, keeping every item under 10 seconds old. The trouble is that it does nothing for one hot item.",
            },
            {
              text: "The cache is too small, so items are dropped long before their TTL has run out.",
              correct: false,
              explanation:
                "The cache has room for 10,000 pages and the site has 2,000 articles, so nothing is dropped for lack of space.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "found-14-retry-right-away",
    version: 1,
    title: "Retry right away",
    track: "foundations",
    difficulty: 4,
    concepts: ["retries", "exponential-backoff", "jitter", "overload"],
    lessons: ["lesson-14-retries"],
    unlockedComponents: ["server", "load_balancer"],
    story: `Your mobile app sends 1,500 requests a second to two servers, which are about half busy. When a push notification goes out, everyone opens the app at once: for one second, 6,000 requests arrive. About 3% of the minute's requests fail, all in that second, though the app already tries each failed request three more times.

The app retries right away, 10 ms after a failure. Change how it retries so that under 0.1% of requests fail, for at most $300 a month. The check also runs with 10% more traffic.`,
    startingDesign: mobileApp(1500, 3, 10, "fixed"),
    locks: [{ node: "users", fields: ["dataItems", "popularitySkew", "writeShare"] }],
    visibleScenario: peak("Push notification", 6000, 1, 1500),
    hiddenScenarios: [peak("Push notification, 10% more traffic", 6600, 1, 1650)],
    targets: [
      { metric: "errorRate", max: 0.001 },
      { metric: "monthlyCost", max: 300 },
    ],
    hints: [
      "During the busy second, the servers are full. What happens to a request tried again 10 ms later?",
      "The servers have spare room again right after the busy second. How long would a retry have to wait to land there?",
      "Select the users and look at the retry settings. How far apart could three retries be spread?",
    ],
    referenceSolutions: [
      mobileApp(1500, 3, 500, "exponential"),
      mobileApp(1500, 3, 1000, "exponential_with_jitter"),
      mobileApp(1500, 4, 500, "exponential_with_jitter"),
    ],
    debrief: `A [[retry]] only helps if it arrives when the server has room. Retrying 10 ms after a failure, in the middle of a busy second, meets the same full servers: all three retries fail, and each one adds another request to the overload. The app sent up to four times the traffic and saved almost nobody.

[[exponentialBackoff|Exponential backoff]] waits longer before each try, here half a second, then one, then two. The busy second is over by then, and the servers, about half busy normally, have room to answer the retries. The price is latency: a request that needed retries took seconds, which is why the check had no latency target this time.

[[jitter|Jitter]] makes each wait random. It matters most when many clients fail at the same instant, for example when a server restarts: without it, they all come back at the same moment and fail again together. Here the failures were spread across the busy second anyway, so plain backoff already spread the retries. Real clients usually also cap retries with a [[retryBudget|retry budget]], so that during a long outage they stop adding load, and only retry requests that are safe to repeat ([[idempotency]]).`,
    guide: [
      {
        title: "Retries that change nothing",
        body: `The practice run keeps the traffic steady, so the busy second only happens when you press **Check solution**. Look at the app's settings first.`,
        task: {
          instruction: "Select the users and find the Retries, Retry delay and Backoff settings.",
          done: { kind: "runFor", seconds: 3 },
          feedback: `Three retries, 10 ms apart. During the busy second the servers are full for the whole second, so a request that fails is tried again three times within 30 ms, and fails every time.`,
        },
      },
      {
        title: "Wait out the busy second",
        body: `The servers are about half busy normally, so they have room right after the spike. A retry that waits long enough lands there. [[exponentialBackoff|Exponential backoff]] doubles the wait each time: half a second, one second, two seconds.`,
        task: {
          instruction: "Set the retry delay to 500 ms and the backoff to Exponential.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "clients", field: "retryDelayMs", atLeast: 300 },
              { kind: "setting", type: "clients", field: "retryBackoff", equals: "exponential" },
            ],
          },
          feedback: `The retries now arrive after the busy second, spread over a few seconds of spare room. Press **Check solution** to replay the push notification.`,
          example: mobileApp(1500, 3, 500, "exponential"),
        },
      },
      {
        title: "When retries make things worse",
        body: `Here the servers had room after the spike. That is not always so.`,
        question: {
          prompt:
            "A database is down for a minute and every app retries with backoff. What else limits the harm?",
          options: [
            {
              text: "A retry budget: once retries pass a share of the traffic, failures return at once.",
              correct: true,
              explanation:
                "During a long outage, every retry fails anyway. A retry budget caps the extra load, so the database is not met by a wave of retries when it comes back.",
            },
            {
              text: "More retries for each request, so that it has more chances to get through.",
              correct: false,
              explanation:
                "Every retry during the outage fails and adds load. More retries multiply the traffic just when the system is weakest.",
            },
            {
              text: "A shorter delay between retries, so that requests succeed as soon as it is back.",
              correct: false,
              explanation:
                "Shorter waits pack more retries into the outage and bring them back together, which can knock the database over again as it recovers.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "found-15-one-hot-shard",
    version: 1,
    title: "One hot shard",
    track: "foundations",
    difficulty: 5,
    concepts: ["sharding", "hot-keys", "caching"],
    lessons: ["lesson-13-shard-keys", "lesson-05-caching"],
    unlockedComponents: ["server", "cache"],
    story: `Your social network keeps its posts in a database split into 4 shards, behind three servers, at 4,000 requests a second. A celebrity joined last week, and a handful of posts now get a large share of all reads. One shard is overloaded and refuses requests, while the other three are less than two thirds busy.

Each shard is a 2-core machine, and the team will not change that. Get errors under 0.1% and the p99 under 25 ms, for at most $1,300 a month. The check also runs with 10% more traffic.`,
    startingDesign: celebrityPosts(4000, 4),
    locks: [
      { node: "users", fields: ["dataItems", "popularitySkew", "writeShare"] },
      { node: "db", fields: ["cores", "maxConnections", "readTime", "writeTime"] },
    ],
    visibleScenario: steady("Today's traffic"),
    hiddenScenarios: [steady("10% more traffic", 4400)],
    targets: [
      { metric: "errorRate", max: 0.001 },
      { metric: "latencyP99Ms", max: 25 },
      { metric: "monthlyCost", max: 1300 },
    ],
    hints: [
      "Select the database while it runs. Which shard is full, and why that one?",
      "A post lives on exactly one shard. Does adding shards move the celebrity's posts anywhere?",
      "Most of the hot traffic reads the same few posts. Where else could those reads be answered?",
    ],
    referenceSolutions: [celebrityPosts(4000, 4, 1000), celebrityPosts(4000, 2, 1000)],
    debrief: `This was a [[hotKey|hot key]]. Each post lives on one shard, chosen by its [[shardKey|shard key]], so all reads of the celebrity's posts go to the same shard however many shards there are. More shards spread the other posts thinner, but the hot shard stays nearly full, and the bill grows with every shard.

A [[cache]] in front of the shards answers repeated reads of the same posts, which is exactly what a hot key is: here it answered about 82% of lookups, so the hot shard dropped from full to about a quarter busy. The posts change rarely, and a write removes the post from the cache, so readers still see updates.

Other ways to handle a hot key: copy the hottest items to several shards and spread their reads (at the cost of updating every copy), or split one hot item's data under several keys, such as a celebrity's followers list in parts. Both need the application to know which items are hot; a cache finds out by itself.`,
    guide: [
      {
        title: "One shard does the work",
        body: `First see where the requests fail.`,
        task: {
          instruction: "Press play and select the database.",
          done: { kind: "nodeMetric", type: "database", metric: "utilization", above: 0.99 },
          feedback: `The busiest shard is full and refuses requests, while the other three are under two thirds busy. The celebrity's posts all live on that shard.`,
        },
      },
      {
        title: "More shards?",
        body: `Shards split the data, and more of them gave room in the last sharding problem. Try it here.`,
        task: {
          instruction: "Set the database's shards to 8.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "database", field: "shards", atLeast: 8 },
              { kind: "runFor", seconds: 10 },
            ],
          },
          feedback: `The errors stop, but the hot shard is still about 87% busy while the others sit at 15 to 40%, and it costs $1,700 a month. With 10% more traffic the hot shard would be full again: the celebrity's posts still live on one shard.`,
          example: celebrityPosts(4000, 8),
        },
      },
      {
        title: "Answer the hot reads once",
        body: `Most of the hot shard's work is reading the same few posts again and again. A [[cache]] keeps recently read posts in memory, so repeated reads never reach the shard.`,
        task: {
          instruction:
            "Set the shards back to 4, add a cache, and connect every server to it. A cache of 1,000 posts is plenty.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "database", field: "shards", atMost: 4 },
              { kind: "connection", from: "server", to: "cache", every: true },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `The cache answers about 82% of lookups, and the hot shard drops to about a quarter busy, for about $1,245 a month. Press **Check solution** to replay today's traffic and 10% more.`,
          example: celebrityPosts(4000, 4, 1000),
        },
      },
    ],
  },
  {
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
  },
  {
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
  },
  {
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
  },
  {
    id: "found-19-busy-doing-nothing",
    version: 1,
    title: "Busy doing nothing",
    track: "foundations",
    difficulty: 4,
    concepts: ["timeouts", "retries", "queues", "load-shedding"],
    lessons: ["lesson-25-timeouts-and-breakers", "lesson-14-retries"],
    unlockedComponents: ["server"],
    story: `Traffic has crept up to 3,500 requests a second, a little more than your two servers can finish. Their apps give up on a request after 300 ms and try again, twice. The servers are completely busy, yet almost every request fails.

There is no budget for another server. Get errors under 12% and the p99 under 400 ms, for at most $300 a month. The check also runs with about 6% more traffic.`,
    startingDesign: impatientApps(3500, 1000),
    locks: [
      {
        node: "users",
        fields: [
          "requestsPerSecond",
          "dataItems",
          "popularitySkew",
          "writeShare",
          "timeoutMs",
          "retries",
          "retryDelayMs",
          "retryBackoff",
        ],
      },
    ],
    visibleScenario: steady("Today's traffic"),
    hiddenScenarios: [steady("About 6% more traffic", 3700)],
    targets: [
      { metric: "errorRate", max: 0.12 },
      { metric: "latencyP99Ms", max: 400 },
      { metric: "monthlyCost", max: 300 },
    ],
    hints: [
      "Select a server while it runs. How long does a request wait in its queue, compared with how long the app waits?",
      "A request still in the queue when its app gives up is work done for nobody, and its retry joins the queue too.",
      "How many waiting requests can a server finish within 300 ms? Make the queue no longer than that.",
    ],
    referenceSolutions: [impatientApps(3500, 100), impatientApps(3500, 50)],
    debrief: `The servers never stopped working: they finished about 3,300 requests a second the whole time. But with up to 1,000 requests waiting in each queue, a request waited far longer than the 300 ms its app was willing to wait. By the time a server got to it, the app had given up and sent a retry, which joined the back of the same queue. The servers spent all their time on answers nobody was waiting for: busy, and useless.

A shorter queue fixes it. A server finishes about 1,650 requests a second, so a queue of 100 empties in about 60 ms, well inside the [[timeout]]. Requests that do not fit are refused at once, and their retries a moment later mostly get in. About 5% still fail today, the share of traffic the servers truly cannot finish, instead of nearly all of it.

The rule generalizes: never let work wait longer than its caller will. Some systems go further and drop a request whose caller has already given up, by passing the deadline along with it.`,
    guide: [
      {
        title: "Busy, and failing",
        body: `First see how the servers can be full while almost nothing succeeds.`,
        task: {
          instruction: "Press play and select a server.",
          done: { kind: "metric", metric: "errorRate", above: 0.5 },
          feedback: `Both servers finish about 1,650 requests a second each, yet nearly every request times out: each waits in a long queue past the 300 ms its app allows, so its answer arrives after the app has moved on.`,
        },
      },
      {
        title: "Queues the app will wait for",
        body: `A server finishes about 1,650 requests a second, so a queue of 100 takes about 60 ms to work through.`,
        task: {
          instruction: "Set both servers' queue size to 100.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "server", field: "queueCapacity", atMost: 100 },
              { kind: "metric", metric: "errorRate", below: 0.12 },
            ],
          },
          feedback: `Now requests wait at most about 60 ms, and only the share the servers truly cannot finish fails. Press **Check solution** to replay today's traffic and a little more.`,
          example: impatientApps(3500, 100),
        },
      },
    ],
  },
  {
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
  },
  {
    id: "found-21-contest-day",
    version: 1,
    title: "Contest day",
    track: "foundations",
    difficulty: 6,
    concepts: ["background-work", "queues", "bursts", "capacity-planning"],
    lessons: ["lesson-10-background-work", "lesson-64-code-judge"],
    unlockedComponents: ["worker"],
    phaseTitle: "Practice",
    story: `You run a site where people solve programming problems. The api server puts each submission on a queue and answers at once; a judge, a worker with 16 cores, runs the program against its tests, which keeps one core busy for about 2 seconds. People practicing send 20 submissions a second, and their verdicts take longer and longer to appear.

This problem has three phases, and each one builds on the design that passed the one before. For practice: no submission waits more than 1 second for a judge, and the site costs at most $2,200 a month. The server and the queue stay as they are. The check also runs with 10% more traffic.`,
    startingDesign: contest(20, 1),
    locks: [
      { node: "users", fields: ["dataItems", "popularitySkew", "writeShare"] },
      { node: "api" },
      { node: "submissions" },
    ],
    visibleScenario: steady("Everyday practice", 20),
    hiddenScenarios: [steady("10% more traffic", 22)],
    targets: [
      { metric: "jobWaitMs", max: 1000 },
      { metric: "monthlyCost", max: 2200 },
    ],
    hints: [
      "Press play and select the queue. Does the backlog settle, or keep growing?",
      "A submission takes about 2.2 seconds of a core on average. How many cores do 20 a second keep busy?",
    ],
    referenceSolutions: [contest(20, 4)],
    debrief: `The same queue called for three different answers. Everyday practice needed enough judges for the average, with some room: fewer, and the [[backlog]] never stops growing. The contest's rush was short, so the queue could hold it: judges sized between the average and the peak, and everyone waited a few seconds. When waiting itself became unacceptable, the queue could no longer help, and the judges had to be sized for the peak, at nearly twice the price, idle most of the time.

So the question to ask about background work is not only "how much arrives?" but "how long may it wait?". The answer decides how much of a peak a queue can absorb. Because a contest's time is known in advance, a real site would rent the extra judges for those hours only. Rent by the hour is not modeled here.`,
    guide: [
      {
        title: "Find out what is wrong",
        body: `Uploading a solution is quick; it is the verdicts that are late. Watch where submissions wait.`,
        task: {
          instruction: "Press play and let the simulation run for a few seconds.",
          done: { kind: "runFor", seconds: 5 },
          feedback: `The backlog grows every second. One judge with 16 cores, at about 2.2 seconds a submission, finishes about 7 a second, and 20 arrive.`,
        },
      },
      {
        title: "Enough judges for the average",
        body: `20 submissions a second at 2.2 seconds each keep about 45 cores busy. Three judges have 48, which leaves almost no room: at 10% more traffic they fall behind.`,
        task: {
          instruction: "Select judge-1 and press Duplicate in its toolbar until there are four judges.",
          done: { kind: "node", type: "worker", min: 4 },
          feedback: `Four judges finish about 29 submissions a second and run at about 70% busy, so submissions rarely wait. Press **Check solution**.`,
          example: contest(20, 4),
        },
      },
    ],
    phases: [
      {
        title: "First contest",
        story: `Your site hosts its first contest. Submissions arrive at 30 a second, and in the last moments, when everyone sends a final attempt, at 100 a second for 15 seconds.

Contestants accept a short wait: no submission may wait more than 15 seconds for a judge, for at most $4,500 a month. The check also tries a final rush of 110 a second; the traffic slider lets you try the rush yourself.`,
        traffic: { users: 30 },
        visibleScenario: peak("The final rush", 100, 15, 30),
        hiddenScenarios: [peak("10% bigger rush", 110, 15, 30)],
        targets: [
          { metric: "jobWaitMs", max: 15_000 },
          { metric: "monthlyCost", max: 4500 },
        ],
        hints: [
          "Judges for the whole rush would cost over $6,000. Do submissions have to be judged the moment they arrive?",
          "During the rush, the backlog grows by what arrives minus what the judges finish. How long do they need to work through it?",
        ],
        referenceSolutions: [contest(30, 8), contest(30, 9)],
        guide: [
          {
            title: "Let the queue hold the rush",
            body: `Eight judges finish about 57 submissions a second. In a 15-second rush of 100 a second, about 43 more pile up each second: around 640 in all, which eight judges work through in about 11 seconds.`,
            task: {
              instruction: "Duplicate judges until there are eight.",
              done: { kind: "node", type: "worker", min: 8 },
              feedback: `Nobody waits longer than the 15 seconds contestants accept, with about half the judges the peak would need. Drag the traffic slider to 100 for a few seconds, then back to 30, to watch the backlog build and drain. Then press **Check solution**.`,
              example: contest(30, 8),
            },
          },
        ],
      },
      {
        title: "Live on stage",
        story: `The next contest is a live show. The rush is the same, 100 submissions a second for the last 15 seconds, but the hosts read out verdicts as they come in, and 15 seconds of silence will not do.

Now no submission may wait more than 2 seconds for a judge, and a sponsor pays: up to $7,500 a month. The check also tries a rush of 110 a second.`,
        traffic: { users: 30 },
        visibleScenario: peak("The final rush, live", 100, 15, 30),
        hiddenScenarios: [peak("10% bigger rush", 110, 15, 30)],
        targets: [
          { metric: "jobWaitMs", max: 2000 },
          { metric: "monthlyCost", max: 7500 },
        ],
        hints: [
          "With at most 2 seconds to wait, how much of the rush can the queue still hold?",
          "Work out the cores that 100 submissions a second keep busy, at about 2.2 seconds each.",
        ],
        referenceSolutions: [contest(30, 14), contest(30, 15)],
        guide: [
          {
            title: "Size for the peak",
            body: `With almost no time to wait, the judges must keep up with the rush itself: 100 submissions a second at 2.2 seconds each keep about 224 cores busy, which is 14 judges of 16.`,
            task: {
              instruction: "Duplicate judges until there are fourteen.",
              done: { kind: "node", type: "worker", min: 14 },
              feedback: `The judges now keep up with the rush, and sit about 70% idle before it. That is the price of not waiting. Press **Check solution**.`,
              example: contest(30, 14),
            },
          },
        ],
      },
    ],
  },
  {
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
  },
  {
    id: "found-23-too-many-helpers",
    version: 1,
    title: "Too many helpers",
    track: "foundations",
    difficulty: 5,
    concepts: ["external-services", "rate-limits", "background-work", "load-leveling"],
    lessons: ["lesson-10-background-work", "lesson-21-rate-limiting"],
    unlockedComponents: ["worker"],
    story: `Your shop sends a confirmation email for every order, normally 60 a second. The server puts each email on a queue, and a worker hands them to an email provider, a service run by another company, one per core at a time. After the last sale, when orders jumped to 300 a second for 10 seconds, hundreds of customers never got their email.

The provider accepts at most 100 emails a second and refuses the rest, and a refused email is lost. Lose fewer than 1 in 1,000, with no email waiting more than 30 seconds, for at most $800 a month. The check plays that sale again, and one with 10% more orders; the traffic slider lets you try it.`,
    startingDesign: orderEmails([64]),
    locks: [
      { node: "users", fields: ["dataItems", "popularitySkew", "writeShare"] },
      { node: "api" },
      { node: "emails" },
      { node: "provider", fields: ["rateLimitPerSecond", "failureShare", "timeoutMs", "onFailure"] },
    ],
    visibleScenario: peak("The sale", 300, 10, 60, 120),
    hiddenScenarios: [peak("10% more orders", 330, 10, 60, 120)],
    targets: [
      { metric: "jobErrorRate", max: 0.001 },
      { metric: "jobWaitMs", max: 30_000 },
      { metric: "monthlyCost", max: 800 },
    ],
    hints: [
      "Raise the traffic to 300 for a few seconds and watch the provider's card. Who turns the emails away?",
      "The queue could hold the rush, but it stays nearly empty. Why?",
      "Each core sends one email about every 0.2 seconds. How many cores together send just under 100 a second?",
    ],
    referenceSolutions: [orderEmails([18]), orderEmails([9, 9])],
    debrief: `More workers usually means more done. Not here: the slowest part is a service you do not control, and it refuses whatever comes too fast. With 64 cores the worker emptied the queue at once and pushed the whole rush onto the provider, which threw two thirds of it away.

With about 18 cores, the worker cannot send faster than the provider accepts, so the rush stays where nothing is lost: in the [[queue]]. The last email goes out about 25 seconds later, which nobody minds. The number follows from [[littlesLaw|Little's law]]: emails a second = emails being sent at once / time each takes.

Limiting how many calls run at once works as long as the provider's speed is steady. If it suddenly answers twice as fast, the same workers send twice as many, so real systems also count calls per second on their own side ([[rateLimiting|rate limiting]]), and put a refused email back on the queue to try again later instead of dropping it. This problem fixes the queue's settings; in the Sandbox you can give it retries and see.`,
    guide: [
      {
        title: "Find where emails are lost",
        body: `On a normal day everything works. Press play, then drag the traffic slider to 300, as in the sale.`,
        task: {
          instruction: "Press play, then raise the traffic to 300 and watch the provider.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "clients", field: "requestsPerSecond", atLeast: 250 },
              { kind: "metric", metric: "jobErrorRate", above: 0.2 },
            ],
          },
          feedback: `The queue is nearly empty, because the worker takes every email at once and sends it on. The provider accepts 100 a second and refuses the rest. Those emails are gone.`,
          example: {
            ...orderEmails([64]),
            nodes: orderEmails([64]).nodes.map((node) =>
              (node as { id: string }).id === "users" ? { ...node, requestsPerSecond: 300 } : node,
            ),
          },
        },
      },
      {
        title: "How fast does the worker send?",
        body: `Preparing an email and waiting for the provider keeps a core for about 0.2 seconds, so each core sends about 5 a second.`,
        question: {
          prompt: "How many cores keep the worker just below 100 emails a second?",
          options: [
            {
              text: "About 18",
              correct: true,
              explanation:
                "18 cores at about 4.7 a second each send some 85 a second: below the limit, and still above the 60 of a normal day.",
            },
            {
              text: "About 10",
              correct: false,
              explanation:
                "Ten cores send fewer than 50 a second, less than the 60 that arrive on a normal day, so the queue would grow forever.",
            },
            {
              text: "About 64",
              correct: false,
              explanation:
                "That is what you have now: up to 300 a second, of which the provider refuses two thirds.",
            },
          ],
        },
      },
      {
        title: "Let the queue hold the rush",
        body: `With fewer cores the worker falls behind during the sale, on purpose. The emails wait in the queue, where they are safe.`,
        task: {
          instruction: "Select the worker and give it 18 cores. Set the traffic back to 60 if you raised it.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "worker", field: "cores", atLeast: 17, atMost: 20 },
              { kind: "setting", type: "clients", field: "requestsPerSecond", atMost: 80 },
              { kind: "metric", metric: "jobErrorRate", below: 0.001 },
            ],
          },
          feedback: `Nothing is refused now, even in a rush: try the slider again and watch the queue fill and drain. Press **Check solution**.`,
          example: orderEmails([18]),
        },
      },
    ],
  },
  {
    id: "found-24-every-order-paid",
    version: 1,
    title: "Every order gets paid",
    track: "foundations",
    difficulty: 7,
    concepts: ["external-services", "background-work", "retries", "rate-limits", "load-leveling"],
    lessons: ["lesson-41-backpressure", "lesson-10-background-work"],
    unlockedComponents: ["queue", "worker"],
    story: `Your shop charges each order through a payment provider, a service run by another company, while the customer waits. The provider is not great: it fails one call in ten, accepts at most 100 a second, and takes a third of a second or more. Normally 50 orders arrive a second. When a sale starts, 250 a second do, for 10 seconds.

Customers must get their answer fast, p99 under 50 ms, with under 0.1% errors. Telling them "order received, we will confirm the payment" is fine, as long as fewer than 5 in 1,000 payments are given up and none waits more than a minute to be tried, retries included. Spend at most $1,250 a month. The check plays the start of a sale, and one with 10% more orders; the traffic slider lets you try it.`,
    startingDesign: orderPayments(50),
    locks: [
      { node: "users", fields: ["dataItems", "popularitySkew", "writeShare"] },
      { node: "api" },
      { node: "payments", fields: ["rateLimitPerSecond", "failureShare", "onFailure"] },
    ],
    visibleScenario: peak("The sale starts", 250, 10, 50, 180),
    hiddenScenarios: [peak("10% more orders", 275, 10, 50, 180)],
    targets: [
      { metric: "errorRate", max: 0.001 },
      { metric: "latencyP99Ms", max: 50 },
      { metric: "jobErrorRate", max: 0.005 },
      { metric: "jobWaitMs", max: 60_000 },
      { metric: "monthlyCost", max: 1250 },
    ],
    hints: [
      "The customer waits for the provider. What if the server only wrote down that the order must be paid?",
      "One call in ten fails. How many fail twice in a row? Three times? Look at the queue's settings.",
      "Too many workers push the sale onto the provider, which refuses the extra calls. Each core makes about 2.7 calls a second: how many stay just under 100?",
    ],
    referenceSolutions: [
      orderPayments(50, { workerCores: 34, retries: 3 }),
      orderPayments(50, { workerCores: 34, retries: 2 }),
    ],
    debrief: `Three problems, and one queue that helps with all of them. The customer no longer waits for a slow provider, because the server only records the work. A failed call is not a lost payment, because the job is tried again: with three retries, only one in 10,000 fails every time. And the sale does not reach the provider all at once, because the workers can only make so many calls at a time, and the rest wait where nothing is lost.

The parts depend on each other. With too many workers, the provider refuses calls by the hundred, and the retries are used up on refusals instead of real failures. With too few, the retries add to a backlog that is already late.

Two things a real shop needs are not simulated. A call can succeed and its answer get lost, and the retry then charges the customer again, unless every try carries the same [[idempotency|idempotency key]]. And a payment that fails every try must not vanish: it goes to a [[deadLetterQueue|dead-letter queue]], where someone sees it, and the customer is told.`,
    guide: [
      {
        title: "Find out what hurts",
        body: `Even on a quiet day, customers see the provider's troubles directly.`,
        task: {
          instruction: "Press play and watch the error rate and latency.",
          done: { kind: "metric", metric: "errorRate", above: 0.05 },
          feedback: `One order in ten fails, and the slowest customers wait over a second. Every weakness of the provider is now a weakness of the shop.`,
        },
      },
      {
        title: "Write it down, pay later",
        body: `The server can put each charge on a queue and answer at once. A worker then makes the call.`,
        task: {
          instruction:
            "Add a queue and a worker, and give the worker 34 cores. Connect api to the queue, the queue to the worker, and the worker to payments; remove the connection from api to payments.",
          done: {
            kind: "all",
            conditions: [
              { kind: "connection", from: "server", to: "queue" },
              { kind: "connection", from: "queue", to: "worker" },
              { kind: "connection", from: "worker", to: "external_service", every: true },
              { kind: "metric", metric: "errorRate", below: 0.001 },
              { kind: "metric", metric: "latencyP99Ms", below: 50 },
            ],
          },
          feedback: `Customers get an answer in milliseconds, and no request fails. But look at the worker: one payment in ten still fails, and now nobody notices.`,
          example: orderPayments(50, { workerCores: 34, retries: 0 }),
        },
      },
      {
        title: "Try again",
        body: `A failed payment can go back to the queue and be tried again a little later.`,
        task: {
          instruction: "Select the queue and set its retries to 3.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "queue", field: "retries", atLeast: 2 },
              { kind: "metric", metric: "jobErrorRate", below: 0.02 },
            ],
          },
          feedback: `A payment is now lost only when it fails four times in a row, about one in 10,000.`,
          example: orderPayments(50, { workerCores: 34, retries: 3 }),
        },
      },
      {
        title: "Why 34 cores?",
        body: `A core is held for about 0.36 seconds per call, so it makes about 2.7 calls a second, and 34 make about 93. During a sale the rest of the orders wait in the queue.`,
        question: {
          prompt: "What would 64 cores do when a sale starts?",
          options: [
            {
              text: "Push the sale onto the provider, which refuses all above 100 calls a second.",
              correct: true,
              explanation:
                "A refused call fails at once and frees its core for the next one, so the worker keeps up with all 250 orders a second and the queue holds back nothing. Press **Check solution** with 34, then try 64 to see the difference.",
            },
            {
              text: "Finish the payments of the sale in about half of the time that 34 cores take.",
              correct: false,
              explanation:
                "The provider decides the speed: it accepts 100 calls a second, however many are made.",
            },
            {
              text: "Nothing different from now, except that the workers would cost twice as much.",
              correct: false,
              explanation:
                "That holds on a quiet day, when the cores above those in use sit idle. In a sale they all make calls.",
            },
          ],
        },
      },
    ],
  },
  {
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
        traffic: BREAKING_NEWS,
        visibleScenario: newsMinute("The story breaks", BREAKING_NEWS),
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
          newspaper(BREAKING_NEWS, { servers: 2, cdn: true, databaseCores: 5 }),
          newspaper(BREAKING_NEWS, { servers: 2, cdn: true, shards: 3 }),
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
              example: newspaper(BREAKING_NEWS, { servers: 2, cdn: true, databaseCores: 5 }),
            },
          },
        ],
      },
    ],
  },
  {
    id: "found-26-taken-down-by-an-extra",
    version: 1,
    title: "Taken down by an extra",
    track: "foundations",
    difficulty: 6,
    concepts: ["external-services", "timeouts", "circuit-breakers", "graceful-degradation"],
    lessons: ["lesson-25-timeouts-and-breakers", "lesson-45-bulkheads"],
    unlockedComponents: ["external_service"],
    story: `Every product page in your shop shows a few suggestions ("you may also like"), which the server fetches from another company's service. Yesterday that service stopped answering for 20 seconds, and your whole shop went down with it, although nobody needs suggestions to buy something.

The check plays two minutes with such an outage in the middle, the same with 10% more visitors, and a calm day. Keep errors under 0.5% and the p99 under 250 ms. Suggestions still sell things, so at most 20% of the pages may go without them; the outage alone costs you about 17%.

The shop's server stays as it is. What you can change is how it treats its calls: select **suggestions** to see the settings. The same panel has a button that takes the service down while you watch.`,
    startingDesign: suggestionShop(),
    locks: [
      { node: "users" },
      { node: "shop" },
      { node: "suggestions", fields: ["rateLimitPerSecond", "failureShare"] },
    ],
    visibleScenario: suggestionsOutage("The outage", 700),
    hiddenScenarios: [
      suggestionsOutage("The outage with 10% more visitors", 770),
      { ...suggestionsOutage("A calm day", 700), outages: [] },
    ],
    targets: [
      { metric: "errorRate", max: 0.005 },
      { metric: "latencyP99Ms", max: 250 },
      { metric: "wentWithoutShare", max: 0.2 },
    ],
    hints: [
      "Press play, take suggestions down and watch the shop's server. Its cores are idle; what is full?",
      "A page can only go without its suggestions once the server stops waiting for them. How long is worth waiting, if nearly every answer comes within 200 ms?",
      "Giving up after 300 ms still keeps 700 × 0.3 = 210 pages open, and there is room for 100. Giving up much sooner throws away good answers on calm days too. How could the server avoid waiting at all while it knows the service is down?",
    ],
    referenceSolutions: [
      suggestionShop({ timeoutMs: 300, onFailure: "go_without", breakerFailures: 20 }),
      suggestionShop({ timeoutMs: 500, onFailure: "go_without", breakerFailures: 5, breakerOpenMs: 2000 }),
    ],
    debrief: `An outage of something unimportant became an outage of everything, because every page waited for it. This is a [[cascadingFailure|cascading failure]], and it took three settings together to stop it.

The [[timeout]] makes the server notice that no answer is coming. On its own it only turns a hang into an error. The [[fallback]], a page without suggestions, makes that failure harmless. Without a timeout it never gets its turn. The [[circuitBreaker|circuit breaker]] makes it cheap. After a run of failures the server stops asking, so pages no longer spend 300 ms each on finding out what it already knows. Every few seconds one call checks whether the service is back.

Each setting has a price. A timeout close to the normal answer time throws away answers that were about to arrive. A breaker that opens after one or two failures opens on ordinary bad luck, and one that stays open for a minute keeps the suggestions away long after the service has recovered.

None of this suits a call the page cannot do without, such as a payment: a breaker still protects the server there, but the order fails or has to wait in a [[messageQueue|queue]]. So for every call to another service, the first question is what the user should get when it does not answer.`,
    guide: [
      {
        title: "Play the outage",
        body: `On a calm day everything works. See for yourself what happened yesterday.`,
        task: {
          instruction:
            "Press play and let it run for a few seconds. Then select suggestions and, in the Inspect tab, press Take it down.",
          done: {
            kind: "all",
            conditions: [
              { kind: "outage", type: "external_service" },
              { kind: "metric", metric: "errorRate", above: 0.5 },
            ],
          },
          feedback: `Within a second the shop turns nearly everyone away. Its cores have nothing to do, but its 100 open pages are all waiting for suggestions, and they will wait for as long as the service is down.`,
        },
      },
      {
        title: "Stop waiting, and do without",
        body: `A page without suggestions is far better than no page. For that, the server has to give up on the call at some point, and then carry on.

Nearly every answer comes within 200 ms, so a [[timeout]] of 300 ms loses almost none of them.`,
        task: {
          instruction:
            'Select suggestions. Set the timeout to 300 ms, and the setting for when a call fails to "Go without".',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "external_service", field: "timeoutMs", atLeast: 200, atMost: 700 },
              { kind: "setting", type: "external_service", field: "onFailure", equals: "go_without" },
            ],
          },
          feedback: `Better, but not enough: while the service is down, about half of the visitors are still turned away. Each page gives up after 300 ms, but 700 pages a second, each open for 0.3 seconds, need 210 places ([[littlesLaw|Little's law]]), and the server has 100.`,
          example: suggestionShop({ timeoutMs: 300, onFailure: "go_without" }),
        },
      },
      {
        title: "What about a shorter timeout?",
        body: `At 130 ms, 700 pages a second need only about 90 places, so the server would survive the outage.`,
        question: {
          prompt: "What would a timeout of 130 ms cost on a calm day?",
          options: [
            {
              text: "About 7% of pages would lose their suggestions, although the service is fine.",
              correct: true,
              explanation:
                "Half of the answers take longer than 60 ms, and about 7% longer than 130 ms. Together with the outage, that is more than the 20% of pages that may go without.",
            },
            {
              text: "Nothing, since the service usually answers in 60 ms, less than half of that.",
              correct: false,
              explanation:
                "Sixty milliseconds is the median, so half of the answers take longer. A timeout has to leave room for the slow ones.",
            },
            {
              text: "More errors, since every call that takes too long would make its page fail.",
              correct: false,
              explanation:
                "The page now carries on without the answer, so it does not fail. It is the suggestions that go missing.",
            },
          ],
        },
      },
      {
        title: "Stop asking",
        body: `During the outage each page waits 300 ms to learn what the one before it already found out. A [[circuitBreaker|circuit breaker]] remembers: after several failures in a row, the server stops calling for a while, and pages go without suggestions at once.`,
        task: {
          instruction:
            "Set the circuit breaker of suggestions to 20 failures in a row. Then take the service down again, if it is not down now.",
          done: {
            kind: "all",
            conditions: [
              {
                kind: "setting",
                type: "external_service",
                field: "breakerFailures",
                atLeast: 3,
                atMost: 100,
              },
              { kind: "outage", type: "external_service" },
              { kind: "metric", metric: "errorRate", below: 0.005 },
              { kind: "metric", metric: "latencyP99Ms", below: 250 },
            ],
          },
          feedback: `The service is down and the shop does not notice. Every page goes without suggestions for now, which the target allows for: it counts the whole two minutes. Now bring it back: the next trial call works, the breaker closes, and the suggestions return within a few seconds. Press **Check solution**.`,
          example: suggestionShop({ timeoutMs: 300, onFailure: "go_without", breakerFailures: 20 }),
        },
      },
    ],
  },
  {
    id: "found-27-a-server-died-at-3am",
    version: 1,
    title: "A server died at 3am",
    track: "foundations",
    difficulty: 5,
    concepts: ["redundancy", "health-checks", "load-balancing"],
    lessons: ["lesson-70-server-crashes"],
    unlockedComponents: ["server"],
    story: `Your API runs on two servers behind a load balancer, so that one can fail without taking the service down. Last night one did fail, at 3am, and for half a minute users got errors anyway: far more than half of them.

The check plays two minutes in which a server crashes for 30 seconds: api-1, api-2 for longer, and api-1 again with 10% more traffic. Keep errors under 0.5% and the p99 under 25 ms.

The two servers stay as they are, but you can add servers and change the load balancer. Select a server to find a button that crashes it while you watch.`,
    startingDesign: crashSafe(2),
    locks: [{ node: "users" }, { node: "api-1" }, { node: "api-2" }],
    visibleScenario: serverCrash("api-1 crashes", 2000, "api-1", 40.5),
    hiddenScenarios: [
      serverCrash("api-2 crashes for longer", 2000, "api-2", 30.7, 45),
      serverCrash("api-1 crashes with 10% more traffic", 2200, "api-1", 40.5),
    ],
    targets: [
      { metric: "errorRate", max: 0.005 },
      { metric: "latencyP99Ms", max: 25 },
    ],
    hints: [
      "Press play, crash api-1 and look at the load balancer. Does it know?",
      "Health checks find a crashed server. Until they do, it still gets its share, so how often should they run?",
      "With health checks, look at the server that is left. How many requests a second can one server of 4 cores finish?",
    ],
    referenceSolutions: [
      crashSafe(3, { healthCheckIntervalMs: 1000 }),
      crashSafe(3, { healthCheckIntervalMs: 500 }),
    ],
    debrief: `Two servers were not [[redundancy|redundant]] in either of the two ways that count.

The load balancer did not notice the crash. Without [[healthCheck|health checks]] it kept sending every other request to a server that was gone. With checks every second, two failures in a row take a crashed server out after one to two seconds. Checks every 5 seconds, a common default, would leave it in for up to ten seconds. Checking more often finds a crash sooner, and failing just one check would be quicker still, but then a single slow answer from a busy, healthy server takes it out too, and its load lands on the others.

And one server could not carry the load alone. At 2,000 requests a second each server was about 60% busy, so the one left had to do 120% of what it could. Redundancy means N+1: enough servers that the load still fits with one of them gone. Three servers at 40% each become two at 60%. That spare capacity costs a server's price every month, for the one night it is needed.

Real crashes add one more delay: a replacement server takes a minute or more to start. Until then, the remaining servers carry the load, which is why the spare has to be running already.`,
    guide: [
      {
        title: "Crash a server",
        body: `Two servers share the traffic. See what happened last night.`,
        task: {
          instruction:
            "Press play and let it run for a few seconds. Then select api-1 and, in the Inspect tab, press Crash it.",
          done: {
            kind: "all",
            conditions: [
              { kind: "outage", type: "server" },
              { kind: "metric", metric: "errorRate", above: 0.2 },
            ],
          },
          feedback: `Half of all requests fail. The load balancer still sends every other request to api-1, which refuses them, so the server that is left never gets the chance to serve them. It is not even busy.`,
        },
      },
      {
        title: "Check that servers answer",
        body: `A [[healthCheck|health check]] is a small request the load balancer sends each server at a fixed interval. A server that fails a set number of checks in a row gets no more traffic until it passes one again.`,
        task: {
          instruction:
            'Select the load balancer and set "Health check every" to 1,000 ms. Crash api-1 again if it is not down.',
          done: {
            kind: "all",
            conditions: [
              {
                kind: "setting",
                type: "load_balancer",
                field: "healthCheckIntervalMs",
                atLeast: 100,
                atMost: 2000,
              },
              { kind: "outage", type: "server" },
            ],
          },
          feedback: `Within two seconds api-1 is out of rotation: the load balancer shows it. But errors are still high, and the latency rises. All 2,000 requests a second now go to api-2, and its queue is full.`,
          example: crashSafe(2, { healthCheckIntervalMs: 1000 }),
        },
      },
      {
        title: "One server alone",
        body: `Each server has 4 cores, and a request takes about 2.4 ms on average.`,
        question: {
          prompt: "How many requests a second can one server finish, and what does that mean here?",
          options: [
            {
              text: "About 1,650, less than the 2,000 it gets alone, so it is overloaded for now.",
              correct: true,
              explanation:
                "4 cores ÷ 2.4 ms ≈ 1,650 a second. Two servers had room for the traffic, but neither has room for all of it.",
            },
            {
              text: "About 4,000, so it should cope, and the errors come from the health checks.",
              correct: false,
              explanation:
                "Health checks cost the servers nothing here. A core finishes about 400 requests a second (1 ÷ 2.4 ms), so 4 cores finish about 1,650.",
            },
            {
              text: "About 400, since a server works on one request at a time, so most of them fail.",
              correct: false,
              explanation:
                "Each of its 4 cores works on its own request, so it finishes about four times that.",
            },
          ],
        },
      },
      {
        title: "One more than enough",
        body: `[[redundancy|Redundancy]] needs spare capacity: enough servers that the load still fits when one is gone. With three, the two that are left share 2,000 requests a second.`,
        task: {
          instruction:
            "Add a third server, connect the load balancer to it, and crash api-1 again if it is not down.",
          done: {
            kind: "all",
            conditions: [
              { kind: "node", type: "server", min: 3 },
              { kind: "outage", type: "server" },
              { kind: "metric", metric: "errorRate", below: 0.005 },
              { kind: "metric", metric: "latencyP99Ms", below: 25 },
            ],
          },
          feedback: `A server is down and users barely notice: the checks took it out within two seconds, and the other two have room for its share. Bring it back and it is put back into rotation after one passed check. Press **Check solution**.`,
          example: crashSafe(3, { healthCheckIntervalMs: 1000 }),
        },
      },
    ],
  },
  {
    id: "found-28-traffic-grows-every-morning",
    version: 1,
    title: "Traffic grows every morning",
    track: "foundations",
    difficulty: 5,
    concepts: ["autoscaling", "capacity-planning", "cost"],
    lessons: ["lesson-71-autoscaling"],
    unlockedComponents: ["server"],
    story: `Your office app is quiet at night and busy from nine. Its servers run in a server group, which starts servers when they get busy and stops them when they are idle; each takes 30 seconds to start. Every morning, users get errors for several minutes while the group catches up.

The check plays fifteen quiet, busy and quiet minutes: traffic climbs from 60 to 300 requests a second over five minutes, stays there, and falls again. Each request takes about 100 ms of a core. The hidden scenarios climb in three minutes, and to 330. Keep errors under 0.5% and the p99 under 1 second, for less than $1,150 a month. Running enough servers for the peak all day would cost about $1,340.

The servers themselves stay as they are. Select **web** to change how the group scales.`,
    startingDesign: officeApp(),
    // The request rate stays open for the traffic slider; the scenarios set every rate themselves.
    locks: [
      {
        node: "users",
        fields: ["dataItems", "popularitySkew", "writeShare", "retries", "networkRoundTripMs", "timeoutMs"],
      },
      { node: "web", fields: ["cores", "queueCapacity", "serviceTime", "bootSeconds"] },
    ],
    visibleScenario: officeMorning("A normal morning", 300, 300),
    hiddenScenarios: [
      officeMorning("A morning with a faster climb", 300, 200),
      officeMorning("A busier morning", 330, 300),
    ],
    targets: [
      { metric: "errorRate", max: 0.005 },
      { metric: "latencyP99Ms", max: 1000 },
      { metric: "monthlyCost", max: 1150 },
    ],
    hints: [
      "Press play and raise the traffic slider slowly towards 300. How busy are the servers when the group starts more, and what happens in the 30 seconds before they help?",
      "At the peak, 300 requests a second keep about 36 cores busy. How many servers of 4 cores is that at your target, and does the group allow that many?",
      "A lower target keeps room on every server for the climb, but every server costs money. The cost of a group counts the servers it ran on average.",
    ],
    referenceSolutions: [
      officeApp({ targetUtilization: 0.6, maxServers: 15 }),
      officeApp({ targetUtilization: 0.5, maxServers: 15 }),
    ],
    debrief: `Two settings were wrong, for different reasons.

The target was too high. At 90% busy, a server has almost no room left, so the climb filled every server long before the new ones had started. A group needs room for what arrives during a start-up: here traffic climbs by about 0.8 requests a second every second, so 30 seconds of start-up bring about 24 more each second, nearly a whole server's worth. At 60% each server can take two thirds as much again. The target is [[autoscaling]]'s safety margin, and it is paid for all day.

The most servers was too low. 330 requests a second need about 39 busy cores, which is 10 servers at nearly 100% or 15 at 65%. A cap protects the bill against a mistake, so it should sit above the busiest real day, not at it.

The group then costs less than enough fixed servers for the peak, because at night it runs only two. How much less depends on how much of the day is quiet. A morning rise that comes at the same time every day can also be met by scheduled scaling: raising the fewest servers just before nine, so nothing waits for a start-up at all.`,
    guide: [
      {
        title: "Watch a morning",
        body: `The group starts servers when its servers are busier than its target, 90% for now. Each new server takes 30 seconds to start.`,
        task: {
          instruction:
            "Press play and drag the traffic slider to 200 requests a second. Watch web for a minute.",
          done: {
            kind: "all",
            conditions: [{ kind: "nodeMetric", type: "server_group", metric: "serversStarting", above: 0 }],
          },
          feedback: `The group is starting servers, but only after its servers were full, and until they have started, the requests that do not fit are turned away.`,
          example: officeApp({}, 200),
        },
      },
      {
        title: "Leave room for the climb",
        body: `A lower target keeps part of every server free, so the climb has somewhere to go while new servers start. The peak needs more servers than the 10 the group allows, too.`,
        task: {
          instruction: 'Select web. Set "Target busy share" to 0.6 and "Most servers" to 15.',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "server_group", field: "targetUtilization", atMost: 0.65 },
              { kind: "setting", type: "server_group", field: "maxServers", atLeast: 13 },
            ],
          },
          feedback: `At 60%, each server can take two thirds as much again while the next ones start. Press **Check solution** to play the mornings.`,
          example: officeApp({ targetUtilization: 0.6, maxServers: 15 }),
        },
      },
      {
        title: "Why not 30%?",
        body: `Even more room would make the climb even safer.`,
        question: {
          prompt: "What would a target of 30% do here?",
          options: [
            {
              text: "It would need twice as many servers as 60% does, and cost more than fixed ones.",
              correct: true,
              explanation:
                "At the peak that is 30 servers, and more than the fewest all day. Below about 50%, the group here costs more than it saves.",
            },
            {
              text: "It would change nothing, since the group starts servers only when it needs them.",
              correct: false,
              explanation:
                "It starts them when the servers are busier than the target, so a lower target means more servers at every hour.",
            },
            {
              text: "It would make each new server start faster, so the mornings would go better.",
              correct: false,
              explanation: "The start-up time does not depend on the target.",
            },
          ],
        },
      },
    ],
  },
  {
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
              explanation:
                "It works, but costs four idle servers more than needed, and goes over the budget.",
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
  },
  {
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
  },
  {
    id: "found-31-when-the-database-fails",
    version: 1,
    title: "When the database fails",
    track: "foundations",
    difficulty: 6,
    concepts: ["replication", "failover", "regions"],
    lessons: ["lesson-47-regions"],
    unlockedComponents: ["server"],
    story: `Your app serves North America and Europe from a region on each continent. Its database is in North America, with a copy in Europe that answers the European servers' reads. When the database in North America fails, every write fails with it, and so does every read from the American servers. Nothing takes its place.

The check plays three minutes in which the database fails for good after 40 seconds, and a normal day. Keep errors under 5% and the p99 under 150 ms in both. When a copy takes over, the writes still on their way to it are lost: losing a handful in a failure is accepted, but fewer than 10.

Everything stays as it is except the copy in Europe.`,
    startingDesign: copiedDatabase(),
    locks: ["users-na", "users-eu", "dns", "lb-na", "lb-eu", "na-1", "na-2", "eu-1", "eu-2", "db-na"].map(
      (node) => ({ node }),
    ),
    visibleScenario: databaseDay("The database fails", true),
    hiddenScenarios: [databaseDay("A normal day", false)],
    targets: [
      { metric: "latencyP99Ms", max: 150 },
      { metric: "errorRate", max: 0.05 },
      { metric: "lostWrites", max: 10 },
    ],
    hints: [
      "Press play and take db-na down. Which requests still work, and why?",
      'The copy in Europe has every change, or nearly. Look at its "Takes over after" setting.',
      "Until the copy takes over, about half of all requests fail. How many seconds of that fit in an error budget of 5% over the run?",
      "A synchronous copy loses no writes when it takes over. What does it cost on a day when nothing fails?",
    ],
    referenceSolutions: [copiedDatabase("asynchronous", 10), copiedDatabase("asynchronous", 5)],
    debrief: `A copy in another region is only a backup until something makes it the database. Here that is a [[failover]]: once the database has been down for the set time, the copy takes over, and the servers that used the old database reach it across the ocean. Real systems have a monitor that decides this, or a person who is paged.

The wait is a trade. While it lasts, about half of all requests fail. Wait too little, and a short network glitch that the database would have survived makes the copy take over anyway, after which two databases may each think they are in charge ([[splitBrain|split brain]]), a problem the simulation does not show. A wait of about ten seconds fits the error budget here; real systems often wait longer.

Writes copied [[asyncReplication|asynchronously]] are confirmed before they reach the copy, so the few still crossing the ocean are lost when it takes over. A synchronous copy loses none, but every write waits for it, which here pushes the p99 from about 116 ms to over 200 on every normal day. That is why far copies are usually asynchronous, and synchronous ones sit close by.`,
    guide: [
      {
        title: "The database fails",
        body: `American servers read and write in db-na. European servers read from db-eu, the copy, and send their writes on to db-na.`,
        task: {
          instruction: "Press play. Select db-na and, in the Inspect tab, press Take it down.",
          done: {
            kind: "all",
            conditions: [
              { kind: "outage", node: "db-na" },
              { kind: "metric", metric: "errorRate", above: 0.3 },
            ],
          },
          feedback: `About half of all requests fail: everything from the American servers, and every write from the European ones. Only European reads still work, answered by the copy.`,
        },
      },
      {
        title: "Why not lose nothing?",
        body: `Before letting the copy take over, decide how it should copy. A synchronous copy confirms no write until the copy has it too, so a takeover loses none.`,
        question: {
          prompt: "Why not make db-eu synchronous?",
          options: [
            {
              text: "Every write would wait for a trip across the ocean, even when nothing has failed.",
              correct: true,
              explanation:
                "The round trip to Europe is about 90 ms. Writes from Europe would cross it twice, and the p99 would rise from about 116 ms to over 200. Synchronous copies are kept close by, where the trip is short.",
            },
            {
              text: "A synchronous copy is only there for safety, and cannot take over as the primary.",
              correct: false,
              explanation:
                "It can, and it loses no confirmed writes when it does. The cost is paid on every write.",
            },
            {
              text: "A synchronous copy costs twice as much each month as one that is a little behind.",
              correct: false,
              explanation: "The machines are the same. The cost is in how long each write takes.",
            },
          ],
        },
      },
      {
        title: "Let the copy take over",
        body: `A copy can take over once the database it copies has been down for a set time. Each second of that wait, about half of all requests fail.`,
        task: {
          instruction:
            'Select db-eu, keep it asynchronous and set "Takes over after" to 10 seconds. Take db-na down again if it is back.',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "database", field: "replication", equals: "asynchronous" },
              { kind: "setting", type: "database", field: "takeOverAfterSeconds", atLeast: 1, atMost: 14 },
              { kind: "outage", node: "db-na" },
              { kind: "metric", metric: "errorRate", below: 0.01 },
            ],
          },
          feedback: `Ten seconds after db-na went down, db-eu took over: American servers now reach it across the ocean, and nothing fails. The Writes lost tile counts the few writes that were confirmed but still on their way to the copy. Press **Check solution**.`,
          example: copiedDatabase("asynchronous", 10),
        },
      },
    ],
  },
  {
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
    locks: [
      { node: "users" },
      { node: "east-1" },
      { node: "east-2" },
      { node: "east-3" },
      { node: "west-1" },
    ],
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
  },
  {
    id: "found-33-paying-for-what-runs",
    version: 1,
    title: "Paying for what runs",
    track: "foundations",
    difficulty: 4,
    concepts: ["serverless", "cost", "autoscaling"],
    lessons: ["lesson-73-serverless", "lesson-71-autoscaling"],
    unlockedComponents: ["load_balancer", "server", "server_group", "function"],
    story: `Your team's internal tool gets about 20 requests a second during the day, and each takes about 20 ms of work. It runs on two servers behind a load balancer, so that one can fail, for $260 a month, and they sit almost idle.

Keep the p99 under 150 ms and errors under 1%, for less than $100 a month. The check also plays a busy afternoon of 50 requests a second.`,
    startingDesign: toolOnServers(20),
    locks: [{ node: "users" }],
    visibleScenario: steady("A usual day", 20),
    hiddenScenarios: [steady("A busy afternoon", 50)],
    targets: [
      { metric: "latencyP99Ms", max: 150 },
      { metric: "errorRate", max: 0.01 },
      { metric: "monthlyCost", max: 100 },
    ],
    hints: [
      "Press play and select a server. How busy is it, for $120 a month?",
      "One server alone would cost $120, still over the budget. What is billed only for the work it does?",
    ],
    referenceSolutions: [toolAsFunction(20)],
    phases: [
      {
        title: "Everyone uses it",
        story: `The tool spread across the company and then to customers: 2,000 requests a second, all day. The function still keeps up, but its bill has grown with every request.

Keep the p99 under 150 ms and errors under 1%, now for less than $2,500 a month. The check also runs with 10% more traffic.`,
        traffic: { users: 2000 },
        visibleScenario: steady("Today's traffic", 2000),
        hiddenScenarios: [steady("10% more traffic", 2200)],
        targets: [
          { metric: "latencyP99Ms", max: 150 },
          { metric: "errorRate", max: 0.01 },
          { metric: "monthlyCost", max: 2500 },
        ],
        hints: [
          "Press play and look at the cost. What does a function's bill grow with?",
          "2,000 requests a second at about 24 ms each keep about 48 cores busy. What would servers with room for that cost?",
          "A server group follows the load; give it enough servers from the start that it never has to catch up.",
        ],
        referenceSolutions: [toolOnGroup(2000, 8, 8, 14), toolOnGroup(2000, 4, 18, 30)],
        guide: [
          {
            title: "A bill that follows traffic",
            body: `A function is billed per request and per second of work, so a hundred times the traffic costs about a hundred times as much.`,
            task: {
              instruction: "Press play and look at the cost.",
              done: { kind: "runFor", seconds: 10 },
              feedback: `About $3,300 a month, over the budget. Busy all day, the function pays its higher price per second of work every second.`,
            },
          },
          {
            title: "Servers again",
            body: `A server group of 8-core servers, at least 8 of them, follows the load from there.`,
            task: {
              instruction:
                'Delete the function. Add a server group, connect the users to it, and set "Cores per server" to 8, "Fewest servers" to 8, "Most servers" to 14 and "Target busy share" to 0.7. Then press **Check solution**.',
              done: {
                kind: "all",
                conditions: [
                  { kind: "connection", from: "clients", to: "server_group" },
                  { kind: "setting", type: "server_group", field: "cores", atLeast: 8 },
                  { kind: "setting", type: "server_group", field: "minServers", atLeast: 8 },
                  { kind: "runs" },
                ],
              },
              feedback: `Eight servers of 8 cores carry the traffic at about 75% busy, for about $2,100 a month. At this traffic, machines kept busy cost less than paying per request. Press **Check solution**.`,
              example: toolOnGroup(2000, 8, 8, 14),
            },
          },
        ],
      },
    ],
    debrief: `Paying per request is cheapest when there is little work: an internal tool that two idle servers kept running for $260 a month costs about $35 as a [[serverless|serverless function]]. It also needs no servers sized for a crash, since the provider starts instances as needed.

The same price works against you when the work grows. A function's price per second of work is higher than a busy server's, so at 2,000 requests a second all day it costs over $3,300 a month, and servers that are kept busy cost about $2,100. The crossover depends on how busy the servers would be: traffic that is high and steady favors machines, traffic that is low or spiky favors functions.

Teams often keep both: functions for the quiet or bursty parts of a system, and servers for the steady, heavy ones.`,
    guide: [
      {
        title: "Two idle servers",
        body: `Each server has 4 cores, and 20 requests a second at about 24 ms each keep about half a core busy.`,
        task: {
          instruction: "Press play and select one of the servers. Look at how busy it is, and at the cost.",
          done: { kind: "runFor", seconds: 5 },
          feedback: `Each server is a few percent busy, and the design costs $260 a month. Most of that pays for cores that wait.`,
        },
      },
      {
        title: "Billed for the work",
        body: `A serverless function is billed per request and per second of run time, and starts instances when requests come.`,
        task: {
          instruction:
            "Delete the load balancer and both servers. Add a function, connect the users to it, and run for a while.",
          done: {
            kind: "all",
            conditions: [
              { kind: "connection", from: "clients", to: "function" },
              { kind: "runs" },
              { kind: "runFor", seconds: 10 },
            ],
          },
          feedback: `About $35 a month, with the p99 under 100 ms once its instances are warm. Press **Check solution**.`,
          example: toolAsFunction(20),
        },
      },
    ],
  },
  {
    id: "found-34-payments-in-order",
    version: 1,
    title: "Payments in order",
    track: "foundations",
    difficulty: 5,
    concepts: ["event-log", "partitions", "background-work"],
    lessons: ["lesson-61-message-log", "lesson-10-background-work"],
    unlockedComponents: ["worker"],
    story: `Every payment in your shop becomes an event, 600 a second. A customer's payments must be recorded in the order they happened, so they go through a stream keyed by customer rather than a queue. Recording one takes about 9 ms. The stream has 2 partitions, read by two workers of 2 cores each, and payments now wait minutes to be recorded.

Keep the longest wait for a payment to be recorded under 1 second and errors under 1%, for less than $500 a month. The check also runs with 10% more payments.

The users and the server stay as they are. You can change the stream and the readers.`,
    startingDesign: paymentEvents(2, 2),
    locks: [{ node: "users" }, { node: "api" }],
    visibleScenario: steady("Today's payments", 600),
    hiddenScenarios: [steady("10% more payments", 660)],
    targets: [
      { metric: "jobWaitMs", max: 1000 },
      { metric: "errorRate", max: 0.01 },
      { metric: "monthlyCost", max: 500 },
    ],
    hints: [
      "Press play and look at the stream's partitions and the readers. How busy are the readers?",
      "A partition is read one event at a time. How many events a second can one partition get through at about 9 ms each?",
      "Each partition being read keeps one reader core busy. Enough partitions need enough cores too.",
    ],
    referenceSolutions: [paymentEvents(8, 4), paymentEvents(8, 2, 4), paymentEvents(8, 8, 1)],
    debrief: `A stream keeps each key's events in order because one partition is read one event at a time. The price is that a partition's speed is fixed: at about 9 ms an event, one gets through about 110 a second. 600 a second need at least 6 partitions, and 8 leave room for a busier day and for some customers paying more than others.

Partitions alone are not enough: each partition being read keeps a reader's core busy, so the readers need about as many cores as there are partitions in use. Readers beyond the partitions, or partitions beyond the cores, wait.

Real streams make the partition count hard to change later, because a key's partition depends on it, and changing it reshuffles which partition holds each customer. That is why streams are often given more partitions than they need at first.`,
    guide: [
      {
        title: "Falling behind",
        body: `Two partitions, each read by one of two workers with 2 cores.`,
        task: {
          instruction: "Press play and watch the stream and the readers for ten seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "runFor", seconds: 10 },
              { kind: "nodeMetric", type: "worker", metric: "utilization", below: 0.6 },
            ],
          },
          feedback: `The stream falls further behind every second, yet each reader is only about half busy: one core each reads its partition one event at a time, and the other waits. Two partitions get through about 220 payments a second of the 600.`,
        },
      },
      {
        title: "Readers or partitions?",
        body: `Adding readers is the first thing that comes to mind.`,
        question: {
          prompt: "What would adding four more readers do, with the stream still at 2 partitions?",
          options: [
            {
              text: "Nothing: both partitions have a reader already, so the new ones would have no work.",
              correct: true,
              explanation:
                "The partitions cap the readers. The stream needs more partitions first, and then enough reader cores for them.",
            },
            {
              text: "It would triple the payments recorded, as six readers do three times the work of two.",
              correct: false,
              explanation: "Only two readers would have partitions; the rest would wait for nothing.",
            },
            {
              text: "It would mix up each customer's payments, as several readers would take them in turn.",
              correct: false,
              explanation:
                "A customer's payments stay in one partition, read in order by one reader, however many readers there are.",
            },
          ],
        },
      },
      {
        title: "Partitions and cores",
        body: `About 110 payments a second per partition, and one reader core per partition being read.`,
        task: {
          instruction:
            'Select the stream and set "Partitions" to 8. Then add readers until there are four of 2 cores (select a reader and press Duplicate), all connected from the stream. Run for a while, then press **Check solution**.',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "stream", field: "partitions", atLeast: 6 },
              { kind: "node", type: "worker", min: 3 },
              { kind: "connection", from: "stream", to: "worker", every: true },
              { kind: "runs" },
              { kind: "runFor", seconds: 10 },
              { kind: "nodeMetric", type: "stream", metric: "oldestJobAgeMs", below: 1000 },
            ],
          },
          feedback: `Each reader now has two partitions and a core for each, and the stream keeps up: no payment waits more than a fraction of a second. Press **Check solution**.`,
          example: paymentEvents(8, 4),
        },
      },
    ],
  },
  {
    id: "found-35-one-slow-server",
    version: 1,
    title: "One slow server",
    track: "foundations",
    difficulty: 5,
    concepts: ["health-checks", "load-balancing", "redundancy"],
    lessons: ["lesson-70-server-crashes"],
    unlockedComponents: ["server"],
    story: `Your two servers sit behind a load balancer that checks every second that each one answers. Last week one of them got slow, ten times slower, for most of a minute: a failing disk, the team thinks. It kept answering its health checks, so it kept getting half of all requests, and almost a fifth of them failed.

Keep errors under 1% and the p99 under 30 ms, even while one server is slow. The check plays a minute and a half in which api-1 is ten times slower for 40 seconds, and the same with api-2 and 10% more traffic.

The servers stay as they are. You can change the load balancer.`,
    startingDesign: slowServerShop(),
    locks: [{ node: "users" }, { node: "api-1" }, { node: "api-2" }],
    visibleScenario: slowServerMinutes("api-1 gets slow", "api-1", 1200),
    hiddenScenarios: [slowServerMinutes("api-2 gets slow, on a busier day", "api-2", 1320)],
    targets: [
      { metric: "errorRate", max: 0.01 },
      { metric: "latencyP99Ms", max: 30 },
    ],
    hints: [
      "Press play, select api-1 and press Slow it down. Why do the health checks not take it out?",
      "The load balancer sees the answers to the requests it sends. What could it learn from a run of errors?",
      "Least connections sends a slow server less, but every request it still sends waits a long time. Which setting takes the server out instead?",
    ],
    referenceSolutions: [slowServerShop({ ejectAfterErrors: 5 }), slowServerShop({ ejectAfterErrors: 1 })],
    debrief: `A slow server is harder to catch than a crashed one. It still answers its [[healthCheck|health checks]], so it stays in rotation, and its share of requests fills its queue and fails, or waits so long that it might as well have.

[[outlierDetection|Outlier detection]] watches the answers to real requests instead: a server that answers several in a row with an error is taken out for a while, then given another chance. Here that keeps nearly every request on the healthy server and the p99 around 12 ms.

Least connections helps too, by sending the slow server fewer requests, but those few still wait for it, so the p99 stays near 50 ms. And the count must be of errors in a row but not too many: a slow server still finishes some requests between its errors, which reset a high count before it is ever reached.`,
    guide: [
      {
        title: "Slow, not down",
        body: `The load balancer checks each server every second and takes it out after two failed checks.`,
        task: {
          instruction: "Press play. Select api-1 and, in the Inspect tab, press Slow it down.",
          done: {
            kind: "all",
            conditions: [
              { kind: "outage", node: "api-1", slow: true },
              { kind: "metric", metric: "errorRate", above: 0.1 },
            ],
          },
          feedback: `api-1 still answers its health checks, so it keeps getting half of the requests. Ten times slower, it can finish only a fraction of them: its queue fills, and the rest are turned away.`,
        },
      },
      {
        title: "Out for its errors",
        body: `Outlier detection takes a server out after it answers several requests in a row with an error.`,
        task: {
          instruction:
            'Select the load balancer and set "Out after errors in a row" to 5. Slow api-1 again if it is back to normal. Then press **Check solution**.',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "load_balancer", field: "ejectAfterErrors", atLeast: 1, atMost: 10 },
              { kind: "outage", node: "api-1", slow: true },
              { kind: "metric", metric: "errorRate", below: 0.01 },
            ],
          },
          feedback: `Within a moment of its queue filling, api-1 is out for 10 seconds; it comes back, fails again and goes out again. Nearly every request now goes to api-2, which has room for all of them. Press **Check solution**.`,
          example: slowServerShop({ ejectAfterErrors: 5 }),
        },
      },
    ],
  },
  {
    id: "found-36-a-data-center-fails",
    version: 1,
    title: "A data center fails",
    track: "foundations",
    difficulty: 4,
    concepts: ["availability-zones", "redundancy", "health-checks"],
    lessons: ["lesson-70-server-crashes"],
    unlockedComponents: ["server"],
    story: `Your shop runs three servers behind a load balancer that checks them every second, enough that any two can carry the traffic. All three were started in zone a of the region, a single data center. Last month its power failed, and the shop was down with it.

Keep errors under 2% and the p99 under 50 ms while any one zone fails. The check plays a minute and a half in which zone a fails for 40 seconds, and the same with zone b.

The users, the load balancer and the servers' sizes stay as they are, for less than $400 a month.`,
    startingDesign: zonedShop(["a", "a", "a"]),
    locks: [
      { node: "users" },
      { node: "lb" },
      ...["api-1", "api-2", "api-3"].map((node) => ({
        node,
        fields: ["cores", "queueCapacity", "maxInProgress", "serviceTime", "location", "dnsWeight"],
      })),
    ],
    visibleScenario: zoneDown("Zone a fails", "a"),
    hiddenScenarios: [zoneDown("Zone b fails", "b")],
    targets: [
      { metric: "errorRate", max: 0.02 },
      { metric: "latencyP99Ms", max: 50 },
      { metric: "monthlyCost", max: 400 },
    ],
    hints: [
      "Press play, select a server and press Take zone a down. How many servers are left?",
      "Each server has a Zone setting. How many can be in one zone if any two must carry the traffic?",
    ],
    referenceSolutions: [zonedShop(["a", "b", "c"]), zonedShop(["c", "a", "b"])],
    debrief: `Three servers protect against one machine failing, not against the data center they share. An [[availabilityZone|availability zone]] is a failure domain: power, cooling or the network can take all of it down at once.

With one server in each of three zones, losing any zone leaves two, which carry the traffic at about 70% busy, and the health checks move everyone to them within two seconds. Two in one zone and one in another would survive only the zone with one.

Spreading over zones costs nothing here, since the zones of a region are a millisecond or two apart. That is why it is the usual first step, before spreading over regions.`,
    guide: [
      {
        title: "All in one data center",
        body: `All three servers run in zone a.`,
        task: {
          instruction: "Press play. Select api-1 and, in the Inspect tab, press Take zone a down.",
          done: {
            kind: "all",
            conditions: [
              { kind: "outage", node: "api-1" },
              { kind: "outage", node: "api-2" },
              { kind: "outage", node: "api-3" },
              { kind: "metric", metric: "errorRate", above: 0.9 },
            ],
          },
          feedback: `All three crash together, and the load balancer has nothing left to send to.`,
        },
      },
      {
        title: "One per zone",
        body: `Any two servers can carry the traffic, so no zone may hold more than one.`,
        task: {
          instruction:
            "Bring zone a back. Set api-2's \"Zone\" to Zone b and api-3's to Zone c. Then press **Check solution**.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "server", field: "zone", equals: "b" },
              { kind: "setting", type: "server", field: "zone", equals: "c" },
              { kind: "runs" },
            ],
          },
          feedback: `Now each zone holds one server. When one fails, the other two carry the traffic. Press **Check solution**.`,
          example: zonedShop(["a", "b", "c"]),
        },
      },
    ],
  },
  {
    id: "found-37-carts-that-survive",
    version: 1,
    title: "Carts that survive a machine",
    track: "foundations",
    difficulty: 5,
    concepts: ["nosql", "quorums", "availability"],
    lessons: ["lesson-75-nosql", "lesson-11-quorums"],
    unlockedComponents: ["server"],
    story: `Your shop keeps its carts in a NoSQL database of four machines, with a single copy of each cart to save money. Last week a machine was down for less than half a minute, and every fourth shopper found their cart gone or could not change it.

Keep errors under 1% and the p99 under 30 ms while a machine is down and when it returns, with no more than 0.1% of reads returning an old cart, for less than $1,250 a month. The check plays a minute in which one machine is down for 25 seconds, and the same with 10% more traffic.

The users and the server stay as they are. You can change everything about the database except how long its work takes.`,
    startingDesign: cartShop({}),
    locks: [
      { node: "users" },
      { node: "api" },
      { node: "store", fields: ["readTime", "writeTime", "location"] },
    ],
    visibleScenario: machineDown("A machine goes down", 2000),
    hiddenScenarios: [machineDown("A machine goes down on a busier day", 2200)],
    targets: [
      { metric: "errorRate", max: 0.01 },
      { metric: "latencyP99Ms", max: 30 },
      { metric: "staleReadShare", max: 0.001 },
      { metric: "monthlyCost", max: 1250 },
    ],
    hints: [
      "Press play, select the database and press Take machine 1 down. Which carts are lost while it is gone?",
      "With two copies, a quorum is both of them. How many copies leave a quorum when one is missing?",
      "Three copies are three times the writes. Watch how busy the machines are, and what the one that returns has to catch up on.",
      "If the p99 is the target you miss, the returning machine is too busy to catch up and answer at once. Give the machines more room: more of them, or more cores each.",
    ],
    referenceSolutions: [
      cartShop({ copies: 3, machines: 7 }),
      cartShop({ copies: 3, machines: 8 }),
      cartShop({ copies: 3, machines: 5, cores: 3 }),
      cartShop({ copies: 3, machines: 3, cores: 4 }),
    ],
    debrief: `With one copy, a machine takes its share of the carts with it. Two copies do not help as much as they seem to: a [[quorum]] of two is both of them, so any loss still stops reads and writes. Three copies are the usual choice because they are the fewest that can lose one and still have more than half.

Asking a single copy for both reads and writes also survives, and costs less, but the machine that returns has missed 25 seconds of writes, and reads that ask it get old carts until it has caught up.

The surprise is often the return, not the failure. The machine has thousands of missed writes to apply while it already gets its full share of the traffic again. Machines that were busy but fine before the failure are then too busy, and the slowest requests take a quarter of a second. Room for a failure means room for the recovery too.`,
    guide: [
      {
        title: "One copy each",
        body: `Four machines, and each cart is on just one of them.`,
        task: {
          instruction: "Press play. Select the database and press Take machine 1 down.",
          done: {
            kind: "all",
            conditions: [
              { kind: "outage", node: "store" },
              { kind: "metric", metric: "errorRate", above: 0.1 },
            ],
          },
          feedback: `About a quarter of the requests fail: those for the carts that only machine 1 holds.`,
        },
      },
      {
        title: "How many copies?",
        body: `Reads and writes both wait for a [[quorum]], more than half of the copies.`,
        question: {
          prompt:
            "What is the smallest number of copies that keeps every cart working with one machine down?",
          options: [
            {
              text: "3",
              correct: true,
              explanation: "A quorum of three is two, so one copy can be missing.",
            },
            {
              text: "2",
              correct: false,
              explanation:
                "More than half of two is two, so both copies are needed and losing either stops the cart.",
            },
            {
              text: "5",
              correct: false,
              explanation:
                "Five survive two missing machines, which is more than asked for, and every write is then work for five machines.",
            },
          ],
        },
      },
      {
        title: "Room for the copies",
        body: `Each write is now work for three machines and each read for two, so the four machines would be nearly full, with nothing left for a failure or for catching up after it.`,
        task: {
          instruction:
            'Set "Copies of each item" to 3 and "Machines" to 7. Take machine 1 down for a while and bring it back. Then press **Check solution**.',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "nosql_database", field: "copies", atLeast: 3 },
              { kind: "setting", type: "nosql_database", field: "machines", atLeast: 7 },
              { kind: "outage", node: "store" },
              { kind: "metric", metric: "errorRate", below: 0.01 },
            ],
          },
          feedback: `No request fails, and no read is old, since two copies asked and two written always share one. When the machine returns it catches up with room to spare. Press **Check solution**.`,
          example: cartShop({ copies: 3, machines: 7 }),
        },
      },
    ],
  },
  {
    id: "found-38-everyone-wants-one-product",
    version: 1,
    title: "Everyone wants one product",
    track: "foundations",
    difficulty: 5,
    concepts: ["nosql", "hot-keys", "caching", "quorums"],
    lessons: ["lesson-75-nosql", "lesson-42-sharding", "lesson-05-caching"],
    unlockedComponents: ["cache"],
    story: `Your product pages come from a NoSQL database of six machines, with three copies of each product. A new phone goes on sale today, and over half of all requests are for that one product. Requests fail, although half of the machines have little to do.

Keep errors under 1% and the p99 under 30 ms, with no more than 0.1% of reads returning an old price, for less than $1,100 a month. The check also runs with 10% more traffic.

The machines come in one size, and three copies stay. You can change how many machines there are and how many copies must answer, and add a cache.`,
    startingDesign: launchShop({}),
    locks: [
      { node: "users" },
      { node: "api" },
      { node: "store", fields: ["cores", "copies", "maxConnections", "readTime", "writeTime", "location"] },
    ],
    visibleScenario: steady("Launch day", 4000),
    hiddenScenarios: [steady("10% more traffic", 4400)],
    targets: [
      { metric: "errorRate", max: 0.01 },
      { metric: "latencyP99Ms", max: 30 },
      { metric: "staleReadShare", max: 0.001 },
      { metric: "monthlyCost", max: 1100 },
    ],
    hints: [
      "Press play and look at the database's machines on its card. Which are full, and how many copies does a product have?",
      "Which machines would the phone's requests go to if there were twice as many?",
      "95% of requests are reads. What if they never reached the database, or if each were work for one machine instead of two?",
    ],
    referenceSolutions: [
      launchShop({}, 1000),
      launchShop({ readConsistency: "one", writeConsistency: "all" }),
      launchShop({ machines: 4 }, 1000),
    ],
    debrief: `This is a hot partition. A database that spreads items over machines spreads the traffic only as evenly as the traffic is spread over items. One very popular item stays on the machines that hold it, here three, however many others there are: even 24 machines would leave those three nearly full.

What helps is less work per read of the [[hotKey|hot key]]. A cache answers nearly all of its reads before they reach the database, and lets the database shrink. Asking one copy instead of two halves the work of a read, and stays correct if writes wait for all three copies, since 1 + 3 is more than 3. That suits data that is read far more than it is written, at the price that writes fail while any copy is down. Asking one copy without changing the writes is just as fast, but shows some shoppers an old price.

When the hot item is written a lot, neither helps. Then its data has to be split, such as a counter kept in ten parts that are added up when read. The problem "Thousands want the last pair" is about that.`,
    guide: [
      {
        title: "Full and idle at once",
        body: `Six machines, and requests fail.`,
        task: {
          instruction: "Press play and compare the machines on the database's card.",
          done: {
            kind: "all",
            conditions: [
              { kind: "runFor", seconds: 5 },
              { kind: "nodeMetric", type: "nosql_database", metric: "utilization", above: 0.95 },
              { kind: "metric", metric: "errorRate", above: 0.05 },
            ],
          },
          feedback: `Three machines are full and the other three are not. The phone's three copies are on the full ones, and over half of all requests ask two of them.`,
        },
      },
      {
        title: "More machines?",
        body: `More machines helped when the traffic was spread over many carts.`,
        question: {
          prompt: "What would going from 6 to 12 machines do for the phone's requests?",
          options: [
            {
              text: "Almost nothing: the phone would still be on three machines, all of them full.",
              correct: true,
              explanation:
                "New machines take over other products, which frees a little room on the full ones. The phone's own requests stay where its copies are.",
            },
            {
              text: "It would halve the work on each machine, since twice as many share the requests.",
              correct: false,
              explanation:
                "It would if every product were equally popular. An item is on three machines however many there are.",
            },
            {
              text: "It would give the phone six copies instead of three, so each has half the work.",
              correct: false,
              explanation: "The number of copies is a separate setting, and stays at three.",
            },
          ],
        },
      },
      {
        title: "Answer it earlier",
        body: `Nearly all of these requests read the same few products. A cache fits that well: the more popular an item, the more often it is already there.`,
        task: {
          instruction:
            "Add a cache and connect the server to it. Run for a while, then press **Check solution**.",
          done: {
            kind: "all",
            conditions: [
              { kind: "connection", from: "server", to: "cache" },
              { kind: "runs" },
              { kind: "runFor", seconds: 10 },
              { kind: "metric", metric: "errorRate", below: 0.01 },
            ],
          },
          feedback: `The cache answers most reads, and no machine is close to full. Press **Check solution**. Afterwards, try it without the cache: reads that ask one copy and writes that wait for all.`,
          example: launchShop({}, 1000),
        },
      },
    ],
  },
  {
    id: "found-39-search-during-the-import",
    version: 1,
    title: "Search during the import",
    track: "foundations",
    difficulty: 5,
    concepts: ["search", "indexing-lag", "sharding"],
    lessons: ["lesson-76-search-index", "lesson-60-search"],
    unlockedComponents: ["search_index"],
    story: `Your marketplace added a search box, and it is popular: 40% of shoppers' requests are searches. The database reads through all products for each one, and now most requests fail, searches or not.

Sellers also import whole catalogs. For 20 seconds the changes jump from 50 a second to 800, and what they add should be found soon.

Keep errors under 1% and the p99 under 60 ms, with every change searchable within 1 second, for less than $1,250 a month. The check plays a minute with such an import, and the same with 10% more traffic.

The users and the server stay as they are, though you can raise the sellers' traffic to try the import. You can resize the database and add a search index.`,
    startingDesign: marketplace(),
    locks: [
      { node: "shoppers" },
      // Their rate may be raised to try the import; the check sets it itself.
      {
        node: "sellers",
        fields: [
          "writeShare",
          "searchShare",
          "dataItems",
          "popularitySkew",
          "networkRoundTripMs",
          "timeoutMs",
          "retries",
          "retryDelayMs",
          "retryBackoff",
          "location",
        ],
      },
      { node: "api" },
      { node: "products", fields: ["readTime", "writeTime", "searchTime", "location"] },
    ],
    visibleScenario: catalogImport("A catalog import", 500, 800),
    hiddenScenarios: [catalogImport("A catalog import with 10% more traffic", 550, 880)],
    targets: [
      { metric: "errorRate", max: 0.01 },
      { metric: "latencyP99Ms", max: 60 },
      { metric: "searchLagMs", max: 1000 },
      { metric: "monthlyCost", max: 1250 },
    ],
    hints: [
      "Press play. What share of the requests are searches, and what share of the database's work?",
      "A search index takes the searches off the database. It needs two connections: one for the searches, one for the changes.",
      "Select the sellers and set their requests per second to 800 to see the import. Which gets each machine fewer changes: more shards, or more copies of each?",
    ],
    referenceSolutions: [
      marketplace({ shards: 5 }),
      marketplace({ shards: 6 }),
      marketplace({ shards: 2, cores: 4 }),
    ],
    debrief: `Searching is a different kind of work from reading a row by its key, and one database doing both lets the slow kind crowd out the quick kind. A [[searchIndex|search index]] separates them. A bigger database would also survive, but each search would still read through every row, so the slowest requests stay above 100 ms.

An index has to be sized for its changes as well as its searches. During the import each change must be worked in by every copy of its shard, so copies do not help it keep up: two shards with three copies each cost as much as six shards and still fall seconds behind. More shards, or bigger machines, share the changes out.

A real import is often slowed down on purpose or sent through a queue, so that searches stay quick while the new products appear over some minutes. That is a choice about what users should notice: slower searches, or later results.`,
    guide: [
      {
        title: "A quarter of the work?",
        body: `Shoppers send 500 requests a second and 40% of them search. The database answers everything.`,
        task: {
          instruction: "Press play and watch the database.",
          done: {
            kind: "all",
            conditions: [
              { kind: "runFor", seconds: 8 },
              { kind: "nodeMetric", type: "database", metric: "utilization", above: 0.95 },
              { kind: "metric", metric: "errorRate", above: 0.3 },
            ],
          },
          feedback: `The database is full. A search takes it about 45 ms and a read less than one, so the searches are nearly all of its work, and everything else waits behind them.`,
        },
      },
      {
        title: "Searches of their own",
        body: `A search index answers searches from an [[invertedIndex|inverted index]] on its own machines. The database passes it each change after saving it.`,
        task: {
          instruction:
            "Add a search index. Connect the server to it for the searches, and the database to it for the changes. Then press play.",
          done: {
            kind: "all",
            conditions: [
              { kind: "connection", from: "server", to: "search_index" },
              { kind: "connection", from: "database", to: "search_index" },
              { kind: "runs" },
              { kind: "runFor", seconds: 8 },
              { kind: "metric", metric: "errorRate", below: 0.01 },
            ],
          },
          feedback: `Between imports this is enough: no errors, and the index is about two thirds busy. An import brings 16 times the changes.`,
          example: marketplace({}),
        },
      },
      {
        title: "Room for the import",
        body: `During the import there are 800 changes a second, about 5 ms of work each on every copy of the item's shard.`,
        question: {
          prompt:
            "The index has two shards with one copy each. Which change lets it take in the most changes?",
          options: [
            {
              text: "Six shards with one copy each.",
              correct: true,
              explanation:
                "Each machine then works in a sixth of the changes instead of half, and does a smaller part of each search.",
            },
            {
              text: "Two shards with three copies each.",
              correct: false,
              explanation:
                "The same number of machines, but each still works in half of the changes, since every copy of a shard needs them all.",
            },
            {
              text: "A higher limit on connections.",
              correct: false,
              explanation: "That lets more searches wait in line. The machines do no more work than before.",
            },
          ],
        },
      },
      {
        title: "More shards",
        body: `The same number of machines does more when each has its own part of the data.`,
        task: {
          instruction:
            "Set the index's \"Shards\" to 6. You can raise the sellers' traffic to try the import yourself. Then press **Check solution**.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "search_index", field: "shards", atLeast: 5 },
              { kind: "runs" },
            ],
          },
          feedback: `Each machine now has a sixth of the products to search and to keep up to date. Press **Check solution**.`,
          example: marketplace({ shards: 6 }),
        },
      },
    ],
  },
  {
    id: "found-40-ten-years-of-orders",
    version: 1,
    title: "Ten years of orders",
    track: "foundations",
    difficulty: 5,
    concepts: ["backfills", "background-work", "load-leveling", "data-engineering"],
    lessons: ["lesson-77-data-pipelines", "lesson-10-background-work"],
    unlockedComponents: ["worker"],
    story: `Your shop moves its old orders into the database customers use. An exporter reads them from the old system in bursts of 10,000 rows and puts them in a queue, and four loaders write them to the database. During each burst the shop becomes slow, some customers see errors, and about half of the old orders are never written.

Load each burst without the customers noticing: a p99 under 30 ms and errors under 1%, for customers and for loaded rows alike. The next burst comes soon, so no row may wait longer than 30 seconds. The check plays a minute and a half with one burst, and the same with 10% more customers.

The shop, the exporter, the queue and the database stay as they are. You can change the loaders.`,
    startingDesign: historyLoad(4, 16),
    locks: ["customers", "history", "shop", "exporter", "db", "rows"].map((node) => ({ node })),
    visibleScenario: historyBurst("A burst of old orders", 900),
    hiddenScenarios: [historyBurst("The same on a busier day", 990)],
    targets: [
      { metric: "latencyP99Ms", max: 30 },
      { metric: "errorRate", max: 0.01 },
      { metric: "jobErrorRate", max: 0.01 },
      { metric: "jobWaitMs", max: 30_000 },
    ],
    hints: [
      "Press play and select the database. How many cores do the loaders have together, and how many has the database?",
      "Every loader core can have one write open at the database. What do the customers' queries do behind 64 of them?",
      "A single core is gentle, but too slow to finish in time. Try a few cores in between.",
    ],
    referenceSolutions: [historyLoad(1, 4), historyLoad(1, 3), historyLoad(2, 2)],
    debrief: `Loading the past is work without a customer waiting for it, so it should only use what the customers leave over. The shop needs about half of the database. Sixty-four loader cores send it 64 writes at a time: the customers' queries wait behind them, and once the database runs out of connections, it refuses rows and customers alike.

The number of loader cores is the throttle. With 3 or 4 the database always has a customer's query near the front, and the queue holds the rest of the burst for about 20 seconds. With 1 the customers are just as happy, but the last rows wait for over a minute.

The same applies to any [[backfill]]. Give it a limit you can change while it runs, watch the customers' latency rather than the job's speed, and make it safe to stop and start again. More loaders would only help if the database had room for them.`,
    guide: [
      {
        title: "Two kinds of work, one database",
        body: `Customers and loaders share the database. In a live run the exporter does not stop, so watch what the loaders do to the customers.`,
        task: {
          instruction: "Press play and watch the latency and the database for ten seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "runFor", seconds: 10 },
              { kind: "metric", metric: "latencyP99Ms", above: 60 },
            ],
          },
          feedback: `The database is full, although the shop needs only half of it. The rest, and more, goes to old orders.`,
        },
      },
      {
        title: "Which way?",
        body: `The rows must be written soon, and right now half of them fail.`,
        question: {
          prompt: "What would adding loaders do?",
          options: [
            {
              text: "More rows would fail, since the database is already full.",
              correct: true,
              explanation:
                "The database limits how fast rows are written. Beyond that, each extra loader core only adds a write that waits, in front of a customer.",
            },
            {
              text: "The rows would be written faster, and the work done sooner.",
              correct: false,
              explanation: "Only while the database has room, and it has none left.",
            },
            {
              text: "Nothing, since the queue holds the rows until there is room.",
              correct: false,
              explanation:
                "The queue holds what the loaders have not taken yet. More loaders take more at once, and pass the pressure on to the database.",
            },
          ],
        },
      },
      {
        title: "Slower, but not too slow",
        body: `Each loader core has one write open at a time, so the cores decide how hard the loaders push.`,
        task: {
          instruction:
            "Remove loaders until one is left and set its **Cores** to 4. Watch the latency for ten seconds, then press **Check solution**.",
          done: {
            kind: "all",
            conditions: [
              { kind: "node", type: "worker", max: 1 },
              { kind: "setting", type: "worker", field: "cores", atLeast: 3, atMost: 6 },
              { kind: "runFor", seconds: 10 },
              { kind: "metric", metric: "latencyP99Ms", below: 30 },
              { kind: "metric", metric: "errorRate", below: 0.01 },
            ],
          },
          feedback: `The customers are fine. The rows pile up in the queue here because the live exporter never stops; in the check a burst ends after ten seconds, and the loader works through it in time. Press **Check solution**.`,
          example: historyLoad(1, 4),
        },
      },
    ],
  },
  {
    id: "found-41-month-end-reports",
    version: 1,
    title: "Month-end reports",
    track: "foundations",
    difficulty: 5,
    concepts: ["olap", "replication", "isolation", "data-engineering"],
    lessons: ["lesson-49-oltp-olap", "lesson-77-data-pipelines"],
    unlockedComponents: ["database", "cache"],
    story: `Your analysts run their reports on the database that runs the shop. There are only about 4 reports a second against 1,200 requests from customers, but a typical one takes 400 ms of a core, and the shop has become slow and drops orders.

Keep the customers' pages fast, with a p99 under 20 ms, and errors under 0.1% for a budget of $800 a month. A report that takes longer than 10 seconds counts as an error, because the analyst gives up. At the end of the month everyone wants numbers at once: the check also plays 10 reports a second, and a day with 10% more customers.

The shop's server and the reports' server stay as they are. You can change the database and what the servers use.`,
    startingDesign: shopWithReports(),
    locks: ["customers", "analysts", "shop", "reports"].map((node) => ({ node })),
    visibleScenario: reportsMinute("A normal day", 1200, 4),
    hiddenScenarios: [
      reportsMinute("10% more customers", 1320, 4),
      reportsMinute("The end of the month", 1200, 10),
    ],
    targets: [
      { metric: "latencyP99Ms", max: 20 },
      { metric: "errorRate", max: 0.001 },
      { metric: "monthlyCost", max: 800 },
    ],
    hints: [
      "Press play and select the database. Which of the two servers sends it few queries that take long?",
      "A larger database helps on a normal day. What happens to it when the reports more than double?",
      "A database connected from another database is a copy of it. Who could use the copy?",
      "Ten reports a second need almost 5 cores. How many does the copy have?",
    ],
    referenceSolutions: [
      shopWithReports({ copy: 6 }),
      shopWithReports({ copy: 5 }),
      shopWithReports({ cores: 2, copy: 8 }),
    ],
    debrief: `Customers and analysts ask very different questions. A customer's query is over in a millisecond; a report holds a core for hundreds of them. With four such reports at once on a 4-core database, every order waits until one is done.

A bigger database only moves that point, and the end of the month reaches it: 12 cores cost more than two databases and still leave customers waiting. A copy for the reports separates the two. If the analysts overload it, they wait for each other and the shop does not notice. Read replicas of the shop's database would not do that here, because both servers' reads are spread over all of them.

The copy is slightly behind, which no report minds. Copying synchronously would tie the two together again: every order would wait for a database that is busy with reports.

This is the first step many teams take. The next is a [[dataWarehouse|data warehouse]], which keeps the data in a [[columnStore|column store]], so that each report also reads far less.`,
    guide: [
      {
        title: "Few, but heavy",
        body: `The analysts send one request for every 300 of the customers'. Look at what those few do.`,
        task: {
          instruction: "Press play and watch the latency and the database for ten seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "runFor", seconds: 10 },
              { kind: "metric", metric: "latencyP99Ms", above: 50 },
            ],
          },
          feedback: `The shop needs only about a third of the database. The reports take the rest: whenever they hold all 4 cores, the customers' queries wait behind them, and once too many wait, the database refuses them.`,
        },
      },
      {
        title: "Bigger or separate?",
        body: `With 8 cores the database would manage a normal day. At the end of the month there are 10 reports a second instead of 4.`,
        question: {
          prompt: "What protects the customers whatever the analysts do?",
          options: [
            {
              text: "A database for the reports alone, kept up to date from the shop's.",
              correct: true,
              explanation:
                "Then too many reports can only slow down other reports. The shop's database just passes its changes on.",
            },
            {
              text: "A database with more cores, so that there is room for both of them.",
              correct: false,
              explanation:
                "It moves the limit, but customers and reports still share one queue. Enough cores for the end of the month would cost more than a second database.",
            },
            {
              text: "A cache in front of the database, which answers the customers.",
              correct: false,
              explanation:
                "It answers many of the customers' reads, but their other reads and every order still wait behind the reports.",
            },
          ],
        },
      },
      {
        title: "Give the reports a copy",
        body: `Connecting a database to another makes the second a copy of the first: it receives every change shortly after it is saved.`,
        task: {
          instruction:
            "Add a **Database** and connect the shop's database to it. Remove the connection from **reports** to the shop's database and connect **reports** to the copy instead. Then watch for ten seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "connection", from: "database", to: "database" },
              { kind: "connectionBetween", from: "shop", to: "db", exists: true },
              { kind: "connectionBetween", from: "reports", to: "db", exists: false },
              { kind: "connection", from: "server", to: "database", nodes: ["shop", "reports"] },
              { kind: "runs" },
              { kind: "runFor", seconds: 10 },
              { kind: "metric", metric: "latencyP99Ms", below: 20 },
            ],
          },
          feedback: `The customers' pages are fast again, although the analysts run as many reports as before.`,
          example: shopWithReports({ copy: 4 }),
        },
      },
      {
        title: "Room for the end of the month",
        body: `The customers are safe now, but the reports count too: one that takes over 10 seconds is an error. A report takes a core for almost half a second on average, so 10 a second need almost 5 cores.`,
        task: {
          instruction: "Select the copy and set its **Cores** to 6, then press **Check solution**.",
          done: {
            kind: "all",
            conditions: [
              { kind: "connection", from: "database", to: "database" },
              { kind: "connectionBetween", from: "shop", to: "db", exists: true },
              { kind: "connectionBetween", from: "reports", to: "db", exists: false },
              { kind: "connection", from: "server", to: "database", nodes: ["shop", "reports"] },
              // The shop's own database keeps its size, so the larger one is the copy.
              { kind: "setting", type: "database", node: "db", field: "cores", atMost: 4 },
              { kind: "setting", type: "database", field: "cores", atLeast: 5, atMost: 6 },
              { kind: "runs" },
            ],
          },
          feedback: `The copy has room for 10 reports a second, and both databases together cost less than one that could serve everybody. Press **Check solution**.`,
          example: shopWithReports({ copy: 6 }),
        },
      },
    ],
  },
  {
    id: "found-42-votes-on-air",
    version: 1,
    title: "Votes on air",
    track: "foundations",
    difficulty: 5,
    concepts: ["event-log", "windows", "late-events", "partitions"],
    lessons: ["lesson-55-ad-clicks", "lesson-61-message-log"],
    unlockedComponents: ["worker"],
    story: `During a live quiz show, viewers vote in an app. A round takes 10 seconds, and the votes of each round are counted from a stream. One vote in ten is sent late, 4 seconds after the viewer tapped on average, because the phone had a poor connection. It still belongs to the round in which the viewer tapped, but the counter publishes each round the moment it ends and drops what comes later.

The presenter reads the result out 8 seconds after a round, so every count must be out by then. Fewer than 1% of the votes may be missing from it. Errors must stay under 0.1%, for less than $700 a month. An ordinary show brings 600 votes a second. The check also plays a busier show and the final, with 1,100 a second.

The viewers and the server stay as they are. You can change the stream and the counter, and add more counters.`,
    startingDesign: voteCount(),
    locks: [{ node: "viewers" }, { node: "api" }],
    visibleScenario: showMinutes("An ordinary show", 600),
    hiddenScenarios: [showMinutes("10% more votes", 660), showMinutes("The final", 1100)],
    targets: [
      { metric: "lateDroppedShare", max: 0.01 },
      { metric: "resultDelayMs", max: 8000 },
      { metric: "errorRate", max: 0.001 },
      { metric: "monthlyCost", max: 700 },
    ],
    hints: [
      "Press play and select the counter. How soon after a round is its count out, and how many votes does it drop?",
      "The counter can keep a round open for a while after it ends. The presenter gives you 8 seconds. Does the wait need all of them?",
      "In the final the counter needs time to read the votes too. How many votes a second does one partition get through at about 10 ms each?",
      "Each partition being read keeps one core busy, so partitions and cores grow together.",
    ],
    referenceSolutions: [
      voteCount({ wait: 6, partitions: 12, cores: 12 }),
      voteCount({ wait: 7, partitions: 12, cores: 12 }),
      voteCount({ wait: 6, partitions: 12, cores: 6, workers: 2 }),
    ],
    debrief: `Two different things make a count late, and they need different answers.

Some votes reach the stream late. Only waiting helps against that, and every second of it delays every result. With votes that are 4 seconds late on average, a wait of 6 seconds brings the missing votes from almost 4% to under 1%. No wait brings them to zero, so someone has to decide how many may be missing. Here the presenter decides how long there is.

In the final the counter falls behind. The votes are in the stream in time and none of them is lost, but the count cannot come out before they are read. Eight partitions get through about 800 votes a second, so with 1,100 every round is later than the one before. More partitions, with a core for each, solve that, and a longer wait would make it worse.

Systems that need both a quick result and an exact one often publish twice: a first count on time, and a corrected one when the last votes are in.`,
    guide: [
      {
        title: "On time, but incomplete",
        body: `The counter puts each vote in the round in which the viewer tapped. It publishes a round as soon as it ends.`,
        task: {
          instruction: "Press play and watch the counter for fifteen seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "runFor", seconds: 15 },
              { kind: "nodeMetric", type: "worker", metric: "lateDroppedShare", above: 0.01 },
            ],
          },
          feedback: `Each count is out within a fraction of a second, long before the presenter needs it, and almost 4% of the votes are missing. Those votes did arrive, only after their round was closed.`,
        },
      },
      {
        title: "How long is enough?",
        body: `A late vote comes 4 seconds after the tap on average. Most come sooner, and a few much later.`,
        question: {
          prompt: "What would a wait of 4 seconds after each round do?",
          options: [
            {
              text: "Save most of the votes that are dropped now, but not the very late ones.",
              correct: true,
              explanation:
                "About a third of them would still come too late, which is 1.4% of all votes. To get under 1%, the wait must be longer than the average delay.",
            },
            {
              text: "Save all of the votes that are dropped now, since they are 4 seconds late.",
              correct: false,
              explanation: "That is the average. A vote can also be 10 seconds late.",
            },
            {
              text: "Save half of the votes that are dropped now, since 4 seconds is the average.",
              correct: false,
              explanation:
                "It does better than that. Most delays are shorter than the average, which a few long ones pull up, and many late votes were cast early in the round.",
            },
          ],
        },
      },
      {
        title: "Use the time there is",
        body: `The presenter needs the count 8 seconds after a round. The counter also needs a moment to read the last votes.`,
        task: {
          instruction:
            "Select the counter and set **Wait for late events** to 6. Then watch for twenty seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "worker", field: "waitForLateSeconds", atLeast: 6, atMost: 7.5 },
              { kind: "runs" },
              { kind: "runFor", seconds: 20 },
              { kind: "nodeMetric", type: "worker", metric: "resultDelayMs", below: 8000 },
              { kind: "nodeMetric", type: "worker", metric: "lateDroppedShare", below: 0.015 },
            ],
          },
          feedback: `Each count now comes out about 6 seconds after its round, and it misses fewer than 1% of the votes. An ordinary show is fine. The final has almost twice as many votes.`,
          example: voteCount({ wait: 6 }),
        },
      },
      {
        title: "Ready for the final",
        body: `One partition is read one vote at a time, about 100 a second. The final brings 1,100 a second to 8 partitions. No more votes would be dropped, but each round would come out later than the one before.`,
        task: {
          instruction:
            "Set the **Partitions** of the stream to 12 and the **Cores** of the counter to 12. Then press **Check solution**.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "worker", field: "waitForLateSeconds", atLeast: 6, atMost: 7.5 },
              { kind: "setting", type: "stream", field: "partitions", atLeast: 12, atMost: 14 },
              { kind: "setting", type: "worker", field: "cores", atLeast: 12, atMost: 13 },
              { kind: "runs" },
            ],
          },
          feedback: `Twelve partitions with a core each read about 1,200 votes a second, enough for the final. Press **Check solution**.`,
          example: voteCount({ wait: 6, partitions: 12, cores: 12 }),
        },
      },
    ],
  },
  {
    id: "found-43-fresh-or-cheap",
    version: 1,
    title: "Fresh or cheap",
    phaseTitle: "Reports",
    track: "foundations",
    difficulty: 4,
    concepts: ["batch-processing", "stream-processing", "cost", "background-work"],
    lessons: ["lesson-77-data-pipelines", "lesson-10-background-work"],
    unlockedComponents: ["worker"],
    story: `At a sorting center, every parcel that passes a scanner makes an event. A loader cleans each scan, which takes a core about 100 ms, and writes it to the tables behind the reports. Most of the time 5 scans a second come in. When a plane lands, its parcels pass the scanners within two minutes, at 300 scans a second.

The loader is always on, with enough cores for a plane, and the design costs $1,150 a month. The managers who read the reports are happy with numbers up to 10 minutes old.

Have every scan taken by the loader within 10 minutes and keep errors under 0.1%, for less than $200 a month. The check plays an hour with one plane, and another with a fuller plane that lands at a worse moment.

The scanners, the server and the queue stay as they are. A loader that runs on a schedule takes 20 seconds to start.`,
    startingDesign: parcelScans(5, 36),
    locks: [{ node: "scanners" }, { node: "api" }, { node: "scans" }],
    visibleScenario: planeHour("An hour with one plane", 300, 1500),
    hiddenScenarios: [planeHour("A fuller plane, at a worse moment", 330, 1825)],
    targets: [
      { metric: "jobWaitMs", max: 600_000 },
      { metric: "errorRate", max: 0.001 },
      { metric: "monthlyCost", max: 200 },
    ],
    hints: [
      "Press play and select the loader. How busy are its 36 cores between two planes?",
      "Nobody needs a scan right away. What if the loader ran only now and then, and was paid for only while it runs?",
      "Each run is paid for from the moment it starts, and starting takes 20 seconds. What does running every minute pay for?",
      "A plane brings about an hour of work for one core. How long do your cores take for it, on top of the wait for the next run?",
    ],
    referenceSolutions: [parcelScans(5, 16, 300), parcelScans(5, 24, 300), parcelScans(5, 16, 480)],
    phases: [
      {
        title: "Stop that parcel",
        story: `The sorting center wants to use the scans for something new. When a scan shows that a parcel is on the wrong belt, a gate can still push it off, but only within 5 seconds. December is coming too, with planes that bring 400 scans a second.

Have every scan taken by the loader within 5 seconds and keep errors under 0.1%, now for less than $1,600 a month. The check also plays a plane with 10% more parcels.`,
        traffic: { scanners: 400 },
        visibleScenario: planeHour("An hour in December", 400, 1500),
        hiddenScenarios: [planeHour("10% more parcels", 440, 1825)],
        targets: [
          { metric: "jobWaitMs", max: 5000 },
          { metric: "errorRate", max: 0.001 },
          { metric: "monthlyCost", max: 1600 },
        ],
        hints: [
          "Press play. How long does a scan wait with the schedule that was right for the reports?",
          "A run takes 20 seconds to start. Can any schedule have a scan taken within 5 seconds?",
          "While a plane is unloaded there is no time to catch up later. How many cores do 440 scans a second at about 100 ms each keep busy?",
        ],
        referenceSolutions: [parcelScans(400, 50), parcelScans(400, 25, 0, 2)],
        guide: [
          {
            title: "Too late for the gate",
            body: `The traffic is now at 400 scans a second, as while a December plane is unloaded.`,
            question: {
              prompt: "Would it help to run the loader every second instead of every few minutes?",
              options: [
                {
                  text: "No: each run takes 20 seconds to start, so a scan can wait at least that long.",
                  correct: true,
                  explanation:
                    "A run that is due while another is going is left out, so runs follow each other and each one starts up again. The loader would be paid for almost all the time and still be late.",
                },
                {
                  text: "Yes: a scan would wait at most a second.",
                  correct: false,
                  explanation: "Only if a run could start at once. Starting takes 20 seconds every time.",
                },
                {
                  text: "Yes, with enough cores.",
                  correct: false,
                  explanation: "More cores shorten the work of a run. They do not shorten its start.",
                },
              ],
            },
          },
          {
            title: "Always ready",
            body: `A loader that is always on takes each scan as it comes. It needs the cores for the busiest moment, and it is paid for in the quiet ones too.`,
            task: {
              instruction:
                "Select the loader, set **Run every** to 0 and **Cores** to 50. Run for ten seconds, then press **Check solution**.",
              done: {
                kind: "all",
                conditions: [
                  { kind: "setting", type: "worker", field: "runEverySeconds", equals: 0 },
                  { kind: "setting", type: "worker", field: "cores", atLeast: 46, atMost: 50 },
                  { kind: "runs" },
                  { kind: "runFor", seconds: 10 },
                  { kind: "nodeMetric", type: "queue", metric: "oldestJobAgeMs", below: 5000 },
                ],
              },
              feedback: `Scans are taken the moment they come, for about $1,570 a month. That is ten times the price of the reports, and most of it pays for cores that wait for the next plane. Press **Check solution**.`,
              example: parcelScans(400, 50),
            },
          },
        ],
      },
    ],
    debrief: `Both loaders do the same work on the same scans. What differs is how long a scan may wait, and that decides the price.

A [[batchJob|batch job]] collects work and does it in one go. It keeps its cores busy while it runs and costs nothing in between, so the reports cost about $160 a month instead of $1,150. Its period has two limits. Running rarely makes the data old: a scan that just misses a run waits for the next one. Running often pays for the start again and again: 16 cores started every minute would cost more than $250.

A small loader that is always on could also empty the queue after each plane. With 6 cores it would be on time, for $250 a month, because it still pays for the quiet hours. The steadier the traffic, the smaller this difference gets, and with work all day long a batch saves little.

[[streamProcessing|Handling each event as it comes]] has to be ready for the busiest moment, since there is no time to catch up. That is worth paying for where someone acts on the answer within seconds, as the gate does. Many systems split the work: a small, quick check of every event as it comes, and a batch for everything that can wait. Here one loader does both, so the gate decides the price of the reports too.`,
    guide: [
      {
        title: "Ready for a plane",
        body: `The loader has 36 cores, enough to take every scan at once while a plane is unloaded. Between planes 5 scans a second come in.`,
        task: {
          instruction: "Press play and watch the loader for ten seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "runFor", seconds: 10 },
              { kind: "nodeMetric", type: "worker", metric: "utilization", below: 0.1 },
            ],
          },
          feedback: `The loader is about 1% busy, and its cores cost $1,080 of the $1,150 a month. They wait for a plane, and nobody needs the scans that fast.`,
        },
      },
      {
        title: "How often?",
        body: `A loader can run on a schedule instead. Each run takes 20 seconds to start, works through the scans that have come by then, and stops. It is paid for from its start to its end.`,
        question: {
          prompt: "The reports may be 10 minutes old. Which schedule fits best?",
          options: [
            {
              text: "Every 5 minutes: well within the 10, with few starts to pay for.",
              correct: true,
              explanation:
                "A scan waits up to 5 minutes for a run, and after a plane also for the scans before it. That leaves room for both.",
            },
            {
              text: "Every minute: the reports are then as fresh as they can be.",
              correct: false,
              explanation:
                "Every run pays for 20 seconds of starting, so a third of each minute would be paid for before any work is done.",
            },
            {
              text: "Every 10 minutes: that is allowed, and has the fewest starts.",
              correct: false,
              explanation:
                "A scan that just misses a run would wait the whole 10 minutes, and then for the scans before it.",
            },
          ],
        },
      },
      {
        title: "Run, stop, repeat",
        body: `A plane brings 36,000 scans, about an hour of work for one core. With 16 cores a run gets through them in about 4 minutes.`,
        task: {
          instruction:
            "Select the loader, set **Run every** to 300 and **Cores** to 16. Run at 20× speed for about seven minutes of simulated time, so that the first run is over. Then press **Check solution**.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "worker", field: "runEverySeconds", atLeast: 240, atMost: 360 },
              { kind: "setting", type: "worker", field: "cores", atLeast: 16, atMost: 24 },
              { kind: "runs" },
              { kind: "runFor", seconds: 400 },
            ],
          },
          feedback: `The queue fills for five minutes and is empty again seconds after the loader starts. Between runs the loader costs nothing. Press **Check solution** to see what it does with a plane.`,
          example: parcelScans(5, 16, 300),
        },
      },
    ],
  },
  {
    id: "found-44-the-last-pair",
    version: 1,
    title: "Thousands want the last pair",
    track: "foundations",
    difficulty: 5,
    concepts: ["row-locks", "overselling", "hot-keys", "connection-limits"],
    lessons: ["lesson-15-lost-updates", "lesson-50-tickets"],
    unlockedComponents: ["cache"],
    story: `A limited shoe goes on sale at noon. 300 people a second press Buy, and each order takes one pair off the same stock row. The database never sells more than there is, because it changes a row for one order at a time. But almost half of all requests fail, also those of people who only look at other products, and the database is mostly idle.

Keep errors under 1% and the p99 under 30 ms for less than $500 a month. The check also runs with 450 buyers a second.

The order's transaction is already as short as it can be: it keeps the row locked for 4 ms after its work. The shop's server stays as it is. You can change the database and add a cache.`,
    startingDesign: shoeSale(),
    locks: [
      { node: "shoppers" },
      { node: "buyers" },
      { node: "shop" },
      { node: "db", fields: ["readTime", "writeTime", "rowLockMs", "location"] },
    ],
    visibleScenario: saleMinute("The sale", 300),
    hiddenScenarios: [saleMinute("450 buyers a second", 450)],
    targets: [
      { metric: "errorRate", max: 0.01 },
      { metric: "latencyP99Ms", max: 30 },
      { metric: "monthlyCost", max: 500 },
    ],
    hints: [
      "Press play and select the database. How busy is it, and what are its connections doing?",
      "An order keeps the stock row for about 6 ms. How many orders can one row take in a second?",
      "Orders wait because they all change the same row. Does the stock of one shoe have to be a single row?",
    ],
    referenceSolutions: [
      shoeSale({ rowsPerItem: 10 }),
      shoeSale({ rowsPerItem: 6 }),
      shoeSale({ rowsPerItem: 10, cores: 2 }, 10_000),
    ],
    debrief: `A row lock is what keeps the stock right, and also what limits the sale. An order holds the row for about 6 ms, so one row takes about 160 orders a second. The other 140 join a line that only grows. Each of them holds a connection while it waits, and once all 200 are taken the database refuses everybody, including people who only want to read.

None of the usual answers touches that. More cores have nothing to do, a shard keeps the row whole, and more connections make the line longer instead of faster. A cache or read replicas get the shoppers out of the way, but the buyers still fail.

Splitting the stock does help. Ten rows with a tenth of the pairs each take ten orders at once, and since every row still refuses to go below zero, the shop cannot oversell. The price comes at the end: one row can be empty while another has pairs left, so an order has to look further before it says "sold out", and the number shown to shoppers is a sum. So use as many rows as the rush needs, not as many as possible.

Two other ways are common. Orders can go into a queue that one worker takes in batches, lowering the stock once for a hundred orders, if buyers can wait a moment for their answer. And whatever does not need the row, above all a call to a payment provider, belongs outside the transaction: a lock held for a payment of 300 ms would let 3 orders a second through.`,
    guide: [
      {
        title: "Idle, and refusing",
        body: `Nearly half of the requests fail. Look at what the database is short of.`,
        task: {
          instruction:
            "Press play and select the database. Compare **Busy**, **Connections** and **Waiting for a row**.",
          done: {
            kind: "all",
            conditions: [
              { kind: "runFor", seconds: 5 },
              { kind: "nodeMetric", type: "database", metric: "waitingForRow", above: 100 },
              { kind: "metric", metric: "errorRate", above: 0.2 },
            ],
          },
          feedback: `The cores have little to do, but every connection is taken, nearly all of them by orders waiting for the shoe's stock row. New requests are refused, whatever they want.`,
        },
      },
      {
        title: "One order at a time",
        body: `To take a pair off the stock safely, an order [[rowLock|locks the row]], checks that the stock is above zero, lowers it, and saves. That takes about 2 ms of work, and the row stays locked 4 ms more while the change is saved.`,
        question: {
          prompt: "How many orders a second can the shoe's row take, and what would 16 cores change?",
          options: [
            {
              text: "About 160, and with 16 cores still about 160.",
              correct: true,
              explanation:
                "Each order has the row to itself for about 6 ms, and 1,000 / 6 is about 160. The other cores can work on other rows, but not on this one.",
            },
            {
              text: "About 160, and with 16 cores about 640.",
              correct: false,
              explanation:
                "Cores work side by side on different rows. Orders for the same row still go one after another.",
            },
            {
              text: "About 2,000, since the 4 cores need 2 ms for each.",
              correct: false,
              explanation:
                "That holds for writes to different rows. Here every order wants the same one, and only one at a time can have it.",
            },
          ],
        },
      },
      {
        title: "More than one row",
        body: `The stock of one shoe does not have to be one number. It can be ten rows with a tenth of the pairs each, and an order takes a pair from any of them.`,
        task: {
          instruction: "Select the database, set **Rows per item** to 10, and watch for ten seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "database", field: "rowsPerItem", atLeast: 5 },
              { kind: "connectionBetween", from: "shop", to: "db", exists: true },
              { kind: "runs" },
              { kind: "runFor", seconds: 10 },
              { kind: "metric", metric: "errorRate", below: 0.01 },
              { kind: "metric", metric: "latencyP99Ms", below: 30 },
            ],
          },
          feedback: `Each row now gets about 30 orders a second, far from its limit. Orders hardly wait, connections are free again, and the shoppers get their pages.`,
          example: shoeSale({ rowsPerItem: 10 }),
        },
      },
      {
        title: "The end of the stock",
        body: `With the stock in ten rows, they do not run out at the same moment. An order picks a row and finds it empty.`,
        question: {
          prompt: "What should the shop do?",
          options: [
            {
              text: "Try the other rows, and say it is sold out only when all are empty.",
              correct: true,
              explanation:
                "Every row refuses to go below zero, so nothing is oversold, and no pair is left behind. It costs a few more tries for the last pairs, which is why nobody uses a thousand rows. Press **Check solution**.",
            },
            {
              text: "Say that the shoe is sold out, since this order's row has none left.",
              correct: false,
              explanation:
                "Other rows may still have pairs. The shop would turn buyers away with stock left.",
            },
            {
              text: "Let the row go below zero, since the total is still above it.",
              correct: false,
              explanation:
                "Two orders can each see the same last pair in the total and both take it. A sale is only safe if the row an order changes has a pair to give.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "found-45-told-more-than-once",
    version: 1,
    title: "Told more than once",
    track: "foundations",
    difficulty: 6,
    concepts: ["webhooks", "background-work", "retries", "external-services", "rate-limiting"],
    lessons: ["lesson-85-webhooks", "lesson-14-retries"],
    unlockedComponents: ["queue", "worker"],
    story: `A payment provider tells your shop about every payment by sending a request to **receiver**. It waits one second for an answer, and sends the same event again when none comes. For each event the receiver books the parcel in a warehouse system, which takes most of a second. So the provider often gives up on events that were in fact booked, and the warehouse gets them twice.

The warehouse system belongs to another company, and you cannot make it better. It accepts 100 calls a second, fails one call in fifty, and is down now and then.

Answer the provider with a p99 under 500 ms and fewer than 1% errors. At most 0.5% of the bookings may be lost, and none may wait longer than 90 seconds to be started, not even in the check, which takes the warehouse down for half a minute. It does so again with 60 payments a second instead of 50.`,
    startingDesign: paymentNews(),
    locks: [
      { node: "provider" },
      { node: "receiver" },
      { node: "warehouse", fields: ["rateLimitPerSecond", "failureShare", "onFailure"] },
    ],
    visibleScenario: warehouseOutage("The warehouse is down for half a minute", 50),
    hiddenScenarios: [warehouseOutage("The same with 60 payments a second", 60)],
    targets: [
      { metric: "errorRate", max: 0.01 },
      { metric: "latencyP99Ms", max: 500 },
      { metric: "jobErrorRate", max: 0.005 },
      { metric: "jobWaitMs", max: 90_000 },
    ],
    hints: [
      "The provider only wants to hear that the event has arrived. Which part of the work does it have to wait for?",
      "Two in a hundred bookings fail for no reason of yours. What should happen to such a job?",
      "A booking keeps a worker core for almost a second. After half a minute of outage 1,500 events are waiting while new ones keep coming. How many bookings a second does it take to catch up, and how many does the warehouse accept?",
    ],
    referenceSolutions: [
      paymentNews({ cores: 80, retries: 3 }),
      paymentNews({ cores: 70, retries: 2 }),
      paymentNews({ cores: 90, retries: 3, retryDelayMs: 200 }),
    ],
    debrief: `The provider asks "did you get this?", and the receiver used to answer "it is done". Storing the event in a [[messageQueue|queue]] and answering at once takes milliseconds, whatever the warehouse does. The slow work happens later, where nobody is waiting for it.

A queue moves the trouble, though, and the design has to deal with it there. A failed job is lost unless it is tried again, so the queue needs retries. And an outage leaves a pile of work behind. A worker sized for the average never gets through it, and one with too much room sends more than the warehouse accepts, so that jobs are refused until their retries run out. The right size lies between the rate of new events and the limit of the service behind them.

What the simulation does not show is the double booking. Both sides here try again when they hear nothing: the provider sends an event twice, and your own worker repeats a booking whose answer was lost. So the receiver keeps the ids of the events it has handled, and the worker sends the same id with each try of a booking, so that the warehouse can recognize it. That makes the work [[idempotency|idempotent]].

Real systems also put jobs whose retries ran out in a [[deadLetterQueue|dead-letter queue]] for a person to look at, and compare their own list of payments with the provider's once a day.`,
    guide: [
      {
        title: "Whose problem is the outage?",
        body: `The receiver answers the provider only when the warehouse has answered. See what that means when the warehouse is down.`,
        task: {
          instruction:
            "Press play. Then select warehouse and, in the Inspect tab, press **Take it down**. Watch the provider's retries.",
          done: {
            kind: "all",
            conditions: [
              { kind: "outage", node: "warehouse" },
              { kind: "nodeMetric", type: "clients", metric: "retriesPerSecond", above: 40 },
            ],
          },
          feedback: `The provider gets no answers and sends every event again and again, up to three more times. The events that run out of tries are gone, although your own server has nothing to do.`,
        },
      },
      {
        title: "Say thanks, then work",
        body: `The provider needs to know that the event is safe with you, and nothing more. So the receiver puts it in a [[messageQueue|queue]] and answers, and a [[worker]] does the booking.`,
        task: {
          instruction:
            "Select warehouse and press **Bring it back**. Remove the connection from receiver to warehouse. Connect receiver to a new queue, the queue to a new worker, and the worker to warehouse. Give the worker 60 cores, and watch for ten seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "connection", from: "server", to: "queue" },
              { kind: "connection", from: "queue", to: "worker" },
              { kind: "connection", from: "worker", to: "external_service" },
              { kind: "connectionBetween", from: "receiver", to: "warehouse", exists: false },
              { kind: "runs" },
              { kind: "runFor", seconds: 10 },
              { kind: "nodeMetric", type: "clients", metric: "retriesPerSecond", below: 1 },
              { kind: "nodeMetric", type: "queue", metric: "oldestJobAgeMs", below: 2000 },
            ],
          },
          feedback: `The provider has its answer after a few milliseconds and repeats nothing. But look at the failed jobs: the warehouse still fails one booking in fifty, and now nobody hears about it.`,
          example: paymentNews({ cores: 60 }),
        },
      },
      {
        title: "A failed job is not lost",
        body: `Before, a failed booking meant that the provider tried again. That duty has moved to your side together with the work.`,
        task: {
          instruction: "Select the queue, set **Retries** to 3, and watch until the failed jobs are gone.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "queue", field: "retries", atLeast: 1 },
              { kind: "connection", from: "worker", to: "external_service" },
              { kind: "runs" },
              { kind: "runFor", seconds: 10 },
              { kind: "metric", metric: "jobErrorRate", below: 0.005 },
            ],
          },
          feedback: `One booking in fifty fails, and one in fifty of those fails again. After three more tries, practically none are left.`,
          example: paymentNews({ cores: 60, retries: 3 }),
        },
      },
      {
        title: "After the outage",
        body: `Each core has one booking open at a time, for almost a second, so 60 cores book about 63 events a second. That is enough for the 50 that arrive. Then the warehouse is down for 30 seconds, and 1,500 events wait.`,
        question: {
          prompt: "The warehouse is back. How long do 60 cores need to catch up, and would 200 do better?",
          options: [
            {
              text: "About two minutes. With 200 cores, the warehouse would refuse half of the calls.",
              correct: true,
              explanation:
                "New events keep coming, so only 13 of the 63 bookings a second go to the pile, and 1,500 / 13 is about 115 seconds. 200 cores could make about 210 calls a second, and the warehouse accepts 100. The refused jobs are tried again into the same crowd, and many run out of tries.",
            },
            {
              text: "About 24 seconds. With 200 cores, it would take only 7 seconds or so.",
              correct: false,
              explanation:
                "That would be true if no new events came while the worker catches up, and if the warehouse accepted any number of calls. It gets 50 new ones a second and accepts 100.",
            },
            {
              text: "They never catch up, since new events arrive as fast as they can work.",
              correct: false,
              explanation:
                "63 bookings a second are more than the 50 new events, so the pile shrinks, only slowly.",
            },
          ],
        },
      },
      {
        title: "Between too slow and too fast",
        body: `The worker has to be clearly faster than the 60 events a second of a busy day, and stay under the 100 calls a second that the warehouse accepts. One core makes a little more than one call a second.`,
        task: {
          instruction: "Set the worker's cores to 80 and watch for ten seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "worker", field: "cores", atLeast: 65, atMost: 95 },
              { kind: "setting", type: "queue", field: "retries", atLeast: 1 },
              { kind: "connection", from: "worker", to: "external_service" },
              { kind: "connectionBetween", from: "receiver", to: "warehouse", exists: false },
              { kind: "runs" },
              { kind: "runFor", seconds: 10 },
              { kind: "nodeMetric", type: "queue", metric: "oldestJobAgeMs", below: 1000 },
            ],
          },
          feedback: `Now try it: take the warehouse down for half a minute, bring it back, and watch the queue empty at about 35 events a second. The provider notices nothing.`,
          example: paymentNews({ cores: 80, retries: 3 }),
        },
      },
      {
        title: "Your own repeats",
        body: `The worker calls the warehouse. The parcel is booked, but the answer is lost on the way. The worker sees a failure and tries again.`,
        question: {
          prompt: "How do you keep the parcel from being booked twice?",
          options: [
            {
              text: "Send the event's id with every try, so that the warehouse sees it is the same one.",
              correct: true,
              explanation:
                "The warehouse remembers the ids it has booked and answers a repeat with the first result. Many services accept such a key for this reason. Now both directions are safe: the receiver skips events it has seen, and the warehouse skips bookings it has made. Press **Check solution**.",
            },
            {
              text: "Turn the worker's retries off, so that the warehouse is called once for each event.",
              correct: false,
              explanation:
                "Then no parcel is booked twice, and one in fifty is never booked. The worker cannot tell a lost answer from a lost call.",
            },
            {
              text: "Let the receiver skip events whose id it has seen before, and keep the retries.",
              correct: false,
              explanation:
                "That catches what the provider repeats. This repeat starts behind the receiver, with a single event.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "found-46-three-drills",
    version: 1,
    title: "Three drills and an open shop",
    track: "foundations",
    difficulty: 8,
    concepts: [
      "failure-drills",
      "health-checks",
      "circuit-breakers",
      "graceful-degradation",
      "background-work",
    ],
    lessons: ["lesson-89-load-tests-and-drills", "lesson-25-timeouts-and-breakers", "lesson-45-bulkheads"],
    unlockedComponents: ["queue", "worker"],
    story: `Your shop has never had a real outage, so nobody knows what one would do. Next week there will be drills, half a minute each: the server **shop-1** crashes, the **reviews** service answers 30 times slower, and the **mailer**, which sends the order confirmations, goes down. The shop stays open meanwhile.

Over the whole run, keep errors under 0.7% and the p99 under 250 ms. At most 25% of the pages may go without reviews. Every buyer gets a confirmation: it may come late, by no more than a minute, but fewer than 1% may be lost.

The check plays the three drills in turn. Then it plays the harder case, in which shop-1 crashes while the reviews are slow.

The servers and the database stay as they are. You can change the load balancer, how the shop treats its calls, and the way to the mailer. Each component's Inspect tab lets you hold a drill of your own.`,
    startingDesign: drillShop(),
    locks: [
      { node: "shoppers" },
      { node: "buyers" },
      { node: "shop-1" },
      { node: "shop-2" },
      { node: "checkout" },
      { node: "db" },
      { node: "reviews", fields: ["rateLimitPerSecond", "failureShare"] },
      { node: "mailer", fields: ["rateLimitPerSecond", "failureShare", "onFailure"] },
    ],
    visibleScenario: drillsInTurn,
    hiddenScenarios: [twoAtOnce],
    targets: [
      { metric: "errorRate", max: 0.007 },
      { metric: "latencyP99Ms", max: 250 },
      { metric: "wentWithoutShare", max: 0.25 },
      { metric: "jobErrorRate", max: 0.01 },
      { metric: "jobWaitMs", max: 60_000 },
    ],
    hints: [
      "Hold one drill at a time and fix what it shows before you go on to the next. Who fails when shop-1 is down, and how would the load balancer know?",
      "The three parts matter differently. A page can do without reviews. A confirmation cannot be left out, but it can wait. What does each of the two allow?",
      "With both servers up, a short wait for the reviews is affordable. With one server left, 600 pages a second that wait 200 ms each need 120 places, and it has 100. How can pages avoid the wait?",
    ],
    referenceSolutions: [
      drillShop({ checks: CHECKED, reviews: SPARED, senders: 10 }),
      drillShop({
        checks: { ejectAfterErrors: 5, ejectForSeconds: 10 },
        reviews: { ...SPARED, timeoutMs: 300 },
        senders: 10,
      }),
      drillShop({ checks: CHECKED, reviews: { ...SPARED, timeoutMs: 150, breakerFailures: 10 }, senders: 8 }),
    ],
    debrief: `Three failures, and each needed another answer, because the parts are needed in different ways.

A **server** can be replaced by its twin, so the load balancer has to notice the crash and send everyone to the other one. How fast it notices decides how many requests fail. **Reviews** are nice to have, so pages stop waiting for them and go without. A **confirmation** must arrive, but not at once, so it waits in a [[messageQueue|queue]] until the mailer is back. For every part of a system, ask which of these it is: replaceable, optional, or able to wait. A part that is none of them, like the database here, is where the next money should go.

The harder case shows why passing each drill alone is not enough. A timeout of 200 ms is fine with two servers. With one, the same wait fills all of its places, and only a [[circuitBreaker|circuit breaker]] saves the pages. Real outages rarely come one at a time either, since one failure pushes load onto the parts that are left.

In a real [[failureDrill|failure drill]] you write down beforehand what you expect, start small, and have a way to stop at once. The most useful result is a wrong expectation.`,
    guide: [
      {
        title: "The first drill",
        body: `Start with the plainest failure. There are two servers, so losing one should not matter much.`,
        task: {
          instruction:
            "Press play and wait a few seconds. Then select shop-1 and, in the Inspect tab, press **Crash it**. Watch the errors.",
          done: {
            kind: "all",
            conditions: [
              { kind: "outage", node: "shop-1" },
              { kind: "metric", metric: "errorRate", above: 0.3 },
            ],
          },
          feedback: `Nearly half of all requests fail for as long as the server is down. The load balancer keeps sending every second page to a server that is not there, because nobody told it to look.`,
        },
      },
      {
        title: "Notice the crash",
        body: `With a [[healthCheck|health check]], the load balancer asks each server regularly whether it is well, and leaves out one that fails several times in a row.`,
        task: {
          instruction:
            "Select lb. Set **Health check every** to 1000 ms and **Out after failed checks** to 2. Then crash shop-1 again, if it is not down now, and wait until the errors are gone.",
          done: {
            kind: "all",
            conditions: [
              {
                kind: "setting",
                type: "load_balancer",
                field: "healthCheckIntervalMs",
                atLeast: 1,
                atMost: 1000,
              },
              { kind: "outage", node: "shop-1" },
              { kind: "metric", metric: "errorRate", below: 0.007 },
            ],
          },
          feedback: `For about two seconds pages still fail, and then shop-2 takes them all. That is most of what this drill costs, and rarer checks would make it more.`,
          example: drillShop({ checks: CHECKED }),
        },
      },
      {
        title: "Slow is worse than down",
        body: `Bring shop-1 back. The reviews service will not go down in the second drill. It will answer, only much too late, and every page waits for it.

A page without reviews is still a page. So give up on them early, and after a run of failures stop asking for a while, with a [[circuitBreaker|circuit breaker]].`,
        task: {
          instruction:
            'Select reviews. Set **Callers give up after** to 200 ms, **When a call fails** to "Go without", and **Circuit breaker after** to 20 failures. Then press **Slow it down** in its Inspect tab, and see that the shop stays up.',
          done: {
            kind: "all",
            conditions: [
              {
                kind: "setting",
                type: "external_service",
                node: "reviews",
                field: "timeoutMs",
                atLeast: 100,
                atMost: 500,
              },
              {
                kind: "setting",
                type: "external_service",
                node: "reviews",
                field: "onFailure",
                equals: "go_without",
              },
              {
                kind: "setting",
                type: "external_service",
                node: "reviews",
                field: "breakerFailures",
                atLeast: 3,
                atMost: 100,
              },
              { kind: "outage", node: "reviews", slow: true },
              { kind: "metric", metric: "errorRate", below: 0.007 },
              { kind: "metric", metric: "latencyP99Ms", below: 1200 },
            ],
          },
          feedback: `Pages lose their reviews and nothing else. After 20 failures in a row the servers stop asking, and try a single call every five seconds to see whether it is worth asking again.`,
          example: drillShop({ checks: CHECKED, reviews: SPARED }),
        },
      },
      {
        title: "Two at once",
        body: `Take the breaker away for a moment. 600 pages a second each wait 200 ms before they give up on the reviews, and each server has room for 100 open pages.`,
        question: {
          prompt: "Is the timeout enough on its own?",
          options: [
            {
              text: "With two servers yes. When one crashes at the same time, no.",
              correct: true,
              explanation:
                "600 × 0.2 = 120 pages are open at any time ([[littlesLaw|Little's law]]). Two servers have 200 places, one has 100. With the breaker, most pages do not wait at all, so one server is enough even then.",
            },
            {
              text: "Yes, with one server or two, since it limits every wait.",
              correct: false,
              explanation:
                "It limits how long a page is open, not how many are. 120 open pages do not fit in the one server that is left after a crash.",
            },
            {
              text: "No, not even with two servers, since too many pages are open.",
              correct: false,
              explanation: "The two servers have 200 places together, and 120 pages are open at any time.",
            },
          ],
        },
      },
      {
        title: "Late, but not lost",
        body: `The third drill takes the mailer down. Now the checkout waits for the mail before it tells the buyer that the order went through. Going without is no answer here, since everyone should get a confirmation. But nobody has to wait for it.`,
        task: {
          instruction:
            "Remove the connection from checkout to mailer. Connect checkout to a new queue, the queue to a new worker with 10 cores, and the worker to mailer. Then select mailer and press **Take it down**.",
          done: {
            kind: "all",
            conditions: [
              { kind: "connection", from: "server", to: "queue", nodes: ["checkout"] },
              { kind: "connection", from: "queue", to: "worker" },
              { kind: "connection", from: "worker", to: "external_service" },
              { kind: "connectionBetween", from: "checkout", to: "mailer", exists: false },
              { kind: "runs" },
              { kind: "outage", node: "mailer" },
              { kind: "metric", metric: "errorRate", below: 0.007 },
            ],
          },
          feedback: `Buyers finish their orders as if nothing had happened, and the mails pile up in the queue. Bring the mailer back and they go out within seconds. Press **Check solution** to play all the drills.`,
          example: drillShop({ checks: CHECKED, reviews: SPARED, senders: 10 }),
        },
      },
    ],
  },
].map((problem) => ProblemSchema.parse(problem));
