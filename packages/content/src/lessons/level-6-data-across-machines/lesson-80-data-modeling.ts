import { LessonSchema } from "@sdi/schema";
import { clients, database, edge, server } from "../../problems/parts";
import { design } from "../designs";
import { drawing } from "../drawing";

/**
 * 30 dashboards opened a second, each asking a 4-core warehouse one question. Adding up the raw rows takes a core
 * about 400 ms; `searchTime` sets another time, as for reading a table that holds the results.
 */
const dashboards = (searchTime = { kind: "lognormal" as const, medianMs: 400, p99Ms: 1500 }, cores = 4) =>
  design(
    [
      { ...clients(30), id: "analysts", writeShare: 0, searchShare: 1, timeoutMs: 10_000 },
      { ...server("dashboards", 2), queueCapacity: 200 },
      { ...database(cores), id: "warehouse", searchTime },
    ],
    [edge("analysts", "dashboards"), edge("dashboards", "warehouse")],
  );

export const DATA_MODELING = LessonSchema.parse({
  id: "lesson-80-data-modeling",
  title: "Data modeling",
  level: 6,
  summary:
    "Deciding which tables there are and what goes in them: one place for each fact in the app, facts and dimensions for reports, keeping history, results worked out in advance, and keys chosen for the questions asked.",
  concepts: [
    "data-modeling",
    "data-engineering",
    "normalization",
    "star-schema",
    "slowly-changing-dimensions",
    "nosql",
  ],
  unlockedComponents: [],
  startingDesign: drawing(`
      data o1 0,0 Order 1: customer 7
      data o2 0,1 Order 2: customer 7
      data o3 0,2 Order 3: customer 7
      data c 1.4,1 Customer 7: her email
      o1 > c
      o2 > c
      o3 > c
      note 2.1,0.8 Stored in one place. Every order only points to it.
    `),
  steps: [
    {
      title: "One place for each fact",
      body: `Data modeling is deciding which tables there are, what a row of each stands for, and how they point to each other. An app changes its data all day, so its tables are usually [[normalization|normalized]]: each fact is stored once. An order holds the customer's id, and the customer's email is only in the customer's row.`,
      question: {
        prompt: "A shop stored the customer's email in every order instead. What goes wrong first?",
        options: [
          {
            text: "A customer changes it, some orders keep the old one, and nobody knows which is right.",
            correct: true,
            explanation:
              "One change now has to reach many rows, and any that are missed disagree with the rest. Stored once, the email changes in one row, and every order leads to the new one.",
          },
          {
            text: "The orders table takes up too much space, since the same text is stored many times.",
            correct: false,
            explanation: "It grows a little, but storage is cheap. Copies that disagree are the real cost.",
          },
          {
            text: "Orders can no longer be found by customer, since an email is not a proper key.",
            correct: false,
            explanation: "They can, with an index on the email, until the email changes.",
          },
        ],
      },
    },
    {
      title: "Not every copy is a mistake",
      body: `The price of a product is in the product's row. When a customer buys it, the shop also writes the price into the order's item.`,
      design: drawing(`
          data item 0,0 Order item
          data product 1.4,0 Product: shoes
          item > product : points to
          note 0,0.8 Bought in March, price $80.
          note 1.4,0.8 Price today: $95.
        `),
      question: {
        prompt: "Is that a copy to remove?",
        options: [
          {
            text: "No: what the customer paid is a fact of its own, which the product's price is not.",
            correct: true,
            explanation:
              "The two values start out equal but mean different things: the price now, and the price agreed that day. Before removing a copy, ask whether it should change along with the original.",
          },
          {
            text: "Yes: the order can always look the price up in the product's row when it is needed.",
            correct: false,
            explanation: "After a price change, every old invoice would show an amount nobody paid.",
          },
          {
            text: "Yes, unless the copy makes the page so much faster that it is worth the space.",
            correct: false,
            explanation:
              "Speed can be a reason to copy, but here the order would be wrong without its own price, however fast the lookup.",
          },
        ],
      },
    },
    {
      title: "Tables for reports",
      body: `Reports ask other questions: sales per country, per product group, per week. Answering them from an app's many small tables takes long chains of joins, so a [[dataWarehouse|data warehouse]] often arranges the same data as a [[starSchema|star schema]].

In the middle is a **fact table** with one row per thing that happened. Around it are **dimension tables**, which describe who, what, where and when. The first decision is the [[grain]] of the facts.`,
      design: drawing(`
          data product 0,0 Product
          data customer 0,2 Customer
          data facts 1.2,1 Facts: sales
          data day 2.4,0 Day
          data place 2.4,2 Shop
          product > facts : what
          customer > facts : who
          facts > day : when
          facts > place : where
          note 1.15,1.7 What does one row of this table stand for?
        `),
      question: {
        prompt: "A shop wants sales by product group, country and week. Which fact table fits?",
        options: [
          {
            text: "One row per item of an order, with its amount and the keys of product, customer and day.",
            correct: true,
            explanation:
              "Every question is then the same shape: join a dimension or two, group, and add up. The finest grain can also answer questions nobody has asked yet, which totals cannot.",
          },
          {
            text: "One row per order, with its total and the keys of the customer, the country and the day.",
            correct: false,
            explanation:
              "An order can hold products of several groups, and its total cannot be split between them afterwards.",
          },
          {
            text: "One row per customer, with their country and the total of what they have bought so far.",
            correct: false,
            explanation: "The products and the days are gone, and the row changes with every order.",
          },
        ],
      },
    },
    {
      title: "When a customer moves",
      body: `Dimensions change slowly: a customer moves, a product changes groups. Ana lives in Serbia and moves to Germany on 1 March. The customer table can overwrite her country, or end the old row and add a new one. With a new row, each order keeps pointing to the row that was valid when it was placed. This is the problem of the [[slowlyChangingDimension|slowly changing dimension]].

Try both in the diagram, with both ways of counting sales per country.`,
      widget: "customerHistory",
      question: {
        prompt:
          "Last year's sales per country were already published. Which way of storing changes keeps them the same?",
        options: [
          {
            text: "Adding a row for each change, since old orders still point to the old country.",
            correct: true,
            explanation:
              "It also still answers the other question, by looking up each customer's current row. The price is more rows, and more care: counting the table's rows no longer counts customers.",
          },
          {
            text: "Overwriting, since there is then one clear row per customer and nothing is double.",
            correct: false,
            explanation:
              "Every move then changes the past: in the diagram, $100 of old sales go from Serbia to Germany. Overwriting is right for corrections, such as a misspelled name.",
          },
          {
            text: "Both keep them the same, as long as the orders themselves are never changed.",
            correct: false,
            explanation: "The orders stay the same. What changes is the country they are joined to.",
          },
        ],
      },
    },
    {
      title: "Numbers that do not add up",
      body: `Sales can be added up over any products, countries and days. Not every number works like that. Say a table holds the number of different visitors for each day.`,
      design: drawing(`
          data mon 0,0 Monday: 1,000
          data tue 0,0.8 Tuesday: 1,000
          data wed 0,1.6 Wednesday: 1,000
          service sum 1.4,0.8 The week: ?
          mon > sum
          tue > sum
          wed > sum
          note 2.2,0.3 Ana came on Monday, Tuesday and Wednesday. She is counted in each of these rows.
          note 0,2.4 The other four days also had 1,000 each.
        `),
      question: {
        prompt: "The week had 1,000 visitors each day. How many different visitors did the week have?",
        options: [
          {
            text: "It cannot be told: anywhere from 1,000 to 7,000.",
            correct: true,
            explanation:
              "Someone who came every day is in all seven numbers. Count the week from the visits themselves, or keep something for each day that can be merged, such as a [[hyperLogLog|HyperLogLog]].",
          },
          {
            text: "7,000, since each day adds 1,000 visitors.",
            correct: false,
            explanation: "Only if nobody came on two days of the week.",
          },
          {
            text: "1,000, since that is the average of the days.",
            correct: false,
            explanation: "Only if the same 1,000 people came every day.",
          },
        ],
      },
    },
    {
      title: "Averages of averages",
      body: `Serbia had 10 orders with an average of $100, and Germany 90 orders with an average of $20. A dashboard should show the average order of both together, from a table with one row per country.`,
      design: drawing(`
          data rs 0,0 Serbia: average $100
          data de 0,1.4 Germany: average $20
          service dash 1.4,0.7 Dashboard: both?
          rs > dash : 10 orders
          de > dash : 90 orders
          note 2.2,0.5 The middle between $100 and $20 is $60. Would that be right?
        `),
      question: {
        prompt: "What should each country's row hold?",
        options: [
          {
            text: "The sum of the orders and their number, so the dashboard divides after adding up.",
            correct: true,
            explanation:
              "($1,000 + $1,800) / 100 orders is $28. Store the parts that can be added, and work out averages, shares and rates last.",
          },
          {
            text: "The average, so that the dashboard can take the average of the two.",
            correct: false,
            explanation:
              "That gives $60, more than twice the real average, because 10 orders count as much as 90.",
          },
          {
            text: "The average, rounded to whole dollars so that no digits get lost.",
            correct: false,
            explanation: "Rounding is not the trouble. The number of orders behind each average is missing.",
          },
        ],
      },
    },
    {
      title: "Asked thirty times a second",
      body: `Everyone in the company opens the same sales dashboard, 30 times a second at the busiest hour. Each time, the warehouse adds up the raw rows again, which takes a core about 400 ms.`,
      design: dashboards(),
      task: {
        instruction: "Press play and watch the warehouse and the latency for fifteen seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 15 },
            { kind: "nodeMetric", type: "database", metric: "utilization", above: 0.95 },
            { kind: "metric", metric: "errorRate", above: 0.5 },
          ],
        },
        feedback: `The warehouse can answer about 8 of these a second, and 30 come, so most people give up after 10 seconds. With 16 cores it would just about cope, at $1,020 a month instead of $300, and each dashboard would still take half a second.`,
      },
    },
    {
      title: "Work it out once",
      body: `All those dashboards show the same few numbers. A [[summaryTable|summary table]] holds them ready, with one row per day, country and product group, refreshed by a job every hour. A dashboard then reads some hundred rows instead of millions, in about 5 ms.`,
      task: {
        instruction:
          "The model decides how much work a question is. Select **warehouse** and give its **Search time** a median of 5 ms and a p99 of 20 ms, as with a summary table. Then watch for ten seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "clients", field: "requestsPerSecond", atLeast: 30 },
            { kind: "setting", type: "database", field: "cores", atMost: 4 },
            { kind: "connection", from: "server", to: "database" },
            { kind: "runFor", seconds: 10 },
            { kind: "metric", metric: "errorRate", below: 0.01 },
            { kind: "metric", metric: "latencyP99Ms", below: 100 },
            { kind: "nodeMetric", type: "database", metric: "utilization", below: 0.3 },
          ],
        },
        feedback: `The same 4 cores are now about 5% busy. The price is that the numbers can be an hour old, that a job has to keep them right, and that a question the table does not cover still needs the raw rows. So keep both. Some databases keep such a table up to date themselves, called a **materialized view**.`,
        example: dashboards({ kind: "lognormal", medianMs: 5, p99Ms: 20 }),
      },
    },
    {
      title: "Keys for the questions",
      body: `A key-value [[nosqlDatabase|NoSQL database]] turns the order around. It finds items quickly only by their key, so the questions come first and the tables follow. A key often has two parts: a [[partitionKey|partition key]] that decides which machine has the item, and a [[sortKey|sort key]] that orders the items sharing it.`,
      design: drawing(`
          data k1 0,0 Machine 1
          data k2 0,1 Machine 2
          data k3 0,2 Machine 3
          app chat 1.4,1 Messaging app
          note 2.2,0.6 Opens one conversation and shows its latest 50 messages.
          area Items are found by their key : k1 k2 k3
        `),
      question: {
        prompt: "A messaging app opens a conversation by showing its latest 50 messages. Which key fits?",
        options: [
          {
            text: "The conversation as the partition key, and the time of the message as the sort key.",
            correct: true,
            explanation:
              "The messages of a conversation then lie together in order, and the question reads 50 neighbors on one machine.",
          },
          {
            text: "The id of the message as the partition key, and the time as the sort key.",
            correct: false,
            explanation:
              "One message is found quickly by its id, but a conversation's messages are spread over every machine.",
          },
          {
            text: "The day as the partition key, and the conversation as the sort key.",
            correct: false,
            explanation:
              "All of today's messages, from every conversation, would land on one machine, and a quiet conversation's latest 50 may be spread over months.",
          },
        ],
      },
    },
    {
      title: "A second question",
      body: `Later the app needs a new page: all messages in which a user was mentioned, newest first. The table's key does not help, because those messages are in many conversations.`,
      design: drawing(`
          app app 0,1 Page of mentions
          data c1 1.4,0 Conversation 12
          data c2 1.4,1 Conversation 80
          data c3 1.4,2 Conversation 4,711
          app > c1 : @ana?
          app > c2 : @ana?
          app > c3 : @ana?
          note 2.2,0.6 One key for each conversation, and there are millions of them.
        `),
      question: {
        prompt: "What is the usual answer in such a database?",
        options: [
          {
            text: "A second table with the user as the partition key, written along with each such message.",
            correct: true,
            explanation:
              "This is [[denormalization]]: one copy for each question. Reads stay quick, writes do more work, and something has to keep the copies in step. Some databases maintain such a table themselves and call it a secondary index.",
          },
          {
            text: "Reading every conversation of the user, and keeping the messages that mention them.",
            correct: false,
            explanation: "That reads the whole table for each page view.",
          },
          {
            text: "Changing the first table's key to the user, so that one table is enough for both.",
            correct: false,
            explanation: "Then the mentions are quick to find and the conversations are not.",
          },
        ],
      },
    },
  ],
});
