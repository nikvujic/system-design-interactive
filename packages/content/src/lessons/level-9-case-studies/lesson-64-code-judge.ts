import { LessonSchema } from "@sdi/schema";
import { clients, edge, server } from "../../problems/parts";
import { design } from "../designs";

/**
 * An online judge: contestants send `rate` submissions a second to an api server, which queues each
 * one; judge workers with 64 cores compile and run it against the problem's tests in a sandbox,
 * about 2 s of one core per submission.
 */
const codeJudge = (rate: number, judges: number) => {
  const ids = Array.from({ length: judges }, (_, i) => `judge-${i + 1}`);
  return design(
    [
      { ...clients(rate), id: "contestants", writeShare: 0 },
      server("api", 4),
      { id: "submissions", type: "queue" as const, maxDepth: 1_000_000 },
      ...ids.map((id) => ({
        id,
        type: "worker" as const,
        cores: 64,
        serviceTime: { kind: "lognormal" as const, medianMs: 2000, p99Ms: 6000 },
      })),
    ],
    [edge("contestants", "api"), edge("api", "submissions"), ...ids.map((id) => edge("submissions", id))],
  );
};

export const CODE_JUDGE = LessonSchema.parse({
  id: "lesson-64-code-judge",
  title: "Case study: an online code judge",
  level: 9,
  summary:
    "Running strangers' programs safely and fast during a contest: sandboxes with hard limits, a queue of submissions and enough judges for the last-minute rush, fair ranking, and test data close to the judges.",
  concepts: ["code-judge", "sandboxing", "queues", "workers", "capacity-planning"],
  startingDesign: codeJudge(150, 2),
  steps: [
    {
      title: "Running strangers' code",
      body: `"Design an online judge": people solve programming problems, submit code, and get a verdict such as accepted, wrong answer or time limit exceeded. The judge compiles each submission and runs it against hidden tests. Some submissions loop forever, use all the memory, or try to read other people's solutions.`,
      question: {
        prompt: "How should the judge run a submission?",
        options: [
          {
            text: "In a sandbox without a network, with limits on time and memory, new for every run.",
            correct: true,
            explanation:
              "The limits turn an endless loop into a time limit verdict instead of a stuck machine, and the fresh copy means nothing one program writes is seen by the next. Judges run on separate machines from the website, so even an escape reaches little.",
          },
          {
            text: "Directly on the web servers, so that the contestant gets the answer without delay.",
            correct: false,
            explanation:
              "One endless loop or memory hog would slow the site for everyone, and the program could read anything the web server can.",
          },
          {
            text: "On a normal server, after a check that its source code has no dangerous calls.",
            correct: false,
            explanation:
              "There are too many ways to hide a dangerous call, and a harmless-looking loop can still run forever. Limits enforced from outside the program are the dependable part.",
          },
        ],
      },
    },
    {
      title: "A queue of submissions",
      body: `Judging takes seconds, far too long to do inside the request. The api server puts each submission in a queue and answers at once with "judging"; judge workers take submissions from the queue, and the page shows the verdict when it is ready.

During this contest 150 submissions arrive a second. Each takes about 2 seconds of one core, and each judge has 64 cores.`,
      task: {
        instruction: "Press play and select the submissions queue.",
        done: { kind: "nodeMetric", type: "queue", metric: "oldestJobAgeMs", above: 3000 },
        feedback: `Two judges finish about 57 submissions a second, so the backlog grows by about 90 every second, and contestants wait longer and longer for each verdict.`,
      },
    },
    {
      title: "Enough judges",
      body: `With a median of 2 seconds and a long tail, a submission takes about 2.2 seconds of a core on average, so one judge finishes about 29 a second.`,
      task: {
        instruction:
          "Select judge-1 and press Duplicate in its toolbar until the queue drains (it has the backlog to clear first).",
        done: {
          kind: "all",
          conditions: [
            { kind: "node", type: "worker", min: 6 },
            { kind: "nodeMetric", type: "queue", metric: "queueLength", below: 200 },
          ],
        },
        feedback: `Six judges keep up at about 87% busy, and a seventh clears a backlog faster. Note that nothing was lost while the judges were short: every submission waited in the queue for its turn.`,
        example: codeJudge(150, 7),
      },
    },
    {
      title: "The last ten minutes",
      body: `Submissions are not even through a contest: few arrive in the first minutes, and the rate can be several times higher in the last ten, when everyone sends their final attempts. The contest's start time and number of registered contestants are known days ahead.`,
      question: {
        prompt: "How should the judges be scaled for a contest?",
        options: [
          {
            text: "Start enough before the contest, and add more when the oldest submission waits too long.",
            correct: true,
            explanation:
              "New machines take minutes to start, which is a large part of a short contest, so the known peak is prepared for in advance. Scaling on queue wait covers what the estimate missed; the queue holds the rest in order meanwhile.",
          },
          {
            text: "Start more when the judges' processors are busy, just as one would for a website.",
            correct: false,
            explanation:
              "By the time busy judges trigger new machines, the queue is already long, and the machines arrive minutes later, near the end of the contest.",
          },
          {
            text: "Keep the usual number, and refuse new submissions for as long as the queue is long.",
            correct: false,
            explanation:
              "A contestant's final attempt is exactly what must not be lost. A queue is cheap; waiting a minute is acceptable, refusing is not.",
          },
        ],
      },
    },
    {
      title: "Fair to everyone",
      body: `The contest ranks people by problems solved, then by time taken. With a backlog, a submission sent at 11:58 may be judged at 12:01, after the contest ended.`,
      question: {
        prompt: "Which time counts for the ranking?",
        options: [
          {
            text: "The time the api server accepted it, stored before it goes into the queue.",
            correct: true,
            explanation:
              'Then a slow judge costs nobody a place, and a submission accepted before the end counts even if it is judged after. The scoreboard can freeze or show "pending" until the queue is empty.',
          },
          {
            text: "The time the verdict was ready, since only then is it known to be correct.",
            correct: false,
            explanation:
              "That would rank people partly by how long their submission waited in the queue, which they cannot control.",
          },
          {
            text: "The time on the contestant's computer, since that is when they pressed the button.",
            correct: false,
            explanation: "Clocks on people's computers are wrong or can be set to anything.",
          },
        ],
      },
    },
    {
      title: "Tests close to the judges",
      body: `Each problem has hidden tests, sometimes hundreds of megabytes of input. A judge needs them for every submission to that problem, and during a contest thousands of submissions hit the same few problems.`,
      question: {
        prompt: "Where should a judge get the tests from?",
        options: [
          {
            text: "From object storage once per problem, and then from its own local disk.",
            correct: true,
            explanation:
              "Object storage holds every problem durably and cheaply; the local copy means a contest's few problems are read from disk thousands of times instead of across the network. A version number on the tests tells judges when to fetch them again.",
          },
          {
            text: "From object storage for each submission, so that they are never out of date.",
            correct: false,
            explanation:
              "Hundreds of megabytes per submission, at 150 submissions a second, is tens of gigabytes a second of the same files.",
          },
          {
            text: "From the database, where they are kept right next to the submissions.",
            correct: false,
            explanation:
              "Large files make a database slow and expensive to back up, and every judge would still read them over the network each time.",
          },
        ],
      },
    },
  ],
});
