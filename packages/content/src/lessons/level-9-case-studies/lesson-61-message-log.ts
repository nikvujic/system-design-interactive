import { LessonSchema } from "@sdi/schema";
import { messageLog } from "../designs";
import { drawing } from "../drawing";

export const MESSAGE_LOG = LessonSchema.parse({
  id: "lesson-61-message-log",
  title: "Case study: a distributed message log",
  level: 9,
  summary:
    "A log that keeps messages for days and lets many services read it at their own pace: partitions, consumer groups, offsets, replication and retention.",
  concepts: ["event-log", "partitions", "consumer-groups", "offsets", "replication", "retention"],
  unlockedComponents: [],
  startingDesign: drawing(`
      service o 0,1 Orders
      logs l 1.16,1 Log: orders 1 to 900
      service b 2.49,0 Billing
      service s 2.49,1 Search indexer
      service a 2.49,2 Analytics
      o > l : adds at the end
      l > b : read up to 900
      l > s : read up to 870
      l > a : read up to 200
    `),
  steps: [
    {
      title: "A log, not a queue",
      body: `In a [[messageQueue|queue]], a message is gone once a worker takes it. A [[eventLog|log]] keeps every message for days, in order, and each reader remembers how far it has read (its [[offset|offset]]). The billing service, the search indexer and an analytics job can all read the same orders, each at its own pace.`,
      question: {
        prompt: "What does keeping messages after they are read make possible?",
        options: [
          {
            text: "A new service can read last week's messages, and a fixed one can process them again.",
            correct: true,
            explanation:
              "Rewinding is just moving the offset back. A queue cannot do either: its messages are gone once handled.",
          },
          {
            text: "Messages are processed faster, since nothing has to be deleted after each of them.",
            correct: false,
            explanation: "Speed is similar; what changes is that reading no longer removes anything.",
          },
          {
            text: "Readers no longer have to keep track of anything, since the log does it for them.",
            correct: false,
            explanation:
              "The opposite: each reader keeps its own offset, since the log does not delete what it has read.",
          },
        ],
      },
    },
    {
      title: "Partitions",
      body: `One log on one machine can only take so many writes. So a topic, such as "orders", is split into [[logPartition|partitions]], spread over several machines (brokers). Each message goes to a partition picked from its key, such as the order id, so all messages about one order stay in one partition, in order.`,
      design: drawing(`
          service o 0,1 Orders
          logs p1 1.4,0 Partition 1, broker A
          logs p2 1.4,1 Partition 2, broker B
          logs p3 1.4,2 Partition 3, broker C
          o > p1 : orders 3, 6, 9
          o > p2 : orders 1, 4, 7
          o > p3 : orders 2, 5, 8
          note 2.2,-0.2 Order 6: created, paid, sent. All three are here, in this order.
          area Topic: orders : p1 p2 p3
        `),
      question: {
        prompt: "What do partitions give besides room for more writes?",
        options: [
          {
            text: "Readers can work in parallel, while each order's messages still arrive in order.",
            correct: true,
            explanation:
              "Order is kept within a partition, not across them. That is enough when the key groups everything that must stay in order, like one order's events.",
          },
          {
            text: "All of the topic's messages arrive in the order in which they were written.",
            correct: false,
            explanation: "Only within one partition; two partitions are read independently.",
          },
          {
            text: "Each message is copied to every partition, so that none is lost with a broker.",
            correct: false,
            explanation:
              "Each message is in one partition; copies for safety are replicas of that partition, on other brokers.",
          },
        ],
      },
    },
    {
      title: "Consumers in a group",
      body: `A service reads a topic with several consumers that form a [[consumerGroup|consumer group]]. The log gives each partition to exactly one consumer of the group, so each partition is read in order by one reader.`,
      widget: "consumerGroups",
      question: {
        prompt: "The topic has 3 partitions and the service runs 6 consumers. What happens?",
        options: [
          {
            text: "Three of them read one partition each, and the other three have nothing to do.",
            correct: true,
            explanation:
              "To read faster with more consumers, the topic needs more partitions, which is why topics are often created with more partitions than first needed: adding them later moves keys to different partitions.",
          },
          {
            text: "Two consumers share each partition, and take turns with its messages.",
            correct: false,
            explanation:
              "A partition has one reader per group, or its messages would be processed out of order.",
          },
          {
            text: "Every consumer reads all three partitions, and each does a sixth of the work.",
            correct: false,
            explanation: "Then every message would be processed six times by the same service.",
          },
        ],
      },
    },
    {
      title: "When to record progress",
      body: `A consumer reads a batch of messages, processes them, and records its new offset. It may crash at any point in between.`,
      design: drawing(`
          logs l 0,0 Messages 1 to 500
          service c 1.2,0 Consumer
          data r 2.4,0 Offset: 100
          l > c : 1 reads 101 to 200
          c > r : 3 notes how far
          note 1.2,0.8 2 Processes the messages, and crashes somewhere on the way.
        `),
      question: {
        prompt: "It records the offset only after processing. What happens after a crash?",
        options: [
          {
            text: "It goes on from the last recorded offset, and processes some messages twice.",
            correct: true,
            explanation:
              "That is [[atLeastOnce|at-least-once]] processing, the usual choice, paired with [[idempotency|idempotent]] handling. Recording the offset before processing would lose the messages in flight instead.",
          },
          {
            text: "It goes on exactly where it stopped, so nothing is repeated and nothing lost.",
            correct: false,
            explanation:
              "Messages processed after the last recorded offset are processed again; avoiding that needs the result and the offset saved together.",
          },
          {
            text: "It goes on after the batch it was working on, whose messages are then lost.",
            correct: false,
            explanation: "That is what recording the offset before processing would do.",
          },
        ],
      },
    },
    {
      title: "Losing a broker",
      body: `Each partition has a leader broker that takes its writes, and copies on two other brokers that follow it.`,
      design: drawing(`
          service p 0,1 Producer
          logs l 1.15,1 Broker A: leader
          logs f1 2.49,0.3 Broker B: follows
          logs f2 2.49,1.7 Broker C: follows
          p > l : order 512
          l > f1 : a few ms later
          l > f2 : a few ms later
          note 1.15,1.8 When should the producer hear "saved"?
        `),
      question: {
        prompt: "How can a producer make sure a confirmed message survives the leader's machine dying?",
        options: [
          {
            text: "The leader confirms only once the followers that keep up have the message too.",
            correct: true,
            explanation:
              "If the leader dies, one of those followers takes over with every confirmed message. Waiting only for the leader is faster but can lose its last messages.",
          },
          {
            text: "The producer writes each message to every one of the topic's partitions.",
            correct: false,
            explanation:
              "Safety comes from replicas of the one partition, not from copies in other partitions.",
          },
          {
            text: "The leader gets a faster disk, and confirms once the message is safely on it.",
            correct: false,
            explanation:
              "A dead machine's disk is unreachable however fast it was; the copy has to be elsewhere.",
          },
        ],
      },
    },
    {
      title: "How long to keep messages",
      body: `Keeping everything forever would fill the brokers. Most topics delete messages older than a set time, say 7 days.`,
      design: drawing(`
          logs a 0,0 Ana: Main Street 5
          logs b 0.84,0 Ben: Hill Road 2
          logs c 1.67,0 Ana: River Street 12
          logs d 2.49,0 Cleo: Park Lane 9
          area Topic: customer addresses, oldest first : a b c d
          note 0,1 Written two years ago.
          note 0.84,1 Written two years ago. Ben has not moved since.
        `),
      question: {
        prompt: "A topic holds each customer's latest address, updated now and then. Which retention fits?",
        options: [
          {
            text: "Compaction: keep the newest message for each key, however old it is.",
            correct: true,
            explanation:
              "Deleting by age would lose customers who have not moved in a week. Compaction drops older messages for the same key and keeps the latest forever.",
          },
          {
            text: "By time: delete every message once it is more than 7 days old.",
            correct: false,
            explanation:
              "Then a customer whose address last changed a month ago would vanish from the topic.",
          },
          {
            text: "No limit: keep every message forever, and let readers skip the old ones.",
            correct: false,
            explanation: "That works but stores every old address too; compaction keeps what a reader needs.",
          },
        ],
      },
    },
    {
      title: "One partition",
      body: `Here orders are published as events to a stream, and three readers in one consumer group process them, each event taking about 9 ms. The stream has a single partition.`,
      design: messageLog(1),
      task: {
        instruction: "Press play and watch the stream and the readers.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 5 },
            { kind: "nodeMetric", type: "stream", metric: "queueLength", above: 300 },
          ],
        },
        feedback: `Unread events pile up, and only reader-1 has any work. A partition is read one event at a time, in order, so one partition gets through about 110 events a second, however many readers wait. The other two have nothing to read.`,
      },
    },
    {
      title: "More partitions",
      body: `Each partition belongs to one reader of the group, so more partitions let more readers work at once.`,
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
        feedback: `Each reader now has two partitions and is about 45% busy, and the stream keeps up. The partition count is the cap on readers: with 6 partitions, a seventh reader would have nothing to do, which is why streams are often given more partitions than they need at first.`,
        example: messageLog(6),
      },
    },
    {
      title: "A big customer",
      body: `Orders are keyed by customer, so each customer's orders stay in order. One customer places far more orders than all the others.`,
      design: messageLog(6, 2),
      task: {
        instruction: "Press play and watch the partitions on the stream.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 5 },
            { kind: "nodeMetric", type: "stream", metric: "queueLength", above: 300 },
          ],
        },
        feedback: `One partition falls further behind every second while the other five are empty. All of the big customer's orders share one key, so they all land in one partition, which is read one event at a time. Its reader uses one core; the rest of the group waits.`,
      },
    },
    {
      title: "A hot key",
      body: `Doubling the partitions to 12 changes nothing here: the big customer's key still picks a single partition. This is a [[hotKey|hot key]].`,
      question: {
        prompt: "What would let the big customer's orders keep up?",
        options: [
          {
            text: "Split its key into several, so that its orders spread over more partitions.",
            correct: true,
            explanation:
              "The new key could be the customer plus a number from 1 to 8. Order only holds within a partition, so spreading one key means accepting that its events may be processed out of order, which is often fine for orders that do not depend on each other.",
          },
          {
            text: "Add more readers to the service, so that several can share its partition.",
            correct: false,
            explanation:
              "A partition is read by one reader at a time, so extra readers have nothing to take.",
          },
          {
            text: "Add more partitions to the topic, and leave the keys just as they are.",
            correct: false,
            explanation: "The key still maps to one partition, however many there are.",
          },
        ],
      },
    },
  ],
});
