/**
 * Designs and chart data the lessons share, so each lesson file reads as its steps.
 */
import type { NosqlDatabaseNode, SearchIndexNode } from "@sdi/schema";
import { clients, database, edge, loadBalancer, server } from "../problems/parts";

export const design = (nodes: object[], edges: object[]) => ({ schemaVersion: 2, nodes, edges });

/**
 * A place on the canvas, in columns and rows. For designs with a component nothing sends to yet (or any
 * more), which an automatic layout would move to the far left.
 */
const at = (column: number, row: number) => ({ position: { x: column * 310, y: row * 180 } });

/** Clients sending straight to one server. */
export const single = (rate: number, cores: number) =>
  design([clients(rate), server("api", cores)], [edge("users", "api")]);

/** Clients that retry each failed request this many times, 100 ms apart, sending straight to one server. */
export const retrying = (rate: number, cores: number, retries: number) =>
  design([{ ...clients(rate), retries }, server("api", cores)], [edge("users", "api")]);

/** Clients sending straight to one 4-core server with a queue of this size. */
export const queued = (rate: number, queueCapacity: number) =>
  design([clients(rate), { ...server("api", 4), queueCapacity }], [edge("users", "api")]);

/** 3,000 requests per second through three servers to a 4-core database allowing this many queries at once. */
export const limitedDatabase = (maxConnections: number) => {
  const ids = ["api-1", "api-2", "api-3"];
  return design(
    [clients(3000), loadBalancer(), ...ids.map((id) => server(id, 4)), { ...database(4), maxConnections }],
    [edge("users", "lb"), ...ids.flatMap((id) => [edge("lb", id), edge(id, "db")])],
  );
};

/** Photo uploads resized inside the request: one 4-core server doing about 40 ms of work each. */
export const slowInRequest = (rate: number) =>
  design(
    [
      clients(rate),
      { ...server("api", 4), serviceTime: { kind: "lognormal" as const, medianMs: 40, p99Ms: 160 } },
    ],
    [edge("users", "api")],
  );

/**
 * A web crawler: newly found links arrive at `rate` a second, a scheduler puts each in the frontier
 * queue, and fetcher workers download the pages. A fetcher's 32 cores stand for the 32 pages it
 * downloads at once; a download mostly waits on the network, about 200 ms typically.
 */
export const crawler = (rate: number, fetchers: number) => {
  const ids = Array.from({ length: fetchers }, (_, i) => `fetcher-${i + 1}`);
  return design(
    [
      { ...clients(rate), id: "links", writeShare: 0 },
      { ...server("scheduler", 2), serviceTime: { kind: "constant" as const, ms: 0.5 } },
      { id: "frontier", type: "queue" as const, maxDepth: 1_000_000 },
      ...ids.map((id) => ({
        id,
        type: "worker" as const,
        cores: 32,
        serviceTime: { kind: "lognormal" as const, medianMs: 200, p99Ms: 1000 },
      })),
    ],
    [edge("links", "scheduler"), edge("scheduler", "frontier"), ...ids.map((id) => edge("frontier", id))],
  );
};

/**
 * Emails sent through a provider that takes about 100 ms per message: password-reset codes at 50 a
 * second and a marketing campaign at 1,500 a second. Shared, both go through one server, queue and
 * 64-core sender; split, the codes get their own server, queue and 8-core sender.
 */
export const notifications = (split: boolean) => {
  const sender = (id: string, cores: number) => ({
    id,
    type: "worker" as const,
    cores,
    serviceTime: { kind: "lognormal" as const, medianMs: 100, p99Ms: 400 },
  });
  const shared = [
    { ...clients(50), id: "codes", writeShare: 0 },
    { ...clients(1500), id: "campaign", writeShare: 0 },
    server("api", 4),
    { id: "emails", type: "queue" as const, maxDepth: 10_000_000 },
    sender("sender-1", 64),
  ];
  const edges = [edge("campaign", "api"), edge("api", "emails"), edge("emails", "sender-1")];
  if (!split) return design(shared, [edge("codes", "api"), ...edges]);
  return design(
    [
      ...shared,
      server("api-urgent", 2),
      { id: "urgent", type: "queue" as const, maxDepth: 100_000 },
      sender("sender-urgent", 8),
    ],
    [...edges, edge("codes", "api-urgent"), edge("api-urgent", "urgent"), edge("urgent", "sender-urgent")],
  );
};

/**
 * Video uploads cut into 4-second segments that arrive at `rate` a second; an upload server queues
 * each segment, and transcoder workers turn it into every quality the player offers, about 1 s of
 * work per segment on one core.
 */
export const transcoding = (rate: number, transcoders: number) => {
  const ids = Array.from({ length: transcoders }, (_, i) => `transcoder-${i + 1}`);
  return design(
    [
      { ...clients(rate), id: "uploads", writeShare: 0 },
      server("upload", 4),
      { id: "segments", type: "queue" as const, maxDepth: 1_000_000 },
      ...ids.map((id) => ({
        id,
        type: "worker" as const,
        cores: 32,
        serviceTime: { kind: "lognormal" as const, medianMs: 1000, p99Ms: 3000 },
      })),
    ],
    [edge("uploads", "upload"), edge("upload", "segments"), ...ids.map((id) => edge("segments", id))],
  );
};

/**
 * A checkout that calls a payment provider for each of 300 requests a second. Most calls take about
 * 150 ms, but a few hang for seconds, and the server can have 100 requests open at once. `timeoutMs`
 * is how long it waits for the provider; 0 waits as long as it takes.
 */
export const hangingProvider = (timeoutMs: number) =>
  design(
    [
      { ...clients(300), writeShare: 0 },
      { ...server("checkout", 4), queueCapacity: 50, maxInProgress: 100 },
      {
        id: "payments",
        type: "external_service" as const,
        responseTime: { kind: "lognormal" as const, medianMs: 150, p99Ms: 5000 },
        timeoutMs,
      },
    ],
    [edge("users", "checkout"), edge("checkout", "payments")],
  );

/**
 * A shop whose product pages, 300 a second, ask a recommendations service that has stopped answering.
 * The server gives up after a second and shows the page without them; it can have 100 requests open at
 * once. `breakerFailures` in a row make it stop asking for 5 seconds; 0 for never.
 */
export const hangingExtra = (breakerFailures: number) =>
  design(
    [
      { ...clients(300), writeShare: 0 },
      { ...server("shop", 4), queueCapacity: 50, maxInProgress: 100 },
      {
        id: "recommendations",
        type: "external_service" as const,
        responseTime: { kind: "constant" as const, ms: 20_000 },
        timeoutMs: 1000,
        onFailure: "go_without" as const,
        breakerFailures,
        breakerOpenMs: 5000,
      },
    ],
    [edge("users", "shop"), edge("shop", "recommendations")],
  );

/**
 * 60 orders a second, each with a confirmation email sent by a worker through a provider that fails one
 * call in five. The queue tries a failed email again up to `retries` times, first after half a second.
 */
export const flakyEmails = (retries: number) =>
  design(
    [
      { ...clients(60), writeShare: 0 },
      server("api", 4),
      { id: "emails", type: "queue" as const, maxDepth: 100_000, retries, retryDelayMs: 500 },
      {
        id: "sender",
        type: "worker" as const,
        cores: 32,
        serviceTime: { kind: "lognormal" as const, medianMs: 10, p99Ms: 30 },
      },
      {
        id: "provider",
        type: "external_service" as const,
        responseTime: { kind: "lognormal" as const, medianMs: 180, p99Ms: 400 },
        failureShare: 0.2,
      },
    ],
    [edge("users", "api"), edge("api", "emails"), edge("emails", "sender"), edge("sender", "provider")],
  );

/**
 * A payment provider tells a shop about 50 payments a second, waits a second for each answer, and sends what
 * was not answered in time again, up to 3 times. For each, the shop books the order in a warehouse system
 * that takes most of a second: while the provider waits, or `later`, by a worker.
 */
export const paymentCallbacks = (later: boolean) =>
  design(
    [
      {
        ...clients(50),
        id: "provider",
        writeShare: 0,
        timeoutMs: 1000,
        retries: 3,
        retryDelayMs: 1000,
        retryBackoff: "exponential" as const,
        ...at(0, 0),
      },
      { ...server("receiver", 2), ...at(1, 0) },
      {
        id: "warehouse",
        type: "external_service" as const,
        responseTime: { kind: "lognormal" as const, medianMs: 800, p99Ms: 3000 },
        ...at(later ? 4 : 2, 0),
      },
      ...(later
        ? [
            { id: "events", type: "queue" as const, maxDepth: 100_000, ...at(2, 0) },
            {
              id: "booker",
              type: "worker" as const,
              cores: 100,
              serviceTime: { kind: "lognormal" as const, medianMs: 2, p99Ms: 8 },
              ...at(3, 0),
            },
          ]
        : []),
    ],
    later
      ? [
          edge("provider", "receiver"),
          edge("receiver", "events"),
          edge("events", "booker"),
          edge("booker", "warehouse"),
        ]
      : [edge("provider", "receiver"), edge("receiver", "warehouse")],
  );

/**
 * An online judge: contestants send `rate` submissions a second to an api server, which queues each
 * one; judge workers with 64 cores compile and run it against the problem's tests in a sandbox,
 * about 2 s of one core per submission.
 */
export const codeJudge = (rate: number, judges: number) => {
  const ids = Array.from({ length: judges }, (_, i) => `judge-${i + 1}`);
  return design(
    [
      { ...clients(rate), id: "contestants", writeShare: 0 },
      server("api", 4),
      { id: "submissions", type: "queue" as const, maxDepth: 1_000_000 },
      ...ids.map((id) => ({
        id,
        type: "worker" as const,
        cores: 64,
        serviceTime: { kind: "lognormal" as const, medianMs: 2000, p99Ms: 6000 },
      })),
    ],
    [edge("contestants", "api"), edge("api", "submissions"), ...ids.map((id) => edge("submissions", id))],
  );
};

/**
 * The same uploads with the resizing handed to 4-core workers through a queue; the server keeps
 * only its 2 ms. Without `connected`, the queue and the first worker are placed but not connected.
 * `maxDepth` limits the jobs that can wait in the queue.
 */
export const handedOff = (rate: number, workers: number, connected = true, maxDepth = 100_000) => {
  const ids = Array.from({ length: workers }, (_, i) => `worker-${i + 1}`);
  return design(
    [
      clients(rate),
      server("api", 4),
      { id: "jobs", type: "queue" as const, maxDepth },
      ...ids.map((id) => ({
        id,
        type: "worker" as const,
        cores: 4,
        serviceTime: { kind: "lognormal" as const, medianMs: 40, p99Ms: 160 },
      })),
    ],
    [edge("users", "api"), ...(connected ? [edge("api", "jobs"), ...ids.map((id) => edge("jobs", id))] : [])],
  );
};

/**
 * A URL shortener's redirect path: 6,000 redirects a second (1% are new links) over a million links
 * whose popularity is skewed, through five servers to a 2-core database, optionally with a cache.
 */
export const urlShortener = (cacheItems?: number) => {
  const ids = ["api-1", "api-2", "api-3", "api-4", "api-5"];
  return design(
    [
      { ...clients(6000), dataItems: 1_000_000, popularitySkew: 1.1, writeShare: 0.01 },
      loadBalancer(),
      ...ids.map((id) => server(id, 4)),
      database(2),
      ...(cacheItems ? [cache(cacheItems)] : []),
    ],
    [
      edge("users", "lb"),
      ...ids.flatMap((id) => [edge("lb", id), edge(id, "db"), ...(cacheItems ? [edge(id, "cache")] : [])]),
    ],
  );
};

/** Clients -> load balancer -> servers. */
export const balanced = (rate: number, servers: object[], algorithm?: "round_robin" | "least_connections") =>
  design(
    [clients(rate), loadBalancer(algorithm), ...servers],
    [edge("users", "lb"), ...servers.map((s) => edge("lb", (s as { id: string }).id))],
  );

/** 1,200 requests a second to two servers of 4 cores, either of which could carry them alone. */
export const crashPair = (
  algorithm: "round_robin" | "least_connections" = "round_robin",
  healthCheckIntervalMs = 0,
  ejectAfterErrors = 0,
) => {
  const pair = balanced(1200, [server("api-1", 4), server("api-2", 4)], algorithm);
  return {
    ...pair,
    nodes: pair.nodes.map((node) =>
      (node as { type: string }).type === "load_balancer"
        ? { ...node, healthCheckIntervalMs, ejectAfterErrors }
        : node,
    ),
  };
};

/** Clients sending to a server group whose servers each finish about 340 requests a second. */
export const scalingGroup = (rate: number, settings: object = {}) =>
  design(
    [
      { ...clients(rate), writeShare: 0 },
      {
        id: "web",
        type: "server_group",
        cores: 4,
        queueCapacity: 100,
        serviceTime: { kind: "lognormal", medianMs: 10, p99Ms: 40 },
        minServers: 2,
        maxServers: 10,
        targetUtilization: 0.6,
        bootSeconds: 30,
        ...settings,
      },
    ],
    [edge("users", "web")],
  );

/**
 * Users -> DNS -> two regions, east first, each a load balancer with health checks in front of two
 * servers. The DNS checks every 5 seconds and switches after two failed checks.
 */
export const twoRegions = (ttlSeconds: number) => {
  const region = (name: string) => [
    { ...loadBalancer(), id: `lb-${name}`, healthCheckIntervalMs: 1000 },
    server(`${name}-1`, 4),
    server(`${name}-2`, 4),
  ];
  return design(
    [
      { ...clients(1000), writeShare: 0 },
      { id: "dns", type: "dns", healthCheckIntervalMs: 5000, unhealthyAfter: 2, ttlSeconds },
      ...region("east"),
      ...region("west"),
    ],
    [
      edge("users", "dns"),
      edge("dns", "lb-east"),
      edge("dns", "lb-west"),
      edge("lb-east", "east-1"),
      edge("lb-east", "east-2"),
      edge("lb-west", "west-1"),
      edge("lb-west", "west-2"),
    ],
  );
};

/**
 * 3,200 requests a second behind a DNS in front of two regions of different sizes: east has two servers of 4
 * cores, west one. `eastWeight` is east's DNS weight; west's is 1.
 */
export const unevenRegions = (routing: "failover" | "weighted", eastWeight = 1) =>
  design(
    [
      { ...clients(3200), writeShare: 0 },
      { id: "dns", type: "dns", routing, healthCheckIntervalMs: 5000, unhealthyAfter: 2, ttlSeconds: 30 },
      { ...loadBalancer(), id: "lb-east", healthCheckIntervalMs: 1000, dnsWeight: eastWeight },
      server("east-1", 4),
      server("east-2", 4),
      { ...loadBalancer(), id: "lb-west", healthCheckIntervalMs: 1000 },
      server("west-1", 4),
    ],
    [
      edge("users", "dns"),
      edge("dns", "lb-east"),
      edge("dns", "lb-west"),
      edge("lb-east", "east-1"),
      edge("lb-east", "east-2"),
      edge("lb-west", "west-1"),
    ],
  );

/**
 * Users in North America and in Europe, 500 requests a second each, behind a DNS in front of a region in
 * each place: a load balancer that checks its two servers every second. The DNS checks every 5 seconds,
 * switches after two failed checks, and its answers live 30 seconds.
 */
export const twoContinents = (routing: "failover" | "nearest") => {
  const region = (name: string, location: string) => [
    { ...loadBalancer(), id: `lb-${name}`, healthCheckIntervalMs: 1000, location },
    server(`${name}-1`, 4),
    server(`${name}-2`, 4),
  ];
  return design(
    [
      { ...clients(500), id: "users-na", writeShare: 0, location: "north_america" },
      { ...clients(500), id: "users-eu", writeShare: 0, location: "europe" },
      { id: "dns", type: "dns", routing, healthCheckIntervalMs: 5000, unhealthyAfter: 2, ttlSeconds: 30 },
      ...region("na", "north_america"),
      ...region("eu", "europe"),
    ],
    [
      edge("users-na", "dns"),
      edge("users-eu", "dns"),
      edge("dns", "lb-na"),
      edge("dns", "lb-eu"),
      edge("lb-na", "na-1"),
      edge("lb-na", "na-2"),
      edge("lb-eu", "eu-1"),
      edge("lb-eu", "eu-2"),
    ],
  );
};

/**
 * The two continents with nearest routing, each user writing one request in ten, and one database in North
 * America that every server queries. With a cache, it is next to the European servers: unconnected, or
 * connected from both, so they look reads up there first. It is in Europe since only they use it.
 */
export const farData = (europeCache: "none" | "unconnected" | "connected") => {
  // Saved places, so a cache nothing connects to yet sits by the European servers.
  const places: Record<string, [number, number]> = {
    "users-na": [0, 0.5],
    "users-eu": [0, 2.5],
    dns: [1, 1.5],
    "lb-na": [2, 0.5],
    "lb-eu": [2, 2.5],
    "na-1": [3, 0],
    "na-2": [3, 1],
    "eu-1": [3, 2],
    "eu-2": [3, 3],
    db: [4, 1],
    "cache-eu": [4, 3],
  };
  const base = twoContinents("nearest");
  const nodes = [
    ...base.nodes.map((node) => ("writeShare" in node ? { ...node, writeShare: 0.1 } : node)),
    { ...database(8), maxConnections: 400, location: "north_america" },
    ...(europeCache === "none" ? [] : [{ ...cache(10_000), id: "cache-eu" }]),
  ].map((node) => ({ ...node, ...at(...places[(node as { id: string }).id]!) }));
  const servers = ["na-1", "na-2", "eu-1", "eu-2"];
  return design(nodes, [
    ...base.edges,
    ...servers.map((id) => edge(id, "db")),
    ...(europeCache === "connected" ? [edge("eu-1", "cache-eu"), edge("eu-2", "cache-eu")] : []),
  ]);
};

/**
 * The two continents with nearest routing, each user writing one request in ten. Each region's servers
 * query a database next to them: the one in North America, and a copy of it in Europe, copied
 * `replication`ly, which takes over after `takeOverAfterSeconds` of North America's being down (0 never).
 * Writes made in Europe are passed on to North America.
 */
export const regionalCopy = (replication: "asynchronous" | "synchronous", takeOverAfterSeconds = 0) => {
  const base = twoContinents("nearest");
  const db = (id: string, location: string) => ({ ...database(8), id, maxConnections: 400, location });
  return design(
    [
      ...base.nodes.map((node) => ("writeShare" in node ? { ...node, writeShare: 0.1 } : node)),
      db("db-na", "north_america"),
      { ...db("db-eu", "europe"), replication, takeOverAfterSeconds },
    ],
    [
      ...base.edges,
      edge("na-1", "db-na"),
      edge("na-2", "db-na"),
      edge("eu-1", "db-eu"),
      edge("eu-2", "db-eu"),
      edge("db-na", "db-eu"),
    ],
  );
};

/** Users 40 ms away, a roomy server, and a database of 2 cores at about 90% busy. */
export const busyDatabaseFarUsers = () =>
  design(
    [
      { ...clients(1500), writeShare: 0, networkRoundTripMs: 40 },
      server("api", 8),
      {
        ...database(2),
        maxConnections: 200,
        readTime: { kind: "lognormal", medianMs: 1, p99Ms: 4 },
      },
    ],
    [edge("users", "api"), edge("api", "db")],
  );

/**
 * A shop's product pages in a load test: testers -> two servers -> cache and database. `dataItems` is how many
 * different products the test asks for.
 */
export const loadTest = (requestsPerSecond: number, dataItems: number) =>
  design(
    [
      {
        ...clients(requestsPerSecond),
        id: "testers",
        dataItems,
        popularitySkew: 0.8,
        writeShare: 0,
      },
      loadBalancer(),
      server("shop-1", 4),
      server("shop-2", 4),
      cache(10_000),
      {
        ...database(2),
        maxConnections: 200,
        readTime: { kind: "lognormal", medianMs: 1.5, p99Ms: 6 },
      },
    ],
    [
      edge("testers", "lb"),
      edge("lb", "shop-1"),
      edge("lb", "shop-2"),
      edge("shop-1", "cache"),
      edge("shop-2", "cache"),
      edge("shop-1", "db"),
      edge("shop-2", "db"),
    ],
  );

/**
 * Product pages that show reviews from another service and are meant to do without them when it fails. The server
 * waits `timeoutMs` for the reviews; 0 waits as long as it takes.
 */
export const optionalReviews = (timeoutMs: number) =>
  design(
    [
      { ...clients(400), writeShare: 0 },
      { ...server("shop", 4), queueCapacity: 50, maxInProgress: 100 },
      {
        id: "reviews",
        type: "external_service" as const,
        responseTime: { kind: "lognormal" as const, medianMs: 50, p99Ms: 150 },
        timeoutMs,
        onFailure: "go_without" as const,
      },
    ],
    [edge("users", "shop"), edge("shop", "reviews")],
  );

/** Viewers posting and loading comments through a server group whose servers take a minute to start. */
export const commentServers = (requestsPerSecond: number, minServers: number) =>
  design(
    [
      { ...clients(requestsPerSecond), id: "viewers", writeShare: 0 },
      {
        id: "comments",
        type: "server_group",
        cores: 4,
        queueCapacity: 100,
        serviceTime: { kind: "lognormal", medianMs: 10, p99Ms: 40 },
        minServers,
        maxServers: 15,
        targetUtilization: 0.6,
        bootSeconds: 60,
      },
    ],
    [edge("viewers", "comments")],
  );

/** 2,000 requests a second to three web servers behind a load balancer that checks them every second. */
export const rollingDeploy = () =>
  design(
    [
      { ...clients(2000), writeShare: 0 },
      { ...loadBalancer(), healthCheckIntervalMs: 1000 },
      server("web-1", 4),
      server("web-2", 4),
      server("web-3", 4),
    ],
    [edge("users", "lb"), edge("lb", "web-1"), edge("lb", "web-2"), edge("lb", "web-3")],
  );

export const cache = (capacityItems: number) => ({
  id: "cache",
  type: "cache" as const,
  capacityItems,
  maxConnections: 10_000,
  lookupTime: { kind: "constant" as const, ms: 0.01 },
});

/**
 * Three servers behind a load balancer sharing one database at 4,000 requests per second: the
 * database is the bottleneck. `servers` adds servers; `extra` adds nodes and connections.
 */
export const sharedDatabase = (options: {
  databaseCores?: number;
  replicas?: number;
  servers?: number;
  extraNodes?: object[];
  extraEdges?: object[];
  /** The clients' popularity skew and write share, when not the usual 1 and 0.1. */
  popularitySkew?: number;
  writeShare?: number;
}) => {
  const ids = Array.from({ length: options.servers ?? 3 }, (_, i) => `api-${i + 1}`);
  const users = {
    ...clients(4000),
    ...(options.popularitySkew === undefined ? {} : { popularitySkew: options.popularitySkew }),
    ...(options.writeShare === undefined ? {} : { writeShare: options.writeShare }),
  };
  return design(
    [
      users,
      loadBalancer(),
      ...ids.map((id) => server(id, 4)),
      database(options.databaseCores ?? 2, options.replicas ?? 0),
      ...(options.extraNodes ?? []),
    ],
    [
      edge("users", "lb"),
      ...ids.flatMap((id) => [edge("lb", id), edge(id, "db")]),
      ...(options.extraEdges ?? []),
    ],
  );
};

/**
 * A shop where half of 3,000 requests a second are writes, over 1,000 items, through three servers
 * to a 2-core database split into this many shards.
 */
export const shardedShop = (shards: number, popularitySkew = 1) => {
  const ids = ["api-1", "api-2", "api-3"];
  return design(
    [
      { ...clients(3000), dataItems: 1000, popularitySkew, writeShare: 0.5 },
      loadBalancer(),
      ...ids.map((id) => server(id, 4)),
      { ...database(2), shards },
    ],
    [edge("users", "lb"), ...ids.flatMap((id) => [edge("lb", id), edge(id, "db")])],
  );
};

/** The shared database with a cache of this size that every server uses. */
export const cachedDatabase = (
  capacityItems: number,
  clientSettings: { popularitySkew?: number; writeShare?: number } = {},
) =>
  sharedDatabase({
    ...clientSettings,
    extraNodes: [cache(capacityItems)],
    extraEdges: ["api-1", "api-2", "api-3"].map((id) => edge(id, "cache")),
  });

/** The cache sizes each point of `HIT_RATE_BY_CACHE_SIZE` was measured with, in items. */
export const CACHE_CURVE_SIZES = [1000, 2000, 5000, 10_000, 20_000, 50_000];

/**
 * How a cache's hit rate grows with its size, measured in the simulator: `cachedDatabase` with each
 * size in `CACHE_CURVE_SIZES`, seed 1, over the last 10 seconds of a 90-second run. The content tests
 * measure it again.
 */
export const HIT_RATE_BY_CACHE_SIZE = {
  title: "Hit rate as the cache gets bigger",
  caption:
    "The design from this lesson, measured in the simulator after 90 seconds of traffic, longer than the practice run here, because a big cache takes a while to fill. The data holds 100,000 items.",
  x: { label: "Cache size", unit: "thousand items" },
  y: { label: "Hit rate", unit: "%" },
  points: [
    { x: 1, y: 41 },
    { x: 2, y: 49 },
    { x: 5, y: 60 },
    { x: 10, y: 67 },
    { x: 20, y: 74 },
    { x: 50, y: 83 },
  ],
};

export const withCache = sharedDatabase({
  extraNodes: [cache(10_000)],
  extraEdges: ["api-1", "api-2", "api-3"].map((id) => edge(id, "cache")),
});

/** The traffic each point of `LATENCY_BY_UTILIZATION` was measured at, in requests per second. */
export const LATENCY_CURVE_RATES = [400, 800, 1000, 1200, 1300, 1400, 1450, 1500, 1550, 1600];

/**
 * How the p99 of one 4-core server grows as it gets busier, measured in the simulator: clients sending
 * each rate in `LATENCY_CURVE_RATES` straight to the server, the median of seeds 1, 2 and 3, over the
 * last 10 seconds of a 40-second run. The content tests measure it again.
 */
export const LATENCY_BY_UTILIZATION = {
  title: "Slowest requests as the server gets busier",
  caption:
    "One 4-core server, measured in the simulator at ten traffic levels (the middle result of three runs). How busy it is goes along the bottom; the p99 latency goes up the side.",
  x: { label: "Server utilization", unit: "%" },
  y: { label: "p99 latency", unit: "ms" },
  points: [
    { x: 24, y: 8.3 },
    { x: 48, y: 8.1 },
    { x: 60, y: 8.6 },
    { x: 72, y: 10.0 },
    { x: 78, y: 12.6 },
    { x: 84, y: 15.7 },
    { x: 87, y: 17.3 },
    { x: 90, y: 19.6 },
    { x: 93, y: 23.9 },
    { x: 96, y: 41.2 },
  ],
};

/**
 * Users 150 ms away from the data center loading 20,000 images, some far more popular than others,
 * from object storage that answers in about 30 ms. With `cdn`, a CDN 15 ms from the users sits in
 * front, with that size and cacheable share.
 */
export const farImages = (cdn?: { capacityItems: number; cacheableShare: number }) => {
  const users = { ...clients(2000), dataItems: 20_000, writeShare: 0, networkRoundTripMs: 150 };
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
 * Clients sending `rate` requests a second through an API gateway with this rate limit (0: none) to
 * a load balancer and two 4-core servers, which can finish about 3,000 a second together.
 */
export const gatewayInFront = (rate: number, rateLimitPerSecond: number) =>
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
 * A file sync service: devices send 300 metadata requests a second (listing folders, recording new
 * versions) and 400 chunk uploads a second. The 16-core app server spends about 20 ms on either.
 * With `direct`, chunk uploads go straight to object storage instead of through the app server.
 */
export const fileSync = (direct: boolean) =>
  design(
    [
      { ...clients(300), id: "sync", writeShare: 0 },
      { ...clients(400), id: "uploads", writeShare: 0 },
      {
        ...server("api", 16),
        queueCapacity: 200,
        serviceTime: { kind: "lognormal" as const, medianMs: 20, p99Ms: 80 },
      },
      {
        id: "blocks",
        type: "object_storage" as const,
        responseTime: { kind: "lognormal" as const, medianMs: 40, p99Ms: 150 },
      },
    ],
    [edge("sync", "api"), edge("uploads", direct ? "blocks" : "api")],
  );

/**
 * Users whose app gives up after 200 ms and retries twice, sending 1,700 requests a second to one
 * 4-core server that finishes about 1,690 a second, with room for `queueCapacity` waiting requests.
 */
export const timeoutQueue = (queueCapacity: number) =>
  design(
    [
      { ...clients(1700), writeShare: 0, timeoutMs: 200, retries: 2 },
      { ...server("api", 4), queueCapacity },
    ],
    [edge("users", "api")],
  );

/**
 * Map tiles: users 80 ms away request 5,000 tiles a second out of a million, the popular places far
 * more often. Two 16-core tile servers behind a load balancer draw each tile on request in about
 * 40 ms. `origin` decides what the users reach: the load balancer directly, a CDN in front of it, or
 * a CDN in front of object storage holding tiles drawn ahead of time (which is always placed).
 */
export const mapTiles = (origin: "servers" | "cdnServers" | "cdnStorage") => {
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

/**
 * Search suggestions: users 80 ms away send 7,000 requests a second, one per typed character, for 100,000
 * prefixes of which the short ones are asked for far more often. Two 4-core servers hold the trie. The CDN
 * in front of them is always placed; `throughCdn` decides whether the users reach it.
 */
export const suggestions = (throughCdn: boolean) =>
  design(
    [
      {
        ...clients(7000),
        dataItems: 100_000,
        popularitySkew: 1.1,
        writeShare: 0,
        networkRoundTripMs: 80,
        ...at(0, 1),
      },
      {
        id: "cdn",
        type: "cdn" as const,
        edgeRoundTripMs: 15,
        cacheableShare: 1,
        capacityItems: 20_000,
        ttlSeconds: 3600,
        ...at(1, 0),
      },
      { ...loadBalancer(), ...at(2, 1) },
      { ...server("trie-1", 4), ...at(3, 0.5) },
      { ...server("trie-2", 4), ...at(3, 1.5) },
    ],
    [edge("users", throughCdn ? "cdn" : "lb"), edge("cdn", "lb"), edge("lb", "trie-1"), edge("lb", "trie-2")],
  );

/**
 * Three servers reading 20,000 items 4,000 times a second, with a cache that holds half of them, or
 * without one after it was lost, and a database with this many cores.
 */
export const lostCache = (cached: boolean, databaseCores: number) => {
  const ids = ["api-1", "api-2", "api-3"];
  return design(
    [
      { ...clients(4000), dataItems: 20_000, writeShare: 0.02 },
      loadBalancer(),
      ...ids.map((id) => server(id, 6)),
      database(databaseCores),
      ...(cached ? [cache(10_000)] : []),
    ],
    [
      edge("users", "lb"),
      ...ids.flatMap((id) => [edge("lb", id), edge(id, "db"), ...(cached ? [edge(id, "cache")] : [])]),
    ],
  );
};

/**
 * 16 chat messages a second, whose answers take about 5 seconds each, sent to servers with one GPU. A
 * server's 32 cores stand for the 32 answers its GPU writes at once. The third server is always placed;
 * `gpus` says how many of the three the load balancer uses.
 */
export const chatAnswers = (gpus: 2 | 3) => {
  const ids = ["gpu-1", "gpu-2", "gpu-3"];
  return design(
    [
      { ...clients(16), writeShare: 0, ...at(0, 1) },
      { ...loadBalancer("least_connections"), ...at(1, 1) },
      ...ids.map((id, i) => ({
        ...server(id, 32),
        // Never full within a lesson: the step is about waiting without errors.
        queueCapacity: 10_000,
        serviceTime: { kind: "lognormal" as const, medianMs: 4500, p99Ms: 12_000 },
        ...at(2, i),
      })),
    ],
    [edge("users", "lb"), ...ids.slice(0, gpus).map((id) => edge("lb", id))],
  );
};

/**
 * Orders for one busy stock (3,500 a second) and for all the others (2,000 a second) on matching
 * engines of one core each, about 0.17 ms an order. Shared, both go to engine-1; split, the other
 * stocks have engine-2.
 */
export const stockEngines = (split: boolean) => {
  const engine = (id: string) => ({
    id,
    type: "server" as const,
    cores: 1,
    queueCapacity: 1000,
    serviceTime: { kind: "lognormal" as const, medianMs: 0.15, p99Ms: 0.4 },
  });
  const orders = (id: string, requestsPerSecond: number) => ({
    ...clients(requestsPerSecond),
    id,
    writeShare: 0,
  });
  return design(
    [
      orders("busy-stock", 3500),
      orders("other-stocks", 2000),
      engine("engine-1"),
      ...(split ? [engine("engine-2")] : []),
    ],
    [edge("busy-stock", "engine-1"), edge("other-stocks", split ? "engine-2" : "engine-1")],
  );
};

/**
 * Everyone loading the same top-100 list, 2,000 times a second, through two servers. Working the list
 * out takes the 4-core database about 50 ms. A cache sits beside the servers: unconnected unless
 * `cached`, with the given time to live and behaviour on a miss.
 */
export const topList = (
  cached: boolean,
  ttlSeconds = 0,
  onMiss: "every_request_fetches" | "first_request_fetches" = "every_request_fetches",
) => {
  const ids = ["api-1", "api-2"];
  // Saved places, so the cache sits by the servers before anything is connected to it.
  const places: Record<string, [number, number]> = {
    users: [0, 0.5],
    lb: [1, 0.5],
    "api-1": [2, 0],
    "api-2": [2, 1],
    cache: [3, -0.5],
    db: [3, 1],
  };
  const nodes = [
    { ...clients(2000), dataItems: 1, writeShare: 0 },
    loadBalancer(),
    ...ids.map((id) => server(id, 4)),
    { ...cache(10), ttlSeconds, onMiss },
    { ...database(4), readTime: { kind: "lognormal" as const, medianMs: 50, p99Ms: 150 } },
  ].map((node) => ({ ...node, ...at(...places[node.id]!) }));
  return design(nodes, [
    edge("users", "lb"),
    ...ids.flatMap((id) => [edge("lb", id), ...(cached ? [edge(id, "cache")] : []), edge(id, "db")]),
  ]);
};

/**
 * A city's 20,000 drivers each sending their location every 4 seconds, 5,000 updates a second, through
 * two servers to an in-memory location store of 2 cores (about 0.45 ms a write), split into `shards`.
 */
export const driverLocations = (shards: number) => {
  const ids = ["api-1", "api-2"];
  return design(
    [
      { ...clients(5000), id: "drivers", dataItems: 20_000, popularitySkew: 0, writeShare: 1 },
      loadBalancer(),
      ...ids.map((id) => ({
        ...server(id, 4),
        serviceTime: { kind: "lognormal" as const, medianMs: 0.5, p99Ms: 2 },
      })),
      {
        ...database(2),
        id: "locations",
        shards,
        writeTime: { kind: "lognormal" as const, medianMs: 0.4, p99Ms: 1.5 },
      },
    ],
    [edge("drivers", "lb"), ...ids.flatMap((id) => [edge("lb", id), edge(id, "locations")])],
  );
};

/** The crash pair with health checks every second, api-1 in zone a and api-2 in `api2Zone`. */
export const zonedPair = (api2Zone: "a" | "b") => {
  const pair = crashPair("round_robin", 1000);
  return {
    ...pair,
    nodes: pair.nodes.map((node) => {
      const id = (node as { id: string }).id;
      if (id === "api-1") return { ...node, zone: "a" };
      if (id === "api-2") return { ...node, zone: api2Zone };
      return node;
    }),
  };
};

/** Clients sending straight to a serverless function whose work takes about 20 ms, with these settings. */
export const functionApi = (rate: number, settings: object = {}) =>
  design(
    [
      { ...clients(rate), writeShare: 0 },
      {
        id: "api",
        type: "function" as const,
        serviceTime: { kind: "lognormal" as const, medianMs: 20, p99Ms: 80 },
        ...settings,
      },
    ],
    [edge("users", "api")],
  );

/**
 * Orders published as events, 300 a second, to a stream of `partitions` read by three workers of 2 cores;
 * reading an event takes about 9 ms. With `skew`, a few order keys (such as one big customer) are far more
 * common than the rest.
 */
export const messageLog = (partitions: number, skew = 0) => {
  const ids = ["reader-1", "reader-2", "reader-3"];
  return design(
    [
      { ...clients(300), writeShare: 0, dataItems: 10_000, popularitySkew: skew },
      { ...server("api", 4), serviceTime: { kind: "constant" as const, ms: 0.5 } },
      { id: "events", type: "stream" as const, partitions },
      ...ids.map((id) => ({
        id,
        type: "worker" as const,
        cores: 2,
        serviceTime: { kind: "lognormal" as const, medianMs: 8, p99Ms: 25 },
      })),
    ],
    [edge("users", "api"), edge("api", "events"), ...ids.map((id) => edge("events", id))],
  );
};

/** The message log at another rate of events. */
export const messageLogAt = (rate: number, partitions: number) => {
  const log = messageLog(partitions);
  return {
    ...log,
    nodes: log.nodes.map((node) =>
      "requestsPerSecond" in node ? { ...node, requestsPerSecond: rate } : node,
    ),
  };
};

/**
 * 3,000 cart requests a second, 40% of them writes, in a NoSQL database with three copies of each cart. On
 * three machines each does every write and is overloaded; on six each is about 77% busy.
 */
export const cartStore = (settings: Partial<Omit<NosqlDatabaseNode, "id" | "type">> = {}) =>
  design(
    [
      { ...clients(3000), writeShare: 0.4, dataItems: 10_000, popularitySkew: 0.6 },
      { ...server("api", 16), queueCapacity: 500, serviceTime: { kind: "constant" as const, ms: 0.5 } },
      {
        id: "carts",
        type: "nosql_database" as const,
        machines: 6,
        copies: 3,
        cores: 2,
        maxConnections: 200,
        readConsistency: "quorum" as const,
        writeConsistency: "quorum" as const,
        readTime: { kind: "lognormal" as const, medianMs: 1, p99Ms: 5 },
        writeTime: { kind: "lognormal" as const, medianMs: 1, p99Ms: 5 },
        ...settings,
      },
    ],
    [edge("users", "api"), edge("api", "carts")],
  );

/**
 * A shop at `rate` requests a second where 30% of the reads search by words. Without `index` the database
 * answers the searches; with it, a search index the database feeds does.
 */
export const productSearch = (
  index?: Partial<Omit<SearchIndexNode, "id" | "type">>,
  { rate = 400, writeShare = 0.1 } = {},
) =>
  design(
    [
      {
        ...clients(rate),
        writeShare,
        searchShare: 0.3,
        dataItems: 50_000,
        popularitySkew: 0.8,
        ...at(0, 0.5),
      },
      { ...server("api", 8), queueCapacity: 500, ...at(1, 0.5) },
      { ...database(4), id: "products", ...at(2, 0) },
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
              ...at(3, 1),
            },
          ]
        : []),
    ],
    [
      edge("users", "api"),
      edge("api", "products"),
      ...(index ? [edge("api", "search"), edge("products", "search")] : []),
    ],
  );

/**
 * A shop at 900 requests a second, half of what its database can do, while a job loads old orders into the same
 * database: an exporter puts `exported` rows a second in a queue, and loaders with these cores write them.
 */
export const historyLoad = (loaders: number, cores: number, exported = 1000) => {
  const ids = Array.from({ length: loaders }, (_, i) => `loader-${i + 1}`);
  const lognormal = (medianMs: number, p99Ms: number) => ({ kind: "lognormal" as const, medianMs, p99Ms });
  return design(
    [
      { ...clients(900), id: "customers" },
      { ...clients(exported), id: "history", writeShare: 1 },
      { ...server("shop", 4), queueCapacity: 200, serviceTime: lognormal(1, 4) },
      { ...server("exporter", 2), queueCapacity: 200, serviceTime: lognormal(0.5, 2) },
      { ...database(4), readTime: lognormal(1.5, 6), writeTime: lognormal(5, 20) },
      { id: "rows", type: "queue" as const, maxDepth: 100_000 },
      ...ids.map((id) => ({ id, type: "worker" as const, cores, serviceTime: lognormal(2, 8) })),
    ],
    [
      edge("customers", "shop"),
      edge("shop", "db"),
      edge("history", "exporter"),
      edge("exporter", "rows"),
      ...ids.flatMap((id) => [edge("rows", id), edge(id, "db")]),
    ],
  );
};

/**
 * A shop and its reports: 1,200 customers' requests a second, and analysts who run `reports` heavy queries a
 * second and give up after 10 seconds. Both use the shop's database, or with `copy` (its cores) the reports
 * read a copy of it. `shopReadsCopy` gives the copy to the shop instead, and leaves the reports on the original. With `connected: false` the copy is there but nothing uses it.
 */
export const shopWithReports = ({
  cores = 4,
  replicas = 0,
  copy,
  copySettings,
  shopReadsCopy = false,
  connected = true,
  reports = 4,
}: {
  cores?: number;
  replicas?: number;
  copy?: number;
  copySettings?: object;
  shopReadsCopy?: boolean;
  connected?: boolean;
  reports?: number;
} = {}) => {
  const lognormal = (medianMs: number, p99Ms: number) => ({ kind: "lognormal" as const, medianMs, p99Ms });
  const searchTime = lognormal(400, 1500);
  const copied = copy !== undefined && connected;
  return design(
    [
      { ...clients(1200), id: "customers", ...at(0, 0) },
      { ...clients(reports), id: "analysts", writeShare: 0, searchShare: 1, timeoutMs: 10_000, ...at(0, 1) },
      { ...server("shop", 4), queueCapacity: 200, serviceTime: lognormal(1, 4), ...at(1, 0) },
      { ...server("reports", 2), queueCapacity: 200, ...at(1, 1) },
      { ...database(cores), readReplicas: replicas, searchTime, ...at(2, 0) },
      ...(copy !== undefined
        ? [{ ...database(copy), id: "db-reports", searchTime, ...copySettings, ...at(3, 1) }]
        : []),
    ],
    [
      edge("customers", "shop"),
      edge("analysts", "reports"),
      ...(copied ? [edge("db", "db-reports")] : []),
      edge("shop", copied && shopReadsCopy ? "db-reports" : "db"),
      edge("reports", copied && !shopReadsCopy ? "db-reports" : "db"),
    ],
  );
};

/**
 * Events from phones, 10% of them sent late by 4 seconds on average, go through a stream to a worker that
 * counts them in windows of 10 seconds. One takes about 10 ms to count, so a partition is read at about 100 a
 * second. `users` and `stream` name the nodes for the story they are part of.
 */
export const countedInWindows = ({
  rate = 600,
  wait = 0,
  partitions = 8,
  cores = 8,
  workers = 1,
  users = "users",
  stream = "clicks",
}: {
  rate?: number;
  wait?: number;
  partitions?: number;
  cores?: number;
  workers?: number;
  users?: string;
  stream?: string;
} = {}) => {
  const ids = Array.from({ length: workers }, (_, i) => (workers === 1 ? "counter" : `counter-${i + 1}`));
  return design(
    [
      {
        ...clients(rate),
        id: users,
        writeShare: 0,
        popularitySkew: 0,
        lateShare: 0.1,
        lateBySeconds: 4,
      },
      { ...server("api", 4), serviceTime: { kind: "lognormal" as const, medianMs: 1, p99Ms: 4 } },
      { id: stream, type: "stream" as const, partitions },
      ...ids.map((id) => ({
        id,
        type: "worker" as const,
        cores,
        serviceTime: { kind: "lognormal" as const, medianMs: 8, p99Ms: 30 },
        windowSeconds: 10,
        waitForLateSeconds: wait,
      })),
    ],
    [edge(users, "api"), edge("api", stream), ...ids.map((id) => edge(stream, id))],
  );
};

/**
 * 30 dashboards opened a second, each asking a 4-core warehouse one question. Adding up the raw rows takes a core
 * about 400 ms; `searchTime` sets another time, as for reading a table that holds the results.
 */
export const dashboards = (
  searchTime = { kind: "lognormal" as const, medianMs: 400, p99Ms: 1500 },
  cores = 4,
) =>
  design(
    [
      { ...clients(30), id: "analysts", writeShare: 0, searchShare: 1, timeoutMs: 10_000 },
      { ...server("dashboards", 2), queueCapacity: 200 },
      { ...database(cores), id: "warehouse", searchTime },
    ],
    [edge("analysts", "dashboards"), edge("dashboards", "warehouse")],
  );
