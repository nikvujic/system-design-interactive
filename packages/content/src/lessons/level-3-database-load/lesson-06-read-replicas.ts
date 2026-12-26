import { LessonSchema } from "@sdi/schema";
import { sharedDatabase } from "../designs";

export const READ_REPLICAS = LessonSchema.parse({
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
});
