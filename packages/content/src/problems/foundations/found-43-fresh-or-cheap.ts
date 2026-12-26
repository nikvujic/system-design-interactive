import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, edge, server } from "../parts";

/**
 * Parcel scans on their way to the tables behind reports: scanners -> server -> queue -> loader. Each scan takes a
 * core about 100 ms. A loader that runs every so many seconds takes 20 seconds to start; 0 is always on.
 */
const parcelScans = (rate: number, cores: number, runEverySeconds = 0, loaders = 1) => {
  const ids = Array.from({ length: loaders }, (_, i) => (loaders === 1 ? "loader" : `loader-${i + 1}`));
  return design(
    [
      { ...clients(rate), id: "scanners", writeShare: 0, popularitySkew: 0 },
      server("api", 2),
      { id: "scans", type: "queue" as const, maxDepth: 200_000 },
      ...ids.map((id) => ({
        id,
        type: "worker" as const,
        cores,
        serviceTime: { kind: "lognormal" as const, medianMs: 90, p99Ms: 240 },
        runEverySeconds,
        startupSeconds: 20,
      })),
    ],
    [edge("scanners", "api"), edge("api", "scans"), ...ids.map((id) => edge("scans", id))],
  );
};

/** An hour with 5 scans a second, and a plane whose parcels pass the scanners within two minutes. */
const planeHour = (name: string, scans: number, atSeconds: number) => ({
  name,
  durationSeconds: 3600,
  warmupSeconds: 600,
  events: [
    { atSeconds: 0, requestsPerSecond: 5 },
    { atSeconds, requestsPerSecond: scans },
    { atSeconds: atSeconds + 120, requestsPerSecond: 5 },
  ],
});

export const FRESH_OR_CHEAP = ProblemSchema.parse({
  id: "found-43-fresh-or-cheap",
  version: 1,
  title: "Fresh or cheap",
  phaseTitle: "Reports",
  track: "foundations",
  difficulty: 4,
  concepts: ["batch-processing", "stream-processing", "cost", "background-work"],
  lessons: ["lesson-77-data-pipelines", "lesson-10-background-work"],
  unlockedComponents: ["worker"],
  story: `At a sorting center, every parcel that passes a scanner makes an event. A loader cleans each scan, which takes a core about 100 ms, and writes it to the tables behind the reports. Most of the time 5 scans a second come in. When a plane lands, its parcels pass the scanners within two minutes, at 300 scans a second.

The loader is always on, with enough cores for a plane, and the design costs $1,150 a month. The managers who read the reports are happy with numbers up to 10 minutes old.

Have every scan taken by the loader within 10 minutes and keep errors under 0.1%, for less than $200 a month. The check plays an hour with one plane, and another with a fuller plane that lands at a worse moment.

The scanners, the server and the queue stay as they are. A loader that runs on a schedule takes 20 seconds to start.`,
  startingDesign: parcelScans(5, 36),
  locks: [{ node: "scanners" }, { node: "api" }, { node: "scans" }],
  visibleScenario: planeHour("An hour with one plane", 300, 1500),
  hiddenScenarios: [planeHour("A fuller plane, at a worse moment", 330, 1825)],
  targets: [
    { metric: "jobWaitMs", max: 600_000 },
    { metric: "errorRate", max: 0.001 },
    { metric: "monthlyCost", max: 200 },
  ],
  hints: [
    "Press play and select the loader. How busy are its 36 cores between two planes?",
    "Nobody needs a scan right away. What if the loader ran only now and then, and was paid for only while it runs?",
    "Each run is paid for from the moment it starts, and starting takes 20 seconds. What does running every minute pay for?",
    "A plane brings about an hour of work for one core. How long do your cores take for it, on top of the wait for the next run?",
  ],
  referenceSolutions: [parcelScans(5, 16, 300), parcelScans(5, 24, 300), parcelScans(5, 16, 480)],
  phases: [
    {
      title: "Stop that parcel",
      story: `The sorting center wants to use the scans for something new. When a scan shows that a parcel is on the wrong belt, a gate can still push it off, but only within 5 seconds. December is coming too, with planes that bring 400 scans a second.

Have every scan taken by the loader within 5 seconds and keep errors under 0.1%, now for less than $1,600 a month. The check also plays a plane with 10% more parcels.`,
      traffic: { scanners: 400 },
      visibleScenario: planeHour("An hour in December", 400, 1500),
      hiddenScenarios: [planeHour("10% more parcels", 440, 1825)],
      targets: [
        { metric: "jobWaitMs", max: 5000 },
        { metric: "errorRate", max: 0.001 },
        { metric: "monthlyCost", max: 1600 },
      ],
      hints: [
        "Press play. How long does a scan wait with the schedule that was right for the reports?",
        "A run takes 20 seconds to start. Can any schedule have a scan taken within 5 seconds?",
        "While a plane is unloaded there is no time to catch up later. How many cores do 440 scans a second at about 100 ms each keep busy?",
      ],
      referenceSolutions: [parcelScans(400, 50), parcelScans(400, 25, 0, 2)],
      guide: [
        {
          title: "Too late for the gate",
          body: `The traffic is now at 400 scans a second, as while a December plane is unloaded.`,
          question: {
            prompt: "Would it help to run the loader every second instead of every few minutes?",
            options: [
              {
                text: "No: each run takes 20 seconds to start, so a scan can wait at least that long.",
                correct: true,
                explanation:
                  "A run that is due while another is going is left out, so runs follow each other and each one starts up again. The loader would be paid for almost all the time and still be late.",
              },
              {
                text: "Yes: a scan would wait at most a second.",
                correct: false,
                explanation: "Only if a run could start at once. Starting takes 20 seconds every time.",
              },
              {
                text: "Yes, with enough cores.",
                correct: false,
                explanation: "More cores shorten the work of a run. They do not shorten its start.",
              },
            ],
          },
        },
        {
          title: "Always ready",
          body: `A loader that is always on takes each scan as it comes. It needs the cores for the busiest moment, and it is paid for in the quiet ones too.`,
          task: {
            instruction:
              "Select the loader, set **Run every** to 0 and **Cores** to 50. Run for ten seconds, then press **Check solution**.",
            done: {
              kind: "all",
              conditions: [
                { kind: "setting", type: "worker", field: "runEverySeconds", equals: 0 },
                { kind: "setting", type: "worker", field: "cores", atLeast: 46, atMost: 50 },
                { kind: "runs" },
                { kind: "runFor", seconds: 10 },
                { kind: "nodeMetric", type: "queue", metric: "oldestJobAgeMs", below: 5000 },
              ],
            },
            feedback: `Scans are taken the moment they come, for about $1,570 a month. That is ten times the price of the reports, and most of it pays for cores that wait for the next plane. Press **Check solution**.`,
            example: parcelScans(400, 50),
          },
        },
      ],
    },
  ],
  debrief: `Both loaders do the same work on the same scans. What differs is how long a scan may wait, and that decides the price.

A [[batchJob|batch job]] collects work and does it in one go. It keeps its cores busy while it runs and costs nothing in between, so the reports cost about $160 a month instead of $1,150. Its period has two limits. Running rarely makes the data old: a scan that just misses a run waits for the next one. Running often pays for the start again and again: 16 cores started every minute would cost more than $250.

A small loader that is always on could also empty the queue after each plane. With 6 cores it would be on time, for $250 a month, because it still pays for the quiet hours. The steadier the traffic, the smaller this difference gets, and with work all day long a batch saves little.

[[streamProcessing|Handling each event as it comes]] has to be ready for the busiest moment, since there is no time to catch up. That is worth paying for where someone acts on the answer within seconds, as the gate does. Many systems split the work: a small, quick check of every event as it comes, and a batch for everything that can wait. Here one loader does both, so the gate decides the price of the reports too.`,
  guide: [
    {
      title: "Ready for a plane",
      body: `The loader has 36 cores, enough to take every scan at once while a plane is unloaded. Between planes 5 scans a second come in.`,
      task: {
        instruction: "Press play and watch the loader for ten seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 10 },
            { kind: "nodeMetric", type: "worker", metric: "utilization", below: 0.1 },
          ],
        },
        feedback: `The loader is about 1% busy, and its cores cost $1,080 of the $1,150 a month. They wait for a plane, and nobody needs the scans that fast.`,
      },
    },
    {
      title: "How often?",
      body: `A loader can run on a schedule instead. Each run takes 20 seconds to start, works through the scans that have come by then, and stops. It is paid for from its start to its end.`,
      question: {
        prompt: "The reports may be 10 minutes old. Which schedule fits best?",
        options: [
          {
            text: "Every 5 minutes: well within the 10, with few starts to pay for.",
            correct: true,
            explanation:
              "A scan waits up to 5 minutes for a run, and after a plane also for the scans before it. That leaves room for both.",
          },
          {
            text: "Every minute: the reports are then as fresh as they can be.",
            correct: false,
            explanation:
              "Every run pays for 20 seconds of starting, so a third of each minute would be paid for before any work is done.",
          },
          {
            text: "Every 10 minutes: that is allowed, and has the fewest starts.",
            correct: false,
            explanation:
              "A scan that just misses a run would wait the whole 10 minutes, and then for the scans before it.",
          },
        ],
      },
    },
    {
      title: "Run, stop, repeat",
      body: `A plane brings 36,000 scans, about an hour of work for one core. With 16 cores a run gets through them in about 4 minutes.`,
      task: {
        instruction:
          "Select the loader, set **Run every** to 300 and **Cores** to 16. Run at 20× speed for about seven minutes of simulated time, so that the first run is over. Then press **Check solution**.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "worker", field: "runEverySeconds", atLeast: 240, atMost: 360 },
            { kind: "setting", type: "worker", field: "cores", atLeast: 16, atMost: 24 },
            { kind: "runs" },
            { kind: "runFor", seconds: 400 },
          ],
        },
        feedback: `The queue fills for five minutes and is empty again seconds after the loader starts. Between runs the loader costs nothing. Press **Check solution** to see what it does with a plane.`,
        example: parcelScans(5, 16, 300),
      },
    },
  ],
});
