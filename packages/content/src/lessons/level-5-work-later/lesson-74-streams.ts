import { LessonSchema } from "@sdi/schema";
import { messageLog } from "../designs";

export const STREAMS = LessonSchema.parse({
  id: "lesson-74-streams",
  title: "Queues and streams",
  level: 5,
  summary:
    "How an event stream differs from a queue: events kept in order per key in partitions, read by a group of workers, and why the number of partitions caps how many of them can work.",
  concepts: ["event-log", "partitions", "consumer-groups"],
  unlockedComponents: [],
  startingDesign: messageLog(1),
  steps: [
    {
      title: "Any worker, or in order",
      body: `A [[messageQueue|queue]] hands each job to whichever worker is free, so jobs finish in any order, and a job is gone once done. An [[eventLog|event stream]] keeps events in order in partitions: every event with the same key, such as one customer's orders, goes to the same partition, which is read one event at a time.`,
      question: {
        prompt: "Orders must be processed in the order each customer placed them. Which fits?",
        options: [
          {
            text: "A stream keyed by customer: each customer's orders stay in one partition.",
            correct: true,
            explanation:
              "A queue would let two workers take one customer's orders at the same time and finish them in either order. A stream gives up some parallelism to keep each key in order.",
          },
          {
            text: "A queue with several workers, since it is first in, first out by its nature.",
            correct: false,
            explanation:
              "Jobs leave a queue in order, but several workers process them at once, so they can finish out of order.",
          },
          {
            text: "Either: order cannot be kept anyway once work is spread over several machines.",
            correct: false,
            explanation: "It can, per key: that is what a stream's partitions are for.",
          },
        ],
      },
    },
    {
      title: "One partition",
      body: `Here a server publishes 300 orders a second to a stream, read by three workers that form one [[consumerGroup|consumer group]]. Each event takes about 9 ms. The stream has one partition.`,
      task: {
        instruction: "Press play and watch the stream and the readers.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 5 },
            { kind: "nodeMetric", type: "stream", metric: "queueLength", above: 300 },
          ],
        },
        feedback: `Unread events pile up and only reader-1 works. A partition belongs to one reader and is read one event at a time, about 110 a second here, so the other readers wait with nothing to do.`,
      },
    },
    {
      title: "More partitions, more readers at work",
      body: `The partitions are shared out among the readers of the group.`,
      task: {
        instruction: 'Select the stream and set "Partitions" to 6.',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "stream", field: "partitions", atLeast: 3 },
            { kind: "runFor", seconds: 5 },
            { kind: "nodeMetric", type: "stream", metric: "queueLength", below: 50 },
          ],
        },
        feedback: `Each reader has two partitions and the stream keeps up. The partition count caps the readers: a fourth reader would need more partitions to have anything to do.`,
        example: messageLog(6),
      },
    },
    {
      title: "Which one?",
      body: `Both take work off the request path; they promise different things.`,
      question: {
        prompt: "When is a queue the better choice?",
        options: [
          {
            text: "When jobs are independent, such as sending emails: any worker can take any job.",
            correct: true,
            explanation:
              "With no order to keep, a queue spreads work freely and retries a failed job on its own. A stream is for order per key, and for several services reading the same events, each at its own pace.",
          },
          {
            text: "When the same events have to be read by several services, each at its own pace.",
            correct: false,
            explanation: "That is a strength of a stream, which keeps events after they are read.",
          },
          {
            text: "When events with the same key must stay in order, whichever worker handles them.",
            correct: false,
            explanation: "That is what partitions in a stream are for.",
          },
        ],
      },
    },
  ],
});
