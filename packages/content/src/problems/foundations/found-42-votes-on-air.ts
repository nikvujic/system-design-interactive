import { ProblemSchema } from "@sdi/schema";
import { countedInWindows } from "../../lessons/designs";

/** The votes of a quiz show, counted per round of 10 seconds after this wait. */
const voteCount = (options: { wait?: number; partitions?: number; cores?: number; workers?: number } = {}) =>
  countedInWindows({ ...options, users: "viewers", stream: "votes" });

/** Two minutes of a show, so that ten rounds end after the first 20 seconds, which are left out. */
const showMinutes = (name: string, requestsPerSecond: number) => ({
  name,
  durationSeconds: 120,
  warmupSeconds: 20,
  events: [{ atSeconds: 0, requestsPerSecond }],
});

export const VOTES_ON_AIR = ProblemSchema.parse({
  id: "found-42-votes-on-air",
  version: 1,
  title: "Votes on air",
  track: "foundations",
  difficulty: 5,
  concepts: ["event-log", "windows", "late-events", "partitions"],
  lessons: ["lesson-55-ad-clicks", "lesson-61-message-log"],
  unlockedComponents: ["worker"],
  story: `During a live quiz show, viewers vote in an app. A round takes 10 seconds, and the votes of each round are counted from a stream. One vote in ten is sent late, 4 seconds after the viewer tapped on average, because the phone had a poor connection. It still belongs to the round in which the viewer tapped, but the counter publishes each round the moment it ends and drops what comes later.

The presenter reads the result out 8 seconds after a round, so every count must be out by then. Fewer than 1% of the votes may be missing from it. Errors must stay under 0.1%, for less than $700 a month. An ordinary show brings 600 votes a second. The check also plays a busier show and the final, with 1,100 a second.

The viewers and the server stay as they are. You can change the stream and the counter, and add more counters.`,
  startingDesign: voteCount(),
  locks: [{ node: "viewers" }, { node: "api" }],
  visibleScenario: showMinutes("An ordinary show", 600),
  hiddenScenarios: [showMinutes("10% more votes", 660), showMinutes("The final", 1100)],
  targets: [
    { metric: "lateDroppedShare", max: 0.01 },
    { metric: "resultDelayMs", max: 8000 },
    { metric: "errorRate", max: 0.001 },
    { metric: "monthlyCost", max: 700 },
  ],
  hints: [
    "Press play and select the counter. How soon after a round is its count out, and how many votes does it drop?",
    "The counter can keep a round open for a while after it ends. The presenter gives you 8 seconds. Does the wait need all of them?",
    "In the final the counter needs time to read the votes too. How many votes a second does one partition get through at about 10 ms each?",
    "Each partition being read keeps one core busy, so partitions and cores grow together.",
  ],
  referenceSolutions: [
    voteCount({ wait: 6, partitions: 12, cores: 12 }),
    voteCount({ wait: 7, partitions: 12, cores: 12 }),
    voteCount({ wait: 6, partitions: 12, cores: 6, workers: 2 }),
  ],
  debrief: `Two different things make a count late, and they need different answers.

Some votes reach the stream late. Only waiting helps against that, and every second of it delays every result. With votes that are 4 seconds late on average, a wait of 6 seconds brings the missing votes from almost 4% to under 1%. No wait brings them to zero, so someone has to decide how many may be missing. Here the presenter decides how long there is.

In the final the counter falls behind. The votes are in the stream in time and none of them is lost, but the count cannot come out before they are read. Eight partitions get through about 800 votes a second, so with 1,100 every round is later than the one before. More partitions, with a core for each, solve that, and a longer wait would make it worse.

Systems that need both a quick result and an exact one often publish twice: a first count on time, and a corrected one when the last votes are in.`,
  guide: [
    {
      title: "On time, but incomplete",
      body: `The counter puts each vote in the round in which the viewer tapped. It publishes a round as soon as it ends.`,
      task: {
        instruction: "Press play and watch the counter for fifteen seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 15 },
            { kind: "nodeMetric", type: "worker", metric: "lateDroppedShare", above: 0.01 },
          ],
        },
        feedback: `Each count is out within a fraction of a second, long before the presenter needs it, and almost 4% of the votes are missing. Those votes did arrive, only after their round was closed.`,
      },
    },
    {
      title: "How long is enough?",
      body: `A late vote comes 4 seconds after the tap on average. Most come sooner, and a few much later.`,
      question: {
        prompt: "What would a wait of 4 seconds after each round do?",
        options: [
          {
            text: "Save most of the votes that are dropped now, but not the very late ones.",
            correct: true,
            explanation:
              "About a third of them would still come too late, which is 1.4% of all votes. To get under 1%, the wait must be longer than the average delay.",
          },
          {
            text: "Save all of the votes that are dropped now, since they are 4 seconds late.",
            correct: false,
            explanation: "That is the average. A vote can also be 10 seconds late.",
          },
          {
            text: "Save half of the votes that are dropped now, since 4 seconds is the average.",
            correct: false,
            explanation:
              "It does better than that. Most delays are shorter than the average, which a few long ones pull up, and many late votes were cast early in the round.",
          },
        ],
      },
    },
    {
      title: "Use the time there is",
      body: `The presenter needs the count 8 seconds after a round. The counter also needs a moment to read the last votes.`,
      task: {
        instruction:
          "Select the counter and set **Wait for late events** to 6. Then watch for twenty seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "worker", field: "waitForLateSeconds", atLeast: 6, atMost: 7.5 },
            { kind: "runs" },
            { kind: "runFor", seconds: 20 },
            { kind: "nodeMetric", type: "worker", metric: "resultDelayMs", below: 8000 },
            { kind: "nodeMetric", type: "worker", metric: "lateDroppedShare", below: 0.015 },
          ],
        },
        feedback: `Each count now comes out about 6 seconds after its round, and it misses fewer than 1% of the votes. An ordinary show is fine. The final has almost twice as many votes.`,
        example: voteCount({ wait: 6 }),
      },
    },
    {
      title: "Ready for the final",
      body: `One partition is read one vote at a time, about 100 a second. The final brings 1,100 a second to 8 partitions. No more votes would be dropped, but each round would come out later than the one before.`,
      task: {
        instruction:
          "Set the **Partitions** of the stream to 12 and the **Cores** of the counter to 12. Then press **Check solution**.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "worker", field: "waitForLateSeconds", atLeast: 6, atMost: 7.5 },
            { kind: "setting", type: "stream", field: "partitions", atLeast: 12, atMost: 14 },
            { kind: "setting", type: "worker", field: "cores", atLeast: 12, atMost: 13 },
            { kind: "runs" },
          ],
        },
        feedback: `Twelve partitions with a core each read about 1,200 votes a second, enough for the final. Press **Check solution**.`,
        example: voteCount({ wait: 6, partitions: 12, cores: 12 }),
      },
    },
  ],
});
