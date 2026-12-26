import { LessonSchema } from "@sdi/schema";
import { design } from "../designs";

export const EVENT_ORDERING = LessonSchema.parse({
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
});
