import { type Lesson, LessonSchema } from "@sdi/schema";
import { design, flakyEmails, handedOff, messageLog, slowInRequest } from "./designs";
import { drawing } from "./drawing";

/** Level 5: Doing work later. */
export const WORK_LATER: Lesson[] = [
  {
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
  },
  {
    id: "lesson-23-delivery-guarantees",
    title: "Delivery guarantees",
    level: 5,
    summary:
      "Why queued jobs can arrive twice, how to make that harmless, and what to do with jobs that always fail.",
    concepts: ["at-least-once", "idempotency", "dead-letter-queues"],
    unlockedComponents: [],
    startingDesign: drawing(`
      data queue 0,0 Queue
      service w1 1,0 Worker 1
      external mail 2,0 Email provider
      queue > w1 : 1 welcome Ana
      w1 > mail : 2 sends the email
      service w2 1,1.3 Worker 2
      note 2,0.8 3 Worker 1 crashes here, before it could tell the queue that the job is done.
      note 0,0.8 The queue has heard nothing. Was the email sent?
    `),
    steps: [
      {
        title: "A worker crashes",
        body: `A worker takes a job, does it, then tells the queue the job is done (it **acknowledges** it). If the worker crashes before acknowledging, the queue cannot tell whether the job was done, so most queues give it to another worker. This is [[atLeastOnce|at-least-once delivery]]: no job is lost, but some arrive twice.`,
        question: {
          prompt:
            "A worker sends a welcome email, then crashes before acknowledging the job. What happens next?",
          options: [
            {
              text: "Another worker gets the job, and the email is sent a second time.",
              correct: true,
              explanation:
                "The queue never heard the job was done, so it delivers it again, and the user gets two welcome emails.",
            },
            {
              text: "The job is gone from the queue, and the email was sent exactly once.",
              correct: false,
              explanation:
                "With at-least-once delivery, an unacknowledged job is never dropped; it is delivered again.",
            },
            {
              text: "The queue knows that the email was sent, so it skips the job.",
              correct: false,
              explanation:
                "The queue only knows what workers acknowledge, and this one crashed before saying anything.",
            },
          ],
        },
      },
      {
        title: "Make duplicates harmless",
        body: `Since duplicates will happen, workers are written so that processing a job twice has the same effect as once: they are [[idempotency|idempotent]].`,
        design: drawing(`
          data queue 0,0 Queue
          service worker 1,0 Worker
          external mail 2,0 Email provider
          queue > worker : job 81, twice
          worker > mail : sends the email
          note 1,0.9 Job 81 arrives a second time. How can the worker know?
        `),
        question: {
          prompt: "How can the welcome-email worker be made safe under at-least-once delivery?",
          options: [
            {
              text: "Record each job's id when it is done, and skip jobs whose id is already recorded.",
              correct: true,
              explanation:
                "A duplicate finds its id recorded and does nothing. The record and the work should be saved together where possible, or a crash between them leaves the same small gap.",
            },
            {
              text: "Acknowledge the job before sending the email, so that it cannot be delivered again.",
              correct: false,
              explanation:
                "Then a crash after acknowledging but before sending loses the email entirely: that is at-most-once delivery.",
            },
            {
              text: "Use a faster worker, so that a crash in the middle of a job becomes very unlikely.",
              correct: false,
              explanation:
                "Crashes, restarts and network drops happen regardless; the worker has to cope with duplicates, not hope to avoid them.",
            },
          ],
        },
      },
      {
        title: "Exactly once?",
        body: `Some systems advertise exactly-once delivery. Across a network, a message cannot be guaranteed to arrive exactly once, because a lost acknowledgement looks the same as a lost message. What systems provide in practice is **effectively once**: at-least-once delivery plus duplicate detection, so each job's effect happens once.`,
        design: drawing(`
          service a1 0,0 Queue
          service b1 1.4,0 Worker
          a1 > b1 : the job is lost on the way
          service a2 0,1.2 Queue
          service b2 1.4,1.2 Worker: done
          a2 > b2 : the job arrives
          note 2.3,1 Only the answer "done" is lost on the way back.
          note 0,2 In both cases the queue sees the same thing: silence. It can send the job again, or not.
        `),
        question: {
          prompt: "Why do most queues default to at-least-once rather than at-most-once delivery?",
          options: [
            {
              text: "For most work, doing a job twice is easier to make harmless than never doing it.",
              correct: true,
              explanation:
                "A duplicate can be detected and skipped; a lost job is simply gone. At-most-once suits work where a loss does not matter, such as some metrics.",
            },
            {
              text: "At-most-once is impossible to build, since the queue cannot know what a worker did.",
              correct: false,
              explanation:
                "It is easy: acknowledge before processing. It just loses jobs when a worker crashes.",
            },
            {
              text: "In practice, at-least-once delivers each job once; the name is only a precaution.",
              correct: false,
              explanation: "Duplicates are its known cost; that is why workers need idempotency.",
            },
          ],
        },
      },
      {
        title: "Jobs that always fail",
        body: `Some jobs fail every time, for example because their data is malformed. Redelivered forever, they keep a worker busy and can hold up the jobs behind them.`,
        design: drawing(`
          data queue 0,0 Queue
          service worker 1,0 Worker
          queue > worker : job 7, try 48
          note 1,0.9 Job 7 holds a broken file. Every try ends in the same error.
          note 0,0.9 Behind it: jobs 8, 9, 10 and 2,000 more that would work.
        `),
        question: {
          prompt: "What stops a job that always fails from being retried forever?",
          options: [
            {
              text: "A retry limit, after which the job goes to a dead-letter queue to be inspected.",
              correct: true,
              explanation:
                "The [[deadLetterQueue|dead-letter queue]] keeps the job and its error for later, and normal jobs flow again. Teams watch its size, since a sudden rise usually means a bug.",
            },
            {
              text: "A rule that deletes any job that has failed once, before it can do more harm.",
              correct: false,
              explanation:
                "Many failures are temporary, such as a database restarting; deleting at the first failure loses jobs that a retry would complete.",
            },
            {
              text: "More workers, so that a job which keeps failing no longer holds up the others.",
              correct: false,
              explanation: "More workers just fail the same job more often.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-41-backpressure",
    title: "Backpressure and poison messages",
    level: 5,
    summary:
      "What to do when work arrives faster than it can be done for good, and what to do with a job that can never succeed.",
    concepts: ["backpressure", "load-shedding", "poison-messages", "dead-letter-queues"],
    unlockedComponents: ["queue", "worker"],
    startingDesign: handedOff(160, 1),
    steps: [
      {
        title: "Falling behind for good",
        body: `The photo app now gets 160 uploads a second, and its one worker resizes about 80. The queue absorbs bursts, but this is not a burst: it is the new normal.`,
        task: {
          instruction: "Press play and watch the queue's oldest job.",
          done: { kind: "nodeMetric", type: "queue", metric: "oldestJobAgeMs", above: 5000 },
          feedback: `Every upload still succeeds in a few milliseconds, yet about 80 more jobs join the queue each second than leave it. After an hour that is almost 300,000 jobs and a wait of an hour for thumbnails, and nothing in errors or latency says so. A queue that only grows hides an overload instead of solving it.`,
        },
      },
      {
        title: "Push back",
        body: `[[backpressure|Backpressure]] means letting a busy part slow down the parts that send it work, instead of quietly falling behind. The simplest form is a limit: when the queue is full it refuses new jobs, and the upload that tried to add one fails at once.

Give the queue room for about 5 seconds of work, 400 jobs.`,
        task: {
          instruction: "Select the queue and set its max depth to 400, keeping 160 uploads a second.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "queue", field: "maxDepth", atMost: 1000 },
              { kind: "metric", metric: "errorRate", above: 0.1 },
              { kind: "nodeMetric", type: "queue", metric: "oldestJobAgeMs", below: 8000 },
            ],
          },
          feedback: `Now about half the uploads fail straight away, and no job waits more than about 5 seconds. That sounds worse, but it is honest: the app can tell those users to try again later, retry with [[exponentialBackoff|backoff]], or alert someone, while the uploads it accepts are done promptly. The real fix is more workers; backpressure keeps the system healthy until they arrive.`,
          example: handedOff(160, 1, true, 400),
        },
      },
      {
        title: "Ways to push back",
        body: `Refusing work, also called [[loadShedding|load shedding]], is one way to push back. Others are making the sender wait (a full buffer blocks the producer until there is room), telling it to slow down ([[rateLimiting|rate limiting]], or a "retry after" answer), and dropping the least important work first. Each moves the waiting somewhere it is visible and bounded.`,
        question: {
          prompt:
            "A logging pipeline cannot keep up with a burst of debug messages. Which response fits best?",
          options: [
            {
              text: "Drop debug messages first, keeping errors and warnings.",
              correct: true,
              explanation:
                "Not all work is equal. Shedding the least valuable messages keeps the important ones flowing, and losing some debug lines harms no one.",
            },
            {
              text: "Let the buffer grow without limit until the burst passes.",
              correct: false,
              explanation:
                "An unbounded buffer can use up all memory and crash the pipeline, losing everything, including the errors that matter most.",
            },
            {
              text: "Make every service that logs wait until the pipeline catches up.",
              correct: false,
              explanation:
                "Blocking the producers is backpressure too, but here it would slow down the whole product for the sake of debug messages.",
            },
          ],
        },
      },
      {
        title: "A job that fails now and then",
        body: `This shop sends a confirmation email for every order, through an email provider run by another company. The provider fails one call in five, for no reason the shop can see, and a job that fails is lost.`,
        design: flakyEmails(0),
        task: {
          instruction: "Press play and watch the sender.",
          done: { kind: "metric", metric: "jobErrorRate", above: 0.1 },
          feedback: `One order in five never gets its email. The shop's own numbers look perfect: every request succeeds, and the queue is empty.`,
        },
      },
      {
        title: "Try it again",
        body: `A failure like this is usually gone a moment later, so the queue can put the job back and have it tried again. Waiting first, and longer each time ([[exponentialBackoff|backoff]]), keeps the retries from hitting a service that is already struggling.`,
        task: {
          instruction: "Select the emails queue and set its retries to 3.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "queue", field: "retries", atLeast: 2 },
              { kind: "metric", metric: "jobErrorRate", below: 0.03 },
            ],
          },
          feedback: `An email is now lost only if it fails four times in a row: 0.2 × 0.2 × 0.2 × 0.2, about one in 600 instead of one in five. The price is about a quarter more calls to the provider. Retrying also means an email may go out twice, if the provider sent it but its answer got lost, so the job should carry an [[idempotency|idempotency key]].`,
          example: flakyEmails(3),
        },
      },
      {
        title: "A job that always fails",
        body: `A queue redelivers a job until a worker confirms it is done. That protects against crashes, but some jobs can never succeed: a corrupt photo that makes the resizer fail every time. Such a job is a **poison message**. Redelivered forever, it wastes a worker on every attempt, and if it crashes the worker, it can take workers down one after another.

The usual answer is to count delivery attempts, and after a few, say five, move the job to a separate [[deadLetterQueue|dead-letter queue]] instead of retrying it again.`,
        question: {
          prompt: "What should happen to jobs in the dead-letter queue?",
          options: [
            {
              text: "Someone is alerted, finds and fixes the cause, and sends them back to be processed.",
              correct: true,
              explanation:
                "A dead-letter queue is a holding area, not a bin. Its size is worth an alert, and after a fix its jobs can be replayed so no work is lost.",
            },
            {
              text: "They are deleted automatically after a day, since nobody can do anything with them.",
              correct: false,
              explanation:
                "Some of those jobs may be real orders or uploads that failed because of a bug. Deleting them silently loses the work.",
            },
            {
              text: "They are retried every few seconds until they succeed, now out of the others' way.",
              correct: false,
              explanation: "That is the endless retrying the dead-letter queue exists to stop.",
            },
          ],
        },
      },
      {
        title: "Retry the right failures",
        body: `Failures come in two kinds. A **transient** failure, such as a [[timeout]] or a briefly unavailable database, may succeed on the next try, so it is worth retrying with backoff. A **permanent** failure, such as invalid input or a missing record, will fail the same way every time, so retrying only wastes work. Good workers tell them apart: retry the first kind a few times, and send the second kind to the dead-letter queue at once.`,
        question: {
          prompt: "A job fails because the photo's file format is not supported. What should the worker do?",
          options: [
            {
              text: "Send it to the dead-letter queue right away: it will fail the same way every time.",
              correct: true,
              explanation:
                "An unsupported format is permanent. Retrying burns five attempts and delays the alert, with no chance of success.",
            },
            {
              text: "Retry it with backoff, as with any failure, since the next try may well succeed.",
              correct: false,
              explanation:
                "Backoff helps when the cause may go away. An unsupported file format will not change between attempts.",
            },
            {
              text: "Confirm it as done, so that the queue stops sending it and the others can go on.",
              correct: false,
              explanation:
                "That hides the failure: the user never gets thumbnails and nobody finds out why. Failures should end somewhere people can see them.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-43-event-ordering",
    title: "Keeping events in order",
    level: 5,
    summary:
      "Why events spread over several partitions can be handled out of order, how a partition key keeps each item's events in sequence, and what still breaks the order.",
    concepts: ["event-logs", "partitions", "partition-keys", "ordering", "idempotency"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "One log, several partitions",
        body: `A shop writes an event each time an order changes: placed, paid, shipped. Other services read them from an [[eventLog|event log]]. To handle more events than one consumer can, the log is split into [[logPartition|partitions]], each read by its own consumer, in parallel.

The log keeps events in order **within** a partition. Across partitions, nothing decides which consumer gets there first. The diagram plays nine events about three orders through three partitions, with each event sent to the next partition in turn.`,
        widget: "ordering",
        question: {
          prompt: "With round robin, order A is shipped before it is paid. Why?",
          options: [
            {
              text: "A's payment and shipping events landed on different partitions, and the payment check took longer.",
              correct: true,
              explanation:
                "A2 (paid) sits on one partition for 4 time units while A3 (shipped), on another, is done in 1. Each consumer is in order on its own; together they are not.",
            },
            {
              text: "The log stored the two events in the wrong order, so they were also read that way.",
              correct: false,
              explanation:
                "The log stored them in the order they were written. The order broke when two consumers handled one order's events at the same time.",
            },
            {
              text: "There are too few partitions, so events of different orders got into each other's way.",
              correct: false,
              explanation: "More partitions would spread one order's events even further apart.",
            },
          ],
        },
      },
      {
        title: "A partition key",
        body: `Most systems only need order **per item**: an order's events in sequence, while different orders may interleave freely. A [[partitionKey|partition key]] gives exactly that: every event with the same key, here the order id, goes to the same partition, so one consumer handles them in the order they were written.

Pick "By order id" in the diagram. Order A's events now share one partition, and every order is in sequence, while the three partitions still work in parallel.`,
        widget: "ordering",
        question: {
          prompt: "Why not put every event on one partition, so everything is in order?",
          options: [
            {
              text: "One consumer then handles every event, and the log can go no faster than it does.",
              correct: true,
              explanation:
                "Pick it in the diagram: the nine events take 15 time units instead of 10. A total order across everything is rarely needed and costs all the parallelism.",
            },
            {
              text: "A single partition fills up, and then it has to drop events that were not read yet.",
              correct: false,
              explanation: "It keeps every event; it is just slow, because nothing runs in parallel.",
            },
            {
              text: "A log needs at least two consumers, since one of them has to take over if the other fails.",
              correct: false,
              explanation:
                "It is possible, and common for small logs. It does not scale past one consumer's speed.",
            },
          ],
        },
      },
      {
        title: "Choosing the key",
        body: `The key decides both what stays in order and how evenly the work is spread. The order id works well here: there are many orders and each has a few events. A key with a few very busy values, such as a seller with half of all sales, sends half the events to one partition: a [[hotKey|hot key]], like a hot shard in a sharded database.`,
        widget: "ordering",
        question: {
          prompt: "Events are keyed by seller id, and one seller makes 40% of all sales. What happens?",
          options: [
            {
              text: "That seller's partition gets 40% of the events, and its consumer falls behind.",
              correct: true,
              explanation:
                "Every event with one key goes to one partition, and one consumer reads it. Keying by order id instead keeps each order in sequence and spreads the busy seller's orders out.",
            },
            {
              text: "The log moves the busy seller's events to partitions that have nothing to do.",
              correct: false,
              explanation:
                "It does not: that would break the promise that one key's events stay in order. Moving them is the application's choice, by picking a different key.",
            },
            {
              text: "Nothing: partitions share their events with the others when one is busy.",
              correct: false,
              explanation: "Partitions are independent; a busy one does not hand work to the others.",
            },
          ],
        },
      },
      {
        title: "What still breaks the order",
        body: `A partition key keeps events in order as they are written and read. The consumer can still break it: if handling A2 fails and the consumer sets it aside to retry later, perhaps on a [[deadLetterQueue|dead-letter queue]], it goes on to A3 and ships an unpaid order.`,
        widget: "ordering",
        question: {
          prompt: "Handling A2 (paid) fails for a moment. What keeps A3 from being handled first?",
          options: [
            {
              text: "Retry A2 before moving on, or give each event a version, so that a gap is noticed.",
              correct: true,
              explanation:
                "Either the consumer blocks the partition until A2 succeeds, which holds up other orders on it for a while, or events carry a version number per order so handling can be [[idempotency|idempotent]] and spot gaps. Setting A2 aside and carrying on trades order for progress.",
            },
            {
              text: "More partitions, so that A2 and A3 no longer have to wait in the same line.",
              correct: false,
              explanation:
                "A2 and A3 share a partition because of the key; more partitions do not change what this consumer does.",
            },
            {
              text: "Nothing is needed: the log guarantees the order, whatever happens to an event.",
              correct: false,
              explanation:
                "It guarantees the order events are delivered in. What the consumer does with a failed event is up to the consumer.",
            },
          ],
        },
      },
    ],
  },
  {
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
  },
].map((lesson) => LessonSchema.parse(lesson));
