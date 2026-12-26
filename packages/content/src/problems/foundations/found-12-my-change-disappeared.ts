import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, database, edge, loadBalancer, peak, server, steady } from "../parts";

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

export const MY_CHANGE_DISAPPEARED = ProblemSchema.parse({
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
});
