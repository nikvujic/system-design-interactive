import { type Problem, ProblemSchema } from "@sdi/schema";
import { clients, database, edge, loadBalancer, server, steady } from "./parts";

const design = (nodes: object[], edges: object[]) => ({ schemaVersion: 2, nodes, edges });

/** Behind a load balancer: clients -> lb -> each server. */
const balanced = (rate: number, servers: object[], algorithm?: "round_robin" | "least_connections") =>
  design(
    [clients(rate), loadBalancer(algorithm), ...servers],
    [edge("users", "lb"), ...servers.map((s) => edge("lb", (s as { id: string }).id))],
  );

const single = (rate: number, cores: number) =>
  design([clients(rate), server("api", cores)], [edge("users", "api")]);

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
export const FOUNDATIONS: Problem[] = [
  {
    id: "found-01-one-server",
    version: 1,
    title: "One server isn't enough",
    track: "foundations",
    difficulty: 1,
    concepts: ["horizontal-scaling", "load-balancing"],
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
  },
  {
    id: "found-02-bigger-or-more",
    version: 1,
    title: "Bigger box or more boxes?",
    track: "foundations",
    difficulty: 2,
    concepts: ["vertical-scaling", "horizontal-scaling", "cost"],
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
  },
  {
    id: "found-03-busy-is-slow",
    version: 1,
    title: "Why is p99 so bad at 85% busy?",
    track: "foundations",
    difficulty: 2,
    concepts: ["utilization", "queueing", "latency-percentiles"],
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
  },
  {
    id: "found-04-round-robin",
    version: 1,
    title: "Round robin isn't fair",
    track: "foundations",
    difficulty: 3,
    concepts: ["load-balancing", "least-connections"],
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
  },
  {
    id: "found-05-database",
    version: 1,
    title: "The database is the bottleneck",
    track: "foundations",
    difficulty: 3,
    concepts: ["read-replicas", "bottlenecks"],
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
  },
].map((problem) => ProblemSchema.parse(problem));
