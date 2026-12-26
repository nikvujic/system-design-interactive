import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, database, edge, loadBalancer, server, steady } from "../parts";

/** Three servers sharing a 4-core database that allows this many queries at once. */
const limitedDatabase = (rate: number, maxConnections: number) => {
  const ids = ["api-1", "api-2", "api-3"];
  return design(
    [clients(rate), loadBalancer(), ...ids.map((id) => server(id, 4)), { ...database(4), maxConnections }],
    [edge("users", "lb"), ...ids.flatMap((id) => [edge("lb", id), edge(id, "db")])],
  );
};

export const REFUSED_WHILE_IDLE = ProblemSchema.parse({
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
});
