import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, database, edge, server } from "../parts";

/**
 * A ride app: riders -> booking -> db for trips, and cars -> tracker -> somewhere for their positions. That is the
 * trips' database with this many cores, or a NoSQL store of its own with these settings.
 */
const rideApp = (options: { databaseCores?: number; store?: object } = {}) => {
  const lognormal = (medianMs: number, p99Ms: number) => ({ kind: "lognormal" as const, medianMs, p99Ms });
  return design(
    [
      { ...clients(2000), id: "cars", writeShare: 1 },
      { ...clients(400), id: "riders", writeShare: 0.2 },
      { ...server("tracker", 4), queueCapacity: 200, serviceTime: lognormal(0.5, 2) },
      { ...server("booking", 2), queueCapacity: 200, serviceTime: lognormal(1, 4) },
      {
        ...database(options.databaseCores ?? 4),
        maxConnections: 300,
        readTime: lognormal(1.5, 6),
        writeTime: lognormal(5, 20),
      },
      ...(options.store
        ? [
            {
              id: "positions",
              type: "nosql_database" as const,
              machines: 3,
              copies: 1,
              cores: 2,
              maxConnections: 200,
              readConsistency: "one" as const,
              writeConsistency: "one" as const,
              readTime: lognormal(1, 4),
              writeTime: lognormal(1, 4),
              ...options.store,
            },
          ]
        : []),
    ],
    [
      edge("cars", "tracker"),
      edge("riders", "booking"),
      edge("booking", "db"),
      edge("tracker", options.store ? "positions" : "db"),
    ],
  );
};

const drive = (name: string, cars: number) => ({
  name,
  durationSeconds: 40,
  warmupSeconds: 10,
  events: [{ clients: "cars", atSeconds: 0, requestsPerSecond: cars }],
});

export const CARS_ON_THE_MAP = ProblemSchema.parse({
  id: "found-49-cars-on-the-map",
  version: 1,
  title: "Every car, every four seconds",
  track: "foundations",
  difficulty: 5,
  concepts: ["write-scaling", "nosql", "choosing-a-database", "cost"],
  lessons: ["lesson-32-ride-sharing", "lesson-75-nosql", "lesson-94-choosing-a-database"],
  unlockedComponents: ["nosql_database", "database", "cache", "queue", "worker"],
  story: `"Design Uber" usually turns into one question: where do the positions go?

Your ride app has 8,000 cars on the road, and each reports where it is every four seconds. That makes 2,000 writes a second, day and night. They go into the same database as the trips, where one write takes about 6 ms. Riders cannot book, because the database is full of positions.

A position is worth something for four seconds, until the next one arrives. A trip is worth money.

Keep errors under 0.1% and the p99 under 40 ms, for riders and cars alike, for at most $1,000 a month. The check also plays a rainy evening with 10% more cars.

The servers and the trips' database stay as they are, except that you may give the database more cores.`,
  startingDesign: rideApp(),
  locks: [
    { node: "cars" },
    { node: "riders" },
    { node: "tracker" },
    { node: "booking" },
    { node: "db", fields: ["maxConnections"] },
  ],
  visibleScenario: drive("An evening", 2000),
  hiddenScenarios: [drive("A rainy evening", 2200)],
  targets: [
    { metric: "errorRate", max: 0.001 },
    { metric: "latencyP99Ms", max: 40 },
    { metric: "monthlyCost", max: 1000 },
  ],
  hints: [
    "2,000 writes a second at about 6 ms each: how many cores does that keep busy, and what do they cost?",
    "A queue evens out a peak. Do the cars ever stop, so that a queue could empty?",
    "Positions need no transactions and no joins, only the latest value for each car. Which kind of database is made for that?",
  ],
  referenceSolutions: [
    rideApp({ store: {} }),
    rideApp({ store: { machines: 2 } }),
    rideApp({ store: { machines: 4, copies: 2 } }),
  ],
  debrief: `The trips and the positions looked like one kind of data, and are opposites. Trips are few, must never be lost, and belong together with riders, drivers and payments. Positions are many, are replaced after four seconds, and are only ever looked up by car. Kept together, the cheap data pushed out the valuable data.

A relational database does a lot for each write: it checks rules, updates indexes, and makes the change safe before it answers. For a trip that is worth paying for. A [[nosqlDatabase|key-value store]] does much less for each write, and spreads the cars over its machines.

A queue would have been a trap. It helps when work comes in bursts, and the cars never stop, so it would only fill up. A cache in front would not help either: it answers reads, and these are writes.

Should positions be kept in several copies? If a machine is lost, its cars are back on the map after four seconds, when they report again. One copy can be enough here, which would be reckless for trips. Many real systems keep positions in memory only, for the same reason, and send the full history to a stream for later.`,
  guide: [
    {
      title: "Full of positions",
      body: `Two kinds of users share one database: 400 riders a second, of which one in five writes, and 2,000 cars a second, all of which write.`,
      task: {
        instruction: "Press play and look at the database and the errors for ten seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 10 },
            { kind: "metric", metric: "errorRate", above: 0.3 },
          ],
        },
        feedback: `Most requests fail, the riders' among them. The cars' writes alone would need about 13 cores, and the database has 4.`,
      },
    },
    {
      title: "Which way out?",
      body: `Each way out has a price. A database with 16 cores would do, at $960 a month for the database alone.`,
      question: {
        prompt: "What would a queue between the tracker and the database do?",
        options: [
          {
            text: "It would fill up without end, since the cars never stop reporting.",
            correct: true,
            explanation:
              "A queue moves work to a quieter time, and there is none. After an hour the map would show where the cars were an hour ago.",
          },
          {
            text: "It would even out the writes, so that 4 cores would be enough for them.",
            correct: false,
            explanation:
              "They are even already: 2,000 in every second. Evened out, they still need 13 cores.",
          },
          {
            text: "It would lose the positions that the database has no time to write.",
            correct: false,
            explanation:
              "A queue keeps what it was given until it is full. Here, old positions pile up in it.",
          },
        ],
      },
    },
    {
      title: "A place for positions",
      body: `A NoSQL database writes a position in about 1 ms instead of 6, because it does less for it. Two copies would double the work, and for data that is replaced every four seconds one copy will do.`,
      task: {
        instruction:
          "Remove the connection from **tracker** to **db**. Add a NoSQL database with 3 machines of 2 cores, 1 copy, and connect the tracker to it. Let it run for ten seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connection", from: "server", to: "nosql_database", nodes: ["tracker"] },
            { kind: "connectionBetween", from: "tracker", to: "db", exists: false },
            { kind: "runFor", seconds: 10 },
            { kind: "metric", metric: "errorRate", below: 0.001 },
            { kind: "metric", metric: "latencyP99Ms", below: 40 },
          ],
        },
        feedback: `Riders can book again, and the trips' database has plenty of room. The positions have their own machines, for $360 a month. Press **Check solution**.`,
        example: rideApp({ store: {} }),
      },
    },
  ],
});
