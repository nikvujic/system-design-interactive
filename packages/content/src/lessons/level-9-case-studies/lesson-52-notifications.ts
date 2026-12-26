import { LessonSchema } from "@sdi/schema";
import { clients, edge, server } from "../../problems/parts";
import { design } from "../designs";
import { drawing } from "../drawing";

/**
 * Emails sent through a provider that takes about 100 ms per message: password-reset codes at 50 a
 * second and a marketing campaign at 1,500 a second. Shared, both go through one server, queue and
 * 64-core sender; split, the codes get their own server, queue and 8-core sender.
 */
const notifications = (split: boolean) => {
  const sender = (id: string, cores: number) => ({
    id,
    type: "worker" as const,
    cores,
    serviceTime: { kind: "lognormal" as const, medianMs: 100, p99Ms: 400 },
  });
  const shared = [
    { ...clients(50), id: "codes", writeShare: 0 },
    { ...clients(1500), id: "campaign", writeShare: 0 },
    server("api", 4),
    { id: "emails", type: "queue" as const, maxDepth: 10_000_000 },
    sender("sender-1", 64),
  ];
  const edges = [edge("campaign", "api"), edge("api", "emails"), edge("emails", "sender-1")];
  if (!split) return design(shared, [edge("codes", "api"), ...edges]);
  return design(
    [
      ...shared,
      server("api-urgent", 2),
      { id: "urgent", type: "queue" as const, maxDepth: 100_000 },
      sender("sender-urgent", 8),
    ],
    [...edges, edge("codes", "api-urgent"), edge("api-urgent", "urgent"), edge("urgent", "sender-urgent")],
  );
};

export const NOTIFICATIONS = LessonSchema.parse({
  id: "lesson-52-notifications",
  title: "Case study: a notification system",
  level: 9,
  summary:
    "Sending emails, pushes and texts for many services: keeping urgent messages out of the way of bulk ones, respecting providers' limits, and never notifying twice.",
  concepts: ["notifications", "queues", "priorities", "rate-limits", "idempotency"],
  startingDesign: notifications(false),
  steps: [
    {
      title: "One queue for everything",
      body: `A notification service sends messages for the rest of the company: password-reset codes, order updates, marketing campaigns. Each message goes into a queue, and sender workers hand it to an email provider, which takes about 100 ms per message.

Right now a campaign is going out at 1,500 emails a second, while password-reset codes trickle in at 50 a second. They share one queue.`,
      task: {
        instruction: "Press play and select the emails queue.",
        done: { kind: "nodeMetric", type: "queue", metric: "oldestJobAgeMs", above: 5000 },
        feedback: `The sender is full and the campaign's backlog grows. Every password-reset code waits behind it, more than ten seconds already and rising. A user waiting for a code to log in cannot wait for a newsletter.`,
      },
    },
    {
      title: "A lane for urgent messages",
      body: `Messages differ in urgency. Bulk mail can arrive minutes later; a login code is useless after a minute. Giving urgent messages their own queue and senders keeps them out of the bulk backlog.`,
      task: {
        instruction:
          "Give the codes their own lane: add a server, a queue and a worker (8 cores is plenty), connect codes to the new server instead of api (select the old connection and press Delete), the server to the new queue, and the queue to the new worker.",
        done: {
          kind: "all",
          conditions: [
            { kind: "node", type: "queue", min: 2 },
            { kind: "connectionBetween", from: "codes", to: "api", exists: false },
            { kind: "nodeMetric", type: "queue", metric: "oldestJobAgeMs", below: 1000 },
          ],
        },
        feedback: `Codes now wait about 40 ms, while the campaign's backlog keeps growing in its own queue, which is fine for a newsletter. Real systems often have a few priority levels, each with its own queue and workers, so one sender cannot be taken over by bulk traffic.`,
        example: notifications(true),
      },
    },
    {
      title: "Providers have limits",
      body: `Email, push and text providers cap how fast each customer may send, and refuse the rest. A campaign that ignores the cap gets most of its messages refused, and may get the sender's account throttled or blocked.`,
      question: {
        prompt: "How should the senders deal with a provider's limit of 1,000 messages a second?",
        options: [
          {
            text: "Stay under it with a rate limit, and let the queue hold the rest.",
            correct: true,
            explanation:
              "The queue absorbs the difference: the campaign takes longer, but nothing is refused or lost. This is [[rateLimiting|rate limiting]] on the sending side, the mirror image of the provider's. A message that is refused anyway is tried again, with backoff.",
          },
          {
            text: "Send as fast as possible, and drop whatever the provider refuses.",
            correct: false,
            explanation:
              "Dropped messages are lost, and providers penalize customers who keep hitting their limit.",
          },
          {
            text: "Add more senders, so that the messages are spread over more of them.",
            correct: false,
            explanation: "The limit is the provider's, not the senders'. More senders only hit it harder.",
          },
        ],
      },
    },
    {
      title: "Never twice",
      body: `Queues deliver at least once: a sender can crash after the provider accepted a message but before marking it done, and the message is sent again. A duplicate newsletter is annoying; a duplicate "your payment failed" is alarming.`,
      question: {
        prompt: "How does the service avoid sending the same notification twice?",
        options: [
          {
            text: "Give each notification an id, and have the sender skip ids that it has sent.",
            correct: true,
            explanation:
              "The id travels with the message from the service that requested it, so a retry anywhere along the way is recognized. This is [[idempotency]] applied to sending.",
          },
          {
            text: "Use a queue that delivers every message exactly once, so no repeats can occur.",
            correct: false,
            explanation:
              "Between a queue and an outside provider, exactly-once delivery cannot be guaranteed; the sender can always crash between sending and recording it. [[deduplication|Deduplication]] makes repeats harmless instead.",
          },
          {
            text: "Never retry a send that has failed, since it may have gone through after all.",
            correct: false,
            explanation: "Then a brief provider outage loses messages, including password-reset codes.",
          },
        ],
      },
    },
    {
      title: "Whether to send at all",
      body: `People turn off marketing emails, or want no pushes at night. Ten services ask the notification service to send something, and each knows only its own reason.`,
      design: drawing(`
  service o 0,0 Orders
  service m 0,0.8 Marketing
  service f 0,1.6 Friends
  service n 1.2,0.8 Notification service
  external p 2.4,0.8 Providers
  o > n
  m > n
  f > n
  n > p : or not?
`),
      question: {
        prompt: "Where should a person's wishes be checked?",
        options: [
          {
            text: "In the notification service, just before a message goes to a provider.",
            correct: true,
            explanation:
              "One place then knows the settings, and also how many messages a person has had today, whoever sent them. Checked late, it respects someone who unsubscribed while a campaign was waiting in the queue. Password codes and other messages that people asked for skip these rules.",
          },
          {
            text: "In each of the ten services, which know best how important a message is.",
            correct: false,
            explanation:
              "Ten copies of a rule drift apart, and none of them sees that the other nine have written today as well.",
          },
          {
            text: "At the email provider, which offers a link to unsubscribe in every email.",
            correct: false,
            explanation:
              "That covers emails only, all or nothing. It is a good last net, not the settings page.",
          },
        ],
      },
    },
  ],
});
