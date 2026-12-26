import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, database, edge, loadBalancer, server } from "../parts";

/**
 * An app on two continents, 500 requests a second from each with one write in ten, each sent to its
 * nearest region of two servers. The database is in North America; its copy in Europe answers the
 * European servers' reads and passes their writes on, and can take over after `takeOverAfterSeconds`.
 */
const copiedDatabase = (
  replication: "asynchronous" | "synchronous" = "asynchronous",
  takeOverAfterSeconds = 0,
) => {
  const region = (name: string, location: string) => [
    { ...loadBalancer(), id: `lb-${name}`, healthCheckIntervalMs: 1000, location },
    server(`${name}-1`, 4),
    server(`${name}-2`, 4),
  ];
  const db = (id: string, location: string) => ({ ...database(8), id, maxConnections: 400, location });
  return design(
    [
      { ...clients(500), id: "users-na", location: "north_america" },
      { ...clients(500), id: "users-eu", location: "europe" },
      {
        id: "dns",
        type: "dns" as const,
        routing: "nearest" as const,
        healthCheckIntervalMs: 5000,
        unhealthyAfter: 2,
        ttlSeconds: 30,
      },
      ...region("na", "north_america"),
      ...region("eu", "europe"),
      db("db-na", "north_america"),
      { ...db("db-eu", "europe"), replication, takeOverAfterSeconds },
    ],
    [
      edge("users-na", "dns"),
      edge("users-eu", "dns"),
      edge("dns", "lb-na"),
      edge("dns", "lb-eu"),
      ...["na-1", "na-2"].map((id) => edge("lb-na", id)),
      ...["eu-1", "eu-2"].map((id) => edge("lb-eu", id)),
      edge("na-1", "db-na"),
      edge("na-2", "db-na"),
      edge("eu-1", "db-eu"),
      edge("eu-2", "db-eu"),
      edge("db-na", "db-eu"),
    ],
  );
};

/** Three minutes; when the database in North America `fails`, it is down from 40 s nearly to the end. */
const databaseDay = (name: string, fails: boolean) => ({
  name,
  durationSeconds: 180,
  warmupSeconds: 15,
  events: [],
  outages: fails ? [{ node: "db-na", atSeconds: 40, durationSeconds: 135 }] : [],
});

export const WHEN_THE_DATABASE_FAILS = ProblemSchema.parse({
  id: "found-31-when-the-database-fails",
  version: 1,
  title: "When the database fails",
  track: "foundations",
  difficulty: 6,
  concepts: ["replication", "failover", "regions"],
  lessons: ["lesson-47-regions"],
  unlockedComponents: ["server"],
  story: `Your app serves North America and Europe from a region on each continent. Its database is in North America, with a copy in Europe that answers the European servers' reads. When the database in North America fails, every write fails with it, and so does every read from the American servers. Nothing takes its place.

The check plays three minutes in which the database fails for good after 40 seconds, and a normal day. Keep errors under 5% and the p99 under 150 ms in both. When a copy takes over, the writes still on their way to it are lost: losing a handful in a failure is accepted, but fewer than 10.

Everything stays as it is except the copy in Europe.`,
  startingDesign: copiedDatabase(),
  locks: ["users-na", "users-eu", "dns", "lb-na", "lb-eu", "na-1", "na-2", "eu-1", "eu-2", "db-na"].map(
    (node) => ({ node }),
  ),
  visibleScenario: databaseDay("The database fails", true),
  hiddenScenarios: [databaseDay("A normal day", false)],
  targets: [
    { metric: "latencyP99Ms", max: 150 },
    { metric: "errorRate", max: 0.05 },
    { metric: "lostWrites", max: 10 },
  ],
  hints: [
    "Press play and take db-na down. Which requests still work, and why?",
    'The copy in Europe has every change, or nearly. Look at its "Takes over after" setting.',
    "Until the copy takes over, about half of all requests fail. How many seconds of that fit in an error budget of 5% over the run?",
    "A synchronous copy loses no writes when it takes over. What does it cost on a day when nothing fails?",
  ],
  referenceSolutions: [copiedDatabase("asynchronous", 10), copiedDatabase("asynchronous", 5)],
  debrief: `A copy in another region is only a backup until something makes it the database. Here that is a [[failover]]: once the database has been down for the set time, the copy takes over, and the servers that used the old database reach it across the ocean. Real systems have a monitor that decides this, or a person who is paged.

The wait is a trade. While it lasts, about half of all requests fail. Wait too little, and a short network glitch that the database would have survived makes the copy take over anyway, after which two databases may each think they are in charge ([[splitBrain|split brain]]), a problem the simulation does not show. A wait of about ten seconds fits the error budget here; real systems often wait longer.

Writes copied [[asyncReplication|asynchronously]] are confirmed before they reach the copy, so the few still crossing the ocean are lost when it takes over. A synchronous copy loses none, but every write waits for it, which here pushes the p99 from about 116 ms to over 200 on every normal day. That is why far copies are usually asynchronous, and synchronous ones sit close by.`,
  guide: [
    {
      title: "The database fails",
      body: `American servers read and write in db-na. European servers read from db-eu, the copy, and send their writes on to db-na.`,
      task: {
        instruction: "Press play. Select db-na and, in the Inspect tab, press Take it down.",
        done: {
          kind: "all",
          conditions: [
            { kind: "outage", node: "db-na" },
            { kind: "metric", metric: "errorRate", above: 0.3 },
          ],
        },
        feedback: `About half of all requests fail: everything from the American servers, and every write from the European ones. Only European reads still work, answered by the copy.`,
      },
    },
    {
      title: "Why not lose nothing?",
      body: `Before letting the copy take over, decide how it should copy. A synchronous copy confirms no write until the copy has it too, so a takeover loses none.`,
      question: {
        prompt: "Why not make db-eu synchronous?",
        options: [
          {
            text: "Every write would wait for a trip across the ocean, even when nothing has failed.",
            correct: true,
            explanation:
              "The round trip to Europe is about 90 ms. Writes from Europe would cross it twice, and the p99 would rise from about 116 ms to over 200. Synchronous copies are kept close by, where the trip is short.",
          },
          {
            text: "A synchronous copy is only there for safety, and cannot take over as the primary.",
            correct: false,
            explanation:
              "It can, and it loses no confirmed writes when it does. The cost is paid on every write.",
          },
          {
            text: "A synchronous copy costs twice as much each month as one that is a little behind.",
            correct: false,
            explanation: "The machines are the same. The cost is in how long each write takes.",
          },
        ],
      },
    },
    {
      title: "Let the copy take over",
      body: `A copy can take over once the database it copies has been down for a set time. Each second of that wait, about half of all requests fail.`,
      task: {
        instruction:
          'Select db-eu, keep it asynchronous and set "Takes over after" to 10 seconds. Take db-na down again if it is back.',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "database", field: "replication", equals: "asynchronous" },
            { kind: "setting", type: "database", field: "takeOverAfterSeconds", atLeast: 1, atMost: 14 },
            { kind: "outage", node: "db-na" },
            { kind: "metric", metric: "errorRate", below: 0.01 },
          ],
        },
        feedback: `Ten seconds after db-na went down, db-eu took over: American servers now reach it across the ocean, and nothing fails. The Writes lost tile counts the few writes that were confirmed but still on their way to the copy. Press **Check solution**.`,
        example: copiedDatabase("asynchronous", 10),
      },
    },
  ],
});
