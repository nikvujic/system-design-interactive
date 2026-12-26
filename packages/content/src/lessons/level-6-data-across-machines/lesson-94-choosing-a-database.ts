import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const CHOOSING_A_DATABASE = LessonSchema.parse({
  id: "lesson-94-choosing-a-database",
  title: "Choosing a database",
  level: 6,
  summary:
    "Which kind of database fits which kind of question: tables, documents, wide columns, time series and graphs, and what each further one costs.",
  concepts: ["nosql", "data-modeling", "databases"],
  unlockedComponents: [],
  startingDesign: drawing(`
  user t 0,0.7 A team
  data a 1.4,0 Relational
  data b 1.4,0.7 Key-value, document
  data c 1.4,1.4 Wide-column, series
  data d 1.4,2.1 Graph
  t > a : ?
  t > b : ?
  t > c : ?
  t > d : ?
`),
  steps: [
    {
      title: "Begin with the questions",
      body: `There are hundreds of databases and only a few kinds. What tells them apart is less how data looks than what is asked of it: how it is found, how much is read at once, how often it changes, and what must change together.`,
      question: {
        prompt:
          'A team says: "We have 300 GB of data. Which database should we use?" What is the most useful thing to ask back?',
        options: [
          {
            text: "Which questions the app asks most often, and how many reads and writes a second that makes.",
            correct: true,
            explanation:
              "300 GB fit into any of them. Whether an item is always fetched by its key, or searched and combined in new ways each week, points to one kind or another.",
          },
          {
            text: "Whether the data is structured or not, since that decides between SQL and NoSQL.",
            correct: false,
            explanation: "Nearly all data has a structure. If the database does not know it, the app has to.",
          },
          {
            text: "Which database large companies with that much data use, since it is proven there.",
            correct: false,
            explanation: "They use many, each for a problem of its own, and few teams have those problems.",
          },
        ],
      },
    },
    {
      title: "Things that all look different",
      body: `A shop sells shoes with a size and a color, laptops with memory and a screen, and wine with a year and a region. A page always shows one product with everything about it.`,
      design: drawing(`
  data s 0,0 Shoes: size, color
  data l 0,0.7 Laptop: memory
  data w 0,1.4 Wine: year, region
  user p 1.4,0.7 Product page
  s > p
  l > p
  w > p
`),
      question: {
        prompt: "How can these be stored so that a page needs one read?",
        options: [
          {
            text: "One document for each product, in a document store or in a JSON column of a relational table.",
            correct: true,
            explanation:
              "A document holds the fields that this product has. Many relational databases store and index such columns, so prices, stock and orders can stay in ordinary tables beside them. A document store of its own pays off when most of the data looks like this and is large.",
          },
          {
            text: "In one table with a column for every field that any of the products has.",
            correct: false,
            explanation:
              "It works for a few kinds. With hundreds, nearly every column of every row is empty.",
          },
          {
            text: "In a table with one row for each field: the product, its name and its value.",
            correct: false,
            explanation:
              'Every page then gathers thirty rows, and a filter such as "over 16 GB of memory and under $900" joins the table with itself for each condition.',
          },
        ],
      },
    },
    {
      title: "Written all the time, read in ranges",
      body: `A delivery company stores the position of 50,000 vans every 5 seconds, for two years. The usual question: where was van 12 on Tuesday afternoon?`,
      design: drawing(`
  service v 0,0 50,000 vans
  data d 1.4,0 Positions
  user u 2.49,0 Where was van 12?
  v > d : 10,000 a second
  d > u : a few hours of one
`),
      question: {
        prompt: "That is 630 billion rows, written at 10,000 a second. Which kind fits?",
        options: [
          {
            text: "A wide-column store, with van and day as the partition key and time as the sort key.",
            correct: true,
            explanation:
              "All positions of one van and day lie together in order, so the question reads one short stretch on one machine. Such stores take writes on every machine, and most are built on [[lsmTree|LSM trees]], which are good at taking in new rows. The day in the key keeps a partition from growing without end.",
          },
          {
            text: "One relational database on a strong machine, with an index on the van and the time.",
            correct: false,
            explanation:
              "10,000 writes a second are possible on a strong machine. Two years of them do not fit on one, and every shard would have to be managed by hand.",
          },
          {
            text: "A graph database, since vans drive on roads and roads connect places to each other.",
            correct: false,
            explanation:
              "The question is about one van and a range of time, not about how things are connected.",
          },
        ],
      },
    },
    {
      title: "Numbers over time",
      body: `Now the vans also send fuel level, speed and engine temperature. People look at charts: the average fuel use of all vans per week, for a year.`,
      design: drawing(`
  service v 0,0.7 Vans, every 5 s
  data t 1.2,0.7 Time series
  user c 2.4,0 Chart: last hour
  user y 2.4,1.4 Chart: last year
  v > t : fuel, speed
  t > c : every value
  t > y : weekly averages
`),
      question: {
        prompt: "What does a time-series database add for this?",
        options: [
          {
            text: "It packs values tightly, keeps averages for old periods, and deletes old raw data.",
            correct: true,
            explanation:
              "Values next to each other are nearly the same, so they shrink to a fraction. A chart of a year reads the averages and not billions of rows. Several of these are extensions of a relational database, which saves running another system.",
          },
          {
            text: "Transactions over several vans, so that a chart never shows only half of a change.",
            correct: false,
            explanation: "Measurements are only added, one by one. Nothing has to change together.",
          },
          {
            text: "Exact values for all time, since it has the space for every single measurement.",
            correct: false,
            explanation: "Usually it is the other way round: exact for some weeks, averages after that.",
          },
        ],
      },
    },
    {
      title: "Friends of friends",
      body: `A network has 10 million people with 100 friends each. A page shows the friends of one person. A new feature should show how two people are connected, over up to five steps.`,
      design: drawing(`
  user a 0,0.7 Ana
  user b 0.8,0 Friend
  user c 0.8,1.4 Friend
  user d 1.6,0.7 Friend of a friend
  user e 2.4,0.7 Ben
  a > b
  a > c
  b > d
  c > d
  d > e
`),
      question: {
        prompt: "Is that a reason to use a graph database?",
        options: [
          {
            text: "For the new feature, yes: each step multiplies the people to look at by about 100.",
            correct: true,
            explanation:
              "After three steps there are up to a million people, and a relational database joins the table with itself for each step. A graph database follows links directly. It still has to visit them, so set a limit on the steps, and search from both ends.",
          },
          {
            text: "Yes, for everything: data about people belongs in one, since people are connected.",
            correct: false,
            explanation:
              "Names, settings and messages are found by a key. Links between people are only a small part of the data.",
          },
          {
            text: "No: a table with an index on both people answers either question just as quickly.",
            correct: false,
            explanation:
              "For one or two steps, yes. The fifth step would go through more pairs than the table has rows.",
          },
        ],
      },
    },
    {
      title: "Several at once",
      body: `A grown shop has its orders in a relational database, a search index for its products, a cache, and a warehouse for reports.`,
      design: drawing(`
  data o 0,0.7 Orders, products
  search s 1.4,0 Search index
  data c 1.4,0.7 Cache
  warehouse w 1.4,1.4 Warehouse
  o > s : a copy
  o > c : a copy
  o > w : a copy
`),
      question: {
        prompt: "What does each further database cost, besides its machines?",
        options: [
          {
            text: "One more copy that can be late or wrong, and one more system to know and look after.",
            correct: true,
            explanation:
              "So decide for each kind of data which place is the truth, and let the others be made from it, never written on their own. Add one when a question cannot be answered well enough without it.",
          },
          {
            text: "Nothing, since each of them is the best for its purpose and saves work elsewhere.",
            correct: false,
            explanation:
              "Each is, and the work is in between them: keeping copies in step, and knowing four systems at three in the morning.",
          },
          {
            text: "Twice the typing: whatever goes into the first has to be entered in the next as well.",
            correct: false,
            explanation:
              "Nobody should enter it twice. A stream of changes from the first one feeds the others.",
          },
        ],
      },
    },
    {
      title: "The ordinary choice",
      body: `A team of six starts a booking service for sports halls. They expect 2,000 requests a second in two years, and 500 GB of data. All six know relational databases.`,
      design: drawing(`
  user u 0,0.7 Sports clubs
  service a 1.1,0.7 Booking service
  data d 2.3,0.7 Which database?
  u > a : 2,000 a second
  a > d : 500 GB
`),
      question: {
        prompt: "What should they take, and how would they say it in an interview?",
        options: [
          {
            text: "A relational one: a hall must not be booked twice, and one machine carries the load.",
            correct: true,
            explanation:
              "That is a reason for each part: transactions, flexible queries, size. Then say what would change your mind, such as writes growing past what one machine can take, and which data would move first.",
          },
          {
            text: "A wide-column store: it spreads writes over many machines, so it is ready for growth.",
            correct: false,
            explanation:
              "It gives up checking bookings across rows, which they need today, for writes that they may never have.",
          },
          {
            text: "One of each kind at first: after a year, the numbers show which one works the best.",
            correct: false,
            explanation: "Six people would run five systems before the first hall is booked.",
          },
        ],
      },
    },
  ],
});
