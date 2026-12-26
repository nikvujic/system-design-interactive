import { ProblemSchema } from "@sdi/schema";
import { keyValueShop } from "../foundations-designs";

/** A minute in which one machine of the NoSQL database is down for 25 seconds, at this many requests a second. */
const machineDown = (name: string, requestsPerSecond: number) => ({
  name,
  durationSeconds: 60,
  warmupSeconds: 10,
  events: [{ atSeconds: 0, requestsPerSecond }],
  outages: [{ node: "store", atSeconds: 20, durationSeconds: 25 }],
});

/** 2,000 cart requests a second, 40% of them writes. */
const cartShop = (store: object) => keyValueShop({ writeShare: 0.4, popularitySkew: 0.6 }, store);

export const CARTS_THAT_SURVIVE = ProblemSchema.parse({
  id: "found-37-carts-that-survive",
  version: 1,
  title: "Carts that survive a machine",
  track: "foundations",
  difficulty: 5,
  concepts: ["nosql", "quorums", "availability"],
  lessons: ["lesson-75-nosql", "lesson-11-quorums"],
  unlockedComponents: ["server"],
  story: `Your shop keeps its carts in a NoSQL database of four machines, with a single copy of each cart to save money. Last week a machine was down for less than half a minute, and every fourth shopper found their cart gone or could not change it.

Keep errors under 1% and the p99 under 30 ms while a machine is down and when it returns, with no more than 0.1% of reads returning an old cart, for less than $1,250 a month. The check plays a minute in which one machine is down for 25 seconds, and the same with 10% more traffic.

The users and the server stay as they are. You can change everything about the database except how long its work takes.`,
  startingDesign: cartShop({}),
  locks: [
    { node: "users" },
    { node: "api" },
    { node: "store", fields: ["readTime", "writeTime", "location"] },
  ],
  visibleScenario: machineDown("A machine goes down", 2000),
  hiddenScenarios: [machineDown("A machine goes down on a busier day", 2200)],
  targets: [
    { metric: "errorRate", max: 0.01 },
    { metric: "latencyP99Ms", max: 30 },
    { metric: "staleReadShare", max: 0.001 },
    { metric: "monthlyCost", max: 1250 },
  ],
  hints: [
    "Press play, select the database and press Take machine 1 down. Which carts are lost while it is gone?",
    "With two copies, a quorum is both of them. How many copies leave a quorum when one is missing?",
    "Three copies are three times the writes. Watch how busy the machines are, and what the one that returns has to catch up on.",
    "If the p99 is the target you miss, the returning machine is too busy to catch up and answer at once. Give the machines more room: more of them, or more cores each.",
  ],
  referenceSolutions: [
    cartShop({ copies: 3, machines: 7 }),
    cartShop({ copies: 3, machines: 8 }),
    cartShop({ copies: 3, machines: 5, cores: 3 }),
    cartShop({ copies: 3, machines: 3, cores: 4 }),
  ],
  debrief: `With one copy, a machine takes its share of the carts with it. Two copies do not help as much as they seem to: a [[quorum]] of two is both of them, so any loss still stops reads and writes. Three copies are the usual choice because they are the fewest that can lose one and still have more than half.

Asking a single copy for both reads and writes also survives, and costs less, but the machine that returns has missed 25 seconds of writes, and reads that ask it get old carts until it has caught up.

The surprise is often the return, not the failure. The machine has thousands of missed writes to apply while it already gets its full share of the traffic again. Machines that were busy but fine before the failure are then too busy, and the slowest requests take a quarter of a second. Room for a failure means room for the recovery too.`,
  guide: [
    {
      title: "One copy each",
      body: `Four machines, and each cart is on just one of them.`,
      task: {
        instruction: "Press play. Select the database and press Take machine 1 down.",
        done: {
          kind: "all",
          conditions: [
            { kind: "outage", node: "store" },
            { kind: "metric", metric: "errorRate", above: 0.1 },
          ],
        },
        feedback: `About a quarter of the requests fail: those for the carts that only machine 1 holds.`,
      },
    },
    {
      title: "How many copies?",
      body: `Reads and writes both wait for a [[quorum]], more than half of the copies.`,
      question: {
        prompt: "What is the smallest number of copies that keeps every cart working with one machine down?",
        options: [
          {
            text: "3",
            correct: true,
            explanation: "A quorum of three is two, so one copy can be missing.",
          },
          {
            text: "2",
            correct: false,
            explanation:
              "More than half of two is two, so both copies are needed and losing either stops the cart.",
          },
          {
            text: "5",
            correct: false,
            explanation:
              "Five survive two missing machines, which is more than asked for, and every write is then work for five machines.",
          },
        ],
      },
    },
    {
      title: "Room for the copies",
      body: `Each write is now work for three machines and each read for two, so the four machines would be nearly full, with nothing left for a failure or for catching up after it.`,
      task: {
        instruction:
          'Set "Copies of each item" to 3 and "Machines" to 7. Take machine 1 down for a while and bring it back. Then press **Check solution**.',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "nosql_database", field: "copies", atLeast: 3 },
            { kind: "setting", type: "nosql_database", field: "machines", atLeast: 7 },
            { kind: "outage", node: "store" },
            { kind: "metric", metric: "errorRate", below: 0.01 },
          ],
        },
        feedback: `No request fails, and no read is old, since two copies asked and two written always share one. When the machine returns it catches up with room to spare. Press **Check solution**.`,
        example: cartShop({ copies: 3, machines: 7 }),
      },
    },
  ],
});
