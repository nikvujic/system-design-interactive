import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const DELIVERY_GUARANTEES = LessonSchema.parse({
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
});
