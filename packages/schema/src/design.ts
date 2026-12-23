import { z } from "zod";
import { migrateDesign } from "./migrations";
import { TargetSchema } from "./targets";

/** Version of the saved design format. Bumped when the format changes, with a migration. */
export const DESIGN_SCHEMA_VERSION = 2;

/**
 * Node ids appear in links, error messages and random-stream names, so they are kept simple:
 * lower-case letters, digits and dashes, starting with a letter or digit.
 */
export const NodeIdSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,63}$/, "Use lower-case letters, digits and dashes (max 64)");
const NodeId = NodeIdSchema;

const Position = z.object({ x: z.number(), y: z.number() });

/**
 * Field descriptions for forms and help text, attached with `.meta()` and carried into
 * `nodeJsonSchema`. `title` is the label, `description` explains the field in plain words, `unit`
 * is shown next to the value, and `initial` gives starting values when switching between variants.
 */
// A type alias rather than an interface: Zod's `.meta()` accepts any extra keys, which only type
// aliases satisfy.
export type FieldMeta = {
  title?: string;
  description?: string;
  unit?: string;
  initial?: Record<string, number>;
  /** Labels for the choices of a field with a fixed set of values, where the stored value reads badly. */
  choices?: Record<string, string>;
};
const field = (meta: FieldMeta) => meta;

/** How long one request takes on a server. Durations are in milliseconds. */
export const ServiceTimeSchema = z
  .discriminatedUnion("kind", [
    z
      .object({
        kind: z.literal("constant"),
        ms: z
          .number()
          .positive()
          .meta(field({ title: "Time", unit: "ms" })),
      })
      .meta(
        field({
          title: "Fixed",
          description: "Every request takes exactly the same time.",
          initial: { ms: 2 },
        }),
      ),
    z
      .object({
        kind: z.literal("exponential"),
        meanMs: z
          .number()
          .positive()
          .meta(field({ title: "Average", unit: "ms" })),
      })
      .meta(
        field({
          title: "Random (exponential)",
          description: "Mostly short, sometimes much longer. The classic textbook model.",
          initial: { meanMs: 2 },
        }),
      ),
    z
      .object({
        kind: z.literal("lognormal"),
        medianMs: z
          .number()
          .positive()
          .meta(field({ title: "Typical (median)", unit: "ms" })),
        p99Ms: z
          .number()
          .positive()
          .meta(
            field({
              title: "Slowest 1% (p99)",
              unit: "ms",
              description: "99% of requests are faster than this.",
            }),
          ),
      })
      .refine((t) => t.p99Ms >= t.medianMs, {
        message: "p99 must be at least the typical (median) time",
        path: ["p99Ms"],
      })
      .meta(
        field({
          title: "Typical with a slow tail",
          description:
            "Most requests take about the typical time; a few are much slower, as in real services.",
          initial: { medianMs: 2, p99Ms: 8 },
        }),
      ),
  ])
  .meta(
    field({
      title: "Processing time",
      description: "How long one request takes on a core, not counting waiting.",
    }),
  );

const NodeBase = { id: NodeId, position: Position.optional() };

/** Parts of the world that users and regions can be in; `none` leaves the place unsaid. */
export const LOCATIONS = ["none", "north_america", "europe", "asia"] as const;
export type Location = (typeof LOCATIONS)[number];

/** Names of the places, for labels. */
export const LOCATION_LABELS: Record<Location, string> = {
  none: "Not set",
  north_america: "North America",
  europe: "Europe",
  asia: "Asia",
};

/**
 * Round trips across the internet between two places, in milliseconds, by the two places in
 * alphabetical order. Estimates of typical figures; docs/10-accuracy.md compares them with published ones.
 */
const ROUND_TRIPS: Record<string, number> = {
  "asia|asia": 20,
  "europe|europe": 20,
  "north_america|north_america": 20,
  "europe|north_america": 90,
  "asia|north_america": 150,
  "asia|europe": 170,
};

/** The round trip between two places in milliseconds, or `undefined` when either place is not set. */
export function roundTripBetween(a: Location, b: Location): number | undefined {
  if (a === "none" || b === "none") return undefined;
  return ROUND_TRIPS[[a, b].sort().join("|")];
}

/**
 * Where each component runs: its own location when set, else the place of what sends to it when that is
 * a single place (servers behind a load balancer in Europe are in Europe), else not set. Users are not
 * somewhere a component runs, so what only users send to has no place unless it says so.
 */
export function nodePlaces(design: {
  nodes: readonly Node[];
  edges: readonly Edge[];
}): Map<string, Location> {
  const byId = new Map(design.nodes.map((node) => [node.id, node]));
  const places = new Map<string, Location>();
  const visiting = new Set<string>();
  const placeOf = (id: string): Location => {
    const known = places.get(id);
    if (known) return known;
    const node = byId.get(id);
    if (!node) return "none";
    let place: Location = "location" in node && node.type !== "clients" ? node.location : "none";
    // Designs cannot have loops of connections; a draft that does only gets "not set" for some on it.
    if (place === "none" && !visiting.has(id)) {
      visiting.add(id);
      const senders = new Set(
        design.edges
          // Users are not a place, and a database's copy is where it is, not where its primary is.
          .filter(
            (edge) =>
              edge.to === id &&
              byId.get(edge.from)?.type !== "clients" &&
              !(byId.get(edge.from)?.type === "database" && node.type === "database"),
          )
          .map((edge) => placeOf(edge.from)),
      );
      visiting.delete(id);
      if (senders.size === 1) place = [...senders][0]!;
    }
    places.set(id, place);
    return place;
  };
  for (const node of design.nodes) placeOf(node.id);
  return places;
}

/** Where a region's entry runs, for the users' travel to it. */
const RegionLocation = z
  .enum(LOCATIONS)
  .default("none")
  .meta(
    field({
      title: "Location",
      choices: LOCATION_LABELS,
      description:
        "Where this runs. Users with a location of their own travel to it for the round trip between the two places, in place of their network round trip, and a DNS that routes to the nearest region uses it to pick one. Components it sends to are in the same place unless they say otherwise. When what sends to it is in another place, each request travels the round trip between the two.",
    }),
  );

/** A region entry's share of the users a DNS with weighted routing sends, relative to the other regions'. */
const DnsWeight = z
  .number()
  .int()
  .min(0)
  .max(100)
  .default(1)
  .meta(
    field({
      title: "DNS weight",
      description:
        "Only used when a DNS with weighted routing sends users here: this region's share, relative to the weights of the DNS's other regions. 3 here and 1 on the other region send three quarters of the users here. 0 makes it a standby, used only when no region with a weight passes the checks.",
    }),
  );

/** Where a component that servers and workers call runs, for the time their calls travel. */
const CalledLocation = z
  .enum(LOCATIONS)
  .default("none")
  .meta(
    field({
      title: "Location",
      choices: LOCATION_LABELS,
      description:
        "Where this runs. A server or worker in another place waits for the round trip between the two places on every call to it, holding its request open meanwhile. Not set: in the same place as whatever calls it.",
    }),
  );

export const ClientsNodeSchema = z.object({
  ...NodeBase,
  type: z.literal("clients"),
  /** Average request rate, with random (Poisson) arrivals. */
  requestsPerSecond: z
    .number()
    .positive()
    .max(1_000_000)
    .meta(
      field({
        title: "Requests per second",
        unit: "req/s",
        description:
          "Average requests sent by all users together. They arrive at random moments, not evenly.",
      }),
    ),
  /** How many different data items requests ask for. Decides, with the skew, how well a cache works. */
  dataItems: z
    .number()
    .int()
    .min(1)
    .max(1_000_000)
    .default(100_000)
    .meta(
      field({
        title: "Data items",
        unit: "items",
        description:
          "How many different things users ask for, such as products or posts. Only matters with a cache or read replicas.",
      }),
    ),
  /** Zipf exponent of item popularity. */
  popularitySkew: z
    .number()
    .min(0)
    .max(3)
    .default(1)
    .meta(
      field({
        title: "Popularity skew",
        description:
          "0: every item is equally popular. Around 1: a few items get most of the requests, as is common on real sites. Only matters with a cache or read replicas.",
      }),
    ),
  /** Share of requests that change data; the rest read it. */
  writeShare: z
    .number()
    .min(0)
    .max(1)
    .meta(
      field({
        title: "Write share",
        description:
          "Share of requests that change data, from 0 to 1 (0.1 is 10%), such as placing an order. The rest only read. Only matters with a database.",
      }),
    ),
  /** Share of the reads that search by words instead of reading one item. */
  searchShare: z
    .number()
    .min(0)
    .max(1)
    .default(0)
    .meta(
      field({
        title: "Search share",
        description:
          "Share of the reads that search the data by words, from 0 to 1, such as typing in a search box. A search index answers them; without one, the database reads through its rows for each. Caches do not hold their answers. Only matters with a database or a search index.",
      }),
    ),
  /** Time a request spends travelling between the users and the servers and back. */
  networkRoundTripMs: z
    .number()
    .int()
    .min(0)
    .max(1000)
    .default(0)
    .meta(
      field({
        title: "Network round trip",
        unit: "ms",
        description:
          "Time a request spends travelling from the users to the servers' data center and back, added to every request's latency. 0: the users are right next to it. Users in the same country are often 10 to 40 ms away; users on another continent 100 to 250 ms.",
      }),
    ),
  /** How long a user's app waits for an answer before giving up; 0 waits for ever. */
  timeoutMs: z
    .number()
    .int()
    .min(0)
    .max(60_000)
    .default(0)
    .meta(
      field({
        title: "Timeout",
        unit: "ms",
        description:
          "How long the app waits for an answer before giving up and counting the request as failed (and retrying it, with retries). The servers do not know and keep working on it. 0: wait for ever.",
      }),
    ),
  /** How many more times a client sends a request that failed. */
  retries: z
    .number()
    .int()
    .min(0)
    .max(5)
    .default(0)
    .meta(
      field({
        title: "Retries",
        description:
          "How many more times a user's app sends a request that failed, before showing the error. Latency is counted from the first try, and only the last try decides whether the request failed.",
      }),
    ),
  /** The wait before the first retry. */
  retryDelayMs: z
    .number()
    .min(1)
    .max(10_000)
    .default(100)
    .meta(
      field({
        title: "Retry delay",
        unit: "ms",
        description:
          "How long the app waits after a failure before the first retry. Only matters with retries.",
      }),
    ),
  /** How the wait changes from one retry to the next. */
  retryBackoff: z
    .enum(["fixed", "exponential", "exponential_with_jitter"])
    .default("fixed")
    .meta(
      field({
        title: "Backoff",
        description:
          "Fixed: every retry waits the retry delay. Exponential: each wait is twice the one before. Exponential with jitter: each wait is a random time from zero up to that doubled wait, so apps that failed together do not all retry together. Only matters with retries.",
      }),
    ),
  /** Where the users are; with a located region, decides their travel time to it. */
  location: z
    .enum(LOCATIONS)
    .default("none")
    .meta(
      field({
        title: "Location",
        choices: LOCATION_LABELS,
        description:
          "Where these users are. When what they connect to has a location too, their travel time is the round trip between the two places, in place of the network round trip: about 20 ms within one, 90 ms between North America and Europe, 150 ms between North America and Asia and 170 ms between Europe and Asia (initial estimates).",
      }),
    ),
  /** Share of the events that reach the servers some time after they happened. */
  lateShare: z
    .number()
    .min(0)
    .max(1)
    .default(0)
    .meta(
      field({
        title: "Late events",
        description:
          "Share of the events that are sent some time after they happened, from 0 to 1, as from phones that were offline. Only matters with workers that count a stream's events in windows.",
      }),
    ),
  /** How long after they happened those events are sent, on average. */
  lateBySeconds: z
    .number()
    .positive()
    .max(3600)
    .default(10)
    .meta(
      field({
        title: "Late by",
        unit: "s",
        description:
          "How long after they happened the late events are sent, on average. Most are sent sooner and a few much later. Only matters with late events.",
      }),
    ),
});

export const LoadBalancerNodeSchema = z.object({
  ...NodeBase,
  type: z.literal("load_balancer"),
  algorithm: z
    .enum(["round_robin", "least_connections"])
    .default("round_robin")
    .meta(
      field({
        title: "Algorithm",
        description:
          "Round robin: each target gets the next request in turn. Least connections: each request goes to the target with the fewest requests still in progress from this load balancer, so slower or smaller targets get fewer.",
      }),
    ),
  /** How often the load balancer asks each server whether it is up; 0 never asks. */
  healthCheckIntervalMs: z
    .number()
    .int()
    .min(0)
    .max(60_000)
    .default(0)
    .meta(
      field({
        title: "Health check every",
        unit: "ms",
        description:
          "How often the load balancer checks that each server answers. A server that fails enough checks in a row gets no more requests until it passes one again. 0: no health checks, so a crashed server keeps getting its share.",
      }),
    ),
  /** Failed health checks in a row before a server gets no more requests. */
  unhealthyAfter: z
    .number()
    .int()
    .min(1)
    .max(10)
    .default(2)
    .meta(
      field({
        title: "Out after failed checks",
        description:
          "How many health checks in a row a server must fail before the load balancer stops sending to it. One is quickest, but a single slow answer would then take a healthy server out. Only matters with health checks.",
      }),
    ),
  /** Errors in a row from a target before it is taken out for a while (outlier detection); 0 never. */
  ejectAfterErrors: z
    .number()
    .int()
    .min(0)
    .max(20)
    .default(0)
    .meta(
      field({
        title: "Out after errors in a row",
        description:
          "Outlier detection: the load balancer watches the answers to the requests it sends, and a target that answers this many with an error in a row gets no requests for a while. It needs no health checks, and it also catches a server that is up but failing, such as one so slow its queue is full. Errors take a server out only while fewer than half are out, so a fault further down that makes every server fail does not empty the rotation. 0: off.",
      }),
    ),
  /** How long a target taken out by outlier detection stays out. */
  ejectForSeconds: z
    .number()
    .int()
    .min(1)
    .max(300)
    .default(10)
    .meta(
      field({
        title: "Out for",
        unit: "s",
        description:
          "How long a target taken out for errors gets no requests. Then it gets its share again, and goes out again if it is still failing. Only matters when errors take targets out.",
      }),
    ),
  location: RegionLocation,
  dnsWeight: DnsWeight,
});

/**
 * Sends users to a region whose health checks pass: the first in the order of its connections (a primary
 * and backups), or the one nearest the users. Users' devices keep its answer for the time to live, so
 * after a switch some still go to the old region for a while.
 */
export const DnsNodeSchema = z.object({
  ...NodeBase,
  type: z.literal("dns"),
  routing: z
    .enum(["failover", "nearest", "weighted"])
    .default("failover")
    .meta(
      field({
        title: "Routing",
        choices: { failover: "Failover", nearest: "Nearest region", weighted: "Weighted" },
        description:
          "Failover: everyone goes to the first region that passes its checks, in the order of its connections. Nearest region: users go to the passing region closest to them, by the Location of the users and of each region; regions without a location come after the located ones. Weighted: users are shared out among the passing regions by each region's DNS weight.",
      }),
    ),
  healthCheckIntervalMs: z
    .number()
    .int()
    .min(1000)
    .max(300_000)
    .default(10_000)
    .meta(
      field({
        title: "Health check every",
        unit: "ms",
        description:
          "How often it checks that each region answers: that some server behind it is up and taking requests.",
      }),
    ),
  unhealthyAfter: z
    .number()
    .int()
    .min(1)
    .max(10)
    .default(3)
    .meta(
      field({
        title: "Switch after failed checks",
        description: "Failed checks in a row before it sends users to the next region instead.",
      }),
    ),
  ttlSeconds: z
    .number()
    .int()
    .min(0)
    .max(86_400)
    .default(300)
    .meta(
      field({
        title: "Time to live (TTL)",
        unit: "s",
        description:
          "How long users' devices and their providers keep an answer before asking again. After a switch, users with an older answer keep going to the old region until it runs out. Shorter moves them sooner, at the price of more lookups.",
      }),
    ),
});

export const ServerNodeSchema = z.object({
  ...NodeBase,
  type: z.literal("server"),
  cores: z
    .number()
    .int()
    .min(1)
    .max(256)
    .meta(field({ title: "Cores", description: "Requests processed at the same time, one per core." })),
  /** Requests that can wait for a free core; beyond this, new requests are rejected. */
  queueCapacity: z
    .number()
    .int()
    .min(0)
    .max(1_000_000)
    .meta(
      field({
        title: "Queue size",
        unit: "requests",
        description:
          "Requests that can wait for a free core. When the queue is full, new requests are rejected.",
      }),
    ),
  /** Requests it has open at once, worked on or waiting for a node it calls; 0 means no limit. */
  maxInProgress: z
    .number()
    .int()
    .min(0)
    .max(1_000_000)
    .default(0)
    .meta(
      field({
        title: "Max in progress",
        unit: "requests",
        description:
          "Requests it can have open at once: worked on, or waiting for an answer from something it calls. Each one holds a thread or memory, so real servers have such a limit. When it is reached, new requests wait in the queue. 0: no limit.",
      }),
    ),
  serviceTime: ServiceTimeSchema,
  location: RegionLocation,
  dnsWeight: DnsWeight,
  /**
   * The availability zone the server runs in, within its region. It changes nothing in the simulation by
   * itself; a zone outage crashes every server in the zone.
   */
  zone: z
    .enum(["none", "a", "b", "c"])
    .default("none")
    .meta(
      field({
        title: "Zone",
        description:
          "Which availability zone of its region the server runs in: a separate data center with its own power and network, a millisecond or two from the others. A whole zone can fail at once, so servers spread over zones keep running when one goes. None: not chosen, so it runs in zone a, as providers place it by default.",
        choices: { none: "None", a: "Zone a", b: "Zone b", c: "Zone c" },
      }),
    ),
});

/**
 * Identical servers that grow and shrink in number with their load (an auto scaling group). Requests
 * to the group take turns among its servers that are running.
 */
export const ServerGroupNodeSchema = z
  .object({
    ...NodeBase,
    type: z.literal("server_group"),
    cores: ServerNodeSchema.shape.cores.meta(
      field({ title: "Cores per server", description: "Requests each server processes at the same time." }),
    ),
    queueCapacity: ServerNodeSchema.shape.queueCapacity.meta(
      field({
        title: "Queue size per server",
        unit: "requests",
        description:
          "Requests that can wait for a free core on each server. Beyond this, new requests are rejected.",
      }),
    ),
    serviceTime: ServiceTimeSchema,
    minServers: z
      .number()
      .int()
      .min(1)
      .max(100)
      .default(2)
      .meta(field({ title: "Fewest servers", description: "Servers kept running however quiet it is." })),
    maxServers: z
      .number()
      .int()
      .min(1)
      .max(100)
      .default(10)
      .meta(
        field({
          title: "Most servers",
          description: "The limit on servers, however busy it is: a cap on the bill, and on a mistake.",
        }),
      ),
    targetUtilization: z
      .number()
      .min(0.1)
      .max(0.95)
      .default(0.6)
      .meta(
        field({
          title: "Target busy share",
          description:
            "The share of busy cores the group aims for, such as 0.6 for 60%. Every 10 seconds it starts servers when busier than this, and stops one when it would still be below this with one fewer. Lower leaves more room for a sudden rise, at a higher price.",
        }),
      ),
    bootSeconds: z
      .number()
      .min(0)
      .max(600)
      .default(90)
      .meta(
        field({
          title: "Start-up time",
          unit: "s",
          description:
            "How long a new server takes from being started to taking requests: booting the machine and the app. It gets no traffic, and helps nobody, until then.",
        }),
      ),
    location: RegionLocation,
    dnsWeight: DnsWeight,
  })
  .refine((group) => group.minServers <= group.maxServers, {
    message: "The fewest servers cannot be more than the most",
    path: ["maxServers"],
  });

export const DatabaseNodeSchema = z
  .object({
    ...NodeBase,
    type: z.literal("database"),
    cores: z
      .number()
      .int()
      .min(1)
      .max(256)
      .meta(field({ title: "Cores", description: "Queries processed at the same time, one per core." })),
    /** Queries inside the database at once, running or waiting; beyond this, new ones are refused. */
    maxConnections: z
      .number()
      .int()
      .min(1)
      .max(1_000_000)
      .meta(
        field({
          title: "Max connections",
          description:
            "Queries that can be in the database at once, running or waiting for a core. Beyond this, new queries are refused and their requests fail.",
        }),
      ),
    /** Copies that answer reads, kept up to date by asynchronous replication. */
    readReplicas: z
      .number()
      .int()
      .min(0)
      .max(5)
      .default(0)
      .meta(
        field({
          title: "Read replicas",
          description:
            "Copies of the database, each with the same cores and connections, that answer the reads. Writes still go to the main database (the primary), which then copies every change to each replica. Until a replica has applied a change, it returns the old data.",
        }),
      ),
    /** Separate databases that each hold part of the data, chosen by the item a request asks for. */
    shards: z
      .number()
      .int()
      .min(1)
      .max(8)
      .default(1)
      .meta(
        field({
          title: "Shards",
          description:
            "Splits the data across this many databases, each with the cores and connections set here. Every request goes to the one shard that holds its item, so reads and writes are both shared out. A very popular item still lands on a single shard.",
        }),
      ),
    readTime: ServiceTimeSchema.meta(
      field({
        title: "Read time",
        description: "How long one query that reads data takes on a core, not counting waiting.",
      }),
    ),
    writeTime: ServiceTimeSchema.meta(
      field({
        title: "Write time",
        description:
          "How long one query that changes data takes on a core, not counting waiting. Usually longer than a read, because the change must be saved safely to disk.",
      }),
    ),
    searchTime: ServiceTimeSchema.default({ kind: "lognormal", medianMs: 40, p99Ms: 150 }).meta(
      field({
        title: "Search time",
        description:
          "How long searching the data by words takes on a core, not counting waiting. It reads through many rows, so it takes far longer than reading one item. Only matters when users search and no search index answers them.",
      }),
    ),
    /** How long a write keeps the row it changed locked after its work; 0 leaves row locks out. */
    rowLockMs: z
      .number()
      .min(0)
      .max(10_000)
      .default(0)
      .meta(
        field({
          title: "Row stays locked",
          unit: "ms",
          description:
            "How long a write keeps the row it changed locked after its own work, until its transaction is saved. Other writes to the same row wait their turn, each using a connection but no core; reads do not wait. So one row takes only so many writes a second, however large the database is. 0 leaves row locks out of the simulation.",
        }),
      ),
    /** The rows an item's data is split over; each write changes one of them, picked at random. */
    rowsPerItem: z
      .number()
      .int()
      .min(1)
      .max(100)
      .default(1)
      .meta(
        field({
          title: "Rows per item",
          description:
            "Splits what is written about each item, such as its stock, over this many rows. Each write changes one of them at random, so writes to the same item wait for each other less. A reader has to add the rows up to know the total. Only matters when writes lock rows.",
        }),
      ),
    location: CalledLocation,
    /** For a copy of another database: whether that database waits for this copy before answering a write. */
    replication: z
      .enum(["asynchronous", "synchronous"])
      .default("asynchronous")
      .meta(
        field({
          title: "Copying",
          description:
            "Only for a database that copies another, connected from it. Asynchronous: the other database answers a write as soon as it has saved it, and the change reaches this copy after travelling here, so reads here can be out of date for a while. Synchronous: it waits until this copy has the change too, adding the round trip between them to every write, so no confirmed write is missing here if the other database is lost. Writes sent to a copy are passed on to the database it copies.",
        }),
      ),
    /** For a copy of another database: how long that database must be down before this copy replaces it; 0 never. */
    takeOverAfterSeconds: z
      .number()
      .int()
      .min(0)
      .max(600)
      .default(0)
      .meta(
        field({
          title: "Takes over after",
          unit: "s",
          description:
            "Only for a database that copies another. When the database it copies has been down this long, this copy becomes the database for the rest of the run: it saves writes itself, and queries sent to the other database come here instead, across the distance from wherever they start. Changes that had not reached it yet are lost. 0: it never takes over, so writes fail until the other database is back.",
        }),
      ),
  })
  .refine((database) => database.maxConnections >= database.cores, {
    message: "Max connections must be at least the number of cores",
    path: ["maxConnections"],
  })
  .refine((database) => database.shards === 1 || database.readReplicas === 0, {
    message: "A sharded database cannot have read replicas",
    path: ["readReplicas"],
  });

/** How many of an item's copies must answer; `quorum` is more than half of them. */
const CONSISTENCY = ["one", "quorum", "all"] as const;
export type Consistency = (typeof CONSISTENCY)[number];
const CONSISTENCY_LABELS: Record<Consistency, string> = {
  one: "One copy",
  quorum: "A quorum (more than half)",
  all: "All copies",
};

/** How many copies must answer a read or write, of the `copies` there are of each item. */
export function copiesNeeded(consistency: Consistency, copies: number): number {
  return consistency === "one" ? 1 : consistency === "all" ? copies : Math.floor(copies / 2) + 1;
}

/**
 * A NoSQL database (a partitioned, replicated store, like Cassandra or DynamoDB): several equal machines,
 * with each item on a few of them. Reads and writes choose how many copies must answer.
 */
export const NosqlDatabaseNodeSchema = z
  .object({
    ...NodeBase,
    type: z.literal("nosql_database"),
    machines: z
      .number()
      .int()
      .min(1)
      .max(24)
      .default(3)
      .meta(
        field({
          title: "Machines",
          description:
            "Equal machines that share the data out. Each item belongs to a few of them, picked by its key, so more machines carry more reads and more writes. A very popular item still lands on the few that hold it.",
        }),
      ),
    /** Machines that hold each item: the replication factor. */
    copies: z
      .number()
      .int()
      .min(1)
      .max(5)
      .default(3)
      .meta(
        field({
          title: "Copies of each item",
          description:
            "How many machines hold each item. More copies survive more failures and share a popular item's reads, but every write is work for each of them.",
        }),
      ),
    cores: z
      .number()
      .int()
      .min(1)
      .max(256)
      .meta(
        field({
          title: "Cores",
          description: "Reads and writes each machine processes at the same time, one per core.",
        }),
      ),
    maxConnections: z
      .number()
      .int()
      .min(1)
      .max(1_000_000)
      .meta(
        field({
          title: "Max connections",
          description:
            "Reads and writes that can be in one machine at once, running or waiting for a core. Beyond this, the machine refuses new ones.",
        }),
      ),
    readConsistency: z
      .enum(CONSISTENCY)
      .default("quorum")
      .meta(
        field({
          title: "Reads ask",
          choices: CONSISTENCY_LABELS,
          description:
            "How many copies a read asks; it waits for all of them and takes the newest answer. One is the fastest and the least work, but that copy may not have the latest write yet. When reads and writes together ask more copies than there are, a read always meets the latest confirmed write.",
        }),
      ),
    writeConsistency: z
      .enum(CONSISTENCY)
      .default("quorum")
      .meta(
        field({
          title: "Writes wait for",
          choices: CONSISTENCY_LABELS,
          description:
            "Every write goes to all copies; this is how many must have saved it before it is confirmed. Waiting for all makes a write as slow as the slowest copy, and makes it fail while any copy is down.",
        }),
      ),
    readTime: ServiceTimeSchema.meta(
      field({
        title: "Read time",
        description: "How long reading one item takes on one machine's core, not counting waiting.",
      }),
    ),
    writeTime: ServiceTimeSchema.meta(
      field({
        title: "Write time",
        description: "How long saving one item takes on one machine's core, not counting waiting.",
      }),
    ),
    location: CalledLocation,
  })
  .refine((store) => store.maxConnections >= store.cores, {
    message: "Max connections must be at least the number of cores",
    path: ["maxConnections"],
  })
  .refine((store) => store.copies <= store.machines, {
    message: "Each copy of an item needs a machine of its own, so copies cannot exceed machines",
    path: ["copies"],
  });

/**
 * A search index (an inverted index on its own machines, like Elasticsearch): it finds items by their
 * words. The database it is connected from passes it every saved change, which it works in afterwards, so
 * its results can be behind the data.
 */
export const SearchIndexNodeSchema = z
  .object({
    ...NodeBase,
    type: z.literal("search_index"),
    shards: z
      .number()
      .int()
      .min(1)
      .max(12)
      .default(2)
      .meta(
        field({
          title: "Shards",
          description:
            "Parts the index is split into, each on its own machines. A match can be in any of them, so every search asks all shards and waits for the slowest. More shards make each one's part smaller and quicker, and split the changes between them.",
        }),
      ),
    copies: z
      .number()
      .int()
      .min(1)
      .max(5)
      .default(1)
      .meta(
        field({
          title: "Copies of each shard",
          description:
            "Machines that hold each shard. They share its searches, so more copies answer more searches, but each of them works in every change.",
        }),
      ),
    cores: z
      .number()
      .int()
      .min(1)
      .max(256)
      .meta(
        field({
          title: "Cores",
          description: "Searches and changes each machine works on at the same time, one per core.",
        }),
      ),
    maxConnections: z
      .number()
      .int()
      .min(1)
      .max(1_000_000)
      .meta(
        field({
          title: "Max connections",
          description:
            "Searches that can be in one machine at once, running or waiting for a core. Beyond this, the machine refuses new ones. Changes from the database are never refused; they wait.",
        }),
      ),
    searchTime: ServiceTimeSchema.meta(
      field({
        title: "Search time",
        description:
          "How long one search takes one core with the whole index in one shard, not counting waiting. With more shards each does its part of that, and at least a tenth.",
      }),
    ),
    indexTime: ServiceTimeSchema.meta(
      field({
        title: "Time to index a change",
        description:
          "How long working one changed item into the index takes one core, on every copy of its shard.",
      }),
    ),
    location: CalledLocation,
  })
  .refine((index) => index.maxConnections >= index.cores, {
    message: "Max connections must be at least the number of cores",
    path: ["maxConnections"],
  });

export const CacheNodeSchema = z.object({
  ...NodeBase,
  type: z.literal("cache"),
  /** Items the cache can hold; when full, the least recently used one is dropped. */
  capacityItems: z
    .number()
    .int()
    .min(1)
    .max(1_000_000)
    .meta(
      field({
        title: "Size",
        unit: "items",
        description:
          "Data items it can hold. When it is full, the item that was not used for the longest time is dropped.",
      }),
    ),
  /** Lookups inside the cache at once, running or waiting; beyond this, new ones are refused. */
  maxConnections: z
    .number()
    .int()
    .min(1)
    .max(1_000_000)
    .meta(
      field({
        title: "Max connections",
        description:
          "Lookups that can be in the cache at once. They run one at a time; the others wait. Beyond this, new lookups are refused and their requests fail.",
      }),
    ),
  /** How long a stored item stays valid; 0 keeps it until it is dropped to make room. */
  ttlSeconds: z
    .number()
    .int()
    .min(0)
    .max(3600)
    .default(0)
    .meta(
      field({
        title: "Time to live",
        unit: "s",
        description:
          "How long a stored item stays valid. After that, the next lookup misses and the server fetches the item from the database again. 0 keeps items until the cache needs the room.",
      }),
    ),
  /** What servers do when several requests miss the same item at once. */
  onMiss: z
    .enum(["every_request_fetches", "first_request_fetches"])
    .default("every_request_fetches")
    .meta(
      field({
        title: "On a miss",
        description:
          "Every request fetches: each request that misses queries the database itself. First request fetches (request coalescing): on each server, only the first request that misses an item queries the database, and other requests for the same item wait for that answer.",
      }),
    ),
  lookupTime: ServiceTimeSchema.meta(
    field({
      title: "Lookup time",
      description: "How long one lookup takes, not counting waiting.",
    }),
  ),
  location: CalledLocation,
});

/**
 * An event stream (a partitioned log, like Kafka): published events are kept in order in partitions,
 * chosen by each event's key, and the workers reading it share the partitions out among themselves.
 */
export const StreamNodeSchema = z.object({
  ...NodeBase,
  type: z.literal("stream"),
  partitions: z
    .number()
    .int()
    .min(1)
    .max(32)
    .default(4)
    .meta(
      field({
        title: "Partitions",
        description:
          "The parts the stream is split into. Each event goes to the partition its key picks, so events with the same key stay in order. Each partition is read by one worker at a time, one event after another, so the partitions cap how many events are worked on at once: workers beyond them have nothing to read.",
      }),
    ),
});

/**
 * A message queue: servers hand it work to do later, and workers take that work from it, oldest
 * first. Handing work over and taking it are instant; a full queue refuses new work.
 */
export const QueueNodeSchema = z.object({
  ...NodeBase,
  type: z.literal("queue"),
  /** Jobs it can hold waiting for a worker; beyond this, new jobs are refused. */
  maxDepth: z
    .number()
    .int()
    .min(1)
    .max(10_000_000)
    .meta(
      field({
        title: "Max depth",
        unit: "jobs",
        description:
          "Jobs that can wait for a worker. When the queue is full, new jobs are refused, and so are the requests that tried to add them.",
      }),
    ),
  /** How many more times a failed job is tried before it is given up. */
  retries: z
    .number()
    .int()
    .min(0)
    .max(10)
    .default(0)
    .meta(
      field({
        title: "Retries",
        unit: "per job",
        description:
          "How many more times a job is tried after something it called refused or failed it. After that it is given up; real systems keep such jobs in a dead-letter queue. 0: a failed job is lost at once.",
      }),
    ),
  /** The wait before a job's first retry; it doubles for each one after. */
  retryDelayMs: z
    .number()
    .int()
    .min(0)
    .max(60_000)
    .default(1000)
    .meta(
      field({
        title: "First retry after",
        unit: "ms",
        description:
          "How long a failed job waits before its first retry. The wait doubles for each retry after that. Only matters with retries.",
      }),
    ),
});

/**
 * A worker: takes jobs from a queue and does them, one per core at a time. A job keeps its core
 * until it is completely done, including a write to the database, as a worker thread does.
 */
export const WorkerNodeSchema = z.object({
  ...NodeBase,
  type: z.literal("worker"),
  cores: z
    .number()
    .int()
    .min(1)
    .max(256)
    .meta(
      field({
        title: "Cores",
        description: "Jobs done at the same time, one per core. A job holds its core until it is finished.",
      }),
    ),
  serviceTime: ServiceTimeSchema.meta(
    field({
      title: "Job time",
      description:
        "How long one job takes to process, not counting waiting in the queue or for the database.",
    }),
  ),
  /** How often it runs; 0 keeps it always on. */
  runEverySeconds: z
    .number()
    .int()
    .min(0)
    .max(3600)
    .default(0)
    .meta(
      field({
        title: "Run every",
        unit: "s",
        description:
          "Runs as a batch job this often: each run works through what had come by then and stops, and only the time it runs is paid for. 0: always on, taking work as it comes. A run that is due while the last one is still going is left out.",
      }),
    ),
  /** How long its machine takes to start before each run; paid for too. */
  startupSeconds: z
    .number()
    .min(0)
    .max(600)
    .default(30)
    .meta(
      field({
        title: "Startup",
        unit: "s",
        description:
          "How long each run takes to start before it does any work: getting a machine and loading the program. It is paid for like the rest of the run. Only matters when running on a schedule.",
      }),
    ),
  /** The length of the windows of time it counts a stream's events in; 0 counts in none. */
  windowSeconds: z
    .number()
    .int()
    .min(0)
    .max(3600)
    .default(0)
    .meta(
      field({
        title: "Window",
        unit: "s",
        description:
          "Counts a stream's events per window of this length, by when each event happened: 60 gives a count for every minute. 0: no windows. Only matters when reading a stream.",
      }),
    ),
  /** How long after a window's end it waits for late events before its count is published. */
  waitForLateSeconds: z
    .number()
    .min(0)
    .max(3600)
    .default(0)
    .meta(
      field({
        title: "Wait for late events",
        unit: "s",
        description:
          "How long after a window ends its count stays open for events that come late. Then the count is published, and events of that window that come later are dropped. Waiting longer loses fewer events and makes every result later. Only matters with a window.",
      }),
    ),
});

/**
 * A serverless function: the provider runs one instance per request in progress, starts new ones on
 * demand (a cold start), keeps idle ones warm for a while, and bills per request and per second of run
 * time rather than per machine.
 */
export const FunctionNodeSchema = z.object({
  ...NodeBase,
  type: z.literal("function"),
  serviceTime: ServiceTimeSchema.meta(
    field({
      title: "Run time",
      description:
        "How long one request's work takes on a warm instance, not counting a cold start or waiting for the database.",
    }),
  ),
  /** Instances running at once; a request beyond them is refused (throttled). */
  maxConcurrency: z
    .number()
    .int()
    .min(1)
    .max(3000)
    .default(1000)
    .meta(
      field({
        title: "Most at once",
        unit: "instances",
        description:
          "The limit on instances running at the same time, one request each. A request that finds them all busy is refused at once (throttled); nothing waits in a queue.",
      }),
    ),
  coldStartMs: z
    .number()
    .int()
    .min(0)
    .max(10_000)
    .default(500)
    .meta(
      field({
        title: "Cold start",
        unit: "ms",
        description:
          "How long a new instance takes to start before it can run a request: loading the code and setting up connections. A request that finds no idle warm instance waits this long first.",
      }),
    ),
  keepWarmSeconds: z
    .number()
    .int()
    .min(1)
    .max(3600)
    .default(300)
    .meta(
      field({
        title: "Kept warm for",
        unit: "s",
        description:
          "How long the provider keeps an idle instance before shutting it down. A request that arrives while one is idle and warm starts at once.",
      }),
    ),
  alwaysWarm: z
    .number()
    .int()
    .min(0)
    .max(1000)
    .default(0)
    .meta(
      field({
        title: "Always warm",
        unit: "instances",
        description:
          "Instances kept running whether used or not (provisioned concurrency), so the first requests of a rise skip the cold start. They are paid for all the time.",
      }),
    ),
  location: RegionLocation,
});

/**
 * A content delivery network: copies of files kept at edge locations near the users. A request for a
 * file it holds is answered at the edge; anything else travels on to its origin, and the answer is
 * kept for the next request.
 */
export const CdnNodeSchema = z.object({
  ...NodeBase,
  type: z.literal("cdn"),
  /** Time a request spends travelling between the users and the nearest edge location and back. */
  edgeRoundTripMs: z
    .number()
    .int()
    .min(0)
    .max(500)
    .meta(
      field({
        title: "Round trip to the edge",
        unit: "ms",
        description:
          "Time a request spends travelling from the users to the nearest edge location and back. Edges are close to users, so usually 5 to 30 ms. A miss also travels on to the origin, as far as the users' own round trip to it.",
      }),
    ),
  /** Share of data items that are the same for every user, so the edge may keep them. */
  cacheableShare: z
    .number()
    .min(0)
    .max(1)
    .meta(
      field({
        title: "Cacheable share",
        description:
          "Share of the data items that are the same for every user, such as images, videos and scripts, from 0 to 1. The edge can keep only those; pages made for one user, and every write, go to the origin.",
      }),
    ),
  /** Items the edge can hold; when full, the least recently used one is dropped. */
  capacityItems: z
    .number()
    .int()
    .min(1)
    .max(10_000_000)
    .meta(
      field({
        title: "Size",
        unit: "items",
        description:
          "Files the edge can hold. When it is full, the one that was not used for the longest time is dropped.",
      }),
    ),
  /** How long a kept item stays valid; 0 keeps it until it is dropped to make room. */
  ttlSeconds: z
    .number()
    .int()
    .min(0)
    .max(86_400)
    .meta(
      field({
        title: "Time to live",
        unit: "s",
        description:
          "How long the edge keeps a file before asking the origin again. A change at the origin reaches users only after this. 0 keeps files until the edge needs the room.",
      }),
    ),
});

/**
 * An API gateway: the one entry point in front of a system's servers. It can refuse requests above a
 * rate limit, adds a little work of its own to every request (checking who is calling, routing), and
 * passes the rest to its targets in turn.
 */
export const ApiGatewayNodeSchema = z.object({
  ...NodeBase,
  type: z.literal("api_gateway"),
  /** Requests per second it lets through, refilling a token bucket; 0 means no limit. */
  rateLimitPerSecond: z
    .number()
    .int()
    .min(0)
    .max(1_000_000)
    .meta(
      field({
        title: "Rate limit",
        unit: "req/s",
        description:
          "Requests per second it lets through for all users together; the rest are refused at once, before they reach any server. 0: no limit.",
      }),
    ),
  /** Requests it lets through at once after a quiet spell: the token bucket's size. */
  burst: z
    .number()
    .int()
    .min(1)
    .max(1_000_000)
    .meta(
      field({
        title: "Burst",
        unit: "requests",
        description:
          "How many requests can go through in a quick bunch after a quieter moment, above the steady rate (the size of the token bucket). Only matters with a rate limit.",
      }),
    ),
  /** Time it spends on every request, such as checking who is calling; it adds latency but no limit. */
  overheadMs: z
    .number()
    .min(0)
    .max(100)
    .meta(
      field({
        title: "Overhead",
        unit: "ms",
        description:
          "Time the gateway spends on every request, such as checking the caller's key and picking a route. It adds to latency; gateways scale out, so it does not run out of room.",
      }),
    ),
  location: RegionLocation,
  dnsWeight: DnsWeight,
});

/**
 * Object storage: files kept by a managed service with practically unlimited room and throughput,
 * but a slow first byte compared with a database or cache.
 */
export const ObjectStorageNodeSchema = z.object({
  ...NodeBase,
  type: z.literal("object_storage"),
  responseTime: ServiceTimeSchema.meta(
    field({
      title: "Time to first byte",
      description:
        "How long the service takes to start answering a request. It handles any number of requests at once, so nothing ever waits.",
    }),
  ),
});

/**
 * A service run by someone else that servers and workers call over the internet, such as a payment or
 * email provider. It has room for any number of calls but may be slow, refuse calls above an agreed
 * rate, or fail, and nothing in the design can make it faster.
 */
export const ExternalServiceNodeSchema = z.object({
  ...NodeBase,
  type: z.literal("external_service"),
  responseTime: ServiceTimeSchema.meta(
    field({
      title: "Response time",
      description: "How long it takes to answer a call, including the trip there and back.",
    }),
  ),
  /** Calls per second it accepts, with a burst of one second's worth; 0 means no limit. */
  rateLimitPerSecond: z
    .number()
    .int()
    .min(0)
    .max(1_000_000)
    .default(0)
    .meta(
      field({
        title: "Rate limit",
        unit: "calls/s",
        description:
          "Calls per second it accepts from you; it refuses the rest at once, and the work that made them fails. 0: no limit.",
      }),
    ),
  /** Share of accepted calls that end in an error, from 0 to 1. */
  failureShare: z
    .number()
    .min(0)
    .max(1)
    .default(0)
    .meta(
      field({
        title: "Failing calls",
        description:
          "The share of calls it answers with an error, such as 0.05 for one in twenty. Set it to 1 to see what an outage does.",
      }),
    ),
  /** How long callers wait for an answer before they give up and fail; 0 means as long as it takes. */
  timeoutMs: z
    .number()
    .int()
    .min(0)
    .max(600_000)
    .default(0)
    .meta(
      field({
        title: "Callers give up after",
        unit: "ms",
        description:
          "How long your servers and workers wait for an answer, counting the travel there and back when the service is in another place. After that the call counts as failed and they move on; a wait shorter than the round trip still lasts the round trip. 0: they wait as long as it takes.",
      }),
    ),
  /** What a failed, refused or skipped call means for the request or job that made it. */
  onFailure: z
    .enum(["fail_request", "go_without"])
    .default("fail_request")
    .meta(
      field({
        title: "When a call fails",
        description:
          "Fail request: the request or job that made the call fails too, as it must for a payment. Go without: it carries on as if the answer were not needed, such as a page shown without its recommendations.",
      }),
    ),
  /** Calls that must fail in a row before callers stop calling for a while; 0 means they never stop. */
  breakerFailures: z
    .number()
    .int()
    .min(0)
    .max(10_000)
    .default(0)
    .meta(
      field({
        title: "Circuit breaker after",
        unit: "failures in a row",
        description:
          "After this many calls in a row failed or took too long, your servers stop calling for a while, and each call counts as failed at once. Then they let one call through: if it works, they go back to calling. 0: they never stop calling.",
      }),
    ),
  /** How long callers stay away once the breaker opened, before trying one call. */
  breakerOpenMs: z
    .number()
    .int()
    .min(1)
    .max(600_000)
    .default(5000)
    .meta(
      field({
        title: "Breaker stays open for",
        unit: "ms",
        description:
          "How long your servers stay away before they try one call again. Only matters with a circuit breaker.",
      }),
    ),
  location: CalledLocation,
});

export const NodeSchema = z.discriminatedUnion("type", [
  ClientsNodeSchema,
  LoadBalancerNodeSchema,
  ServerNodeSchema,
  ServerGroupNodeSchema,
  DnsNodeSchema,
  DatabaseNodeSchema,
  CacheNodeSchema,
  QueueNodeSchema,
  WorkerNodeSchema,
  CdnNodeSchema,
  ObjectStorageNodeSchema,
  ApiGatewayNodeSchema,
  ExternalServiceNodeSchema,
  FunctionNodeSchema,
  StreamNodeSchema,
  NosqlDatabaseNodeSchema,
  SearchIndexNodeSchema,
]);

/** Which node types each node type can send requests to. */
const SENDS_TO: Record<Node["type"], readonly Node["type"][]> = {
  clients: [
    "load_balancer",
    "server",
    "server_group",
    "function",
    "cdn",
    "object_storage",
    "api_gateway",
    "dns",
  ],
  dns: ["load_balancer", "server", "server_group", "api_gateway"],
  load_balancer: ["load_balancer", "server", "server_group", "function"],
  server: ["cache", "database", "nosql_database", "search_index", "queue", "stream", "external_service"],
  server_group: [
    "cache",
    "database",
    "nosql_database",
    "search_index",
    "queue",
    "stream",
    "external_service",
  ],
  function: ["cache", "database", "nosql_database", "search_index", "queue", "stream", "external_service"],
  database: ["database", "search_index"],
  nosql_database: ["search_index"],
  search_index: [],
  cache: [],
  queue: ["worker"],
  stream: ["worker"],
  worker: ["database", "nosql_database", "external_service"],
  cdn: ["load_balancer", "server", "server_group", "function", "object_storage", "api_gateway"],
  object_storage: [],
  api_gateway: ["load_balancer", "server", "server_group", "function"],
  external_service: [],
};

/** Whether a connection between these node types is allowed. Used by validation and the editor. */
export function canSendTo(from: Node["type"], to: Node["type"]): boolean {
  return SENDS_TO[from].includes(to);
}

const TYPE_NAME: Record<Node["type"], string> = {
  clients: "clients",
  load_balancer: "load balancer",
  server: "server",
  server_group: "server group",
  function: "function",
  dns: "DNS",
  database: "database",
  nosql_database: "NoSQL database",
  search_index: "search index",
  cache: "cache",
  queue: "queue",
  stream: "stream",
  worker: "worker",
  cdn: "CDN",
  object_storage: "object storage",
  api_gateway: "API gateway",
  external_service: "external service",
};

export const EdgeSchema = z.object({ from: NodeId, to: NodeId });

/** A drawn link to or from a planned component, optionally labelled with what travels along it. */
export const LinkSchema = EdgeSchema.extend({ label: z.string().max(40).optional() });

/**
 * Components that can be drawn to plan a design but are not simulated, shown with their own
 * icon and name so a sketch reads like a real architecture.
 */
export const SKETCH_COMPONENTS = [
  "cdn",
  "objectStorage",
  "apiGateway",
  "dns",
  "searchIndex",
  "externalService",
  "mobileApp",
  "dataWarehouse",
  "logging",
  "user",
  "service",
  "dataStore",
] as const;
export type SketchComponent = (typeof SKETCH_COMPONENTS)[number];

/**
 * Something drawn on the canvas only to explain or organize a design: a text note, a labelled
 * boundary around a group of components (such as a region), or a planned component that is not
 * simulated. The simulation ignores annotations and nothing connects to them.
 */
export const AnnotationSchema = z.discriminatedUnion("kind", [
  z.object({ id: NodeId, kind: z.literal("note"), text: z.string().max(1000), position: Position }),
  z.object({
    id: NodeId,
    kind: z.literal("boundary"),
    label: z.string().max(100),
    position: Position,
    size: z.object({ width: z.number().min(60).max(10_000), height: z.number().min(40).max(10_000) }),
  }),
  z.object({
    id: NodeId,
    kind: z.literal("sketch"),
    component: z.enum(SKETCH_COMPONENTS),
    label: z.string().max(60),
    position: Position,
  }),
]);

/**
 * Reports drawn links that do not join a planned component to a component or another planned
 * component. Links are only drawn; connections between components are `edges`.
 */
function checkLinks(
  design: {
    nodes: readonly { id: string }[];
    annotations: readonly Annotation[];
    links: readonly { from: string; to: string }[];
  },
  ctx: z.RefinementCtx,
): void {
  const components = new Set(design.nodes.map((node) => node.id));
  const sketches = new Set(design.annotations.flatMap((a) => (a.kind === "sketch" ? [a.id] : [])));
  design.links.forEach((link, index) => {
    for (const end of ["from", "to"] as const) {
      if (!components.has(link[end]) && !sketches.has(link[end])) {
        ctx.addIssue({
          code: "custom",
          message: `A link can only join components and planned components, not "${link[end]}"`,
          path: ["links", index, end],
        });
      }
    }
    if (link.from === link.to || (!sketches.has(link.from) && !sketches.has(link.to))) {
      ctx.addIssue({
        code: "custom",
        message: "A link joins a planned component to something else; components are joined by connections",
        path: ["links", index],
      });
    }
  });
}

/** Reports annotations whose id a component or an earlier annotation already uses. */
function checkAnnotationIds(
  design: { nodes: readonly { id: string }[]; annotations: readonly { id: string }[] },
  ctx: z.RefinementCtx,
): void {
  const taken = new Set(design.nodes.map((node) => node.id));
  design.annotations.forEach((annotation, index) => {
    if (taken.has(annotation.id)) {
      ctx.addIssue({
        code: "custom",
        message: `Duplicate id "${annotation.id}"`,
        path: ["annotations", index, "id"],
      });
    }
    taken.add(annotation.id);
  });
}

/**
 * A design that is still being edited: every field is valid, node ids are unique and every
 * connection joins two existing nodes, but it may not run yet (for example a load balancer with
 * nothing to send to, or no nodes at all). Used for autosave and import; `DesignSchema` decides
 * whether it can run.
 */
export const DraftDesignSchema = z
  .object({
    schemaVersion: z.literal(DESIGN_SCHEMA_VERSION),
    nodes: z.array(NodeSchema),
    edges: z.array(EdgeSchema),
    annotations: z.array(AnnotationSchema).default([]),
    /** Drawn arrows to and from planned components; the simulation ignores them. */
    links: z.array(LinkSchema).default([]),
    /** Targets the design's author set for it, which the Sandbox can check it against, as a problem does. */
    targets: z.array(TargetSchema).optional(),
  })
  .superRefine((design, ctx) => {
    checkAnnotationIds(design, ctx);
    checkLinks(design, ctx);
    const ids = new Set<string>();
    design.nodes.forEach((node, index) => {
      if (ids.has(node.id)) {
        ctx.addIssue({
          code: "custom",
          message: `Duplicate node id "${node.id}"`,
          path: ["nodes", index, "id"],
        });
      }
      ids.add(node.id);
    });
    design.edges.forEach((edge, index) => {
      for (const end of ["from", "to"] as const) {
        if (!ids.has(edge[end])) {
          ctx.addIssue({
            code: "custom",
            message: `Unknown node "${edge[end]}"`,
            path: ["edges", index, end],
          });
        }
      }
    });
  });

/**
 * A saved design: components and the connections between them.
 *
 * Besides each field's own rules, the design as a whole must make sense as a graph (checked in
 * `superRefine` below). The rules reflect what the engine can run today: clients send to exactly
 * one node, load balancers spread traffic over one or more nodes, servers may call one database
 * (with one cache to check first), and databases and caches are endpoints.
 */
export const DesignSchema = z
  .object({
    schemaVersion: z.literal(DESIGN_SCHEMA_VERSION),
    // No `.min(1)`: the rule that a design needs a clients node already explains an empty design.
    nodes: z.array(NodeSchema),
    edges: z.array(EdgeSchema),
    annotations: z.array(AnnotationSchema).default([]),
    /** Drawn arrows to and from planned components; the simulation ignores them. */
    links: z.array(LinkSchema).default([]),
    /** Targets the design's author set for it, which the Sandbox can check it against, as a problem does. */
    targets: z.array(TargetSchema).optional(),
  })
  .superRefine((design, ctx) => {
    checkAnnotationIds(design, ctx);
    checkLinks(design, ctx);
    const byId = new Map<string, Node>();
    design.nodes.forEach((node, index) => {
      if (byId.has(node.id)) {
        ctx.addIssue({
          code: "custom",
          message: `Duplicate node id "${node.id}"`,
          path: ["nodes", index, "id"],
        });
      }
      byId.set(node.id, node);
    });

    const outgoing = new Map<string, number>();
    const callsTo = (id: string, type: Node["type"]) =>
      design.edges.filter((edge) => edge.from === id && byId.get(edge.to)?.type === type).length;
    /** Databases of either kind a component calls: it keeps its data in one of them. */
    const databasesOf = (id: string) => callsTo(id, "database") + callsTo(id, "nosql_database");
    /** Every node that a search can arrive at or pass through. */
    const searched = reachedFrom(
      design,
      design.nodes.flatMap((node) => (node.type === "clients" && node.searchShare > 0 ? [node.id] : [])),
    );
    const seenEdges = new Set<string>();
    design.edges.forEach((edge, index) => {
      const path = ["edges", index];
      const from = byId.get(edge.from);
      const to = byId.get(edge.to);
      if (!from)
        ctx.addIssue({ code: "custom", message: `Unknown node "${edge.from}"`, path: [...path, "from"] });
      if (!to) ctx.addIssue({ code: "custom", message: `Unknown node "${edge.to}"`, path: [...path, "to"] });
      if (edge.from === edge.to)
        ctx.addIssue({ code: "custom", message: "A node cannot connect to itself", path });
      const key = `${edge.from}->${edge.to}`;
      if (seenEdges.has(key)) ctx.addIssue({ code: "custom", message: `Duplicate connection ${key}`, path });
      seenEdges.add(key);
      if (to?.type === "clients") {
        ctx.addIssue({
          code: "custom",
          message: "Clients only send traffic; nothing can connect to them",
          path,
        });
      } else if (from && to && from !== to && !canSendTo(from.type, to.type)) {
        const name = `${TYPE_NAME[from.type]} "${from.id}"`;
        ctx.addIssue({
          code: "custom",
          message: `${name[0]!.toUpperCase()}${name.slice(1)} cannot connect to ${TYPE_NAME[to.type]} "${to.id}"`,
          path,
        });
      }
      outgoing.set(edge.from, (outgoing.get(edge.from) ?? 0) + 1);
    });

    if (!design.nodes.some((node) => node.type === "clients")) {
      ctx.addIssue({ code: "custom", message: "A design needs at least one clients node", path: ["nodes"] });
    }
    design.nodes.forEach((node, index) => {
      const count = outgoing.get(node.id) ?? 0;
      const path = ["nodes", index];
      if (node.type === "clients" && count !== 1) {
        ctx.addIssue({
          code: "custom",
          message: `Clients "${node.id}" must connect to exactly one node`,
          path,
        });
      }
      if (node.type === "api_gateway" && count === 0) {
        ctx.addIssue({
          code: "custom",
          message: `API gateway "${node.id}" must connect to at least one load balancer or server`,
          path,
        });
      }
      if (node.type === "load_balancer" && count === 0) {
        ctx.addIssue({
          code: "custom",
          message: `Load balancer "${node.id}" must connect to at least one node`,
          path,
        });
      }
      if (node.type === "dns" && count === 0) {
        ctx.addIssue({
          code: "custom",
          message: `DNS "${node.id}" must connect to at least one region's entry, such as a load balancer`,
          path,
        });
      }
      if (node.type === "cdn" && count !== 1) {
        ctx.addIssue({
          code: "custom",
          message: `CDN "${node.id}" must connect to exactly one origin, where it fetches what it does not hold`,
          path,
        });
      }
      if (node.type === "database") {
        const primaries = design.edges.filter(
          (edge) => edge.to === node.id && byId.get(edge.from)?.type === "database",
        ).length;
        const copies = callsTo(node.id, "database");
        if (primaries > 1) {
          ctx.addIssue({
            code: "custom",
            message: `Database "${node.id}" can be a copy of only one database`,
            path,
          });
        }
        if (primaries > 0 && (node.readReplicas > 0 || node.shards > 1 || copies > 0)) {
          ctx.addIssue({
            code: "custom",
            message: `Database "${node.id}" is a copy of another, so it cannot have read replicas, shards or copies of its own yet`,
            path,
          });
        }
        const takers = design.edges.filter((edge) => {
          const copy = edge.from === node.id ? byId.get(edge.to) : undefined;
          return copy?.type === "database" && copy.takeOverAfterSeconds > 0;
        }).length;
        if (takers > 0 && copies > 1) {
          ctx.addIssue({
            code: "custom",
            message: `Database "${node.id}" has a copy that can take over, so it cannot have other copies yet`,
            path,
          });
        }
        if ((primaries > 0 || takers > 0) && callsTo(node.id, "search_index") > 0) {
          ctx.addIssue({
            code: "custom",
            message: `Database "${node.id}" is a copy or has one that can take over, so it cannot feed a search index`,
            path,
          });
        }
        if (copies > 0 && node.shards > 1) {
          ctx.addIssue({
            code: "custom",
            message: `Database "${node.id}" is sharded, so it cannot have copies yet`,
            path,
          });
        }
      }
      if (node.type === "database" || node.type === "nosql_database") {
        if (callsTo(node.id, "search_index") > 1) {
          ctx.addIssue({
            code: "custom",
            message: `"${node.id}" can feed only one search index`,
            path,
          });
        }
      }
      if (node.type === "search_index") {
        const feeds = design.edges.filter((edge) => {
          const type = byId.get(edge.from)?.type;
          return edge.to === node.id && (type === "database" || type === "nosql_database");
        }).length;
        if (feeds !== 1) {
          ctx.addIssue({
            code: "custom",
            message: `Search index "${node.id}" needs exactly one database connected to it, which passes it the changes`,
            path,
          });
        }
      }
      if (node.type === "queue" && count === 0) {
        ctx.addIssue({
          code: "custom",
          message: `Queue "${node.id}" needs at least one worker to take its jobs`,
          path,
        });
      }
      if (node.type === "stream" && count === 0) {
        ctx.addIssue({
          code: "custom",
          message: `Stream "${node.id}" needs at least one worker to read its events`,
          path,
        });
      }
      if (node.type === "worker") {
        const sources = design.edges.filter((edge) => {
          const type = design.nodes.find((n) => n.id === edge.from)?.type;
          return edge.to === node.id && (type === "queue" || type === "stream");
        }).length;
        if (sources === 0) {
          ctx.addIssue({
            code: "custom",
            message: `Worker "${node.id}" needs a queue or a stream to take work from`,
            path,
          });
        }
        if (sources > 1) {
          ctx.addIssue({
            code: "custom",
            message: `Worker "${node.id}" can take work from only one queue or stream`,
            path,
          });
        }
        if (databasesOf(node.id) > 1) {
          ctx.addIssue({
            code: "custom",
            message: `Worker "${node.id}" can connect to only one database`,
            path,
          });
        }
        if (callsTo(node.id, "external_service") > 1) {
          ctx.addIssue({
            code: "custom",
            message: `Worker "${node.id}" can connect to only one external service`,
            path,
          });
        }
      }
      if (node.type === "server" || node.type === "server_group" || node.type === "function") {
        if (callsTo(node.id, "queue") > 0 && callsTo(node.id, "stream") > 0) {
          ctx.addIssue({
            code: "custom",
            message: `"${node.id}" can hand its work to a queue or a stream, not both`,
            path,
          });
        }
        const databases = databasesOf(node.id);
        const caches = callsTo(node.id, "cache");
        for (const [type, calls] of [
          ["database", databases],
          ["cache", caches],
          ["search index", callsTo(node.id, "search_index")],
          ["queue", callsTo(node.id, "queue")],
          ["stream", callsTo(node.id, "stream")],
          ["external service", callsTo(node.id, "external_service")],
        ] as const) {
          if (calls > 1) {
            ctx.addIssue({
              code: "custom",
              message: `${{ server: "Server", server_group: "Server group", function: "Function" }[node.type]} "${node.id}" can connect to only one ${type}`,
              path,
            });
          }
        }
        const store = design.edges
          .filter((edge) => edge.from === node.id)
          .map((edge) => byId.get(edge.to))
          .find((to) => to?.type === "nosql_database" || (to?.type === "database" && to.shards > 1));
        if (searched.has(node.id) && store && callsTo(node.id, "search_index") === 0) {
          ctx.addIssue({
            code: "custom",
            message: `"${store.id}" finds items only by their key, so "${node.id}" needs a search index to answer its users' searches`,
            path,
          });
        }
        if (caches > 0 && databases === 0) {
          ctx.addIssue({
            code: "custom",
            message: `Server "${node.id}" uses a cache but no database; connect it to the database that has the data the cache is missing`,
            path,
          });
        }
      }
    });

    const cycle = findCycle(design.nodes, design.edges);
    if (cycle) {
      ctx.addIssue({
        code: "custom",
        message: `Connections form a loop (${cycle.join(" -> ")}); requests would circle forever`,
        path: ["edges"],
      });
    }
  });

/** The ids reached from these nodes along the design's connections, themselves included. */
export function reachedFrom(
  design: { edges: readonly { from: string; to: string }[] },
  start: readonly string[],
): Set<string> {
  const reached = new Set(start);
  const pending = [...start];
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    for (const edge of design.edges) {
      if (edge.from === id && !reached.has(edge.to)) {
        reached.add(edge.to);
        pending.push(edge.to);
      }
    }
  }
  return reached;
}

/** Returns the node ids of one loop in the graph, or `undefined` if there is none. */
function findCycle(
  nodes: ReadonlyArray<{ id: string }>,
  edges: ReadonlyArray<{ from: string; to: string }>,
): string[] | undefined {
  const next = new Map<string, string[]>();
  for (const edge of edges) next.set(edge.from, [...(next.get(edge.from) ?? []), edge.to]);

  const state = new Map<string, "visiting" | "done">();
  const stack: string[] = [];
  const visit = (id: string): string[] | undefined => {
    if (state.get(id) === "done") return undefined;
    if (state.get(id) === "visiting") return [...stack.slice(stack.indexOf(id)), id];
    state.set(id, "visiting");
    stack.push(id);
    for (const target of next.get(id) ?? []) {
      const found = visit(target);
      if (found) return found;
    }
    stack.pop();
    state.set(id, "done");
    return undefined;
  };
  for (const node of nodes) {
    const found = visit(node.id);
    if (found) return found;
  }
  return undefined;
}

export type ServiceTimeSpec = z.infer<typeof ServiceTimeSchema>;
export type ClientsNode = z.infer<typeof ClientsNodeSchema>;
export type LoadBalancerNode = z.infer<typeof LoadBalancerNodeSchema>;
export type ServerNode = z.infer<typeof ServerNodeSchema>;
export type ServerGroupNode = z.infer<typeof ServerGroupNodeSchema>;
export type DnsNode = z.infer<typeof DnsNodeSchema>;
export type DatabaseNode = z.infer<typeof DatabaseNodeSchema>;
export type NosqlDatabaseNode = z.infer<typeof NosqlDatabaseNodeSchema>;
export type SearchIndexNode = z.infer<typeof SearchIndexNodeSchema>;
export type CacheNode = z.infer<typeof CacheNodeSchema>;
export type QueueNode = z.infer<typeof QueueNodeSchema>;
export type WorkerNode = z.infer<typeof WorkerNodeSchema>;
export type CdnNode = z.infer<typeof CdnNodeSchema>;
export type ObjectStorageNode = z.infer<typeof ObjectStorageNodeSchema>;
export type ApiGatewayNode = z.infer<typeof ApiGatewayNodeSchema>;
export type ExternalServiceNode = z.infer<typeof ExternalServiceNodeSchema>;
export type Node = z.infer<typeof NodeSchema>;
export type Annotation = z.infer<typeof AnnotationSchema>;
export type Edge = z.infer<typeof EdgeSchema>;
export type Design = z.infer<typeof DesignSchema>;

export type ParseResult = { ok: true; design: Design } | { ok: false; errors: string[] };

/**
 * Validates untrusted input as a design that may still be incomplete (see `DraftDesignSchema`):
 * a saved draft or an imported file. Designs saved in an older format are upgraded first. Errors have the same form as `parseDesign`'s.
 */
export function parseDraftDesign(input: unknown): ParseResult {
  const result = DraftDesignSchema.safeParse(migrateDesign(input, DESIGN_SCHEMA_VERSION));
  if (result.success) return { ok: true, design: result.data };
  return {
    ok: false,
    errors: result.error.issues.map((issue) => `${formatPath(issue.path)}: ${issue.message}`),
  };
}

/**
 * Validates untrusted input (a loaded file, an import, a pasted link) as a design that can run.
 * Designs saved in an older format are upgraded first.
 * Errors are readable one-liners with the location, e.g. `nodes[2].cores: Too small: ...`.
 * Every field-level problem is reported at once. Graph rules (connections, loops) are checked only
 * once every field is valid, so a design with both kinds of problems reports them in two rounds.
 */
export function parseDesign(input: unknown): ParseResult {
  const result = DesignSchema.safeParse(migrateDesign(input, DESIGN_SCHEMA_VERSION));
  if (result.success) return { ok: true, design: result.data };
  return {
    ok: false,
    errors: result.error.issues.map((issue) => `${formatPath(issue.path)}: ${issue.message}`),
  };
}

/** An error location such as `nodes[2].serviceTime.p99Ms`; `whole` names the top level. */
export function formatPath(path: readonly PropertyKey[], whole = "(design)"): string {
  if (path.length === 0) return whole;
  return path
    .map((part, i) => (typeof part === "number" ? `[${part}]` : `${i === 0 ? "" : "."}${String(part)}`))
    .join("");
}

/** The JSON Schema of one node type's fields, with their `FieldMeta`, for generating forms. */
export function nodeJsonSchema(type: Node["type"]): JsonSchema {
  const schema = {
    clients: ClientsNodeSchema,
    load_balancer: LoadBalancerNodeSchema,
    server: ServerNodeSchema,
    server_group: ServerGroupNodeSchema,
    function: FunctionNodeSchema,
    stream: StreamNodeSchema,
    dns: DnsNodeSchema,
    database: DatabaseNodeSchema,
    nosql_database: NosqlDatabaseNodeSchema,
    search_index: SearchIndexNodeSchema,
    cache: CacheNodeSchema,
    queue: QueueNodeSchema,
    worker: WorkerNodeSchema,
    cdn: CdnNodeSchema,
    object_storage: ObjectStorageNodeSchema,
    api_gateway: ApiGatewayNodeSchema,
    external_service: ExternalServiceNodeSchema,
  }[type];
  return z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as JsonSchema;
}

/** The parts of JSON Schema that `nodeJsonSchema` produces and forms read. */
export interface JsonSchema extends FieldMeta {
  type?: string;
  const?: string | number;
  enum?: string[];
  default?: unknown;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  oneOf?: JsonSchema[];
}
