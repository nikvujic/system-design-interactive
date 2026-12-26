import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, edge, peak, server, steady } from "../parts";

/** Photo uploads at 60 a second: a fast server hands each resize to a queue, taken by workers of these core counts. */
const thumbnails = (workerCores: number[]) =>
  design(
    [
      { ...clients(60), writeShare: 0 },
      server("api", 4),
      { id: "jobs", type: "queue" as const, maxDepth: 100_000 },
      ...workerCores.map((cores, i) => ({
        id: `worker-${i + 1}`,
        type: "worker" as const,
        cores,
        serviceTime: { kind: "lognormal" as const, medianMs: 40, p99Ms: 160 },
      })),
    ],
    [
      edge("users", "api"),
      edge("api", "jobs"),
      ...workerCores.map((_, i) => edge("jobs", `worker-${i + 1}`)),
    ],
  );

export const THUMBNAILS_ON_TIME = ProblemSchema.parse({
  id: "found-09-thumbnails-on-time",
  version: 1,
  title: "Thumbnails on time",
  track: "foundations",
  difficulty: 4,
  concepts: ["background-work", "queues", "bursts"],
  lessons: ["lesson-10-background-work"],
  unlockedComponents: ["worker"],
  story: `Your photo app takes about 60 uploads a second. The server answers each upload in a few milliseconds and puts a resize job on a queue; a worker makes the thumbnails, about 40 ms of work each. Users are complaining that their thumbnails take ages to appear.

Make sure no resize job waits more than 2 seconds for a worker, keep uploads fast (p99 under 20 ms) and nearly error-free, for at most $320 a month. The server and the queue stay as they are. Besides steady traffic, the check plays a 10-second burst of 120 uploads a second, as when a big event ends and everyone posts their photos; the traffic slider lets you try it.`,
  startingDesign: thumbnails([2]),
  locks: [
    { node: "users", fields: ["dataItems", "popularitySkew", "writeShare"] },
    { node: "api" },
    { node: "jobs" },
  ],
  visibleScenario: steady("Steady uploads", 60),
  hiddenScenarios: [peak("A burst of uploads", 120, 10, 60)],
  targets: [
    { metric: "jobWaitMs", max: 2000 },
    { metric: "latencyP99Ms", max: 20 },
    { metric: "errorRate", max: 0.001 },
    { metric: "monthlyCost", max: 320 },
  ],
  hints: [
    "Press play and watch the queue: does the backlog stay put or keep growing?",
    "How many resize jobs can 2 cores finish per second, at about 40 ms each?",
    "Enough for the average is not enough for the burst: during it, 120 jobs arrive every second.",
  ],
  referenceSolutions: [thumbnails([6]), thumbnails([3, 3])],
  debrief: `The users never noticed anything: uploads stayed fast throughout, because the slow work happened behind the queue. That is exactly why a [[backlog]] is dangerous: it shows up in the queue's depth and job wait, not in errors or latency.

Two cores finish about 40 resizes a second, fewer than the 60 arriving, so the backlog grew without end. Four cores keep up with the average, but during the burst 120 jobs arrive each second, and the jobs waiting behind them wait for seconds. Workers have to be sized for bursts, or the time a backlog takes to drain has to be acceptable. Real systems often add workers automatically when the queue grows, but new machines take minutes to start, so a short burst still needs capacity that is already running.`,
  guide: [
    {
      title: "Find out what is wrong",
      body: `Before changing anything, watch the queue. Press play.`,
      task: {
        instruction: "Press play and let the simulation run for a few seconds.",
        done: { kind: "runFor", seconds: 5 },
        feedback: `Uploads are fast, but the queue keeps growing and its oldest job has waited longer every second. Two cores at about 40 ms per resize finish about 40 jobs a second, and 60 arrive.`,
      },
    },
    {
      title: "Keep up with the average",
      body: `Workers can grow independently of the server. A worker with more cores does more resizes at once.`,
      task: {
        instruction: "Select the worker and give it 4 cores.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "worker", field: "cores", atLeast: 4 },
            { kind: "nodeMetric", type: "queue", metric: "queueLength", below: 20 },
          ],
        },
        feedback: `Four cores finish about 80 resizes a second, so at 60 the backlog stays near zero and jobs wait a fraction of a second. Now try the burst: drag the traffic slider to 120 for a few seconds and watch the queue.`,
        example: thumbnails([4]),
      },
    },
    {
      title: "Size for the burst",
      body: `During the burst, 120 uploads arrive each second and four cores finish about 80, so about 40 more jobs pile up every second; over 10 seconds that is around 400 waiting, and the last of them waits several seconds.`,
      task: {
        instruction: "Give the worker 6 cores.",
        done: { kind: "setting", type: "worker", field: "cores", atLeast: 6 },
        feedback: `Six cores finish about 125 resizes a second, more than the burst brings, so no backlog builds even then, for $310 a month. Two 3-core workers would work as well. Press **Check solution**.`,
        example: thumbnails([6]),
      },
    },
  ],
});
