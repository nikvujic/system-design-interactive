import { ProblemSchema } from "@sdi/schema";
import { cache, design } from "../foundations-designs";
import { clients, database, edge, loadBalancer, server, steady } from "../parts";

/** Users and a small database with nothing between them, for a design built from scratch. */
const usersAndDatabase = (rate: number) => design([clients(rate), database(2)], []);

/** Users -> one server -> the database, optionally with a cache every server uses. */
const oneServerWithData = (rate: number, cores: number, cacheItems?: number) =>
  design(
    [clients(rate), server("api", cores), database(2), ...(cacheItems ? [cache(cacheItems)] : [])],
    [edge("users", "api"), edge("api", "db"), ...(cacheItems ? [edge("api", "cache")] : [])],
  );

export const CHEAPER_THAN_REPLICAS = ProblemSchema.parse({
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
});
