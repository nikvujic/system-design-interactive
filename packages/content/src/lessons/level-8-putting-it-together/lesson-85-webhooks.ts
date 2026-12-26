import { LessonSchema } from "@sdi/schema";
import { clients, edge, server } from "../../problems/parts";
import { at, design } from "../designs";
import { drawing } from "../drawing";

/**
 * A payment provider tells a shop about 50 payments a second, waits a second for each answer, and sends what
 * was not answered in time again, up to 3 times. For each, the shop books the order in a warehouse system
 * that takes most of a second: while the provider waits, or `later`, by a worker.
 */
const paymentCallbacks = (later: boolean) =>
  design(
    [
      {
        ...clients(50),
        id: "provider",
        writeShare: 0,
        timeoutMs: 1000,
        retries: 3,
        retryDelayMs: 1000,
        retryBackoff: "exponential" as const,
        ...at(0, 0),
      },
      { ...server("receiver", 2), ...at(1, 0) },
      {
        id: "warehouse",
        type: "external_service" as const,
        responseTime: { kind: "lognormal" as const, medianMs: 800, p99Ms: 3000 },
        ...at(later ? 4 : 2, 0),
      },
      ...(later
        ? [
            { id: "events", type: "queue" as const, maxDepth: 100_000, ...at(2, 0) },
            {
              id: "booker",
              type: "worker" as const,
              cores: 100,
              serviceTime: { kind: "lognormal" as const, medianMs: 2, p99Ms: 8 },
              ...at(3, 0),
            },
          ]
        : []),
    ],
    later
      ? [
          edge("provider", "receiver"),
          edge("receiver", "events"),
          edge("events", "booker"),
          edge("booker", "warehouse"),
        ]
      : [edge("provider", "receiver"), edge("receiver", "warehouse")],
  );

export const WEBHOOKS = LessonSchema.parse({
  id: "lesson-85-webhooks",
  title: "Webhooks: being told when something happens",
  level: 8,
  summary:
    "Getting news from another company's system without asking all the time: answering at once, handling events that come twice, late or out of order, and knowing that they are real.",
  concepts: ["webhooks", "http", "idempotency", "retries", "background-work", "api-design"],
  unlockedComponents: ["queue", "worker"],
  startingDesign: drawing(`
      service shop1 0,0 Shop
      external p1 1.6,0 Payment provider
      shop1 > p1 : paid? paid? paid? 10,000 times
      external p2 0,1.4 Payment provider
      service shop2 1.6,1.4 Shop
      p2 > shop2 : transfer 81 has been paid
      note 2.4,-0.2 Asking.
      note 2.4,1.2 Being told: a webhook.
    `),
  steps: [
    {
      title: "Asking, or being told",
      body: `A shop takes payments through another company. A bank transfer can take from seconds to days, and the shop wants to ship as soon as the money is there. It could ask the provider about every open payment again and again. Or it gives the provider an address, and the provider sends a request there when something happens: a [[webhook]].`,
      question: {
        prompt:
          "10,000 transfers are open at any time, and each changes once in two days. Asking about all of them once a minute, how many answers bring news?",
        options: [
          {
            text: "About 1 in 3,000.",
            correct: true,
            explanation:
              "Two days are 2,880 minutes, so each transfer is asked about 2,880 times for one change. That is 170 requests a second to learn of about 200 changes an hour, each still up to a minute late. With a webhook there is one request per change, moments after it.",
          },
          {
            text: "About 1 in 60.",
            correct: false,
            explanation:
              "That would mean that every transfer changes once an hour. They change once in two days.",
          },
          {
            text: "About half of them.",
            correct: false,
            explanation:
              "Nearly every answer says that nothing has happened. That is the trouble with asking.",
          },
        ],
      },
    },
    {
      title: "The provider is waiting",
      body: `This shop does the work right away: for each event, its receiver books the order in a warehouse system, which takes most of a second, and only then answers. The provider sends 50 events a second. It waits one second for an answer, and sends an event again when none came.`,
      design: paymentCallbacks(false),
      task: {
        instruction:
          "Press play for ten seconds. Compare how many events the provider sends with how many bookings reach the warehouse.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 10 },
            { kind: "nodeMetric", type: "clients", metric: "retriesPerSecond", above: 10 },
          ],
        },
        feedback: `The provider has 50 events a second to tell, and the warehouse gets about 75 bookings. Whenever a booking takes longer than a second, the provider takes it for a failure and sends the event again, although the first booking goes through. The shop's own server is almost idle.`,
      },
    },
    {
      title: "Say thanks first",
      body: `The provider only wants to know that the event has arrived. So the receiver should store it somewhere safe, answer, and leave the work for later. A queue and a [[worker]] do that. The worker mostly waits for the warehouse, so each of its cores stands for one booking it can have open at a time.`,
      design: paymentCallbacks(false),
      task: {
        instruction:
          "Remove the connection from the receiver to the warehouse. Add a queue and a worker, and connect the receiver to the queue, the queue to the worker and the worker to the warehouse. Set the worker's cores to 100 and watch for ten seconds.",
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
            { kind: "nodeMetric", type: "queue", metric: "oldestJobAgeMs", below: 1000 },
          ],
        },
        feedback: `The provider gets its answer in a few milliseconds and sends nothing twice, and the warehouse is as slow as before without anyone noticing. The answer now means "I have it", not "it is done", so the queue must keep what it is given.`,
        example: paymentCallbacks(true),
      },
    },
    {
      title: "The same event twice",
      body: `Answering fast makes repeats rare, not impossible. The receiver can store an event and lose the connection before its answer arrives. The provider cannot tell this from an event that was never received, so it sends it again: delivery is [[atLeastOnce|at least once]].`,
      question: {
        prompt: "How does the shop avoid shipping an order twice?",
        options: [
          {
            text: "It keeps the id of every event it has handled, and skips one it has seen.",
            correct: true,
            explanation:
              "Providers give each event an id that stays the same when it is sent again. Save the id in the same transaction as the change it causes, with a unique constraint, so that two copies arriving together cannot both get through. This makes the receiver [[idempotency|idempotent]].",
          },
          {
            text: "It skips an event that has the same contents as an earlier one.",
            correct: false,
            explanation:
              "A customer can really pay the same amount twice. Equal contents do not mean that it is the same event; the id does.",
          },
          {
            text: "It asks the provider to send each of the events exactly once.",
            correct: false,
            explanation:
              "Nobody can promise that over a network where answers get lost. The provider can only choose between maybe never and maybe twice.",
          },
        ],
      },
    },
    {
      title: "Events in the wrong order",
      body: `A payment succeeds and is refunded a minute later. The first event could not be delivered, and by the time it is tried again, the refund has already arrived. The shop handles "refunded" and then "succeeded".`,
      question: {
        prompt: "What is the safest way to end up with the right status?",
        options: [
          {
            text: "Treat an event as a hint that something changed, and ask the provider for the payment's current state.",
            correct: true,
            explanation:
              "Whatever the order of the events, the state that is fetched is the newest. If fetching each time is too much, compare a version or time in the event with what is stored, and ignore older ones.",
          },
          {
            text: "Store whatever the event that arrived last says, since it must be the newest one.",
            correct: false,
            explanation:
              "Then the refunded payment ends as succeeded, and the shop ships an order nobody paid for.",
          },
          {
            text: "Wait a few minutes before handling any event, so that late ones can catch up.",
            correct: false,
            explanation:
              "It makes every order slower, and an event can be late by hours when the receiver was down.",
          },
        ],
      },
    },
    {
      title: "Anyone can send a request",
      body: `The address of a webhook is on the public internet. Somebody who finds it can send "payment 4711 succeeded" for an order they never paid. So the provider and the shop share a secret. The provider computes a signature from the secret and the request's contents and sends it along, and the shop computes it again and compares.`,
      question: {
        prompt:
          "An attacker records a real, correctly signed event and sends it again a week later. What stops it?",
        options: [
          {
            text: "The time of sending is part of what is signed, and the shop refuses events older than a few minutes.",
            correct: true,
            explanation:
              "The attacker cannot change the time without breaking the signature, and the provider signs anew with every try of its own. Within those minutes, the list of handled ids catches the copy.",
          },
          {
            text: "The signature, which is valid only the first time that the shop has checked it.",
            correct: false,
            explanation:
              "The same contents and secret always give the same signature. By itself it proves who wrote the event, not that it is new.",
          },
          {
            text: "The encryption of the connection, which keeps others from sending on the same one.",
            correct: false,
            explanation:
              "It keeps others from reading along, which makes recording hard. But a copy that leaked in another way, such as through a log file, would be accepted.",
          },
        ],
      },
    },
    {
      title: "When the shop is down",
      body: `One night the shop's receiver is broken for six hours. The provider keeps trying, with longer and longer waits, and most providers go on for a day or more before they give up.`,
      question: {
        prompt: "How can the shop be sure that it has missed nothing, even after a longer outage?",
        options: [
          {
            text: "Once a day, it compares the provider's list of recent payments with its own.",
            correct: true,
            explanation:
              "This is called reconciliation. Webhooks make it fast, and the comparison makes it complete: it finds events given up on, and mistakes in the shop's own handling too. Any system that gets its news from another one needs such a safety net.",
          },
          {
            text: "It relies on the retries, since the provider repeats what was not confirmed.",
            correct: false,
            explanation:
              "They cover short outages. After the last try an event is gone, and nothing on the shop's side shows that it ever existed.",
          },
          {
            text: "It runs two receivers in different zones, so that one of them is always up.",
            correct: false,
            explanation:
              "One of them usually is, but a faulty release or a full database breaks both. How often something fails can be lowered, not made zero.",
          },
        ],
      },
    },
    {
      title: "On the sending side",
      body: `Now you are the provider, and 5,000 companies have given you an address. One of them has a server that takes 30 seconds to fail, and it is owed 40,000 events.`,
      question: {
        prompt: "All events go through one queue and 50 workers. What happens to the other companies?",
        options: [
          {
            text: "Their events wait, since most workers are busy waiting for the slow server.",
            correct: true,
            explanation:
              "Limit how many calls each company may have open, give up on an answer after a few seconds, and after many failures in a row stop trying for a while, as a [[circuitBreaker|circuit breaker]] does. Then one broken address costs only its owner. It is the same trouble as [[bulkhead|one part that hangs]] inside a system of your own.",
          },
          {
            text: "Nothing, because each of the events is a job of its own in the queue.",
            correct: false,
            explanation:
              "The jobs are separate, but the workers are shared. 50 calls that take 30 seconds each keep all of them busy.",
          },
          {
            text: "They get the slow company's events, since any worker takes any job.",
            correct: false,
            explanation:
              "Each job carries its own address. The events go to the right place, only much too late.",
          },
        ],
      },
    },
  ],
});
