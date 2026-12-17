import { type Lesson, LessonSchema } from "@sdi/schema";
import { clients, database, edge, loadBalancer, server } from "../problems/parts";

const design = (nodes: object[], edges: object[]) => ({ schemaVersion: 2, nodes, edges });

/** Clients sending straight to one server. */
const single = (rate: number, cores: number) =>
  design([clients(rate), server("api", cores)], [edge("users", "api")]);

/** Clients sending straight to one 4-core server with a queue of this size. */
const queued = (rate: number, queueCapacity: number) =>
  design([clients(rate), { ...server("api", 4), queueCapacity }], [edge("users", "api")]);

/** 3,000 requests per second through three servers to a 4-core database allowing this many queries at once. */
const limitedDatabase = (maxConnections: number) => {
  const ids = ["api-1", "api-2", "api-3"];
  return design(
    [clients(3000), loadBalancer(), ...ids.map((id) => server(id, 4)), { ...database(4), maxConnections }],
    [edge("users", "lb"), ...ids.flatMap((id) => [edge("lb", id), edge(id, "db")])],
  );
};

/** Photo uploads resized inside the request: one 4-core server doing about 40 ms of work each. */
const slowInRequest = (rate: number) =>
  design(
    [
      clients(rate),
      { ...server("api", 4), serviceTime: { kind: "lognormal" as const, medianMs: 40, p99Ms: 160 } },
    ],
    [edge("users", "api")],
  );

/**
 * The same uploads with the resizing handed to 4-core workers through a queue; the server keeps
 * only its 2 ms. Without `connected`, the queue and the first worker are placed but not connected.
 */
const handedOff = (rate: number, workers: number, connected = true) => {
  const ids = Array.from({ length: workers }, (_, i) => `worker-${i + 1}`);
  return design(
    [
      clients(rate),
      server("api", 4),
      { id: "jobs", type: "queue" as const, maxDepth: 100_000 },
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
const urlShortener = (cacheItems?: number) => {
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
const balanced = (rate: number, servers: object[], algorithm?: "round_robin" | "least_connections") =>
  design(
    [clients(rate), loadBalancer(algorithm), ...servers],
    [edge("users", "lb"), ...servers.map((s) => edge("lb", (s as { id: string }).id))],
  );

const cache = (capacityItems: number) => ({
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
const sharedDatabase = (options: {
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

/** The shared database with a cache of this size that every server uses. */
const cachedDatabase = (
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
const HIT_RATE_BY_CACHE_SIZE = {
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

const withCache = sharedDatabase({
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
const LATENCY_BY_UTILIZATION = {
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
 * The first lessons, from what a request is to read replicas. Each assumes readers know what a server
 * and a database are, and defines everything built on them. The numbers in the text were measured in
 * the simulator; the content tests check every task can be completed and is not already done.
 */
export const FOUNDATION_LESSONS: Lesson[] = [
  {
    id: "lesson-00-first-design",
    title: "Your first design",
    level: 1,
    summary: "How to put components on the canvas, connect them and run the simulation.",
    concepts: ["components", "connections", "simulation"],
    unlockedComponents: ["clients", "server"],
    startingDesign: design([], []),
    steps: [
      {
        title: "An empty canvas",
        body: `A design is built from **components**, the boxes on the canvas, joined by **connections** that show where requests go. The simulation then sends traffic through the design and measures what happens.

Start with the people using your app. The **Clients** component stands for all of them together.`,
        task: {
          instruction:
            "Drag Clients from the list on the left onto the canvas. Clicking it in the list works too.",
          done: { kind: "node", type: "clients" },
          feedback: `The clients send 1,000 [[rps|requests per second]] to begin with. The traffic slider under the canvas changes that, even while the simulation runs.`,
          example: design([clients(1000)], []),
        },
      },
      {
        title: "Something to answer",
        body: `Requests need something to answer them. A **server** is a machine that runs your app's code: it takes a [[request]], works on it, and sends back the answer.`,
        task: {
          instruction: "Add a Server the same way.",
          done: { kind: "node", type: "server" },
          feedback: `The server has 4 [[core|cores]]. Its card will show how busy it is once traffic reaches it, but nothing does yet: the two are not connected.`,
          example: design([clients(1000), server("api", 4)], []),
        },
      },
      {
        title: "Connect them",
        body: `A connection shows where requests go. Each component has a small handle on its right edge, for what it sends, and one on its left edge, for what it receives.`,
        task: {
          instruction:
            "Drag from the handle on the right edge of the clients to the left edge of the server.",
          done: {
            kind: "all",
            conditions: [{ kind: "connection", from: "clients", to: "server" }, { kind: "runs" }],
          },
          feedback: `The design is complete, so the warning that it cannot run is gone. Selecting a connection shows what travels along it, and Delete or Backspace removes it.`,
          example: single(1000, 4),
        },
      },
      {
        title: "Run it",
        body: `The controls under the canvas start and pause the simulation. Simulated time passes at real speed to begin with; the speed menu makes it faster.`,
        task: {
          instruction: "Press play (or the Space key) and let it run for a few seconds.",
          done: { kind: "runFor", seconds: 3 },
          feedback: `The tiles under the canvas show results for the whole design: how long requests take, how many fail, how many are answered each second, and what the machines would cost a month. Select the server to see its own numbers in the Inspect tab. The next lesson explains what they mean.`,
        },
      },
    ],
  },
  {
    id: "lesson-01-capacity",
    title: "Requests, servers and capacity",
    level: 1,
    summary: "What a server's capacity is, what happens near it, and what happens past it.",
    concepts: ["requests", "capacity", "utilization", "queues"],
    unlockedComponents: ["clients", "server"],
    startingDesign: single(1000, 4),
    steps: [
      {
        title: "Users send requests",
        body: `On the canvas, **users** stands for everyone using your app. Each time someone loads a page or taps a button, their device sends a [[request]] to your server. Together they send 1,000 [[rps|requests per second]].

The server answers each request with its [[core|cores]]. It has 4, so it can work on 4 requests at the same moment; a request takes about 2 milliseconds, though a few take much longer.`,
        task: {
          instruction: "Press play (or the Space key) and let the simulation run for a few seconds.",
          done: { kind: "runFor", seconds: 3 },
          feedback: `The dashes moving along the connection are requests on their way. The numbers on the server show how many it finished per second and how busy it is: about 60% at this traffic.`,
        },
      },
      {
        title: "How busy is busy?",
        body: `The bar on the server is its [[utilization]]: the share of time its cores are working. At 60% there is usually a free core when a request arrives.

The more traffic, the busier the server gets. In this app a component is marked **Busy** from 70% and **Saturated** from 90%.`,
        task: {
          instruction: "Drag the traffic slider under the canvas up until the server shows Busy.",
          done: { kind: "nodeMetric", type: "server", metric: "utilization", above: 0.7 },
          feedback: `Busy means requests now often find every core taken and have to wait. Nothing fails yet, but some answers come back later than before.`,
          example: single(1300, 4),
        },
      },
      {
        title: "Past the limit",
        body: `Every server has a [[capacity]]: the most requests per second it can finish. For this one it is about 1,670, set by its 4 cores and how long requests take.

Requests that arrive while every core is busy wait in the server's [[queue]]. If they keep arriving faster than the server can finish them, the queue fills up.`,
        task: {
          instruction: "Push the traffic well past 1,700 requests per second and watch the error rate tile.",
          done: { kind: "metric", metric: "errorRate", above: 0.01 },
          feedback: `Once the queue is full, the server has nowhere to put new requests, so it turns them away and they fail. That is what the [[errorRate|error rate]] counts. Notice the server still finishes as many requests as it can; the rest are simply lost.`,
          example: single(2500, 4),
        },
      },
      {
        title: "More cores",
        body: `The simplest fix is a bigger machine: more cores means more requests at once, so more capacity. This is called [[scalingUp|scaling up]].`,
        task: {
          instruction:
            "Select the server and give it more cores (the toolbar above it has a + button) until the errors stop.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "server", field: "cores", atLeast: 6 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `With enough cores, the server can finish requests as fast as they arrive, so its queue stays short and nothing is turned away. The cost tile went up too: capacity costs money, which is the trade-off behind most of system design.`,
          example: single(2500, 8),
        },
      },
    ],
  },
  {
    id: "lesson-02-latency",
    title: "Latency and percentiles",
    level: 1,
    summary: "How to measure how long requests take, and why the slowest ones matter most.",
    concepts: ["latency", "percentiles", "queueing"],
    unlockedComponents: ["clients", "server"],
    startingDesign: single(1000, 4),
    steps: [
      {
        title: "How long a request takes",
        body: `[[latency|Latency]] is how long one request takes, from the moment it is sent until its answer arrives. It is the time the server spends working on it plus any time it waits in a queue first.

Requests do not all take the same time, so one average hides a lot. Instead we use [[percentile|percentiles]]: the [[p50]] is the time half of requests stay under, and the [[p99]] the time 99 of every 100 stay under.`,
        task: {
          instruction:
            "Press play and look at the Latency p99 tile under the canvas, and the p50 written below it.",
          done: { kind: "runFor", seconds: 5 },
          feedback: `The p50 is around 2 ms: a typical request. The p99 is several times higher, around 9 ms, because a few requests are naturally slow. The p99 describes what your unluckiest users experience, so it is the number most targets are set on.`,
        },
      },
      {
        title: "Waiting makes it worse",
        body: `When the server is busy, some requests arrive while every core is taken and wait. Waiting adds to their latency. The busier the server, the more requests wait, and for longer.`,
        task: {
          instruction:
            "Raise the traffic until the p99 is above 12 ms, but stop before the error rate climbs above 1%.",
          done: {
            kind: "all",
            conditions: [
              { kind: "metric", metric: "latencyP99Ms", above: 12 },
              { kind: "metric", metric: "errorRate", below: 0.01 },
            ],
          },
          feedback: `Look at how busy the server is: around 90%. Nothing fails, and the typical request is still quick, but the slowest requests now spend more time waiting than being processed. Latency starts to climb well before a server is full.`,
          example: single(1550, 4),
        },
      },
      {
        title: "Headroom",
        body: `To keep the slowest requests fast, a server needs room to spare, or **headroom**, so that a burst of requests rarely finds every core busy. Many teams aim to keep servers well below full during normal traffic.

The chart shows why. Up to about 60% busy, the p99 barely moves. After that it climbs faster and faster: it doubles between 60% and 87%, and doubles again before 96%.`,
        figure: LATENCY_BY_UTILIZATION,
        task: {
          instruction: "Without lowering the traffic, add cores until the p99 is below 10 ms again.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "server", field: "cores", atLeast: 5 },
              { kind: "metric", metric: "latencyP99Ms", below: 10 },
            ],
          },
          feedback: `With more cores the server is about 60% busy, so requests rarely wait and the p99 drops back to what processing alone takes. You paid for capacity you do not use most of the time; that headroom is what keeps responses fast and predictable.`,
          example: single(1550, 6),
        },
      },
    ],
  },
  {
    id: "lesson-03-load-balancing",
    title: "Load balancing",
    level: 2,
    summary: "Sharing traffic between servers, and how the way it is shared matters.",
    concepts: ["scaling-out", "load-balancer", "round-robin", "least-connections"],
    unlockedComponents: ["clients", "server", "load_balancer"],
    startingDesign: single(2500, 4),
    steps: [
      {
        title: "One server is not enough",
        body: `This server gets 2,500 [[rps|requests per second]], far more than its 4 cores can finish, so a third of requests fail. Instead of one bigger machine, you can add more machines that share the work. This is called [[scalingOut|scaling out]].

For that you need a [[loadBalancer|load balancer]]: users send every request to it, and it passes each one on to one of the servers.`,
        task: {
          instruction: "Drag a load balancer from the components list onto the canvas.",
          done: { kind: "node", type: "load_balancer" },
          feedback: `The load balancer is on the canvas but nothing goes through it yet. Requests only travel along connections.`,
        },
      },
      {
        title: "Put it in front",
        body: `The users should send to the load balancer, and the load balancer to the server. Clients can only send to one place, so the old connection from users to the server has to go.`,
        task: {
          instruction:
            "Delete the connection from users to the server (select it, then Delete), then connect users to the load balancer and the load balancer to the server.",
          done: {
            kind: "all",
            conditions: [
              { kind: "connection", from: "clients", to: "load_balancer" },
              { kind: "connection", from: "load_balancer", to: "server" },
            ],
          },
          feedback: `Requests now pass through the load balancer. With one server behind it nothing has changed yet: the same server still gets all 2,500 requests per second.`,
        },
      },
      {
        title: "A second server",
        body: `The point of a load balancer is to have more than one server behind it. By default it uses [[roundRobin|round robin]]: each request goes to the next server in turn.`,
        task: {
          instruction:
            "Add a second server, connect the load balancer to it, and press play until the errors stop.",
          done: {
            kind: "all",
            conditions: [
              { kind: "node", type: "server", min: 2 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `Each server now gets half the traffic, about 1,250 requests per second, and stays around 75% busy. Scaling out has another benefit: if one server goes down, the other can keep serving.`,
          example: balanced(2500, [server("api-1", 4), server("api-2", 4)]),
        },
      },
      {
        title: "When servers differ",
        body: `Here is a different setup: two servers of different sizes, a 2-core and a 6-core machine, behind a round robin load balancer. Round robin gives each the same share, whatever its size.`,
        design: balanced(2000, [server("small", 2), server("large", 6)]),
        task: {
          instruction:
            "Press play and see which server struggles. Then select the load balancer and change its algorithm so that the errors stop.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "load_balancer", field: "algorithm", equals: "least_connections" },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `With [[leastConnections|least connections]], each request goes to the server with the fewest requests in progress. The small server falls behind sooner, so it automatically gets fewer requests, and the large one takes the rest.`,
          example: balanced(2000, [server("small", 2), server("large", 6)], "least_connections"),
        },
      },
    ],
  },
  {
    id: "lesson-04-bottlenecks",
    title: "Databases and bottlenecks",
    level: 2,
    summary: "Finding the component that holds a whole system back, and fixing the right thing.",
    concepts: ["bottlenecks", "databases"],
    unlockedComponents: ["clients", "server", "load_balancer", "database"],
    startingDesign: sharedDatabase({}),
    steps: [
      {
        title: "Servers that wait",
        body: `Real servers rarely answer on their own: most requests need data, so the server asks a database and waits for its answer. Here three servers share one database, at 4,000 [[rps|requests per second]].`,
        task: {
          instruction:
            "Press play and look at each component: which ones are Busy, and which one is Saturated?",
          done: { kind: "runFor", seconds: 5 },
          feedback: `The servers are Busy, about 80%, but the database is Saturated at 100% and turns queries away. Over a third of requests fail. The servers show how many requests failed because the database refused them.`,
        },
      },
      {
        title: "More servers?",
        body: `When a system fails under load, adding servers is a common first reaction.`,
        task: {
          instruction:
            "Add a fourth server behind the load balancer, connect it to the database too, and watch the error rate for a few seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "node", type: "server", min: 4 },
              { kind: "runFor", seconds: 8 },
            ],
          },
          feedback: `The servers are less busy now, but the error rate has not moved. Every request still needs the same database, and it was already at its limit. The database is the [[bottleneck]]: the component that limits the whole system. Improving anything else does not help.`,
          example: sharedDatabase({ servers: 4 }),
        },
      },
      {
        title: "Fix the bottleneck",
        body: `To help, the extra capacity has to go where the bottleneck is. The quickest way here is a bigger database.`,
        task: {
          instruction: "Select the database and give it more cores until the errors stop.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "database", field: "cores", atLeast: 4 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `With 4 cores the database keeps up, and the errors are gone. The fourth server is not needed anymore; you could remove it to save money. Finding the bottleneck first is the most useful habit in system design: it tells you what to fix and what to leave alone.`,
          example: sharedDatabase({ databaseCores: 4 }),
        },
      },
    ],
  },
  {
    id: "lesson-05-caching",
    title: "Caching",
    level: 3,
    summary: "Taking reads off a database by keeping popular data close at hand.",
    concepts: ["cache", "cache-aside", "hit-rate"],
    unlockedComponents: ["clients", "server", "load_balancer", "database", "cache"],
    startingDesign: sharedDatabase({}),
    steps: [
      {
        title: "Most data is read again and again",
        body: `The database here is overloaded again. Most of its work is reads, and on most sites a small part of the data is asked for over and over: the front page, popular products, a well-known profile.

A [[cache]] is a fast store that keeps copies of data that was read recently, so it does not have to come from the database every time.`,
        task: {
          instruction: "Drag a cache onto the canvas.",
          done: { kind: "node", type: "cache" },
          feedback: `The cache is ready, but no server uses it yet.`,
        },
      },
      {
        title: "Check the cache first",
        body: `Servers use the cache in a pattern called [[cacheAside|cache-aside]]: for a read, a server looks in the cache first. If the data is there, a [[cacheHit|cache hit]], it answers right away. If not, it reads the database and stores the answer in the cache for next time.

Writes still go to the database, and they remove the changed data from the cache so nobody reads an old copy.`,
        task: {
          instruction: "Connect every server to the cache.",
          done: { kind: "connection", from: "server", to: "cache", every: true },
          feedback: `Every server now checks the cache before the database. A server that is not connected would keep sending all its reads to the database.`,
          example: withCache,
        },
      },
      {
        title: "Hit rate",
        body: `The [[hitRate|hit rate]] is the share of lookups that find their data in the cache. Every hit is a query the database does not have to answer.`,
        task: {
          instruction: "Press play and wait until the cache's hit rate is above 50% and the errors are gone.",
          done: {
            kind: "all",
            conditions: [
              { kind: "nodeMetric", type: "cache", metric: "hitRate", above: 0.5 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `The cache holds only a tenth of the data, yet it answers about two thirds of the lookups, because a few items are much more popular than the rest. The database still gets every write and every miss, so it stays busy, but within its limit. For under $30 a month, the cache did what a database twice the size would have.`,
        },
      },
    ],
  },
  {
    id: "lesson-06-read-replicas",
    title: "Read replicas",
    level: 3,
    summary: "Copies of a database that share the reads, and the delay that comes with them.",
    concepts: ["read-replicas", "replication-lag", "stale-reads"],
    unlockedComponents: ["clients", "server", "load_balancer", "database"],
    startingDesign: sharedDatabase({}),
    steps: [
      {
        title: "Copies that answer reads",
        body: `Another way to take reads off a database is to copy it. A [[readReplica|read replica]] is a copy of the database that answers reads. All writes still go to the main database, called the **primary**, which passes each change on to every replica.

Nine in ten requests here only read, so replicas could take most of the load.`,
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
          feedback: `Surprisingly, it got worse. The single replica takes every read and also has to apply every write the primary passes on. That is more work than the primary did on its own, so it turns away even more.`,
          example: sharedDatabase({ replicas: 1 }),
        },
      },
      {
        title: "Enough replicas",
        body: `Replicas share the reads between them, but each one still applies every write. More replicas means less reading work for each.`,
        task: {
          instruction: "Add replicas until the errors stop.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "database", field: "readReplicas", atLeast: 2 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `With three replicas each answers a third of the reads and the errors are gone. Look at the cost: each replica costs as much as the primary, which is why a cache is often the cheaper fix when the same data is read again and again.`,
          example: sharedDatabase({ replicas: 3 }),
        },
      },
      {
        title: "Slightly out of date",
        body: `A change reaches the replicas a moment after the primary takes it. That delay is [[replicationLag|replication lag]]. A read that arrives at a replica during it gets the old value: a [[staleRead|stale read]].`,
        task: {
          instruction: "Keep the simulation running and look at the stale reads on the database.",
          done: { kind: "nodeMetric", type: "database", metric: "staleReadShare", above: 0 },
          feedback: `A small share of reads, about 1 to 2%, returns data that a write has just changed. For a product page that is fine; for a bank balance after a transfer it may not be, so real systems send reads that must be current to the primary.`,
        },
      },
    ],
  },
  {
    id: "lesson-07-cache-hit-rate",
    title: "What decides a cache's hit rate",
    level: 4,
    summary: "Why some caches answer most reads and others hardly help: size, popularity and writes.",
    concepts: ["hit-rate", "cache-size", "popularity", "invalidation"],
    unlockedComponents: ["clients", "server", "load_balancer", "database", "cache"],
    startingDesign: cachedDatabase(1000),
    steps: [
      {
        title: "A cache that is too small",
        body: `This is the overloaded database from the caching lesson, with a cache in front of it. But this cache has room for only 1,000 of the 100,000 data items.`,
        task: {
          instruction: "Press play and look at the cache's hit rate and at the database.",
          done: { kind: "runFor", seconds: 5 },
          feedback: `The cache answers only about 4 in 10 lookups. With so little room it can keep just the most popular items; everything else is pushed out to make space, so most reads still reach the database. The database is saturated and some requests fail.`,
        },
      },
      {
        title: "More room",
        body: `A bigger cache keeps more items, so more lookups find what they need.`,
        task: {
          instruction: "Select the cache and raise its capacity to 10,000 items.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "cache", field: "capacityItems", atLeast: 10_000 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `The [[hitRate|hit rate]] climbs to about two thirds and the database drops below its limit. Watch the hit rate at the very start of a run: it begins low and rises, because a new cache is empty and the first request for each item always misses. A cache that restarts empty sends every read to the database until it has filled again.`,
          example: cachedDatabase(10_000),
        },
      },
      {
        title: "Bigger still?",
        body: `A bigger cache keeps more of the less popular items. But each item it adds is asked for less often than the ones it already holds, so every step up in size buys less than the one before.

Going from 1,000 to 10,000 items adds over 25 points of hit rate; going from 10,000 to 50,000 adds about 16, for five times the memory.`,
        figure: HIT_RATE_BY_CACHE_SIZE,
      },
      {
        title: "How popular is popular?",
        body: `The clients' **popularity skew** sets how concentrated requests are. Around 1, as here, a few items get most requests, which is typical for product pages, posts or profiles. Near 0, every item is about as likely as any other, like lookups of random ids.`,
        task: {
          instruction: "Select the users and lower their popularity skew to 0.6.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "clients", field: "popularitySkew", atMost: 0.7 },
              { kind: "runFor", seconds: 8 },
            ],
          },
          feedback: `The hit rate falls to about a quarter. With requests spread over many more items, the 10,000 the cache holds are asked for far less often. The database overloads and errors return. A cache pays off when some data is much more popular than the rest.`,
          example: cachedDatabase(10_000, { popularitySkew: 0.6 }),
        },
      },
      {
        title: "Writes empty the cache",
        body: `When a request changes an item, the server writes it to the database and removes the old copy from the cache, so nobody reads stale data. The next read of that item misses.`,
        task: {
          instruction:
            "Set the popularity skew back to 1, then raise the write share to 0.3: three requests in ten change data.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "clients", field: "popularitySkew", atLeast: 1 },
              { kind: "setting", type: "clients", field: "writeShare", atLeast: 0.3 },
              { kind: "runFor", seconds: 8 },
            ],
          },
          feedback: `The hit rate drops below half and errors climb steeply. Every write goes to the database, and each one also empties a cached item, which sends the next read there too. Caches suit data that is read far more often than it changes; a write-heavy system needs other tools.`,
          example: cachedDatabase(10_000, { writeShare: 0.3 }),
        },
      },
    ],
  },
  {
    id: "lesson-22-cache-writes",
    title: "Caching writes and expiry",
    level: 4,
    summary:
      "Write-through, write-back and cache-aside, why caches delete instead of update, and what expiry is for.",
    concepts: ["write-through", "write-back", "ttl", "cache-stampede"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "Three ways to handle writes",
        body: `The caching lessons used [[cacheAside|cache-aside]]: the application reads from the cache first, and on a write it updates the database and removes the item from the cache. Two other approaches are common. With [[writeThrough|write-through]], each write updates the cache and the database together. With [[writeBack|write-back]], a write goes only to the cache, which passes it to the database later in the background.`,
        question: {
          prompt: "Which approach can lose recent writes if the cache crashes?",
          options: [
            {
              text: "Write-back",
              correct: true,
              explanation:
                "Writes waiting in the cache have not reached the database yet, so a crash loses them. In exchange, writes are as fast as the cache, and repeated writes to one item reach the database once.",
            },
            {
              text: "Write-through",
              correct: false,
              explanation:
                "Each write reaches the database before it counts, so a cache crash only loses copies.",
            },
            {
              text: "Cache-aside",
              correct: false,
              explanation:
                "Writes go to the database; the cache only ever holds copies, which can be read again.",
            },
          ],
        },
      },
      {
        title: "Delete, don't update",
        body: `On a write, cache-aside removes the cached item instead of writing the new value into the cache. That looks wasteful: the next read has to fetch it again.`,
        question: {
          prompt: "Why delete the cached item rather than update it?",
          options: [
            {
              text: "Two writes at once can update the database and the cache in different orders, leaving the old value in the cache; deleting cannot leave a wrong value behind.",
              correct: true,
              explanation:
                "If write A reaches the database before B, but B updates the cache before A, the cache keeps A's older value indefinitely. A deleted item is simply missing, and the next read loads whatever the database holds.",
            },
            {
              text: "Caches cannot change an item once it is stored.",
              correct: false,
              explanation:
                "Caches can overwrite items freely; the reason is the ordering of concurrent writes.",
            },
            {
              text: "Deleting is faster than writing.",
              correct: false,
              explanation:
                "The two cost about the same. Deleting is chosen because it stays correct when writes overlap.",
            },
          ],
        },
      },
      {
        title: "Expiry as a safety net",
        body: `Cached items usually also get a [[ttl|TTL]]: after a set time, such as five minutes, they expire on their own.`,
        question: {
          prompt:
            "A team deletes a product's cached price on every update and also gives it a 5-minute TTL. Why both?",
          options: [
            {
              text: "If a delete is ever missed, for example when a server crashes between updating the database and deleting the item, the stale price lasts at most five minutes.",
              correct: true,
              explanation:
                "Deleting keeps the cache fresh in the normal case; the TTL bounds how long any mistake can last. It also clears out items nobody reads any more.",
            },
            {
              text: "The TTL is what keeps the price up to date; the delete is extra.",
              correct: false,
              explanation:
                "With only the TTL, every update would be invisible for up to five minutes. The delete makes updates visible at once.",
            },
            {
              text: "Caches require a TTL on every item.",
              correct: false,
              explanation: "Most caches allow items without one; the TTL is a deliberate safety net.",
            },
          ],
        },
      },
      {
        title: "When a popular item expires",
        body: `Expiry has its own danger: an item that thousands of requests read every second disappears at one instant.`,
        question: {
          prompt:
            "A very popular cached item expires, and thousands of requests miss at the same moment. What should be done?",
          options: [
            {
              text: "Let one request reload the item while the others wait for it or keep using the old copy, or refresh popular items shortly before they expire.",
              correct: true,
              explanation:
                "Otherwise every one of those requests queries the database for the same item at once, a [[thunderingHerd|thundering herd]] often called a cache stampede, which can overload it.",
            },
            {
              text: "Nothing: the database answers each miss once.",
              correct: false,
              explanation:
                "Each of the thousands of missing requests asks the database separately, all at the same moment.",
            },
            {
              text: "Remove the TTL from all items.",
              correct: false,
              explanation:
                "That gives up the safety net for every item to protect a few popular ones; coalescing the reloads protects them without that cost.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-08-queues",
    title: "Queues: waiting or failing",
    level: 4,
    summary:
      "What a server's queue is for, why a bigger one cannot fix overload, and why failing fast helps.",
    concepts: ["queues", "overload", "load-shedding", "bursts"],
    unlockedComponents: ["clients", "server"],
    startingDesign: single(2500, 4),
    steps: [
      {
        title: "Overloaded",
        body: `This server gets 2,500 [[rps|requests per second]] but can finish only about 1,670. Requests that find every core busy wait in its [[queue]], which has room for 100.`,
        task: {
          instruction: "Press play and look at the error rate and at the p50 under the latency tile.",
          done: { kind: "runFor", seconds: 5 },
          feedback: `A third of requests fail, and even the ones that succeed take about 60 ms, where 2 ms would be normal. The queue is always full, so every request that gets in waits behind 100 others.`,
        },
      },
      {
        title: "A bigger queue?",
        body: `If requests fail because the queue is full, a bigger queue sounds like the fix.`,
        task: {
          instruction: "Select the server and raise its queue size to 1,000, then watch for a few seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "server", field: "queueCapacity", atLeast: 1000 },
              { kind: "runFor", seconds: 8 },
            ],
          },
          feedback: `Just as many requests fail, and the rest now take about 600 ms. Requests still arrive faster than the server finishes them, so any queue fills up; a bigger one only makes everyone wait longer before the same failures. Real users would give up and retry, adding even more load.`,
          example: queued(2500, 1000),
        },
      },
      {
        title: "Fail fast",
        body: `The opposite choice is a short queue: when the server is overloaded, it turns extra requests away at once. This is [[loadShedding|load shedding]].`,
        task: {
          instruction: "Lower the queue size to 20.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "server", field: "queueCapacity", atMost: 20 },
              { kind: "runFor", seconds: 8 },
            ],
          },
          feedback: `The error rate is the same, but the requests that get in now take about 13 ms. A quick error is better than a slow one: the user's app can show a message or try again, and everyone the server does accept gets a fast answer.`,
          example: queued(2500, 20),
        },
      },
      {
        title: "Too short",
        body: `A queue has a real job too. Requests arrive at random moments, so even a server with spare capacity sometimes gets a clump of them at once. The queue holds the clump for a moment instead of refusing it.

Here is the same server at normal traffic, 1,300 requests per second, with room for only 10 requests in its queue.`,
        design: queued(1300, 10),
        task: {
          instruction: "Press play and watch the error rate for a few seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "runFor", seconds: 8 },
              { kind: "metric", metric: "errorRate", above: 0.001 },
            ],
          },
          feedback: `Some requests fail, although the server is only about 78% busy on average: now and then a clump finds every core busy and all 10 places taken.`,
        },
      },
      {
        title: "Room for bursts",
        body: `The queue should be long enough to ride out the normal clumps, and no longer.`,
        task: {
          instruction: "Raise the queue size to 50 and watch the errors stop.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "server", field: "queueCapacity", atLeast: 50 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `With a little room, nothing fails. That is the balance: a queue smooths out short bursts, but it cannot absorb more traffic than the server can handle. For that, only more capacity helps, and a short queue keeps the overload from slowing down everyone else.`,
          example: single(1300, 4),
        },
      },
    ],
  },
  {
    id: "lesson-09-connection-limits",
    title: "Limits besides busy cores",
    level: 4,
    summary: "How a component that is far from busy can still turn requests away, and why the limit exists.",
    concepts: ["connection-limits", "connection-pools", "bottlenecks"],
    unlockedComponents: ["clients", "server", "load_balancer", "database"],
    startingDesign: limitedDatabase(5),
    steps: [
      {
        title: "Failing while half idle",
        body: `So far, a component failed when its cores were all busy. Here the database has 4 cores and plenty of spare time, yet something is wrong.`,
        task: {
          instruction:
            "Press play, then select the database and look at how busy it is and what it turns away.",
          done: { kind: "runFor", seconds: 5 },
          feedback: `The database is only a little over half busy, yet it refuses close to 200 queries a second, and about 6% of requests fail. Its cores are not the limit: its **max connections** is. It accepts only 5 queries at once, running or waiting, and refuses the rest, so a short clump of queries is enough to hit the limit.`,
        },
      },
      {
        title: "Why the limit exists",
        body: `Every open connection costs a database memory and some work to manage, and too many of them at once make it slower for everyone. So databases cap their connections, and servers share a few reusable ones through a [[connectionPool|connection pool]] rather than opening one per request.

The cap has to fit the traffic, though. Too low, and the database turns work away while it has time to spare.`,
        task: {
          instruction: "Raise the database's max connections to 20.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "database", field: "maxConnections", atLeast: 20 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `The errors are gone, and the database is no busier than before: it simply stopped refusing work it could do. When something fails, check every limit along the way, not only how busy it is. The [[bottleneck]] is whatever runs out first.`,
          example: limitedDatabase(20),
        },
      },
    ],
  },
  {
    id: "lesson-10-background-work",
    title: "Doing slow work later",
    level: 5,
    summary: "Answering users quickly by handing slow work to a queue and workers, and watching the backlog.",
    concepts: ["message-queues", "workers", "backlog", "asynchronous-processing"],
    unlockedComponents: ["clients", "server", "queue", "worker"],
    startingDesign: slowInRequest(60),
    steps: [
      {
        title: "Slow work inside the request",
        body: `Imagine a photo app: each upload is resized into thumbnails before the server answers, which takes about 40 milliseconds, sometimes much more. The user waits the whole time. This server gets 60 uploads a second.`,
        task: {
          instruction: "Press play and look at the latency tile and at how busy the server is.",
          done: { kind: "runFor", seconds: 5 },
          feedback: `A typical upload takes about 75 ms and the slowest 1% over 200 ms, and the server is about 85% busy, mostly with resizing. The user is waiting for work they do not need to see finished right away.`,
        },
      },
      {
        title: "Hand it to a worker",
        body: `The thumbnails can be made a moment later. The server can save the upload, put a job in a [[messageQueue|message queue]], and answer at once. A [[worker]] takes jobs from the queue and does the resizing.

Here the server now does only the quick part, about 2 ms, and a 4-core worker is ready for the resizing. They are not connected yet.`,
        design: handedOff(60, 1, false),
        task: {
          instruction: "Connect the server to the queue and the queue to the worker, then press play.",
          done: {
            kind: "all",
            conditions: [
              { kind: "connection", from: "server", to: "queue" },
              { kind: "connection", from: "queue", to: "worker" },
              { kind: "runFor", seconds: 3 },
            ],
          },
          feedback: `Uploads now take about 2 ms, and the slowest about 10 ms. The worker is about 85% busy doing the resizing, and each photo's thumbnails are ready a fraction of a second later. The user never waits for them.`,
          example: handedOff(60, 1),
        },
      },
      {
        title: "A burst of uploads",
        body: `The queue has another use: it can hold work when more arrives than the workers can do. Your worker finishes about 80 jobs a second.`,
        task: {
          instruction: "Drag the traffic slider to 120 uploads a second and watch the queue.",
          done: { kind: "nodeMetric", type: "queue", metric: "oldestJobAgeMs", above: 2000 },
          feedback: `Users notice nothing: uploads still take about 2 ms and none fail. But about 40 more jobs pile up in the queue every second, and the oldest has waited for seconds, so people wait longer and longer for their thumbnails. This [[backlog]] is invisible in errors and latency, which is why teams watch a queue's depth and its oldest job's age.`,
          example: handedOff(120, 1),
        },
      },
      {
        title: "More workers",
        body: `Workers can be added without touching the servers: each takes jobs from the same queue.`,
        task: {
          instruction: "Add a second worker, connect the queue to it, and watch the queue for a few seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "node", type: "worker", min: 2 },
              { kind: "runFor", seconds: 8 },
              { kind: "nodeMetric", type: "queue", metric: "queueLength", below: 20 },
            ],
          },
          feedback: `Two workers finish about 165 jobs a second, so at 120 each is about two thirds busy and no backlog builds. A short burst could be left to the queue to absorb; traffic that stays high needs enough workers.`,
          example: handedOff(120, 2),
        },
      },
      {
        title: "A queue needs a limit",
        body: `A queue's **max depth** caps how many jobs can wait. A queue without a real limit can hide hours of backlog, and the work in it may be useless by the time it is done. When a queue is full, it refuses new jobs and the request that tried to add one fails, so the user hears about the problem at once instead of waiting forever. Choosing the limit is choosing how far behind you are willing to fall.`,
      },
    ],
  },
  {
    id: "lesson-23-delivery-guarantees",
    title: "Delivery guarantees",
    level: 5,
    summary:
      "Why queued jobs can arrive twice, how to make that harmless, and what to do with jobs that always fail.",
    concepts: ["at-least-once", "idempotency", "dead-letter-queues"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "A worker crashes",
        body: `A worker takes a job, does it, then tells the queue the job is done (it **acknowledges** it). If the worker crashes before acknowledging, the queue cannot tell whether the job was done, so most queues give it to another worker. This is [[atLeastOnce|at-least-once delivery]]: no job is lost, but some arrive twice.`,
        question: {
          prompt:
            "A worker sends a welcome email, then crashes before acknowledging the job. What happens next?",
          options: [
            {
              text: "Another worker gets the job and sends the email again.",
              correct: true,
              explanation:
                "The queue never heard the job was done, so it delivers it again, and the user gets two welcome emails.",
            },
            {
              text: "The job is lost, and the email was sent once.",
              correct: false,
              explanation:
                "With at-least-once delivery, an unacknowledged job is never dropped; it is delivered again.",
            },
            {
              text: "The queue knows the email was sent and skips it.",
              correct: false,
              explanation:
                "The queue only knows what workers acknowledge, and this one crashed before saying anything.",
            },
          ],
        },
      },
      {
        title: "Make duplicates harmless",
        body: `Since duplicates will happen, workers are written so that processing a job twice has the same effect as once: they are [[idempotency|idempotent]].`,
        question: {
          prompt: "How can the welcome-email worker be made safe under at-least-once delivery?",
          options: [
            {
              text: "Record each job's id when it is done, and skip jobs whose id is already recorded.",
              correct: true,
              explanation:
                "A duplicate finds its id recorded and does nothing. The record and the work should be saved together where possible, or a crash between them leaves the same small gap.",
            },
            {
              text: "Acknowledge the job before sending the email.",
              correct: false,
              explanation:
                "Then a crash after acknowledging but before sending loses the email entirely: that is at-most-once delivery.",
            },
            {
              text: "Use a faster worker, so crashes are less likely.",
              correct: false,
              explanation:
                "Crashes, restarts and network drops happen regardless; the worker has to cope with duplicates, not hope to avoid them.",
            },
          ],
        },
      },
      {
        title: "Exactly once?",
        body: `Some systems advertise exactly-once delivery. Across a network, a message cannot be guaranteed to arrive exactly once, because a lost acknowledgement looks the same as a lost message. What systems provide in practice is **effectively once**: at-least-once delivery plus duplicate detection, so each job's effect happens once.`,
        question: {
          prompt: "Why do most queues default to at-least-once rather than at-most-once delivery?",
          options: [
            {
              text: "For most work, doing a job twice is easier to make harmless than never doing it at all.",
              correct: true,
              explanation:
                "A duplicate can be detected and skipped; a lost job is simply gone. At-most-once suits work where a loss does not matter, such as some metrics.",
            },
            {
              text: "At-most-once is impossible to build.",
              correct: false,
              explanation:
                "It is easy: acknowledge before processing. It just loses jobs when a worker crashes.",
            },
            {
              text: "At-least-once never produces duplicates in practice.",
              correct: false,
              explanation: "Duplicates are its known cost; that is why workers need idempotency.",
            },
          ],
        },
      },
      {
        title: "Jobs that always fail",
        body: `Some jobs fail every time, for example because their data is malformed. Redelivered forever, they keep a worker busy and can hold up the jobs behind them.`,
        question: {
          prompt: "What stops a job that always fails from being retried forever?",
          options: [
            {
              text: "A retry limit, after which the job is moved to a dead-letter queue for someone to inspect.",
              correct: true,
              explanation:
                "The [[deadLetterQueue|dead-letter queue]] keeps the job and its error for later, and normal jobs flow again. Teams watch its size, since a sudden rise usually means a bug.",
            },
            {
              text: "Deleting jobs that fail once.",
              correct: false,
              explanation:
                "Many failures are temporary, such as a database restarting; deleting at the first failure loses jobs that a retry would complete.",
            },
            {
              text: "Adding more workers.",
              correct: false,
              explanation: "More workers just fail the same job more often.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-11-quorums",
    title: "Quorums: when replicas agree",
    level: 6,
    summary:
      "How databases without a primary decide how many copies a write and a read need, and why R + W > N.",
    concepts: ["leaderless-replication", "quorums", "consistency", "availability"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "Copies without a primary",
        body: `The [[readReplica|read replicas]] earlier had a **primary** that took every write. Some databases work without one: [[leaderlessReplication|leaderless replication]]. Every piece of data is kept on several replicas, usually 3, and a client writes to all of them at once and reads from several at once.

Replicas can be slow or down, so a client does not wait for all of them. A write counts once **W** replicas confirm it; a read asks **R** replicas and keeps the newest value it gets back. W and R are the [[quorum|quorums]], and **N** is the number of replicas.`,
      },
      {
        title: "A write and a read",
        body: `In the diagram, the latest write (v2) reached the first W replicas; the rest still hold v1. The read asks the last R replicas, the worst case: the ones least likely to have the write. Change N, W and R and watch what the read can get back.`,
        widget: "quorum",
        question: {
          prompt:
            "N is 3, a write waits for W = 1 confirmation, and a read asks R = 1 replica. A user changes their profile picture and immediately reloads the page. What can happen?",
          options: [
            {
              text: "They always see the new picture.",
              correct: false,
              explanation:
                "The write was confirmed by just one replica, and the read may ask a different one that has not received it yet.",
            },
            {
              text: "They may see the old picture.",
              correct: true,
              explanation:
                "With R + W = 2, not above 3, the replica the read asks can be one the write has not reached yet, so it returns the old value.",
            },
            {
              text: "The write fails because two replicas did not confirm it.",
              correct: false,
              explanation: "W = 1 means one confirmation is enough for the write to succeed.",
            },
          ],
        },
      },
      {
        title: "Make them overlap",
        body: `A read is sure to see the latest write when the replicas it asks must include at least one the write reached. W replicas have the write and R are asked, out of N; if W + R is more than N, the two groups cannot avoid each other. That is the rule **R + W > N**.

Quorums also decide what happens when replicas fail: a write needs W replicas up, a read needs R.`,
        widget: "quorum",
        question: {
          prompt:
            "With N = 3, which setting makes every read see the latest write and keeps both reads and writes working with one replica down?",
          options: [
            {
              text: "W = 3, R = 1",
              correct: false,
              explanation:
                "Reads see every write, but a write needs all three replicas, so one replica down stops all writes.",
            },
            {
              text: "W = 2, R = 2",
              correct: true,
              explanation:
                "2 + 2 = 4 is above 3, so a read always meets the write, and both need only two of the three replicas, so either survives one being down.",
            },
            {
              text: "W = 2, R = 1",
              correct: false,
              explanation: "2 + 1 = 3 is not above 3: the read could ask the one replica the write missed.",
            },
            {
              text: "W = 1, R = 2",
              correct: false,
              explanation: "1 + 2 = 3 is not above 3, so a read can miss the replica that has the write.",
            },
          ],
        },
      },
      {
        title: "Trading reads against writes",
        body: `W and R move work between writes and reads. A higher W makes writes slower and more fragile but lets reads ask fewer replicas; a higher R does the opposite. Many systems pick W = 2, R = 2 with N = 3 as a balance, and adjust for their workload.`,
        widget: "quorum",
        question: {
          prompt:
            "A configuration store is written a few times a day and read thousands of times a second. Reads must never return old values and should ask as few replicas as possible. Which N = 3 setting fits?",
          options: [
            {
              text: "W = 3, R = 1",
              correct: true,
              explanation:
                "Every write reaches all three replicas, so a single replica answers any read with the latest value. Writes fail while a replica is down, which matters little when they are rare.",
            },
            {
              text: "W = 1, R = 3",
              correct: false,
              explanation:
                "Safe, but every read asks all three replicas: the expensive side is the one done thousands of times a second.",
            },
            {
              text: "W = 1, R = 1",
              correct: false,
              explanation: "Cheap for both, but 1 + 1 is not above 3, so reads can return old values.",
            },
          ],
        },
      },
      {
        title: "What the rule does not promise",
        body: `R + W > N promises that a read reaches a replica holding the latest confirmed write. It does not settle everything. Two clients writing the same item at the same moment can leave replicas disagreeing about which value is newest, and many systems then keep the one with the later timestamp, silently dropping the other. A write that failed on some replicas may still be on others. And some systems, under failures, write to stand-in replicas outside the usual N, which weakens the overlap.

So quorums make old reads unlikely and give a clear dial between consistency and availability, but systems that cannot lose an update still need more, such as transactions.`,
      },
    ],
  },
  {
    id: "lesson-12-consistent-hashing",
    title: "Sharding and consistent hashing",
    level: 6,
    summary: "Splitting data across machines by key, and adding a machine without moving most of the data.",
    concepts: ["sharding", "consistent-hashing", "virtual-nodes", "rebalancing"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "Too much for one database",
        body: `Replicas help with reads, but every replica holds all of the data and takes every write. When the data or the writes outgrow one machine, the data has to be split: [[sharding]]. Each shard is a database holding part of the data, and a [[shardKey|shard key]], such as a user id, decides which shard a record lives on.

The simplest rule hashes the key, turning it into a number that looks random, and takes it modulo the number of shards: with 4 shards, a key whose hash is 4,000,007 goes to shard 3.`,
      },
      {
        title: "The trouble with hash mod N",
        body: `Hash mod N spreads keys evenly. The trouble comes when N changes. The diagram places 10,000 keys; its last line shows how many would change shard if one more were added.`,
        widget: "consistentHashing",
        question: {
          prompt:
            "Four shards hold 1 TB each, placed by hash mod N. You add a fifth shard. About how much data has to move?",
          options: [
            {
              text: "About 0.8 TB, a fifth of the data, moved onto the new shard.",
              correct: false,
              explanation:
                "That is what the new shard should end up with, but hash mod 5 sends most keys somewhere different from hash mod 4, not only to the new shard.",
            },
            {
              text: "About 3.2 TB, four fifths of the data.",
              correct: true,
              explanation:
                "A key stays put only when its hash gives the same remainder for 4 and 5, about 1 key in 5. The rest, 3.2 of 4 TB, moves, while the system is serving traffic.",
            },
            {
              text: "Nothing: existing data stays where it is, and only new keys go to the fifth shard.",
              correct: false,
              explanation:
                "Then reads would look for existing keys on the shard hash mod 5 points to, and not find them there.",
            },
          ],
        },
      },
      {
        title: "A ring instead",
        body: `[[consistentHashing|Consistent hashing]] puts the hash values on a ring. Each server sits at a position on it, and each key belongs to the first server at or after the key's own position, going round. A new server takes over only the keys just before its position; every other key stays where it is.

In the diagram, the marks on the ring are the servers and the longer marks are where the next one would go.`,
        widget: "consistentHashing",
        question: {
          prompt: "On a hash ring, which keys move when a server is added?",
          options: [
            {
              text: "Only the keys between the new server's position and the position before it, all of them to the new server.",
              correct: true,
              explanation:
                "Those keys now meet the new server first going round the ring. For every other key, the next server along has not changed.",
            },
            {
              text: "An equal share of keys from every server, so all servers stay balanced.",
              correct: false,
              explanation:
                "With one position per server, the new server takes keys only from its one neighbour. Spreading the take across all servers needs virtual nodes, the next step.",
            },
            {
              text: "Every key, because the ring has more servers on it now.",
              correct: false,
              explanation:
                "That is the hash mod N problem. On the ring, a key's server changes only if the new server lands right before it.",
            },
          ],
        },
      },
      {
        title: "Virtual nodes",
        body: `With one position each, servers land at random spots, so some cover a much longer stretch of the ring than others; the bars show it. Turn on virtual nodes: each server gets 100 positions spread around the ring.`,
        widget: "consistentHashing",
        question: {
          prompt: "What do many positions per server (virtual nodes) improve?",
          options: [
            {
              text: "Each server's share evens out, and a new or removed server takes or gives keys to all the others, not only one neighbour.",
              correct: true,
              explanation:
                "Many short stretches average out, so shares come close to equal. And since a server's positions are spread out, the keys it takes over come from every other server.",
            },
            {
              text: "Fewer keys move when a server is added.",
              correct: false,
              explanation:
                "On average about 1 key in N + 1 moves either way. With one position, the number depends on where the new server happens to land, which can be far from average; with many positions it stays close to that average. Mostly, virtual nodes change where the moved keys come from.",
            },
            {
              text: "Keys no longer need to be hashed.",
              correct: false,
              explanation:
                "Keys are still hashed to find their place on the ring; virtual nodes only change where servers sit.",
            },
          ],
        },
      },
      {
        title: "Where this is used",
        body: `Many distributed databases and caches place data with a hash ring and virtual nodes, so machines can be added or replaced while most data stays put. Even so, adding a machine still copies its fair share of data over the network, and the busiest single key still lives on one shard however the ring is drawn. Choosing the shard key well matters as much as the placement scheme.`,
      },
    ],
  },
  {
    id: "lesson-13-shard-keys",
    title: "Choosing a shard key",
    level: 6,
    summary:
      "Why the shard key matters more than the number of shards, and what the busiest single key does to the worst shard.",
    concepts: ["shard-keys", "hot-keys", "skew"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "A key with many values",
        body: `A [[shardKey|shard key]] decides where data lives, and with it where the traffic goes: every request for a key value lands on the shard holding it. The diagram hashes each value of the chosen key to a shard and adds up the traffic each shard gets.

Start with **user id**: 100,000 users, some much more active than others, as on most sites.`,
        widget: "shardKeys",
        question: {
          prompt: "Sharded by user id over 8 shards, how busy is the busiest shard?",
          options: [
            {
              text: "About a fair share: close to an eighth of the traffic.",
              correct: true,
              explanation:
                "With 100,000 users, even the most active one is a tiny part of the traffic, and hashing mixes busy and quiet users on every shard, so the shares even out.",
            },
            {
              text: "About twice a fair share, because some users are much more active.",
              correct: false,
              explanation:
                "Each shard holds about 12,500 users, so the busy ones average out. One user would have to be a big part of all traffic to tip a shard.",
            },
            {
              text: "It depends on which users signed up first.",
              correct: false,
              explanation:
                "Hashing ignores the order of sign-ups; it scatters user ids across shards as if at random.",
            },
          ],
        },
      },
      {
        title: "A key with few values",
        body: `Now choose **country**. There are only about 60 values, and a few countries have most of the users. Try different numbers of shards.`,
        widget: "shardKeys",
        question: {
          prompt:
            "Sharded by country, even 32 shards leave one shard with about a quarter of all traffic. Why do more shards not help?",
          options: [
            {
              text: "All of the busiest country's traffic goes to the one shard holding it, and a shard cannot be split below one key value.",
              correct: true,
              explanation:
                "The busiest country alone is about 25% of the traffic, so its shard carries at least that much, however many shards there are. The biggest single key value decides the worst shard.",
            },
            {
              text: "Hashing works badly with country names.",
              correct: false,
              explanation:
                "The hash spreads values fine. The problem is that there are few values and one of them is huge.",
            },
            {
              text: "32 shards are too few; with 100 shards the busiest would get 1%.",
              correct: false,
              explanation:
                "The busiest country's quarter of the traffic still lands on one shard, whatever their number.",
            },
          ],
        },
      },
      {
        title: "Hot keys",
        body: `Even a good key can have a [[hotKey|hot key]]: choose **product, during a flash sale**. One product gets a third of all traffic for a while.`,
        widget: "shardKeys",
        question: {
          prompt: "During the sale, one product's shard is overwhelmed. What helps that shard?",
          options: [
            {
              text: "Split that product's traffic: serve its reads from a cache, or store it under several keys (product-1#a to product-1#h) on different shards and combine them on read.",
              correct: true,
              explanation:
                "A hot key needs its own treatment. A cache takes the reads off the shard, and spreading one item over several keys spreads its writes, at the cost of combining them when reading.",
            },
            {
              text: "Add more shards.",
              correct: false,
              explanation:
                "The hot product is still one key value on one shard; more shards only make every other shard quieter.",
            },
            {
              text: "Shard by product name instead of product id.",
              correct: false,
              explanation:
                "It is still one product with a third of the traffic, so whatever key identifies it, its shard gets that third.",
            },
          ],
        },
      },
      {
        title: "Choosing well",
        body: `A good shard key has many values with no single value carrying a large part of the traffic, and it matches how the data is read. Queries that include the key go to one shard; queries that do not have to ask every shard and combine the answers, which gets slower as shards are added.

So a chat app might shard messages by conversation id: there are many conversations, and showing one needs only its own shard. Sharding the same messages by date would put all of today's writes on one shard.`,
      },
    ],
  },
  {
    id: "lesson-15-lost-updates",
    title: "Transactions and lost updates",
    level: 6,
    summary:
      "How two correct transactions running at once can lose an update, and the ways databases prevent it.",
    concepts: ["transactions", "isolation-levels", "lost-updates", "locking"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "Two at once",
        body: `A [[transaction]] groups reads and writes so they succeed or fail together. Each one can be perfectly correct alone and still go wrong when another runs at the same moment.

In the diagram, transaction A adds 50 to a balance of 100 and B adds 20, at the same time. Each reads the balance, adds its amount, and writes the result. Step through it with **Next step**.`,
        widget: "lostUpdate",
        question: {
          prompt: "The balance ends at 120 instead of 170. What went wrong?",
          options: [
            {
              text: "Both read 100 before either wrote, so B wrote a total computed from a value that A had already changed.",
              correct: true,
              explanation:
                "B's 120 is based on the 100 it read earlier, and overwrites A's 150. A's +50 disappears without any error: a [[lostUpdate|lost update]].",
            },
            {
              text: "A's write failed.",
              correct: false,
              explanation: "A's write succeeded and the balance was 150 for a moment, until B overwrote it.",
            },
            {
              text: "The database added the numbers wrongly.",
              correct: false,
              explanation:
                "The database stored exactly what each transaction wrote; the transactions computed from a stale value.",
            },
          ],
        },
      },
      {
        title: "Isolation levels",
        body: `Databases offer [[isolationLevel|isolation levels]] that decide how much transactions running at once can see of each other. Many use **read committed** by default: a transaction only sees committed data, but that does not stop a read-then-write like the one above from losing an update. Some databases detect lost updates at stricter levels and abort one of the transactions; others do not, so it is worth checking what yours does.

The strictest level, **serializable**, makes transactions behave as if they ran one after another. It prevents this and subtler problems, at the cost of transactions waiting for each other or being aborted and retried.`,
      },
      {
        title: "Ways to keep both updates",
        body: `Try the other choices in the diagram. An **atomic update** lets the database do the read and write in one step. A **lock** makes the second transaction wait until the first is done. A **version check** lets both proceed, but refuses a write if the row changed since it was read, and the loser starts again.`,
        widget: "lostUpdate",
        question: {
          prompt: 'A "likes" counter is increased thousands of times a second. Which fix fits best?',
          options: [
            {
              text: "An atomic update: SET likes = likes + 1.",
              correct: true,
              explanation:
                "The database adds 1 to whatever the current value is in one step, with no read beforehand to go stale, no waiting for locks, and nothing to retry.",
            },
            {
              text: "Lock the row, read it, write it.",
              correct: false,
              explanation:
                "It is correct, but every increment waits for the one before, so thousands a second queue up behind a single row lock.",
            },
            {
              text: "A version check, retrying when the row changed.",
              correct: false,
              explanation:
                "Also correct, but with thousands of increments a second nearly every write finds the version changed, so most attempts are refused and retried.",
            },
          ],
        },
      },
      {
        title: "Holding a seat",
        body: `Locks and version checks suit different situations. A lock is held while a transaction works; a version check holds nothing and catches conflicts at the end.`,
        question: {
          prompt:
            "A ticket site shows a seat as free; the user spends two minutes filling in a form, then confirms. How should the site make sure two users cannot both get the seat?",
          options: [
            {
              text: "When the user confirms, write the booking only if the seat is still free, and otherwise tell them it was taken.",
              correct: true,
              explanation:
                "A conditional write, such as UPDATE … WHERE seat is free, holds nothing during the two minutes and lets exactly one confirmation succeed. Many sites also hold a seat for a few minutes on purpose, with an expiry, which is the same idea with a timeout.",
            },
            {
              text: "Lock the seat's row in the database when the form opens, until the user confirms.",
              correct: false,
              explanation:
                "A database lock held for minutes blocks everyone else who touches that row, and users who abandon the form leave it locked until a timeout.",
            },
            {
              text: "Nothing: two users confirming in the same instant is too unlikely to matter.",
              correct: false,
              explanation:
                "Popular events make exactly that likely: thousands of people try the best seats in the first seconds.",
            },
          ],
        },
      },
      {
        title: "Across machines",
        body: `All of this assumed one database. Once data is spread over [[sharding|shards]] or replicas, keeping concurrent updates safe gets harder: a transaction touching two shards needs both to agree, and replicas that accept writes independently can each take a conflicting update. Many large systems therefore keep the data that must change together on one shard, and use atomic or conditional writes wherever they can.`,
      },
    ],
  },
  {
    id: "lesson-16-storage-engines",
    title: "Storage engines: B-trees and LSM trees",
    level: 6,
    summary:
      "How databases lay data out on disk, and why one design favours reads and another favours writes.",
    concepts: ["storage-engines", "b-trees", "lsm-trees", "write-amplification"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "Finding a row without reading everything",
        body: `A database with millions of rows cannot read them all to find one. It keeps an **index**: a structure that leads straight to the row. How that structure is kept on disk decides how fast reads and writes are, and two families dominate: [[bTree|B-trees]] and [[lsmTree|LSM trees]].`,
      },
      {
        title: "B-trees",
        body: `A B-tree keeps keys sorted in fixed-size pages, often 4 to 16 KB, arranged as a tree. Each page points to hundreds of pages below it, so even a billion keys are only about four levels deep. A lookup reads one page per level. An update finds the key's page and rewrites that page in place, after first noting the change in a log so a crash cannot leave the page half-written.`,
        question: {
          prompt: "Why does a B-tree lookup stay fast even with a billion keys?",
          options: [
            {
              text: "Each page points to hundreds of others, so the tree is only a few levels deep and a lookup reads only a few pages.",
              correct: true,
              explanation:
                "With hundreds of children per page, each level narrows the search a hundredfold or more: four levels of 500 already cover over 60 billion keys.",
            },
            {
              text: "It keeps every key in memory.",
              correct: false,
              explanation:
                "The upper levels are small enough to stay cached, but the tree as a whole lives on disk; it is the shallow shape that makes lookups cheap.",
            },
            {
              text: "It searches all pages at the same time.",
              correct: false,
              explanation: "It follows one path from the top page down, reading one page per level.",
            },
          ],
        },
      },
      {
        title: "LSM trees",
        body: `An LSM tree never changes data in place. Writes go to a sorted table in memory and to an append-only log for safety. When the memory table fills up, it is written to disk in one go as a sorted file that is never modified again. Over time there are many such files, and background [[compaction]] merges them, keeping only the newest value of each key.`,
        question: {
          prompt: "Why are writes cheap on an LSM tree?",
          options: [
            {
              text: "A write only touches memory and appends to a log; data reaches disk later in large sequential files.",
              correct: true,
              explanation:
                "Appending and writing big sorted files is the cheapest thing a disk does. There is no page to find, read and rewrite for each individual write.",
            },
            {
              text: "It skips saving data until compaction runs.",
              correct: false,
              explanation:
                "Each write is in the append-only log right away, so it survives a crash; compaction only reorganizes files that are already on disk.",
            },
            {
              text: "It compresses each write very heavily.",
              correct: false,
              explanation:
                "Compression helps both designs. The difference is appending and batching instead of updating pages in place.",
            },
          ],
        },
      },
      {
        title: "The price of cheap writes",
        body: `The same key can be in the memory table and in several files on disk, from different times. A read has to find the newest value.`,
        question: {
          prompt: "Why can reading a key cost more on an LSM tree than on a B-tree?",
          options: [
            {
              text: "The key may be in memory or in any of several files, so a read may check them from newest to oldest; filters let it skip most files.",
              correct: true,
              explanation:
                "A B-tree has one place for each key. An LSM tree keeps a small [[bloomFilter|Bloom filter]] per file to rule files out without opening them, and compaction keeps the number of files down, but reads still do more work, especially for keys that do not exist.",
            },
            {
              text: "LSM files are not sorted.",
              correct: false,
              explanation:
                "Each file is sorted; the extra work comes from having several files that might hold the key.",
            },
            {
              text: "Compaction locks the files while it runs.",
              correct: false,
              explanation:
                "Files are never modified, so reads continue during compaction; it costs disk bandwidth rather than blocking reads.",
            },
          ],
        },
      },
      {
        title: "Choosing",
        body: `Neither is better in general. B-trees give predictable reads and are what most relational databases use. LSM trees take very high write rates, which is why many stores built for heavy writes use them, but compaction rewrites data several times in the background and can compete with requests for disk.`,
        question: {
          prompt:
            "A monitoring system stores millions of measurements per second and reads them back occasionally, mostly the recent ones. Which storage engine fits?",
          options: [
            {
              text: "An LSM tree.",
              correct: true,
              explanation:
                "Writes dominate by far. Appending them is what an LSM tree does best, and recent data is likely still in memory or in the newest files.",
            },
            {
              text: "A B-tree.",
              correct: false,
              explanation:
                "Each of millions of writes a second would find and rewrite a page somewhere on disk; the reads it would speed up are rare.",
            },
            {
              text: "It makes no difference.",
              correct: false,
              explanation:
                "At millions of writes a second, how a write reaches disk is exactly where the two differ most.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-17-replication-modes",
    title: "Replication: leaders and lag",
    level: 6,
    summary:
      "Single-leader, multi-leader and leaderless replication, what each gives up, and why users miss their own changes.",
    concepts: ["replication", "replication-lag", "read-your-writes", "multi-leader", "failover"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "Three ways to keep copies",
        body: `Replication keeps copies of the same data on several machines. The designs differ in who may accept writes:

**Single leader:** one primary takes all writes and passes them to [[readReplica|read replicas]], as in the earlier lessons. **Multi-leader:** several replicas accept writes, for example one per region, and pass changes to each other ([[multiLeaderReplication|multi-leader replication]]). **Leaderless:** clients write to several replicas directly and use [[quorum|quorums]], as in the quorum lesson.`,
      },
      {
        title: "Where's my comment?",
        body: `With a single leader, writes reach the replicas a moment later ([[replicationLag|replication lag]]). Usually that is a fraction of a second, but under load it can grow to seconds.`,
        question: {
          prompt:
            "A user posts a comment, the page reloads, and their comment is not there. A second reload shows it. What happened?",
          options: [
            {
              text: "The write went to the primary, but the reload read from a replica that had not received it yet.",
              correct: true,
              explanation:
                "The comment was saved. The read just came from a lagging replica, which caught up by the second reload. To the user it looks like the comment vanished.",
            },
            {
              text: "The comment failed to save the first time.",
              correct: false,
              explanation:
                "Then the second reload would not show it either; it was saved and simply not replicated yet.",
            },
            {
              text: "The browser cached the old page.",
              correct: false,
              explanation:
                "Possible in general, but here the app read from a replica, and replicas trail the primary.",
            },
          ],
        },
      },
      {
        title: "Reading your own writes",
        body: `Other users seeing the comment a moment late is usually fine. The author not seeing it is not. The guarantee to give them is [[readYourWrites|read-your-writes]].`,
        question: {
          prompt: "Which fix gives the author read-your-writes without slowing the whole system down?",
          options: [
            {
              text: "For a short time after a user writes, send that user's reads to the primary; everyone else keeps reading from replicas.",
              correct: true,
              explanation:
                "Only the few reads that need the newest data go to the primary. Apps do this by remembering when each user last wrote, or the position of their write in the replication log.",
            },
            {
              text: "Make every write wait until all replicas have it.",
              correct: false,
              explanation:
                "That works, but every write then waits for the slowest replica, and a single unreachable replica stops all writes.",
            },
            {
              text: "Add more replicas.",
              correct: false,
              explanation:
                "More replicas share the reads, but each still trails the primary; a read can still land on one that has not caught up.",
            },
          ],
        },
      },
      {
        title: "More than one leader",
        body: `A company with users in Europe and America can run a leader in each region, so every user writes to one nearby. Each leader passes its changes to the other.`,
        question: {
          prompt:
            "A user in Europe and one in America rename the same shared document at the same moment. What happens?",
          options: [
            {
              text: "Both leaders accept their rename, and the system has to resolve the conflict, often by keeping the later one and dropping the other.",
              correct: true,
              explanation:
                "Neither leader knew about the other's write when it accepted its own. Systems resolve such conflicts by last-write-wins (losing one rename), by merging, or by keeping both and asking a user.",
            },
            {
              text: "The second rename is refused, just as with one leader.",
              correct: false,
              explanation:
                "Refusing it would need the leaders to check with each other before accepting a write, which is the delay multi-leader is meant to avoid.",
            },
            {
              text: "Both renames are applied one after the other, and everyone sees the same final name immediately.",
              correct: false,
              explanation:
                "Each leader applies its own rename first and learns of the other's later, so for a while the regions disagree.",
            },
          ],
        },
      },
      {
        title: "What each gives up",
        body: `A single leader gives the simplest reasoning, since one place decides the order of writes, but every write goes to that one machine, possibly far away, and when it fails a replica must be promoted ([[failover]]), during which writes stop. Multi-leader keeps writes fast and available in every region, and gives up a single order: conflicts must be resolved. Leaderless keeps working with some replicas down, and needs quorums and conflict handling of its own.`,
        question: {
          prompt: "A team's single primary database fails. What happens until failover finishes?",
          options: [
            {
              text: "Reads can continue from replicas, but writes fail until a replica is promoted to primary.",
              correct: true,
              explanation:
                "Replicas still hold the data, so reads go on. Only the primary takes writes, so they stop until a new one is chosen, usually seconds to a minute when automated.",
            },
            {
              text: "Nothing changes: a replica takes writes automatically the instant the primary fails.",
              correct: false,
              explanation:
                "The failure first has to be detected and a replica chosen and promoted; during that window there is no primary.",
            },
            {
              text: "All data written since the last backup is lost.",
              correct: false,
              explanation:
                "Replicas have nearly everything. With asynchronous replication, the last writes the failed primary had not yet passed on can be lost, which is the price of not waiting for replicas on every write.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-24-partitions-and-cap",
    title: "Network partitions and CAP",
    level: 6,
    summary: "What a replicated system must give up when its machines cannot reach each other.",
    concepts: ["network-partitions", "cap", "consistency", "availability"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "When the network splits",
        body: `Replicas talk over a network, and networks fail in a nasty way: a [[networkPartition|network partition]] splits machines into groups that cannot reach each other, while every machine keeps running. Each side cannot tell whether the other side is down or merely unreachable.`,
        question: {
          prompt:
            "Two data centres hold copies of the same accounts and lose the link between them. A user on each side tries to update the same account. A system that puts consistency first will…",
          options: [
            {
              text: "Refuse the update on at least one side until the link is back, so the two copies cannot diverge.",
              correct: true,
              explanation:
                "Only a side that can be sure it holds the authoritative copy, such as the one with a majority of replicas, may accept the write. The other side returns errors: it chooses consistency over availability.",
            },
            {
              text: "Accept both updates and merge them later.",
              correct: false,
              explanation:
                "That keeps both sides available, but for a while the copies disagree; that is the availability choice.",
            },
            {
              text: "Carry on as usual: partitions do not affect a well-built system.",
              correct: false,
              explanation:
                "No design avoids the choice. While the sides cannot talk, each must either refuse some requests or risk disagreeing.",
            },
          ],
        },
      },
      {
        title: "The choice",
        body: `The [[cap|CAP theorem]] says that during a partition a replicated system must choose: refuse some requests to stay consistent, or answer all of them and accept that copies may disagree. Which is right depends on what a wrong answer costs.`,
        question: {
          prompt:
            "Which of these is best kept available during a partition, accepting that copies may briefly disagree?",
          options: [
            {
              text: "A shopping cart",
              correct: true,
              explanation:
                "Letting people keep adding items is worth more than a perfectly consistent cart; if two sides disagree, merging the carts is easy and the user checks the cart before paying.",
            },
            {
              text: "A bank account's balance during transfers",
              correct: false,
              explanation:
                "Two sides each allowing a withdrawal could spend the same money twice; refusing some requests is safer.",
            },
            {
              text: "The last seat on a flight",
              correct: false,
              explanation: "Both sides could sell it, and only one passenger can sit there.",
            },
          ],
        },
      },
      {
        title: "Not two out of three",
        body: `CAP is often summed up as "choose two of consistency, availability and partition tolerance". That framing misleads.`,
        question: {
          prompt: "What does the choice in CAP actually apply to?",
          options: [
            {
              text: "Only to what happens during a partition; the rest of the time a system can be both consistent and available, though consistency still costs some speed.",
              correct: true,
              explanation:
                "Partitions are not optional for a system spread over a network, so the real question is how it behaves when one happens. Without a partition, the trade-off is subtler: keeping replicas in step makes requests wait longer.",
            },
            {
              text: "To every request, all the time.",
              correct: false,
              explanation:
                "When the network is healthy, nothing forces a system to give up consistency or availability.",
            },
            {
              text: "Systems can drop partition tolerance to get both of the others.",
              correct: false,
              explanation:
                "That only works on one machine; once data is on several, the network between them can fail, and the system must decide what to do then.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-14-retries",
    title: "Retries without a storm",
    level: 7,
    summary:
      "How retrying failed requests can keep a service down, and how backoff, jitter and budgets prevent it.",
    concepts: ["retries", "exponential-backoff", "jitter", "retry-budgets", "idempotency"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "Retry right away?",
        body: `Requests fail now and then, and trying again is often the right answer: a [[retry]] gets past a brief glitch. The diagram replays a worse moment: a service goes down for 2 seconds and 1,000 requests fail at once. Each client retries up to 8 times. After the outage the service can take 120 attempts per 100 milliseconds.

Start with the simplest policy: retry after 100 ms.`,
        widget: "retries",
        question: {
          prompt: "With a retry every 100 ms, what happens to the 1,000 requests?",
          options: [
            {
              text: "All of them give up before the service is back, after sending 8 times as many attempts.",
              correct: true,
              explanation:
                "Eight attempts 100 ms apart are used up within a second, while the outage lasts two. The retries achieved nothing except 8,000 attempts against a service that was down.",
            },
            {
              text: "They all get through once the service is back.",
              correct: false,
              explanation: "By the time it is back, every client has used its 8 attempts.",
            },
            {
              text: "Half get through, because the service recovers halfway.",
              correct: false,
              explanation: "No attempt lands after the outage: they are all within its first second.",
            },
          ],
        },
      },
      {
        title: "Back off",
        body: `[[exponentialBackoff|Exponential backoff]] doubles the wait after each failure: 100 ms, 200 ms, 400 ms and so on. The waits now add up to longer than the outage. Choose it in the diagram.`,
        widget: "retries",
        question: {
          prompt: "With backoff, clients outlast the outage, but most still fail. Why?",
          options: [
            {
              text: "They failed at the same moment and wait the same times, so they return together, far above what the service can take.",
              correct: true,
              explanation:
                "All 1,000 come back in the same 100 ms, over 8 times the capacity. Most fail again, back off again, and return together again: a [[thunderingHerd|thundering herd]].",
            },
            {
              text: "The waits are too long, so clients give up.",
              correct: false,
              explanation:
                "Look at the chart: the attempts arrive in tall spikes after the outage, not too late. They fail because they all arrive at once.",
            },
            {
              text: "The service is still down.",
              correct: false,
              explanation:
                "It is back after 2 seconds. The spikes after that are the clients arriving together.",
            },
          ],
        },
      },
      {
        title: "Add jitter",
        body: `[[jitter|Jitter]] makes each client wait a random time up to the backoff delay instead of exactly that delay. Choose it.`,
        widget: "retries",
        question: {
          prompt: "What does jitter change?",
          options: [
            {
              text: "Retries spread over time, so after the outage they arrive at a rate the service can serve, and nearly all get through.",
              correct: true,
              explanation:
                "The same clients and the same outage, but the random waits turn spikes into a trickle under the capacity line. Almost every request succeeds.",
            },
            {
              text: "Clients retry fewer times.",
              correct: false,
              explanation: "The number of allowed attempts is the same; only when they happen changes.",
            },
            {
              text: "The outage ends sooner.",
              correct: false,
              explanation:
                "The service is down for the same 2 seconds; jitter only changes how clients come back.",
            },
          ],
        },
      },
      {
        title: "A retry budget",
        body: `Retries multiply load: in the diagram, the service saw up to 8 attempts per request. When a service is overloaded rather than down, that extra load can keep it overloaded. A [[retryBudget|retry budget]] caps it: retries may be at most 20% of requests, and beyond that, failures are returned at once. Turn it on.`,
        widget: "retries",
        question: {
          prompt:
            "With the budget, no request gets through this 2-second outage. Why would a team want it anyway?",
          options: [
            {
              text: "It caps the extra load at 1.2 times the requests, so retries can never multiply a struggling service's load; short glitches still get retried.",
              correct: true,
              explanation:
                "During a long, total outage no retry policy helps. The budget keeps retries from turning an overload into a collapse, and clients get a fast error instead of waiting through attempts that cannot succeed.",
            },
            {
              text: "It makes more requests succeed.",
              correct: false,
              explanation:
                "Here it makes fewer succeed. Its value is limiting the harm retries can do, not rescuing more requests.",
            },
            {
              text: "It removes the need for backoff.",
              correct: false,
              explanation:
                "They work together: backoff and jitter spread the retries out, and the budget caps how many there are.",
            },
          ],
        },
      },
      {
        title: "Is it safe to retry?",
        body: `A request can fail after doing its work: the server charged the card, then the answer was lost on the way back. The client only sees a timeout. Retrying is safe only for [[idempotency|idempotent]] operations, where doing it twice changes nothing, such as setting a profile name.`,
        question: {
          prompt:
            'A client times out on "charge $20" and retries. What can go wrong, and how is it prevented?',
          options: [
            {
              text: "The customer can be charged twice; the client sends an idempotency key, and the server remembers keys it has already processed and returns the first result.",
              correct: true,
              explanation:
                "A timeout does not mean the charge failed. With a unique key per payment, the server recognizes the retry and does not charge again.",
            },
            {
              text: "Nothing: the first attempt failed, so retrying is harmless.",
              correct: false,
              explanation:
                "A timeout only says the answer did not arrive. The charge may well have gone through.",
            },
            {
              text: "The retry might be slow, so it should not use backoff.",
              correct: false,
              explanation:
                "Backoff is still right; the danger is doing the charge twice, which only an idempotency key prevents.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-21-rate-limiting",
    title: "Rate limiting with a token bucket",
    level: 7,
    summary: "Protecting a service from clients that send too much, while still allowing normal bursts.",
    concepts: ["rate-limiting", "token-bucket", "distributed-limits"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "Too many requests",
        body: `A buggy script, an eager customer or an attacker can send far more requests than a service should take from one client. [[rateLimiting|Rate limiting]] caps each client, and a common way is a [[tokenBucket|token bucket]]: the bucket holds up to a fixed number of tokens and refills at a steady rate. Each request spends one token; when none is left, the request is rejected straight away, usually with HTTP status 429, "too many requests".

The diagram limits one client that normally sends 10 requests a second, with a burst of 40 at 3 seconds and a busy spell of 30 a second from 6 to 8 seconds.`,
        widget: "rateLimit",
        question: {
          prompt:
            "With a bucket of 10 tokens refilled at 10 a second, what happens to the burst of 40 at 3 seconds?",
          options: [
            {
              text: "About 10 pass at once, the tokens in the full bucket, and the rest are rejected.",
              correct: true,
              explanation:
                "The steady traffic uses tokens exactly as fast as they refill, so the bucket is full when the burst arrives. Its 10 tokens let 10 requests through; the others find it empty.",
            },
            {
              text: "All 40 pass, because the average stays near 10 a second.",
              correct: false,
              explanation:
                "The bucket only knows its tokens: at most 10 can be spent at once, whatever the average is.",
            },
            {
              text: "None pass, because the burst is over the limit.",
              correct: false,
              explanation: "Requests are allowed one by one while tokens last, so the first 10 get through.",
            },
          ],
        },
      },
      {
        title: "Size and rate",
        body: `The two settings do different jobs: the bucket's size is the biggest burst allowed at once, and the refill rate is the most allowed over time. Try a bigger bucket and then a faster refill.`,
        widget: "rateLimit",
        question: {
          prompt:
            "A mobile app syncs by sending about 30 requests at once each minute, and averages well under one request a second. Which limit suits it?",
          options: [
            {
              text: "A bucket of about 30 to 40 tokens, refilled at about 1 a second.",
              correct: true,
              explanation:
                "The bucket lets each sync burst through at once, and by the next minute it has refilled. A client that tried to keep sending 30 a second would be held to about 1.",
            },
            {
              text: "A bucket of 1 token, refilled at 30 a second.",
              correct: false,
              explanation:
                "Each burst would be cut to one request at a time, while a client sending a steady 30 a second, far more than this app needs, would get through.",
            },
            {
              text: "No limit, since the average is low.",
              correct: false,
              explanation:
                "The limit is there for clients that misbehave, such as a bug that loops; well-behaved ones never notice a well-chosen limit.",
            },
          ],
        },
      },
      {
        title: "Many servers, one limit",
        body: `In a real deployment, the API runs on many servers behind a load balancer, and the question is where each user's bucket lives.`,
        question: {
          prompt:
            "An API runs on 10 servers, and each keeps its own bucket allowing a user 100 requests a minute. The load balancer spreads each user's requests over all of them. What limit does a user actually get?",
          options: [
            {
              text: "Up to about 1,000 a minute, since each of the 10 servers allows 100; a shared count, such as in a fast cache, gives one real limit.",
              correct: true,
              explanation:
                "Each server only sees a tenth of the user's requests. Keeping the counts in one shared store, or routing each user to the same server, makes the limit apply once. Many systems accept a small error from local counts in exchange for speed.",
            },
            {
              text: "Exactly 100 a minute, as configured.",
              correct: false,
              explanation:
                "Each server counts only the requests it sees, so the user's requests are counted ten times over, a tenth at a time.",
            },
            {
              text: "10 a minute, because the limit is divided between the servers.",
              correct: false,
              explanation: "Nothing divides the limit; each server applies its own full 100.",
            },
          ],
        },
      },
      {
        title: "Clients on the other side",
        body: `A rejected request should tell the client when to come back, for example with a Retry-After header, and well-behaved clients back off with jitter instead of retrying at once, as the retries lesson showed. Rate limits usually sit at the edge of a system, in an API gateway or load balancer, so rejected requests cost almost nothing to turn away.`,
      },
    ],
  },
  {
    id: "lesson-25-timeouts-and-breakers",
    title: "Timeouts and circuit breakers",
    level: 7,
    summary: "Keeping one slow dependency from taking everything down with it.",
    concepts: ["timeouts", "circuit-breakers", "cascading-failures", "graceful-degradation"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "Waiting forever",
        body: `Services call other services. A dependency that fails quickly is easy to handle; one that hangs, answering nothing, is far worse. A [[timeout]] limits how long a caller waits.`,
        question: {
          prompt:
            "A checkout service calls a fraud-check service that starts hanging, with no timeout set. What happens to checkout?",
          options: [
            {
              text: "Its requests pile up waiting, it runs out of threads or connections, and it stops answering too, even for work unrelated to fraud checks.",
              correct: true,
              explanation:
                "Every waiting request holds resources. Once they are all taken, checkout fails as well, and services calling checkout start failing next: a [[cascadingFailure|cascading failure]].",
            },
            {
              text: "Checkout slows down a little but keeps working.",
              correct: false,
              explanation:
                "Without a timeout, waiting requests never give up, so they accumulate until nothing is left to serve new ones.",
            },
            {
              text: "The fraud-check service recovers because nobody else can call it.",
              correct: false,
              explanation:
                "Nothing about checkout's waiting helps the fraud service; it only drags checkout down with it.",
            },
          ],
        },
      },
      {
        title: "Stop calling for a while",
        body: `A timeout still waits the full timeout on every call. A [[circuitBreaker|circuit breaker]] goes further: after enough failures it opens, and calls fail immediately without trying the dependency. After a pause it lets a few calls through to test, and closes again if they succeed.`,
        question: {
          prompt: "What does an open circuit breaker achieve?",
          options: [
            {
              text: "The caller answers quickly instead of waiting on a dependency known to be failing, and the dependency gets breathing room to recover.",
              correct: true,
              explanation:
                "Fast failures keep the caller's resources free, and not sending traffic to a struggling service avoids keeping it overloaded, much as retry budgets do.",
            },
            {
              text: "It repairs the dependency.",
              correct: false,
              explanation: "It only stops sending it requests; recovery happens in the dependency itself.",
            },
            {
              text: "It retries each failed call until it succeeds.",
              correct: false,
              explanation: "That is the opposite: an open breaker sends fewer calls, not more.",
            },
          ],
        },
      },
      {
        title: "Fail softly",
        body: `When a call fails fast, the caller still has to decide what to show. Often a part of the page can simply be left out.`,
        question: {
          prompt: "A product page's recommendations service is down. What should the page do?",
          options: [
            {
              text: "Show the product without recommendations, or with a simple list of best sellers.",
              correct: true,
              explanation:
                "Buying the product is what matters; recommendations are extra. [[gracefulDegradation|Graceful degradation]] keeps the main function working while a part is missing.",
            },
            {
              text: "Show an error page until recommendations are back.",
              correct: false,
              explanation: "That turns a broken extra into a broken store.",
            },
            {
              text: "Wait until the recommendations service answers.",
              correct: false,
              explanation:
                "That is the hanging call again: the whole page waits on its least important part.",
            },
          ],
        },
      },
      {
        title: "Separate compartments",
        body: `Ships are divided into watertight compartments, or bulkheads, so one leak does not sink the ship. Services do the same with their resources.`,
        question: {
          prompt: "Why give calls to each dependency their own limited pool of connections or threads?",
          options: [
            {
              text: "A slow dependency can then only use up its own pool, while calls to every other dependency keep working.",
              correct: true,
              explanation:
                "With one shared pool, a single slow dependency can hold every connection. Separate pools are called bulkheads, after the ship compartments.",
            },
            {
              text: "It makes each call faster.",
              correct: false,
              explanation: "Calls are no faster; the point is that one dependency's trouble stays contained.",
            },
            {
              text: "It removes the need for timeouts.",
              correct: false,
              explanation:
                "Timeouts are still needed so the calls inside each pool give up; bulkheads limit how much a slow dependency can take.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-18-estimates",
    title: "Back-of-the-envelope estimates",
    level: 8,
    summary: "Turning users into requests per second, servers and storage with quick, rounded arithmetic.",
    concepts: ["estimation", "capacity-planning", "interviews"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "Why estimate",
        body: `Before drawing a design, it helps to know its size. 50 requests a second fits on one small server; 50,000 needs a fleet and probably a sharded database. A [[backOfTheEnvelope|back-of-the-envelope estimate]] finds which, with rounded numbers and a few minutes of arithmetic. Being within a factor of two or three is good enough: it is the order of magnitude that decides the design.

Two facts do most of the work. A day has 86,400 seconds, about 100,000. So 1 million requests a day is about 12 a second on average.`,
      },
      {
        title: "Users to requests",
        body: `Start from people and what they do, then divide by the seconds in a day.`,
        question: {
          prompt:
            "An app has 10 million daily active users, each making about 50 requests a day. About how many requests per second does it get on average?",
          options: [
            {
              text: "About 600",
              correct: false,
              explanation:
                "10 million × 50 is 500 million a day; divided by about 86,400 seconds that is nearer 5,800 a second, ten times more.",
            },
            {
              text: "About 5,800",
              correct: true,
              explanation:
                "10 million × 50 = 500 million requests a day, and 500 million ÷ 86,400 ≈ 5,800 a second. With the rounded 100,000 seconds, 5,000: close enough.",
            },
            {
              text: "About 58,000",
              correct: false,
              explanation:
                "That would be 500 requests per user per day. Check the zeros: 500 million ÷ about 100,000 is about 5,000.",
            },
          ],
        },
      },
      {
        title: "Plan for the peak",
        body: `Traffic is not flat: most apps are busiest in the evening and quietest at night. As a rough rule, peaks are often two to three times the average, and the design has to handle the peak. Servers also need headroom: the latency lesson showed the slowest requests suffer as a server passes about 70 to 80% busy.`,
        question: {
          prompt:
            "The same app peaks at three times its average, about 17,400 requests a second. Each server can handle about 1,600 a second at full use. How many servers should it plan for, keeping each under about 70% busy?",
          options: [
            {
              text: "About 4",
              correct: false,
              explanation:
                "That covers the average, 5,800 a second, at full use; the peak is three times that, and full use leaves no headroom.",
            },
            {
              text: "About 11",
              correct: false,
              explanation:
                "17,400 ÷ 1,600 ≈ 11 runs every server at 100% at the peak, where queues and slow requests pile up.",
            },
            {
              text: "About 16",
              correct: true,
              explanation:
                "At 70%, each server takes about 1,600 × 0.7 ≈ 1,100 a second, and 17,400 ÷ 1,100 ≈ 16. Teams usually add a little more so the system survives losing a server or two.",
            },
          ],
        },
      },
      {
        title: "Storage",
        body: `Storage estimates multiply how much is added per day by how long it is kept, and then by the number of copies kept for safety, often three.`,
        question: {
          prompt:
            "10 million users each upload 2 photos a day of about 200 KB. How much new photo storage is that per day, before copies?",
          options: [
            {
              text: "About 4 GB",
              correct: false,
              explanation:
                "20 million photos × 200 KB is 4 billion KB, which is 4 TB, a thousand times more.",
            },
            {
              text: "About 4 TB",
              correct: true,
              explanation:
                "10 million × 2 × 200 KB = 4,000,000,000 KB = 4 TB a day. Over a year that is about 1.5 PB, and with three copies about 4.4 PB: far beyond one machine, so the photos belong in object storage built for that.",
            },
            {
              text: "About 40 TB",
              correct: false,
              explanation: "Recount the zeros: 20 million × 200 KB = 4 billion KB = 4 TB.",
            },
          ],
        },
      },
      {
        title: "Numbers worth knowing",
        body: `A few approximate figures make estimates faster; exact values depend on hardware, so treat them as orders of magnitude. Reading from memory takes about 100 nanoseconds. A random read from an SSD takes about 100 microseconds, a thousand times longer. A round trip between machines in one data centre takes about half a millisecond, and between continents about 100 milliseconds or more.

So a request that makes ten database calls in sequence across a data centre spends about 5 ms just waiting on the network, and a user on another continent waits at least 100 ms for any answer, which is why services put copies of data near their users.`,
      },
    ],
  },
  {
    id: "lesson-19-interview-approach",
    title: "Approaching a design interview",
    level: 8,
    summary:
      "A way through an open-ended design question: requirements, estimates, a simple design, then its bottlenecks.",
    concepts: ["interviews", "requirements", "trade-offs"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "An open question",
        body: `Design interviews start with something like "design a URL shortener" and leave nearly everything open. The interviewer is less interested in one right answer than in how you reason: what you ask, what you assume, how you size the problem, and how you weigh trade-offs.

A common shape for the conversation: clarify requirements, estimate the scale, sketch the interface and data, draw a simple design that works, then find its bottlenecks and improve them, explaining each trade-off.`,
      },
      {
        title: "Start with questions",
        body: `Requirements come in two kinds. **Functional** ones say what the system does: shorten a link, redirect to it, maybe expire links or count clicks. **Non-functional** ones say how well: how many users, how fast redirects must be, whether a redirect can ever fail.`,
        question: {
          prompt: 'The interviewer says: "Design a URL shortener." What is the best first move?',
          options: [
            {
              text: "Ask how many links are created and followed per day, whether links expire or are custom, and how fast and available redirects must be.",
              correct: true,
              explanation:
                "These answers decide the design: a few thousand redirects a day fit one server, billions need caching and sharding. Asking also shows you design for requirements, not for a favourite architecture.",
            },
            {
              text: "Start drawing load balancers, caches and a sharded database right away.",
              correct: false,
              explanation:
                "Without knowing the scale, you might build far too much or too little, and the interviewer cannot see why you chose any of it.",
            },
            {
              text: "Choose the database product first.",
              correct: false,
              explanation:
                "The product follows from the requirements: read and write rates, data size and consistency needs come first.",
            },
          ],
        },
      },
      {
        title: "A simple design first",
        body: `Once the scale is known, draw the simplest design that meets the requirements, then improve it. Starting simple gives a working baseline to reason from, and every addition then has a reason you can state.`,
        question: {
          prompt:
            "Redirects for a URL shortener are read about 100 times for every link created, and some links are far more popular than others. Which improvement should come first, once the basic design is drawn?",
          options: [
            {
              text: "A cache in front of the database for redirects, since reads dominate and popular links repeat.",
              correct: true,
              explanation:
                "Reads outnumber writes 100 to 1 and popularity is skewed, which is exactly what a cache serves well. It cuts database load and redirect latency cheaply, as the caching lessons showed.",
            },
            {
              text: "Sharding the database by link id.",
              correct: false,
              explanation:
                "Sharding may come later for very large data, but it is costly; a cache solves the read load first.",
            },
            {
              text: "Multi-leader replication across regions.",
              correct: false,
              explanation:
                "It speeds up writes far from the leader at the cost of conflicts, and writes are the rare operation here.",
            },
          ],
        },
      },
      {
        title: "Talk about trade-offs",
        body: `Every choice gives something up, and naming what is the heart of a good answer: a cache adds staleness and a new failure mode; replicas add replication lag; sharding makes queries across shards harder. Saying "I would do X, which costs Y; if the requirement were Z, I would choose W instead" shows judgement.

The problems in this app follow the same path: each starts with a story and targets, and the check plays the role of the interviewer's follow-up questions with traffic that is a bit higher than the story's.`,
        question: {
          prompt:
            "You add read replicas to take load off the database. What is the most important trade-off to mention?",
          options: [
            {
              text: "Replicas trail the primary, so a user may not see their own change right away unless reads after a write go to the primary.",
              correct: true,
              explanation:
                "Replication lag is the core cost of replicas. Naming it, and how to handle read-your-writes, is what turns a list of components into a reasoned design.",
            },
            {
              text: "Replicas make writes faster.",
              correct: false,
              explanation:
                "Writes still all go to the primary, and each replica must apply every one of them; replicas help reads, not writes.",
            },
            {
              text: "Replicas remove the need for backups.",
              correct: false,
              explanation:
                "A replica copies mistakes too: a bad delete reaches every replica within moments. Backups protect against that; replicas do not.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-20-url-shortener",
    title: "Case study: a URL shortener",
    level: 8,
    summary:
      "A classic interview question worked end to end: requirements, estimates, short codes, caching and analytics.",
    concepts: ["case-study", "estimation", "caching", "interviews"],
    unlockedComponents: ["clients", "server", "load_balancer", "database", "cache", "queue", "worker"],
    startingDesign: design([], []),
    steps: [
      {
        title: "The question and its scale",
        body: `"Design a URL shortener": a service that turns a long link into a short code of a few characters, and redirects anyone who opens the short link. After asking about scale, suppose the answers are: 100 million new links a month, 10 billion redirects a month, links kept for 10 years, and redirects must be fast and almost never fail.

A month has about 2.6 million seconds.`,
        question: {
          prompt: "10 billion redirects a month is roughly how many per second on average?",
          options: [
            {
              text: "About 400",
              correct: false,
              explanation: "10 billion ÷ 2.6 million seconds is about 3,900, ten times more.",
            },
            {
              text: "About 3,900",
              correct: true,
              explanation:
                "10,000,000,000 ÷ 2,600,000 ≈ 3,850 a second. With peaks perhaps one and a half times that, plan for around 6,000. Creating links is 100 times rarer: about 40 a second.",
            },
            {
              text: "About 39,000",
              correct: false,
              explanation: "Recheck the division: 10 billion ÷ 2.6 million is about 3,850.",
            },
          ],
        },
      },
      {
        title: "How short can the code be?",
        body: `Each link needs a unique code. Using letters and digits (a–z, A–Z, 0–9) gives 62 choices per character, so 6 characters allow 62⁶, about 57 billion codes.`,
        question: {
          prompt: "Over 10 years at 100 million links a month, how many characters does the code need?",
          options: [
            {
              text: "5",
              correct: false,
              explanation: "62⁵ is about 916 million codes, used up in under a year at 100 million a month.",
            },
            {
              text: "6",
              correct: true,
              explanation:
                "10 years × 12 months × 100 million = 12 billion links, and 62⁶ ≈ 57 billion codes leaves plenty of room. Codes can come from a counter turned into base 62, or from a hash of the link, which then has to handle the rare collision.",
            },
            {
              text: "10",
              correct: false,
              explanation:
                "It works, but 62¹⁰ is far more than needed, and the point of the service is short links.",
            },
          ],
        },
      },
      {
        title: "A first design",
        body: `Redirects are a read: look up the code and send the user on. Here is a first design: a load balancer, five 4-core servers and a 2-core database holding the million links. The users send 6,000 requests a second, 1% of them new links.`,
        design: urlShortener(),
        task: {
          instruction: "Press play and find the bottleneck.",
          done: { kind: "runFor", seconds: 5 },
          feedback: `The servers are about 70% busy, but the database is saturated and about half the redirects fail. Every redirect reads it, and 6,000 reads a second is more than 2 cores can answer.`,
        },
      },
      {
        title: "Fix the read path",
        body: `Redirects outnumber new links 100 to 1, and a small share of links gets most of the clicks. Both point to the same fix.`,
        task: {
          instruction: "Add a cache, give it room for 20,000 links, and connect every server to it.",
          done: {
            kind: "all",
            conditions: [
              { kind: "connection", from: "server", to: "cache", every: true },
              { kind: "metric", metric: "errorRate", below: 0.001 },
              { kind: "metric", metric: "latencyP99Ms", below: 15 },
            ],
          },
          feedback: `The cache holds only 2% of the links, yet answers almost 80% of redirects, because popular links repeat. The database drops to under half busy, the errors are gone and the slowest redirects take under 10 ms, for about $28 a month more. In an interview, this is the moment to mention that a cached link can briefly outlive a deleted one.`,
          example: urlShortener(20_000),
        },
      },
      {
        title: "A viral link",
        body: `Interviewers often follow up with an extreme case.`,
        question: {
          prompt:
            "A celebrity shares one short link, and it suddenly gets 20% of all redirects. What happens to this design?",
          options: [
            {
              text: "Very little: one very popular link is the easiest case for the cache, which answers it from memory every time.",
              correct: true,
              explanation:
                "A hot key hurts when it all lands on one shard of a database. Here the link stays in the cache, so the database never sees those redirects. If even one cache node could not keep up, the link could be copied to several caches or kept in each server's memory.",
            },
            {
              text: "The database is overloaded by that one link.",
              correct: false,
              explanation:
                "After the first redirect the link is in the cache, so later redirects for it never reach the database.",
            },
            {
              text: "Redirects for every other link slow down, because the cache fills with copies of the viral one.",
              correct: false,
              explanation: "The cache stores each link once, however often it is read.",
            },
          ],
        },
      },
      {
        title: "Counting clicks",
        body: `A last common follow-up: the product team wants click counts per link.`,
        question: {
          prompt: "Where should clicks be counted?",
          options: [
            {
              text: "Each redirect puts a click event on a queue; workers add them up and write totals to the database in batches.",
              correct: true,
              explanation:
                "The redirect stays as fast as before, the counting happens in the background, and batching turns thousands of tiny writes into a few larger ones. Counts appear a few seconds late, which is fine for analytics.",
            },
            {
              text: "Each redirect also writes +1 to the link's row in the database before answering.",
              correct: false,
              explanation:
                "That adds 6,000 writes a second to the database that the cache just protected, and every redirect waits for its write. Popular links would also see many writes to the same row at once.",
            },
            {
              text: "Count clicks in the cache only.",
              correct: false,
              explanation:
                "Caches can drop items at any time to make room, so counts kept only there would be lost.",
            },
          ],
        },
      },
    ],
  },
].map((lesson) => LessonSchema.parse(lesson));
