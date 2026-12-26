import { LessonSchema } from "@sdi/schema";
import { design, shopWithReports } from "../designs";

export const OLTP_OLAP = LessonSchema.parse({
  id: "lesson-49-oltp-olap",
  title: "Transactions and analytics",
  level: 6,
  summary:
    "Why the database that runs an app is a poor place for big reports, how column stores answer them by reading less, and how data gets from one to the other.",
  concepts: ["oltp", "olap", "column-stores", "data-warehouses", "etl"],
  unlockedComponents: ["database"],
  startingDesign: design([], []),
  steps: [
    {
      title: "Two kinds of query",
      body: `The database behind an app answers many small queries: show order 42, save a new order. That is [[oltp|OLTP]]. Analysts ask different questions: total sales per country this year. That is [[olap|OLAP]]: one query that scans millions of rows but needs only a couple of columns.

The diagram runs both against a normal, row-by-row database, and against a [[columnStore|column store]]. Start with the sales total.`,
      widget: "storageLayout",
      question: {
        prompt: "Why does the row store read ten times as much for the sales total?",
        options: [
          {
            text: "It keeps each order's 20 values together, so it has to read all of them.",
            correct: true,
            explanation:
              "The column store keeps each column together and reads just the two it needs: 160 MB instead of 1.6 GB. Values in one column are also alike, so they compress well, which shrinks the read further.",
          },
          {
            text: "It cannot add up numbers itself, so it sends every row to the app first.",
            correct: false,
            explanation: "It can add them up; it just reads far more data to do it.",
          },
          {
            text: "It has more rows, since each value of an order is stored in one of its own.",
            correct: false,
            explanation: "Both hold the same 10 million orders, laid out differently on disk.",
          },
        ],
      },
    },
    {
      title: "And the other way round",
      body: `Now pick "Show order 42".`,
      widget: "storageLayout",
      question: {
        prompt: "Why don't apps simply use a column store for everything?",
        options: [
          {
            text: "Saving or fetching one whole order means visiting 20 places instead of one.",
            correct: true,
            explanation:
              "The small, frequent queries of an app touch whole rows, which a row store keeps in one place. Writes are worse still: a column store prefers large batches over many single-row inserts.",
          },
          {
            text: "Column stores hold only numbers and dates, and orders also have text in them.",
            correct: false,
            explanation: "They hold any type. The issue is how one row's values are spread out.",
          },
          {
            text: "Column stores are slower for every kind of query, but need far less space.",
            correct: false,
            explanation:
              "For the sales total it read a tenth as much. Each layout wins for its own kind of query.",
          },
        ],
      },
    },
    {
      title: "Keep reports off production",
      body: `A big report on the production database competes with customers for its disks and cores; one heavy query can slow every checkout. So analytics usually runs on a separate [[dataWarehouse|data warehouse]], a column store fed with copies of the production data.`,
      widget: "storageLayout",
      question: {
        prompt: "How does production data usually reach the warehouse?",
        options: [
          {
            text: "Jobs or a stream of changes copy it over, minutes to hours behind.",
            correct: true,
            explanation:
              "[[etl|ETL]] copies and reshapes data in batches; [[changeDataCapture|change data capture]] streams each change as it happens. Either way, reports see slightly old data, which is fine for analysis.",
          },
          {
            text: "The app writes every order to both databases, in the same request.",
            correct: false,
            explanation:
              "That is a dual write: if one write fails, the two disagree, as the outbox lesson showed. Copying from the production database's log avoids it.",
          },
          {
            text: "Analysts query a read replica of production, which is the warehouse.",
            correct: false,
            explanation:
              "That keeps reports off the primary, and small teams often start there, but a replica is still a row store, so large scans stay slow.",
          },
        ],
      },
    },
    {
      title: "Four reports a second",
      body: `The effect is easy to see. This shop has 1,200 customers' requests a second on a 4-core database, which keeps it about a third busy. Its analysts run just 4 reports a second on the same database, each taking a core for about 400 ms.`,
      design: shopWithReports(),
      task: {
        instruction: "Press play and watch the latency and the database for ten seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 10 },
            { kind: "metric", metric: "latencyP99Ms", above: 50 },
          ],
        },
        feedback: `The slowest 1% of requests take hundreds of milliseconds and some fail, although each customer's query needs about one. The reports hold the cores, and everything else waits behind them.`,
      },
    },
    {
      title: "A copy for the reports",
      body: `The first step many teams take is a copy of the database that only the reports use. Connecting a database to another makes the second a copy of the first, which receives every change shortly after it is saved. A second database, **db-reports**, is ready but not connected.`,
      design: shopWithReports({ copy: 4, connected: false }),
      task: {
        instruction:
          "Connect **db** to **db-reports**. Remove the connection from **reports** to **db** and connect **reports** to **db-reports** instead. Then press play and watch for ten seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connectionBetween", from: "db", to: "db-reports", exists: true },
            { kind: "connectionBetween", from: "shop", to: "db", exists: true },
            { kind: "connectionBetween", from: "reports", to: "db-reports", exists: true },
            { kind: "connectionBetween", from: "reports", to: "db", exists: false },
            { kind: "runs" },
            { kind: "runFor", seconds: 10 },
            { kind: "metric", metric: "latencyP99Ms", below: 20 },
          ],
        },
        feedback: `The customers are fast again with the same reports running. Too many reports now only slow down other reports. A warehouse goes one step further: its column store also makes each report read less.`,
        example: shopWithReports({ copy: 4 }),
      },
    },
  ],
});
