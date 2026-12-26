import { LessonSchema } from "@sdi/schema";
import { historyLoad } from "../designs";
import { drawing } from "../drawing";

export const DATA_PIPELINES = LessonSchema.parse({
  id: "lesson-77-data-pipelines",
  title: "Data pipelines: batches, streams and backfills",
  level: 6,
  summary:
    "Moving data from apps to reports: when a nightly batch is enough, why raw data is kept, what one row means, jobs that are safe to run again, and loading the past without hurting customers.",
  concepts: [
    "data-engineering",
    "batch-processing",
    "stream-processing",
    "idempotency",
    "backfills",
    "data-quality",
  ],
  unlockedComponents: ["worker"],
  startingDesign: drawing(`
      service shop 0,0.7 Shop
      data day 1.2,0 A day of orders
      warehouse report 2.4,0 Report
      shop > day : all day long
      day > report : one batch job at night
      data stream 1.2,1.4 Stream of events
      service act 2.4,1.4 Processing
      shop > stream : each event
      stream > act : seconds later
    `),
  steps: [
    {
      title: "Daily or right away?",
      body: `A [[dataPipeline|data pipeline]] moves data from where it is made to where it is used. It can run as a [[batchJob|batch job]], say every night over the whole day's orders, or as [[streamProcessing|stream processing]], handling each event as it arrives.

A batch is simpler to build, to test and to run again. A stream gives newer results, at the price of machines that run all day, late events and state to recover after a crash. What decides is [[freshness]]: how old may the data be before someone acts wrongly on it?`,
      question: {
        prompt:
          "Finance wants yesterday's revenue at 8 in the morning, and the payments team wants to stop stolen cards while they are being used. Which fits?",
        options: [
          {
            text: "A nightly batch for finance and a stream for the stolen cards.",
            correct: true,
            explanation:
              "Nothing changes for finance if the numbers are ready at 3 or at 7 in the morning, so the simple solution wins. A stolen card found the next day is found too late, and that is worth the extra work of a stream.",
          },
          {
            text: "A stream for both, so that there is only one system to build and look after.",
            correct: false,
            explanation:
              "It would work, but finance would pay for freshness nobody uses, and a day's total is easier to check and to run again as a batch.",
          },
          {
            text: "A batch every night for both, since the amounts are the same in the end.",
            correct: false,
            explanation: "The card would be used all day before the job noticed.",
          },
        ],
      },
    },
    {
      title: "Load first, reshape later",
      body: `The classic order is [[etl|ETL]]: take data out, reshape it, load only the result. Data warehouses now have plenty of cheap storage and computing power, so many teams use [[elt|ELT]]: load the raw data as it is, then reshape it inside the warehouse and keep both.`,
      design: drawing(`
          data s1 0,0 Source
          service t1 1,0 Reshape
          warehouse w1 2,0 Warehouse: the result
          s1 > t1
          t1 > w1
          area ETL : s1 t1 w1
          data s2 0,2 Source
          warehouse r2 1,2 Warehouse: raw data
          warehouse w2 2,2 Warehouse: the result
          s2 > r2 : as it is
          r2 > w2 : reshape
          area ELT : s2 r2 w2
        `),
      question: {
        prompt:
          "A bug in the reshaping step has dropped refunds for a month. What does keeping the raw data change?",
        options: [
          {
            text: "The fixed step can run again over that month, without asking the source for it.",
            correct: true,
            explanation:
              "The source may no longer have it: apps overwrite and delete rows. Raw data that is never changed is what makes mistakes later in the pipeline repairable. It also holds personal data, so it needs an expiry date and limited access.",
          },
          {
            text: "The bug could not have happened, since the refunds would still be in the raw data.",
            correct: false,
            explanation:
              "The same mistake can be made inside the warehouse. What changes is how it is repaired.",
          },
          {
            text: "Reports become faster, since they can read the raw data and skip the reshaping step.",
            correct: false,
            explanation: "Reports read the reshaped tables either way.",
          },
        ],
      },
    },
    {
      title: "What is one row?",
      body: `Before building a table for reports, decide its [[grain]]: what one row stands for. A common layout has one large table of facts at one grain, such as one row per item sold, surrounded by small tables that describe customers, products and days.

Say an orders table holds a shipping fee per order. An analyst joins it with the items, one row per item, and adds up the fee.`,
      design: drawing(`
          data order 0,0.8 Order 42: fee $5
          data i1 1.2,0 Item: shirt
          data i2 1.2,0.8 Item: shoes
          data i3 1.2,1.6 Item: hat
          order > i1
          order > i2
          order > i3
          note 2,0.4 The join gives one row per item, and each row also carries the columns of its order.
        `),
      question: {
        prompt: "An order of 3 items had a $5 shipping fee. What does the sum say?",
        options: [
          {
            text: "$15: the join repeats the order's fee on each of its 3 rows.",
            correct: true,
            explanation:
              "The total looks plausible, so nobody notices. Keep values at the grain they belong to: add up fees in a table with one row per order, or split the fee over the items when building the table.",
          },
          {
            text: "$5, because it is one order and the database counts its fee once.",
            correct: false,
            explanation: "The database adds up rows, and after the join the order is on three of them.",
          },
          {
            text: "Nothing: tables of different grain cannot be joined at all.",
            correct: false,
            explanation:
              "They can, and the result is often useful. The danger is in adding up values that got repeated.",
          },
        ],
      },
    },
    {
      title: "Read only what is asked for",
      body: `Two years of events are too much to read for each question. Two things keep the work small. A [[columnStore|column store]] reads only the columns in the query, and a [[datePartition|partition by date]] keeps each day in its own piece, so a query with a date range opens only those days.`,
      design: drawing(`
          service q 0,1 Query
          data d1 1.4,0 Two years ago
          data d2 1.4,0.8 723 days in all
          data d3 1.4,1.6 The last 7 days
          area Table: 730 days : d1 d2 d3
          q > d3 : 5 columns of 7 days
        `),
      question: {
        prompt:
          "A table holds 730 days in 50 columns of similar size. A query needs 5 columns of the last 7 days. About how much of the table does it read?",
        options: [
          {
            text: "About 0.1%: 7 of the 730 days, and 5 of the 50 columns.",
            correct: true,
            explanation:
              "7/730 is about 1%, and a tenth of that is 0.1%. Many warehouses charge by the data read, so this is also the difference in cost. A query that forgets the date reads a hundred times more.",
          },
          {
            text: "About 1%: the 7 days it needs, with all of their columns.",
            correct: false,
            explanation:
              "That is what the partitions save. Reading only 5 of the 50 columns saves another nine tenths.",
          },
          {
            text: "All of it, since any of the rows could match the query.",
            correct: false,
            explanation: "Rows of other days are in other pieces, which the query never opens.",
          },
        ],
      },
    },
    {
      title: "Safe to run again",
      body: `Jobs fail halfway: a machine restarts, a network call times out. The scheduler then runs the job again. If yesterday's job adds its rows to a table, and it had already added half of them, the second run adds those twice.`,
      design: drawing(`
          service job 0,0.6 Yesterday's job
          warehouse sales 1.5,0.6 Sales table
          job > sales : adds yesterday's 10,000 rows
          note 0,1.4 The first run stopped halfway. The scheduler is about to start it again.
          note 1.5,1.4 Already here from yesterday: 5,000 rows.
        `),
      question: {
        prompt: "How should the job write yesterday's rows, so that running it again does no harm?",
        options: [
          {
            text: "Replace yesterday's partition as a whole, in one step.",
            correct: true,
            explanation:
              "However often it runs, the day ends up holding exactly one copy: the job is [[idempotency|idempotent]]. Replacing in one step also means that nobody reads a half-written day. Updating rows by a unique key works too, where rows cannot be replaced by the day.",
          },
          {
            text: "Check whether the table already has rows for yesterday, and skip the job if it does.",
            correct: false,
            explanation: "After a failure halfway it has some of them, so the rest would never be loaded.",
          },
          {
            text: "Turn off retries, and call someone when a job fails.",
            correct: false,
            explanation: "The person would then face the same question: run it again, or not?",
          },
        ],
      },
    },
    {
      title: "Filling in the past",
      body: `Sooner or later the past must be loaded again: a new column, a bug, a system being replaced. That is a [[backfill]], and it is often hundreds of times larger than a normal day.

Here a job loads old orders into the database that also runs the shop. The exporter puts rows in a queue, and four loaders of 16 cores write them as fast as they can.`,
      design: historyLoad(4, 16),
      task: {
        instruction: "Press play and watch the database and the latency for ten seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 10 },
            { kind: "metric", metric: "latencyP99Ms", above: 60 },
          ],
        },
        feedback: `The loaders fill the database with writes, and the customers' queries wait behind them or are refused. The shop is no busier than on any other day.`,
      },
    },
    {
      title: "Slowly enough",
      body: `The history has waited for years; customers will not wait a second. The queue can hold the rows, so the loaders can work at a pace that leaves room for the shop.`,
      task: {
        instruction: "Remove loaders until one is left, and set its **Cores** to 4. Watch the latency again.",
        done: {
          kind: "all",
          conditions: [
            { kind: "node", type: "worker", max: 1 },
            { kind: "setting", type: "worker", field: "cores", atMost: 6 },
            { kind: "runFor", seconds: 10 },
            { kind: "metric", metric: "latencyP99Ms", below: 35 },
            { kind: "metric", metric: "errorRate", below: 0.01 },
          ],
        },
        feedback: `The backlog now grows in the queue, where it hurts nobody, and shrinks once the exporter is done. A backfill is usually given a limit like this one, run at quiet hours, or sent to a copy of the database that no customer uses.`,
        example: historyLoad(1, 4),
      },
    },
    {
      title: "In the right order",
      body: `Real pipelines have dozens of jobs that need each other's results: load orders, load refunds, build the sales table, refresh the dashboard. Starting each at a fixed hour works until one of them runs late.`,
      design: drawing(`
          service o 0,0 Load orders
          service r 0,1.4 Load refunds
          service s 1.2,0.7 Build the sales table
          service d 2.4,0.7 Refresh the dashboard
          o > s : ready at 02:20
          r > s : still running
          s > d
          note 1.2,1.5 Set to start at 03:00, whatever happened before.
        `),
      question: {
        prompt:
          "Loading the refunds usually takes 20 minutes, so the sales table is built an hour later. Tonight the load takes 90 minutes. What should happen?",
        options: [
          {
            text: "The sales table waits for the load, since the scheduler knows that it depends on it.",
            correct: true,
            explanation:
              "This is [[orchestration]]: jobs start when what they need is ready, failed ones are retried, and what depends on them waits. Yesterday's correct dashboard is better than today's wrong one, as long as it says how old it is.",
          },
          {
            text: "The sales table is built on time, and the missing refunds are added the next night.",
            correct: false,
            explanation:
              "For a day, everyone would trust numbers without refunds, and nothing would tell them.",
          },
          {
            text: "The gap between the two is made two hours, which is enough for a night like this one.",
            correct: false,
            explanation: "That only moves the problem to a slower night, and makes every other night later.",
          },
        ],
      },
    },
    {
      title: "Finished is not the same as right",
      body: `A pipeline can succeed at every step and still be wrong. An app update stops sending the country, or half of the phones stop sending events: every job is green, and the report is off.`,
      design: drawing(`
          app a 0,0 Android phones
          app i 0,1.4 iPhones
          service job 1.1,0.7 Pipeline: succeeded
          warehouse report 2.2,0.7 Report
          a > job : 2 million events
          i > job : 0 events since Monday
          job > report : all jobs green
        `),
      question: {
        prompt: "Which check would catch that half of the phones stopped sending events?",
        options: [
          {
            text: "Comparing the day's number of rows with the same weekday in recent weeks.",
            correct: true,
            explanation:
              "The usual checks are few: is the data fresh, is the number of rows normal, are keys unique, are required columns filled. Run them before publishing a table, not after someone has used it.",
          },
          {
            text: "Checking that every job of the night has succeeded, with none started twice.",
            correct: false,
            explanation: "They did: half the usual rows load without any error.",
          },
          {
            text: "Checking that no required column is empty in any of the rows that arrived.",
            correct: false,
            explanation: "The rows that did arrive are complete. It would catch the missing country, though.",
          },
        ],
      },
    },
  ],
});
