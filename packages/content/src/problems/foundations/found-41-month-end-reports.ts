import { ProblemSchema } from "@sdi/schema";
import { shopWithReports } from "../../lessons/designs";

/** A minute with this many customers' requests and reports a second. */
const reportsMinute = (name: string, customers: number, reports: number) => ({
  name,
  durationSeconds: 60,
  warmupSeconds: 10,
  events: [
    { atSeconds: 0, clients: "customers", requestsPerSecond: customers },
    { atSeconds: 0, clients: "analysts", requestsPerSecond: reports },
  ],
});

export const MONTH_END_REPORTS = ProblemSchema.parse({
  id: "found-41-month-end-reports",
  version: 1,
  title: "Month-end reports",
  track: "foundations",
  difficulty: 5,
  concepts: ["olap", "replication", "isolation", "data-engineering"],
  lessons: ["lesson-49-oltp-olap", "lesson-77-data-pipelines"],
  unlockedComponents: ["database", "cache"],
  story: `Your analysts run their reports on the database that runs the shop. There are only about 4 reports a second against 1,200 requests from customers, but a typical one takes 400 ms of a core, and the shop has become slow and drops orders.

Keep the customers' pages fast, with a p99 under 20 ms, and errors under 0.1% for a budget of $800 a month. A report that takes longer than 10 seconds counts as an error, because the analyst gives up. At the end of the month everyone wants numbers at once: the check also plays 10 reports a second, and a day with 10% more customers.

The shop's server and the reports' server stay as they are. You can change the database and what the servers use.`,
  startingDesign: shopWithReports(),
  locks: ["customers", "analysts", "shop", "reports"].map((node) => ({ node })),
  visibleScenario: reportsMinute("A normal day", 1200, 4),
  hiddenScenarios: [
    reportsMinute("10% more customers", 1320, 4),
    reportsMinute("The end of the month", 1200, 10),
  ],
  targets: [
    { metric: "latencyP99Ms", max: 20 },
    { metric: "errorRate", max: 0.001 },
    { metric: "monthlyCost", max: 800 },
  ],
  hints: [
    "Press play and select the database. Which of the two servers sends it few queries that take long?",
    "A larger database helps on a normal day. What happens to it when the reports more than double?",
    "A database connected from another database is a copy of it. Who could use the copy?",
    "Ten reports a second need almost 5 cores. How many does the copy have?",
  ],
  referenceSolutions: [
    shopWithReports({ copy: 6 }),
    shopWithReports({ copy: 5 }),
    shopWithReports({ cores: 2, copy: 8 }),
  ],
  debrief: `Customers and analysts ask very different questions. A customer's query is over in a millisecond; a report holds a core for hundreds of them. With four such reports at once on a 4-core database, every order waits until one is done.

A bigger database only moves that point, and the end of the month reaches it: 12 cores cost more than two databases and still leave customers waiting. A copy for the reports separates the two. If the analysts overload it, they wait for each other and the shop does not notice. Read replicas of the shop's database would not do that here, because both servers' reads are spread over all of them.

The copy is slightly behind, which no report minds. Copying synchronously would tie the two together again: every order would wait for a database that is busy with reports.

This is the first step many teams take. The next is a [[dataWarehouse|data warehouse]], which keeps the data in a [[columnStore|column store]], so that each report also reads far less.`,
  guide: [
    {
      title: "Few, but heavy",
      body: `The analysts send one request for every 300 of the customers'. Look at what those few do.`,
      task: {
        instruction: "Press play and watch the latency and the database for ten seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 10 },
            { kind: "metric", metric: "latencyP99Ms", above: 50 },
          ],
        },
        feedback: `The shop needs only about a third of the database. The reports take the rest: whenever they hold all 4 cores, the customers' queries wait behind them, and once too many wait, the database refuses them.`,
      },
    },
    {
      title: "Bigger or separate?",
      body: `With 8 cores the database would manage a normal day. At the end of the month there are 10 reports a second instead of 4.`,
      question: {
        prompt: "What protects the customers whatever the analysts do?",
        options: [
          {
            text: "A database for the reports alone, kept up to date from the shop's.",
            correct: true,
            explanation:
              "Then too many reports can only slow down other reports. The shop's database just passes its changes on.",
          },
          {
            text: "A database with more cores, so that there is room for both of them.",
            correct: false,
            explanation:
              "It moves the limit, but customers and reports still share one queue. Enough cores for the end of the month would cost more than a second database.",
          },
          {
            text: "A cache in front of the database, which answers the customers.",
            correct: false,
            explanation:
              "It answers many of the customers' reads, but their other reads and every order still wait behind the reports.",
          },
        ],
      },
    },
    {
      title: "Give the reports a copy",
      body: `Connecting a database to another makes the second a copy of the first: it receives every change shortly after it is saved.`,
      task: {
        instruction:
          "Add a **Database** and connect the shop's database to it. Remove the connection from **reports** to the shop's database and connect **reports** to the copy instead. Then watch for ten seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connection", from: "database", to: "database" },
            { kind: "connectionBetween", from: "shop", to: "db", exists: true },
            { kind: "connectionBetween", from: "reports", to: "db", exists: false },
            { kind: "connection", from: "server", to: "database", nodes: ["shop", "reports"] },
            { kind: "runs" },
            { kind: "runFor", seconds: 10 },
            { kind: "metric", metric: "latencyP99Ms", below: 20 },
          ],
        },
        feedback: `The customers' pages are fast again, although the analysts run as many reports as before.`,
        example: shopWithReports({ copy: 4 }),
      },
    },
    {
      title: "Room for the end of the month",
      body: `The customers are safe now, but the reports count too: one that takes over 10 seconds is an error. A report takes a core for almost half a second on average, so 10 a second need almost 5 cores.`,
      task: {
        instruction: "Select the copy and set its **Cores** to 6, then press **Check solution**.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connection", from: "database", to: "database" },
            { kind: "connectionBetween", from: "shop", to: "db", exists: true },
            { kind: "connectionBetween", from: "reports", to: "db", exists: false },
            { kind: "connection", from: "server", to: "database", nodes: ["shop", "reports"] },
            // The shop's own database keeps its size, so the larger one is the copy.
            { kind: "setting", type: "database", node: "db", field: "cores", atMost: 4 },
            { kind: "setting", type: "database", field: "cores", atLeast: 5, atMost: 6 },
            { kind: "runs" },
          ],
        },
        feedback: `The copy has room for 10 reports a second, and both databases together cost less than one that could serve everybody. Press **Check solution**.`,
        example: shopWithReports({ copy: 6 }),
      },
    },
  ],
});
