import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const INDEXES_AND_MODELS = LessonSchema.parse({
  id: "lesson-28-indexes-and-models",
  title: "Indexes and data models",
  level: 6,
  summary:
    "What indexes cost, when a key-value or document store fits better than a relational database, and why large systems copy data.",
  concepts: ["indexes", "relational-databases", "key-value-stores", "denormalization"],
  unlockedComponents: [],
  startingDesign: drawing(`
      service api 0,0 Server
      data orders 1.6,0 orders: 50M rows
      api > orders : orders of customer 42?
      note 1.6,0.8 Row 1: customer 9. Row 2: customer 871. Row 3: customer 42. Row 4: customer 5. And so on.
    `),
  steps: [
    {
      title: "A slow query",
      body: `Without help, a database answers "find all orders of customer 42" by reading every row. An [[index]] is a sorted structure, often a [[bTree|B-tree]], that leads straight to the matching rows.`,
      question: {
        prompt:
          "A query finds orders by customer id in a table of 50 million rows and takes seconds. What is the usual fix?",
        options: [
          {
            text: "Add an index on the customer id, so that it need not read every row.",
            correct: true,
            explanation:
              "The database then reads a few pages of the index and the matching rows, instead of all 50 million rows.",
          },
          {
            text: "Add read replicas, so that the reading is shared by several machines.",
            correct: false,
            explanation:
              "Each replica would still read all 50 million rows for this query; replicas share load, they do not make a query cheaper.",
          },
          {
            text: "Cache the whole table, so that its rows are read from memory instead.",
            correct: false,
            explanation:
              "Scanning 50 million rows in memory is faster than on disk, but still far slower than an index lookup.",
          },
        ],
      },
    },
    {
      title: "Not every column",
      body: `If indexes make reads fast, why not index everything?`,
      design: drawing(`
          service api 0,1 Server
          data t 1,1 orders
          data i1 2.2,-0.4 Index: customer
          data i2 2.2,0.5 Index: date
          data i3 2.2,1.4 Index: status
          data i4 2.2,2.3 Index: country
          api > t : one new order
          t > i1 : one more entry
          t > i2 : one more entry
          t > i3 : one more entry
          t > i4 : one more entry
        `),
      question: {
        prompt: "Why not add an index on every column?",
        options: [
          {
            text: "Every write must update every index, so writes slow down and storage grows.",
            correct: true,
            explanation:
              "Indexes trade write speed and space for read speed. Unused indexes are pure cost. Add them for the queries that run often.",
          },
          {
            text: "Databases allow only one index per table, so it has to be chosen with care.",
            correct: false,
            explanation: "Tables commonly have several; the limit is the cost each one adds to writes.",
          },
          {
            text: "With many indexes, some lag behind the table and can return wrong results.",
            correct: false,
            explanation:
              "The database keeps indexes exactly in step with the table; the cost is work, not correctness.",
          },
        ],
      },
    },
    {
      title: "Choosing a model",
      body: `Relational databases store data in tables with relationships, support joins, flexible queries and transactions across tables. Key-value and document stores keep each item, such as a user's profile, together under one key, and spread easily across many machines, but offer fewer ways to query and combine data.`,
      design: drawing(`
          data u 0,0 users
          data o 1,0 orders
          data p 2,0 products
          u > o : one has many
          o > p : contain
          area Relational: tables that point to each other : u o p
          data k1 0,1.8 user:41
          data k2 1,1.8 user:42
          data k3 2,1.8 user:43
          area Key-value: everything about one user together : k1 k2 k3
        `),
      question: {
        prompt:
          "An app keeps user profiles that are always read and written whole, by user id, at very large scale, with no queries across users. Which fits best?",
        options: [
          {
            text: "A key-value or document store, sharded by user id.",
            correct: true,
            explanation:
              "Every access is one item by its key, which these stores do very well and spread over many machines easily. The relational features would go unused.",
          },
          {
            text: "A relational database with a table for every profile field.",
            correct: false,
            explanation:
              "It works, but every read would join tables to rebuild a profile that is always used whole.",
          },
          {
            text: "A search engine.",
            correct: false,
            explanation:
              "Search engines are for finding items by their contents, not for fetching one item by its id.",
          },
        ],
      },
    },
    {
      title: "Copying on purpose",
      body: `Showing a post with its author's name means combining two records. On one database that is a join; once posts and users live on different shards, it means a second request for every post.`,
      design: drawing(`
          service api 0,0.7 Server
          data posts 1.4,0 Shard 1: posts
          data users 1.4,1.4 Shard 7: users
          api > posts : 1 the 20 newest posts
          api > users : 2 to 21, one per author
          note 2.2,-0.1 Post 88: "Sunny today", by user 42.
          note 2.2,1.3 User 42: Ana. She changes her name about once in five years.
        `),
      question: {
        prompt: "How do large systems usually show each post's author name cheaply?",
        options: [
          {
            text: "Store a copy of the name with each post, and update the copies on the rare rename.",
            correct: true,
            explanation:
              "This [[denormalization]] makes the common read one lookup, at the cost of updating many copies on a rare write and accepting that they may briefly disagree.",
          },
          {
            text: "Join the posts with the users across the shards, each time that a page is read.",
            correct: false,
            explanation:
              "A join across shards means extra network requests on the hottest path, the reading of posts.",
          },
          {
            text: "Show the author's id with the post, and load the name when someone clicks on it.",
            correct: false,
            explanation: "It avoids the problem by making the product worse; users expect names.",
          },
        ],
      },
    },
  ],
});
