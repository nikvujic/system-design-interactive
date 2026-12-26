import { LessonSchema } from "@sdi/schema";
import { sharedDatabase } from "../designs";

export const BOTTLENECKS = LessonSchema.parse({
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
});
