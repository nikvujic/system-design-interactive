import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, database, edge, loadBalancer, server, steady } from "../parts";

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

export const DATABASE = ProblemSchema.parse({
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
});
