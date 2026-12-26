import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, edge, server } from "../parts";

/**
 * A payment provider that reports 50 payments a second, waits a second for each answer and sends what was not
 * answered in time again. Every payment is booked in a warehouse system that takes most of a second, refuses more
 * than 100 calls a second and fails one in fifty: by the receiver while the provider waits, or by a worker.
 */
const paymentNews = (booker?: { cores: number; retries?: number; retryDelayMs?: number }) => {
  const { cores = 0, ...retries } = booker ?? {};
  return design(
    [
      {
        ...clients(50),
        id: "provider",
        writeShare: 0,
        timeoutMs: 1000,
        retries: 3,
        retryDelayMs: 1000,
        retryBackoff: "exponential" as const,
      },
      server("receiver", 2),
      ...(booker
        ? [
            { id: "events", type: "queue" as const, maxDepth: 100_000, ...retries },
            {
              id: "booker",
              type: "worker" as const,
              cores,
              serviceTime: { kind: "lognormal" as const, medianMs: 2, p99Ms: 8 },
            },
          ]
        : []),
      {
        id: "warehouse",
        type: "external_service" as const,
        responseTime: { kind: "lognormal" as const, medianMs: 800, p99Ms: 3000 },
        rateLimitPerSecond: 100,
        failureShare: 0.02,
      },
    ],
    [
      edge("provider", "receiver"),
      ...(booker
        ? [edge("receiver", "events"), edge("events", "booker"), edge("booker", "warehouse")]
        : [edge("receiver", "warehouse")]),
    ],
  );
};

/** Four minutes of payments during which the warehouse system is down for half a minute. */
const warehouseOutage = (name: string, requestsPerSecond: number) => ({
  name,
  durationSeconds: 240,
  warmupSeconds: 10,
  events: [{ atSeconds: 0, requestsPerSecond }],
  outages: [{ node: "warehouse", atSeconds: 40, durationSeconds: 30 }],
});

export const TOLD_MORE_THAN_ONCE = ProblemSchema.parse({
  id: "found-45-told-more-than-once",
  version: 1,
  title: "Told more than once",
  track: "foundations",
  difficulty: 6,
  concepts: ["webhooks", "background-work", "retries", "external-services", "rate-limiting"],
  lessons: ["lesson-85-webhooks", "lesson-14-retries"],
  unlockedComponents: ["queue", "worker"],
  story: `A payment provider tells your shop about every payment by sending a request to **receiver**. It waits one second for an answer, and sends the same event again when none comes. For each event the receiver books the parcel in a warehouse system, which takes most of a second. So the provider often gives up on events that were in fact booked, and the warehouse gets them twice.

The warehouse system belongs to another company, and you cannot make it better. It accepts 100 calls a second, fails one call in fifty, and is down now and then.

Answer the provider with a p99 under 500 ms and fewer than 1% errors. At most 0.5% of the bookings may be lost, and none may wait longer than 90 seconds to be started, not even in the check, which takes the warehouse down for half a minute. It does so again with 60 payments a second instead of 50.`,
  startingDesign: paymentNews(),
  locks: [
    { node: "provider" },
    { node: "receiver" },
    { node: "warehouse", fields: ["rateLimitPerSecond", "failureShare", "onFailure"] },
  ],
  visibleScenario: warehouseOutage("The warehouse is down for half a minute", 50),
  hiddenScenarios: [warehouseOutage("The same with 60 payments a second", 60)],
  targets: [
    { metric: "errorRate", max: 0.01 },
    { metric: "latencyP99Ms", max: 500 },
    { metric: "jobErrorRate", max: 0.005 },
    { metric: "jobWaitMs", max: 90_000 },
  ],
  hints: [
    "The provider only wants to hear that the event has arrived. Which part of the work does it have to wait for?",
    "Two in a hundred bookings fail for no reason of yours. What should happen to such a job?",
    "A booking keeps a worker core for almost a second. After half a minute of outage 1,500 events are waiting while new ones keep coming. How many bookings a second does it take to catch up, and how many does the warehouse accept?",
  ],
  referenceSolutions: [
    paymentNews({ cores: 80, retries: 3 }),
    paymentNews({ cores: 70, retries: 2 }),
    paymentNews({ cores: 90, retries: 3, retryDelayMs: 200 }),
  ],
  debrief: `The provider asks "did you get this?", and the receiver used to answer "it is done". Storing the event in a [[messageQueue|queue]] and answering at once takes milliseconds, whatever the warehouse does. The slow work happens later, where nobody is waiting for it.

A queue moves the trouble, though, and the design has to deal with it there. A failed job is lost unless it is tried again, so the queue needs retries. And an outage leaves a pile of work behind. A worker sized for the average never gets through it, and one with too much room sends more than the warehouse accepts, so that jobs are refused until their retries run out. The right size lies between the rate of new events and the limit of the service behind them.

What the simulation does not show is the double booking. Both sides here try again when they hear nothing: the provider sends an event twice, and your own worker repeats a booking whose answer was lost. So the receiver keeps the ids of the events it has handled, and the worker sends the same id with each try of a booking, so that the warehouse can recognize it. That makes the work [[idempotency|idempotent]].

Real systems also put jobs whose retries ran out in a [[deadLetterQueue|dead-letter queue]] for a person to look at, and compare their own list of payments with the provider's once a day.`,
  guide: [
    {
      title: "Whose problem is the outage?",
      body: `The receiver answers the provider only when the warehouse has answered. See what that means when the warehouse is down.`,
      task: {
        instruction:
          "Press play. Then select warehouse and, in the Inspect tab, press **Take it down**. Watch the provider's retries.",
        done: {
          kind: "all",
          conditions: [
            { kind: "outage", node: "warehouse" },
            { kind: "nodeMetric", type: "clients", metric: "retriesPerSecond", above: 40 },
          ],
        },
        feedback: `The provider gets no answers and sends every event again and again, up to three more times. The events that run out of tries are gone, although your own server has nothing to do.`,
      },
    },
    {
      title: "Say thanks, then work",
      body: `The provider needs to know that the event is safe with you, and nothing more. So the receiver puts it in a [[messageQueue|queue]] and answers, and a [[worker]] does the booking.`,
      task: {
        instruction:
          "Select warehouse and press **Bring it back**. Remove the connection from receiver to warehouse. Connect receiver to a new queue, the queue to a new worker, and the worker to warehouse. Give the worker 60 cores, and watch for ten seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connection", from: "server", to: "queue" },
            { kind: "connection", from: "queue", to: "worker" },
            { kind: "connection", from: "worker", to: "external_service" },
            { kind: "connectionBetween", from: "receiver", to: "warehouse", exists: false },
            { kind: "runs" },
            { kind: "runFor", seconds: 10 },
            { kind: "nodeMetric", type: "clients", metric: "retriesPerSecond", below: 1 },
            { kind: "nodeMetric", type: "queue", metric: "oldestJobAgeMs", below: 2000 },
          ],
        },
        feedback: `The provider has its answer after a few milliseconds and repeats nothing. But look at the failed jobs: the warehouse still fails one booking in fifty, and now nobody hears about it.`,
        example: paymentNews({ cores: 60 }),
      },
    },
    {
      title: "A failed job is not lost",
      body: `Before, a failed booking meant that the provider tried again. That duty has moved to your side together with the work.`,
      task: {
        instruction: "Select the queue, set **Retries** to 3, and watch until the failed jobs are gone.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "queue", field: "retries", atLeast: 1 },
            { kind: "connection", from: "worker", to: "external_service" },
            { kind: "runs" },
            { kind: "runFor", seconds: 10 },
            { kind: "metric", metric: "jobErrorRate", below: 0.005 },
          ],
        },
        feedback: `One booking in fifty fails, and one in fifty of those fails again. After three more tries, practically none are left.`,
        example: paymentNews({ cores: 60, retries: 3 }),
      },
    },
    {
      title: "After the outage",
      body: `Each core has one booking open at a time, for almost a second, so 60 cores book about 63 events a second. That is enough for the 50 that arrive. Then the warehouse is down for 30 seconds, and 1,500 events wait.`,
      question: {
        prompt: "The warehouse is back. How long do 60 cores need to catch up, and would 200 do better?",
        options: [
          {
            text: "About two minutes. With 200 cores, the warehouse would refuse half of the calls.",
            correct: true,
            explanation:
              "New events keep coming, so only 13 of the 63 bookings a second go to the pile, and 1,500 / 13 is about 115 seconds. 200 cores could make about 210 calls a second, and the warehouse accepts 100. The refused jobs are tried again into the same crowd, and many run out of tries.",
          },
          {
            text: "About 24 seconds. With 200 cores, it would take only 7 seconds or so.",
            correct: false,
            explanation:
              "That would be true if no new events came while the worker catches up, and if the warehouse accepted any number of calls. It gets 50 new ones a second and accepts 100.",
          },
          {
            text: "They never catch up, since new events arrive as fast as they can work.",
            correct: false,
            explanation:
              "63 bookings a second are more than the 50 new events, so the pile shrinks, only slowly.",
          },
        ],
      },
    },
    {
      title: "Between too slow and too fast",
      body: `The worker has to be clearly faster than the 60 events a second of a busy day, and stay under the 100 calls a second that the warehouse accepts. One core makes a little more than one call a second.`,
      task: {
        instruction: "Set the worker's cores to 80 and watch for ten seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "worker", field: "cores", atLeast: 65, atMost: 95 },
            { kind: "setting", type: "queue", field: "retries", atLeast: 1 },
            { kind: "connection", from: "worker", to: "external_service" },
            { kind: "connectionBetween", from: "receiver", to: "warehouse", exists: false },
            { kind: "runs" },
            { kind: "runFor", seconds: 10 },
            { kind: "nodeMetric", type: "queue", metric: "oldestJobAgeMs", below: 1000 },
          ],
        },
        feedback: `Now try it: take the warehouse down for half a minute, bring it back, and watch the queue empty at about 35 events a second. The provider notices nothing.`,
        example: paymentNews({ cores: 80, retries: 3 }),
      },
    },
    {
      title: "Your own repeats",
      body: `The worker calls the warehouse. The parcel is booked, but the answer is lost on the way. The worker sees a failure and tries again.`,
      question: {
        prompt: "How do you keep the parcel from being booked twice?",
        options: [
          {
            text: "Send the event's id with every try, so that the warehouse sees it is the same one.",
            correct: true,
            explanation:
              "The warehouse remembers the ids it has booked and answers a repeat with the first result. Many services accept such a key for this reason. Now both directions are safe: the receiver skips events it has seen, and the warehouse skips bookings it has made. Press **Check solution**.",
          },
          {
            text: "Turn the worker's retries off, so that the warehouse is called once for each event.",
            correct: false,
            explanation:
              "Then no parcel is booked twice, and one in fifty is never booked. The worker cannot tell a lost answer from a lost call.",
          },
          {
            text: "Let the receiver skip events whose id it has seen before, and keep the retries.",
            correct: false,
            explanation:
              "That catches what the provider repeats. This repeat starts behind the receiver, with a single event.",
          },
        ],
      },
    },
  ],
});
