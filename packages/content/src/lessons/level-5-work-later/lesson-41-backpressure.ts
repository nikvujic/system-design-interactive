import { LessonSchema } from "@sdi/schema";
import { clients, edge, server } from "../../problems/parts";
import { design, handedOff } from "../designs";

/**
 * 60 orders a second, each with a confirmation email sent by a worker through a provider that fails one
 * call in five. The queue tries a failed email again up to `retries` times, first after half a second.
 */
const flakyEmails = (retries: number) =>
  design(
    [
      { ...clients(60), writeShare: 0 },
      server("api", 4),
      { id: "emails", type: "queue" as const, maxDepth: 100_000, retries, retryDelayMs: 500 },
      {
        id: "sender",
        type: "worker" as const,
        cores: 32,
        serviceTime: { kind: "lognormal" as const, medianMs: 10, p99Ms: 30 },
      },
      {
        id: "provider",
        type: "external_service" as const,
        responseTime: { kind: "lognormal" as const, medianMs: 180, p99Ms: 400 },
        failureShare: 0.2,
      },
    ],
    [edge("users", "api"), edge("api", "emails"), edge("emails", "sender"), edge("sender", "provider")],
  );

export const BACKPRESSURE = LessonSchema.parse({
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
        prompt: "A logging pipeline cannot keep up with a burst of debug messages. Which response fits best?",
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
});
