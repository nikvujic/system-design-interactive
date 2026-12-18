import { type Lesson, LessonSchema } from "@sdi/schema";
import { design, handedOff, slowInRequest } from "./designs";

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
    startingDesign: design([], []),
    steps: [
      {
        title: "A worker crashes",
        body: `A worker takes a job, does it, then tells the queue the job is done (it **acknowledges** it). If the worker crashes before acknowledging, the queue cannot tell whether the job was done, so most queues give it to another worker. This is [[atLeastOnce|at-least-once delivery]]: no job is lost, but some arrive twice.`,
        question: {
          prompt:
            "A worker sends a welcome email, then crashes before acknowledging the job. What happens next?",
          options: [
            {
              text: "Another worker gets the job and sends the email again.",
              correct: true,
              explanation:
                "The queue never heard the job was done, so it delivers it again, and the user gets two welcome emails.",
            },
            {
              text: "The job is lost, and the email was sent once.",
              correct: false,
              explanation:
                "With at-least-once delivery, an unacknowledged job is never dropped; it is delivered again.",
            },
            {
              text: "The queue knows the email was sent and skips it.",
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
              text: "Acknowledge the job before sending the email.",
              correct: false,
              explanation:
                "Then a crash after acknowledging but before sending loses the email entirely: that is at-most-once delivery.",
            },
            {
              text: "Use a faster worker, so crashes are less likely.",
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
        question: {
          prompt: "Why do most queues default to at-least-once rather than at-most-once delivery?",
          options: [
            {
              text: "For most work, doing a job twice is easier to make harmless than never doing it at all.",
              correct: true,
              explanation:
                "A duplicate can be detected and skipped; a lost job is simply gone. At-most-once suits work where a loss does not matter, such as some metrics.",
            },
            {
              text: "At-most-once is impossible to build.",
              correct: false,
              explanation:
                "It is easy: acknowledge before processing. It just loses jobs when a worker crashes.",
            },
            {
              text: "At-least-once never produces duplicates in practice.",
              correct: false,
              explanation: "Duplicates are its known cost; that is why workers need idempotency.",
            },
          ],
        },
      },
      {
        title: "Jobs that always fail",
        body: `Some jobs fail every time, for example because their data is malformed. Redelivered forever, they keep a worker busy and can hold up the jobs behind them.`,
        question: {
          prompt: "What stops a job that always fails from being retried forever?",
          options: [
            {
              text: "A retry limit, after which the job is moved to a dead-letter queue for someone to inspect.",
              correct: true,
              explanation:
                "The [[deadLetterQueue|dead-letter queue]] keeps the job and its error for later, and normal jobs flow again. Teams watch its size, since a sudden rise usually means a bug.",
            },
            {
              text: "Deleting jobs that fail once.",
              correct: false,
              explanation:
                "Many failures are temporary, such as a database restarting; deleting at the first failure loses jobs that a retry would complete.",
            },
            {
              text: "Adding more workers.",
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
        title: "A job that always fails",
        body: `A queue redelivers a job until a worker confirms it is done. That protects against crashes, but some jobs can never succeed: a corrupt photo that makes the resizer fail every time. Such a job is a **poison message**. Redelivered forever, it wastes a worker on every attempt, and if it crashes the worker, it can take workers down one after another.

The usual answer is to count delivery attempts, and after a few, say five, move the job to a separate [[deadLetterQueue|dead-letter queue]] instead of retrying it again.`,
        question: {
          prompt: "What should happen to jobs in the dead-letter queue?",
          options: [
            {
              text: "Someone is alerted, finds out why they failed, fixes the cause, and sends them back to be processed.",
              correct: true,
              explanation:
                "A dead-letter queue is a holding area, not a bin. Its size is worth an alert, and after a fix its jobs can be replayed so no work is lost.",
            },
            {
              text: "They are deleted automatically after a day.",
              correct: false,
              explanation:
                "Some of those jobs may be real orders or uploads that failed because of a bug. Deleting them silently loses the work.",
            },
            {
              text: "They are retried every few seconds forever.",
              correct: false,
              explanation: "That is the endless retrying the dead-letter queue exists to stop.",
            },
          ],
        },
      },
      {
        title: "Retry the right failures",
        body: `Failures come in two kinds. A **transient** failure, such as a timeout or a briefly unavailable database, may succeed on the next try, so it is worth retrying with backoff. A **permanent** failure, such as invalid input or a missing record, will fail the same way every time, so retrying only wastes work. Good workers tell them apart: retry the first kind a few times, and send the second kind to the dead-letter queue at once.`,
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
              text: "Retry it with backoff, as with any failure.",
              correct: false,
              explanation:
                "Backoff helps when the cause may go away. An unsupported file format will not change between attempts.",
            },
            {
              text: "Confirm it as done so the queue stops sending it.",
              correct: false,
              explanation:
                "That hides the failure: the user never gets thumbnails and nobody finds out why. Failures should end somewhere people can see them.",
            },
          ],
        },
      },
    ],
  },
].map((lesson) => LessonSchema.parse(lesson));
