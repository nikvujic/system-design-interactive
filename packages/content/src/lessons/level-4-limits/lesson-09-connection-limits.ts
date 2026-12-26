import { LessonSchema } from "@sdi/schema";
import { clients, database, edge, loadBalancer, server } from "../../problems/parts";
import { design } from "../designs";

/** 3,000 requests per second through three servers to a 4-core database allowing this many queries at once. */
const limitedDatabase = (maxConnections: number) => {
  const ids = ["api-1", "api-2", "api-3"];
  return design(
    [clients(3000), loadBalancer(), ...ids.map((id) => server(id, 4)), { ...database(4), maxConnections }],
    [edge("users", "lb"), ...ids.flatMap((id) => [edge("lb", id), edge(id, "db")])],
  );
};

export const CONNECTION_LIMITS = LessonSchema.parse({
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
});
