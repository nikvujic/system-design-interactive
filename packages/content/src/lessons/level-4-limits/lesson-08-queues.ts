import { LessonSchema } from "@sdi/schema";
import { clients, edge, server } from "../../problems/parts";
import { design, single } from "../designs";

/** Clients sending straight to one 4-core server with a queue of this size. */
const queued = (rate: number, queueCapacity: number) =>
  design([clients(rate), { ...server("api", 4), queueCapacity }], [edge("users", "api")]);

export const QUEUES = LessonSchema.parse({
  id: "lesson-08-queues",
  title: "Queues: waiting or failing",
  level: 4,
  summary: "What a server's queue is for, why a bigger one cannot fix overload, and why failing fast helps.",
  concepts: ["queues", "overload", "load-shedding", "bursts"],
  unlockedComponents: ["clients", "server"],
  startingDesign: single(2500, 4),
  steps: [
    {
      title: "Overloaded",
      body: `This server gets 2,500 [[rps|requests per second]] but can finish only about 1,670. Requests that find every core busy wait in its [[queue]], which has room for 100.`,
      task: {
        instruction: "Press play and look at the error rate and at the p50 under the latency tile.",
        done: { kind: "runFor", seconds: 5 },
        feedback: `A third of requests fail, and even the ones that succeed take about 60 ms, where 2 ms would be normal. The queue is always full, so every request that gets in waits behind 100 others.`,
      },
    },
    {
      title: "A bigger queue?",
      body: `If requests fail because the queue is full, a bigger queue sounds like the fix.`,
      task: {
        instruction: "Select the server and raise its queue size to 1,000, then watch for a few seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "server", field: "queueCapacity", atLeast: 1000 },
            { kind: "runFor", seconds: 8 },
          ],
        },
        feedback: `Just as many requests fail, and the rest now take about 600 ms. Requests still arrive faster than the server finishes them, so any queue fills up; a bigger one only makes everyone wait longer before the same failures. Real users would give up and [[retry]], adding even more load.`,
        example: queued(2500, 1000),
      },
    },
    {
      title: "Fail fast",
      body: `The opposite choice is a short queue: when the server is overloaded, it turns extra requests away at once. This is [[loadShedding|load shedding]].`,
      task: {
        instruction: "Lower the queue size to 20.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "server", field: "queueCapacity", atMost: 20 },
            { kind: "runFor", seconds: 8 },
          ],
        },
        feedback: `The error rate is the same, but the requests that get in now take about 13 ms. A quick error is better than a slow one: the user's app can show a message or try again, and everyone the server does accept gets a fast answer.`,
        example: queued(2500, 20),
      },
    },
    {
      title: "Too short",
      body: `A queue has a real job too. Requests arrive at random moments, so even a server with spare capacity sometimes gets a clump of them at once. The queue holds the clump for a moment instead of refusing it.

Here is the same server at normal traffic, 1,300 requests per second, with room for only 10 requests in its queue.`,
      design: queued(1300, 10),
      task: {
        instruction: "Press play and watch the error rate for a few seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 8 },
            { kind: "metric", metric: "errorRate", above: 0.001 },
          ],
        },
        feedback: `Some requests fail, although the server is only about 78% busy on average: now and then a clump finds every core busy and all 10 places taken.`,
      },
    },
    {
      title: "Room for bursts",
      body: `The queue should be long enough to ride out the normal clumps, and no longer.`,
      task: {
        instruction: "Raise the queue size to 50 and watch the errors stop.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "server", field: "queueCapacity", atLeast: 50 },
            { kind: "metric", metric: "errorRate", below: 0.001 },
          ],
        },
        feedback: `With a little room, nothing fails. That is the balance: a queue smooths out short bursts, but it cannot absorb more traffic than the server can handle. For that, only more capacity helps, and a short queue keeps the overload from slowing down everyone else.`,
        example: single(1300, 4),
      },
    },
  ],
});
