import { LessonSchema } from "@sdi/schema";
import { design } from "../designs";
import { drawing } from "../drawing";

export const OUTBOX = LessonSchema.parse({
  id: "lesson-39-outbox",
  title: "Saving a change and announcing it",
  level: 6,
  summary:
    "Why saving to a database and publishing to a queue as two separate steps loses or invents events, and how the outbox pattern keeps them together.",
  concepts: ["dual-writes", "outbox", "message-queues", "idempotency"],
  unlockedComponents: [],
  startingDesign: design([], []),
  steps: [
    {
      title: "Two places, one change",
      body: `A shop saves each new order in its database, and other services need to hear about it: one emails a confirmation, another starts shipping. A common way is to publish an "order placed" event to a [[messageQueue|message queue]] they read from.

That makes placing an order two writes to two different systems, the database and the queue, and no [[transaction]] covers both. Writing to two systems this way is called a **dual write**.`,
      widget: "outbox",
      question: {
        prompt: "The service saves the order, then crashes before publishing the event. What is left?",
        options: [
          {
            text: "An order in the database that no other service ever hears about.",
            correct: true,
            explanation:
              "The database committed and the queue never got the event. Nothing in the system notices, because each part is consistent on its own. Pick the crash in the diagram to watch it happen.",
          },
          {
            text: "Nothing: the database rolls the order back because the event failed.",
            correct: false,
            explanation:
              "The database committed before the publish was attempted; it has no idea a queue exists, so it has nothing to roll back for.",
          },
          {
            text: "Both: the queue publishes the event once the service has restarted.",
            correct: false,
            explanation:
              "The queue never received the event. After a restart the service has forgotten it was in the middle of anything.",
          },
        ],
      },
    },
    {
      title: "Changing the order does not help",
      body: `Publishing first just swaps the problem. If the service publishes, then crashes before saving, email and shipping act on an order that does not exist. Retrying the publish until it works does not fix it either: the service can still crash between the two steps.`,
      widget: "outbox",
      question: {
        prompt: "Why can't the service simply undo the first step when the second one fails?",
        options: [
          {
            text: "A crash between the two steps stops it before it can undo anything.",
            correct: true,
            explanation:
              "Undoing only works if the service is still running to do it. A crash, a deploy or a lost network connection at the wrong moment leaves the first step done and nobody remembering to undo it.",
          },
          {
            text: "Databases do not allow a row to be deleted once it has been committed.",
            correct: false,
            explanation:
              "They do. The problem is not that the undo is impossible, but that nothing is left to run it after a crash.",
          },
          {
            text: "Undoing takes too long, and other services may have read the row by then.",
            correct: false,
            explanation:
              "Speed is not the issue. Any undo step can itself be interrupted, exactly like the step it is undoing.",
          },
        ],
      },
    },
    {
      title: "The outbox",
      body: `The [[outbox|outbox pattern]] makes the event part of the database write. In the same transaction as the order, the service inserts a row into an **outbox** table describing the event. Both rows commit together or not at all, because they are in one database.

A separate process, the **relay**, reads outbox rows that are not yet sent, publishes each one to the queue, and then marks it sent. If the service crashes after committing, the row is still there. If the queue is down, the relay keeps trying until it accepts. Try both failures with the outbox chosen.`,
      widget: "outbox",
      question: {
        prompt: "What does the outbox give up compared with publishing straight away?",
        options: [
          {
            text: "A little time: the event goes out only when the relay picks up the row.",
            correct: true,
            explanation:
              "A relay that checks every few hundred milliseconds adds that much delay. For emails and shipping that is fine; the event is never lost, only slightly later.",
          },
          {
            text: "Durability: an outbox row can be lost if the database crashes before it is sent.",
            correct: false,
            explanation:
              "The outbox row is committed in the same transaction as the order, so it is exactly as durable as the order itself.",
          },
          {
            text: "Nothing at all: the same event goes to the same queue, only from another place.",
            correct: false,
            explanation:
              "There is a cost: a table to maintain, a relay to run, a small delay, and, as the next step shows, the occasional repeated event.",
          },
        ],
      },
    },
    {
      title: "Sent twice",
      body: `The relay publishes and then marks the row sent: two steps again, in two systems. If it crashes between them, it finds the row still unsent after restarting and publishes it again. So an outbox delivers each event [[atLeastOnce|at least once]], sometimes twice.

The fix is on the receiving side. Each event carries a unique id, and each consumer records the ids it has handled and skips any it has seen. Handling a repeat then changes nothing, which is what [[idempotency]] means. Pick the relay crash in the diagram to see the repeat.`,
      widget: "outbox",
      question: {
        prompt: "The shipping service gets the same “order placed” event twice. What should it do?",
        options: [
          {
            text: "Find the event's id among those it has handled, and do nothing this time.",
            correct: true,
            explanation:
              "Recording handled ids, ideally in the same transaction as the work they caused, makes a repeat harmless. The order ships once however often the event arrives.",
          },
          {
            text: "Ship it twice, since the queue would not send an event twice by mistake.",
            correct: false,
            explanation:
              "Queues and relays that never lose a message do sometimes repeat one. Consumers that assume otherwise ship duplicate parcels.",
          },
          {
            text: "Reject the event, and ask the relay to stop sending duplicates of it.",
            correct: false,
            explanation:
              "The relay cannot know whether its first publish got through before it crashed. Repeats are the price of never losing an event.",
          },
        ],
      },
    },
    {
      title: "Reading the database's own log",
      body: `Instead of polling an outbox table, some systems read the database's write-ahead log, the record every database keeps of each committed change, and turn each change into an event. This is called [[changeDataCapture|change data capture]]. It needs no extra table and catches every change, including ones made outside the service, but it ties the events to the database's internal format and needs a tool that understands that log.

In an interview, whenever a design writes to a database and also publishes, sends an email or calls another service, ask what happens if it crashes in between. An outbox, or change data capture, is the usual answer.`,
      design: drawing(`
          data db 0,0 Database
          logs log 0.8,0 Write-ahead log
          service reader 1.6,0 Change data capture
          data events 2.4,0 Event stream
          db > log : commits
          log > reader : new ones
          reader > events : events
          note 0,0.8 The service only writes to its own tables, as usual.
        `),
    },
  ],
});
