import { LessonSchema } from "@sdi/schema";
import { clients, edge, server } from "../../problems/parts";
import { design, handedOff } from "../designs";

/** Photo uploads resized inside the request: one 4-core server doing about 40 ms of work each. */
const slowInRequest = (rate: number) =>
  design(
    [
      clients(rate),
      { ...server("api", 4), serviceTime: { kind: "lognormal" as const, medianMs: 40, p99Ms: 160 } },
    ],
    [edge("users", "api")],
  );

export const BACKGROUND_WORK = LessonSchema.parse({
  id: "lesson-10-background-work",
  title: "Doing slow work later",
  level: 5,
  summary: "Answering users quickly by handing slow work to a queue and workers, and watching the backlog.",
  concepts: ["message-queues", "workers", "backlog", "asynchronous-processing"],
  unlockedComponents: ["clients", "server", "queue", "worker"],
  startingDesign: slowInRequest(60),
  steps: [
    {
      title: "Slow work inside the request",
      body: `Imagine a photo app: each upload is resized into thumbnails before the server answers, which takes about 40 milliseconds, sometimes much more. The user waits the whole time. This server gets 60 uploads a second.`,
      task: {
        instruction: "Press play and look at the latency tile and at how busy the server is.",
        done: { kind: "runFor", seconds: 5 },
        feedback: `A typical upload takes about 75 ms and the slowest 1% over 200 ms, and the server is about 85% busy, mostly with resizing. The user is waiting for work they do not need to see finished right away.`,
      },
    },
    {
      title: "Hand it to a worker",
      body: `The thumbnails can be made a moment later. The server can save the upload, put a job in a [[messageQueue|message queue]], and answer at once. A [[worker]] takes jobs from the queue and does the resizing.

Here the server now does only the quick part, about 2 ms, and a 4-core worker is ready for the resizing. They are not connected yet.`,
      design: handedOff(60, 1, false),
      task: {
        instruction: "Connect the server to the queue and the queue to the worker, then press play.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connection", from: "server", to: "queue" },
            { kind: "connection", from: "queue", to: "worker" },
            { kind: "runFor", seconds: 3 },
          ],
        },
        feedback: `Uploads now take about 2 ms, and the slowest about 10 ms. The worker is about 85% busy doing the resizing, and each photo's thumbnails are ready a fraction of a second later. The user never waits for them.`,
        example: handedOff(60, 1),
      },
    },
    {
      title: "A burst of uploads",
      body: `The queue has another use: it can hold work when more arrives than the workers can do. Your worker finishes about 80 jobs a second.`,
      task: {
        instruction: "Drag the traffic slider to 120 uploads a second and watch the queue.",
        done: { kind: "nodeMetric", type: "queue", metric: "oldestJobAgeMs", above: 2000 },
        feedback: `Users notice nothing: uploads still take about 2 ms and none fail. But about 40 more jobs pile up in the queue every second, and the oldest has waited for seconds, so people wait longer and longer for their thumbnails. This [[backlog]] is invisible in errors and latency, which is why teams watch a queue's depth and its oldest job's age.`,
        example: handedOff(120, 1),
      },
    },
    {
      title: "More workers",
      body: `Workers can be added without touching the servers: each takes jobs from the same queue.`,
      task: {
        instruction: "Add a second worker, connect the queue to it, and watch the queue for a few seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "node", type: "worker", min: 2 },
            { kind: "runFor", seconds: 8 },
            { kind: "nodeMetric", type: "queue", metric: "queueLength", below: 20 },
          ],
        },
        feedback: `Two workers finish about 165 jobs a second, so at 120 each is about two thirds busy and no backlog builds. A short burst could be left to the queue to absorb; traffic that stays high needs enough workers.`,
        example: handedOff(120, 2),
      },
    },
    {
      title: "A queue needs a limit",
      body: `A queue's **max depth** caps how many jobs can wait. A queue without a real limit can hide hours of backlog, and the work in it may be useless by the time it is done. When a queue is full, it refuses new jobs and the request that tried to add one fails, so the user hears about the problem at once instead of waiting forever. Choosing the limit is choosing how far behind you are willing to fall.`,
    },
  ],
});
