import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, edge, peak, server, steady } from "../parts";

/**
 * A programming contest site: submissions at `rate` a second go through an api server into a queue,
 * and `judges` workers with 16 cores run each against its tests, about 2 s of one core.
 */
const contest = (rate: number, judges: number) => {
  const ids = Array.from({ length: judges }, (_, i) => `judge-${i + 1}`);
  return design(
    [
      { ...clients(rate), writeShare: 0 },
      server("api", 4),
      { id: "submissions", type: "queue" as const, maxDepth: 100_000 },
      ...ids.map((id) => ({
        id,
        type: "worker" as const,
        cores: 16,
        serviceTime: { kind: "lognormal" as const, medianMs: 2000, p99Ms: 6000 },
      })),
    ],
    [edge("users", "api"), edge("api", "submissions"), ...ids.map((id) => edge("submissions", id))],
  );
};

export const CONTEST_DAY = ProblemSchema.parse({
  id: "found-21-contest-day",
  version: 1,
  title: "Contest day",
  track: "foundations",
  difficulty: 6,
  concepts: ["background-work", "queues", "bursts", "capacity-planning"],
  lessons: ["lesson-10-background-work", "lesson-64-code-judge"],
  unlockedComponents: ["worker"],
  phaseTitle: "Practice",
  story: `You run a site where people solve programming problems. The api server puts each submission on a queue and answers at once; a judge, a worker with 16 cores, runs the program against its tests, which keeps one core busy for about 2 seconds. People practicing send 20 submissions a second, and their verdicts take longer and longer to appear.

This problem has three phases, and each one builds on the design that passed the one before. For practice: no submission waits more than 1 second for a judge, and the site costs at most $2,200 a month. The server and the queue stay as they are. The check also runs with 10% more traffic.`,
  startingDesign: contest(20, 1),
  locks: [
    { node: "users", fields: ["dataItems", "popularitySkew", "writeShare"] },
    { node: "api" },
    { node: "submissions" },
  ],
  visibleScenario: steady("Everyday practice", 20),
  hiddenScenarios: [steady("10% more traffic", 22)],
  targets: [
    { metric: "jobWaitMs", max: 1000 },
    { metric: "monthlyCost", max: 2200 },
  ],
  hints: [
    "Press play and select the queue. Does the backlog settle, or keep growing?",
    "A submission takes about 2.2 seconds of a core on average. How many cores do 20 a second keep busy?",
  ],
  referenceSolutions: [contest(20, 4)],
  debrief: `The same queue called for three different answers. Everyday practice needed enough judges for the average, with some room: fewer, and the [[backlog]] never stops growing. The contest's rush was short, so the queue could hold it: judges sized between the average and the peak, and everyone waited a few seconds. When waiting itself became unacceptable, the queue could no longer help, and the judges had to be sized for the peak, at nearly twice the price, idle most of the time.

So the question to ask about background work is not only "how much arrives?" but "how long may it wait?". The answer decides how much of a peak a queue can absorb. Because a contest's time is known in advance, a real site would rent the extra judges for those hours only. Rent by the hour is not modeled here.`,
  guide: [
    {
      title: "Find out what is wrong",
      body: `Uploading a solution is quick; it is the verdicts that are late. Watch where submissions wait.`,
      task: {
        instruction: "Press play and let the simulation run for a few seconds.",
        done: { kind: "runFor", seconds: 5 },
        feedback: `The backlog grows every second. One judge with 16 cores, at about 2.2 seconds a submission, finishes about 7 a second, and 20 arrive.`,
      },
    },
    {
      title: "Enough judges for the average",
      body: `20 submissions a second at 2.2 seconds each keep about 45 cores busy. Three judges have 48, which leaves almost no room: at 10% more traffic they fall behind.`,
      task: {
        instruction: "Select judge-1 and press Duplicate in its toolbar until there are four judges.",
        done: { kind: "node", type: "worker", min: 4 },
        feedback: `Four judges finish about 29 submissions a second and run at about 70% busy, so submissions rarely wait. Press **Check solution**.`,
        example: contest(20, 4),
      },
    },
  ],
  phases: [
    {
      title: "First contest",
      story: `Your site hosts its first contest. Submissions arrive at 30 a second, and in the last moments, when everyone sends a final attempt, at 100 a second for 15 seconds.

Contestants accept a short wait: no submission may wait more than 15 seconds for a judge, for at most $4,500 a month. The check also tries a final rush of 110 a second; the traffic slider lets you try the rush yourself.`,
      traffic: { users: 30 },
      visibleScenario: peak("The final rush", 100, 15, 30),
      hiddenScenarios: [peak("10% bigger rush", 110, 15, 30)],
      targets: [
        { metric: "jobWaitMs", max: 15_000 },
        { metric: "monthlyCost", max: 4500 },
      ],
      hints: [
        "Judges for the whole rush would cost over $6,000. Do submissions have to be judged the moment they arrive?",
        "During the rush, the backlog grows by what arrives minus what the judges finish. How long do they need to work through it?",
      ],
      referenceSolutions: [contest(30, 8), contest(30, 9)],
      guide: [
        {
          title: "Let the queue hold the rush",
          body: `Eight judges finish about 57 submissions a second. In a 15-second rush of 100 a second, about 43 more pile up each second: around 640 in all, which eight judges work through in about 11 seconds.`,
          task: {
            instruction: "Duplicate judges until there are eight.",
            done: { kind: "node", type: "worker", min: 8 },
            feedback: `Nobody waits longer than the 15 seconds contestants accept, with about half the judges the peak would need. Drag the traffic slider to 100 for a few seconds, then back to 30, to watch the backlog build and drain. Then press **Check solution**.`,
            example: contest(30, 8),
          },
        },
      ],
    },
    {
      title: "Live on stage",
      story: `The next contest is a live show. The rush is the same, 100 submissions a second for the last 15 seconds, but the hosts read out verdicts as they come in, and 15 seconds of silence will not do.

Now no submission may wait more than 2 seconds for a judge, and a sponsor pays: up to $7,500 a month. The check also tries a rush of 110 a second.`,
      traffic: { users: 30 },
      visibleScenario: peak("The final rush, live", 100, 15, 30),
      hiddenScenarios: [peak("10% bigger rush", 110, 15, 30)],
      targets: [
        { metric: "jobWaitMs", max: 2000 },
        { metric: "monthlyCost", max: 7500 },
      ],
      hints: [
        "With at most 2 seconds to wait, how much of the rush can the queue still hold?",
        "Work out the cores that 100 submissions a second keep busy, at about 2.2 seconds each.",
      ],
      referenceSolutions: [contest(30, 14), contest(30, 15)],
      guide: [
        {
          title: "Size for the peak",
          body: `With almost no time to wait, the judges must keep up with the rush itself: 100 submissions a second at 2.2 seconds each keep about 224 cores busy, which is 14 judges of 16.`,
          task: {
            instruction: "Duplicate judges until there are fourteen.",
            done: { kind: "node", type: "worker", min: 14 },
            feedback: `The judges now keep up with the rush, and sit about 70% idle before it. That is the price of not waiting. Press **Check solution**.`,
            example: contest(30, 14),
          },
        },
      ],
    },
  ],
});
