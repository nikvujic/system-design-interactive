/**
 * Designs and chart data the lessons share, so each lesson file reads as its steps.
 */
import type { SearchIndexNode } from "@sdi/schema";
import { clients, database, edge, loadBalancer, server } from "../problems/parts";

export const design = (nodes: object[], edges: object[]) => ({ schemaVersion: 2, nodes, edges });

/**
 * A place on the canvas, in columns and rows. For designs with a component nothing sends to yet (or any
 * more), which an automatic layout would move to the far left.
 */
export const at = (column: number, row: number) => ({ position: { x: column * 310, y: row * 180 } });

/** Clients sending straight to one server. */
export const single = (rate: number, cores: number) =>
  design([clients(rate), server("api", cores)], [edge("users", "api")]);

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

/** Clients -> load balancer -> servers. */
export const balanced = (rate: number, servers: object[], algorithm?: "round_robin" | "least_connections") =>
  design(
    [clients(rate), loadBalancer(algorithm), ...servers],
    [edge("users", "lb"), ...servers.map((s) => edge("lb", (s as { id: string }).id))],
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

/** The cache sizes each point of `HIT_RATE_BY_CACHE_SIZE` was measured with, in items. */
export const CACHE_CURVE_SIZES = [1000, 2000, 5000, 10_000, 20_000, 50_000];

/** The traffic each point of `LATENCY_BY_UTILIZATION` was measured at, in requests per second. */
export const LATENCY_CURVE_RATES = [400, 800, 1000, 1200, 1300, 1400, 1450, 1500, 1550, 1600];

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
