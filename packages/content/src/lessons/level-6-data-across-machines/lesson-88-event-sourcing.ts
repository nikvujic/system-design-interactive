import { LessonSchema } from "@sdi/schema";
import { design } from "../designs";
import { drawing } from "../drawing";

export const EVENT_SOURCING = LessonSchema.parse({
  id: "lesson-88-event-sourcing",
  title: "Event sourcing and separate read models",
  level: 6,
  summary:
    "Storing what happened instead of how things stand: views made from events, deciding when two things happen at once, replaying, mistakes and deletions, and when a plain table is the better choice.",
  concepts: ["event-sourcing", "cqrs", "event-log", "consistency", "schema-changes", "privacy"],
  unlockedComponents: [],
  startingDesign: design([], []),
  steps: [
    {
      title: "What a row forgets",
      body: `A table usually holds how things stand: this account has $70. Every change overwrites the value before it. With [[eventSourcing|event sourcing]] the application stores what happened instead, one event after another: $100 deposited, $30 withdrawn. How things stand is worked out by adding the events up.

In the diagram, add a few events, then press "balance here" on an earlier one.`,
      widget: "eventSourcing",
      question: {
        prompt:
          "A customer says their balance was wrong last Tuesday. What can the events tell that the row cannot?",
        options: [
          {
            text: "What the balance was on Tuesday, and which changes led to it.",
            correct: true,
            explanation:
              "The row only knows today. The events hold the whole story, so any moment can be worked out again. This is why banks and accountants have written entries, not totals, for centuries.",
          },
          {
            text: "What the balance is now, in case the row has it wrong.",
            correct: false,
            explanation: "Both know the balance now. The events add how it came about.",
          },
          {
            text: "Nothing more, since the row is in the backup of every night.",
            correct: false,
            explanation:
              "A backup shows the balance at midnight. It says nothing about what happened on Tuesday at noon, or why.",
          },
        ],
      },
    },
    {
      title: "Views for reading",
      body: `Events answer "what happened to this account" well, and "which accounts are below zero" badly: that would mean adding up every account. So a separate program reads the events and keeps tables made for the questions people ask, called views or read models. Writing and reading then use different data, a split known as [[cqrs|CQRS]].

In the diagram, withdraw some money and look at the page's view before you update it.`,
      widget: "eventSourcing",
      question: {
        prompt:
          "A customer withdraws $80, and the next page still shows the old balance. Why, and what helps?",
        options: [
          {
            text: "The view is behind. Show the result from the write itself, or wait for the view.",
            correct: true,
            explanation:
              "The view follows the events, usually by milliseconds, sometimes by much more. It is the same trouble as with a [[readReplica|read replica]] that is behind, with the same cures. For other people's pages the short delay rarely matters.",
          },
          {
            text: "The withdrawal failed without an error. Ask the customer to try it once more.",
            correct: false,
            explanation: "It went through. Trying again would withdraw another $80.",
          },
          {
            text: "The view is broken. Delete it, and make it again from all of the events.",
            correct: false,
            explanation: "It is only behind. The next update brings it up to date.",
          },
        ],
      },
    },
    {
      title: "Deciding what may happen",
      body: `Before a withdrawal is stored, something must check that there is enough money. In the diagram, bring the view up to date, then withdraw $80 twice without updating it: the second one is refused although the view still shows enough.`,
      widget: "eventSourcing",
      question: {
        prompt:
          "Two withdrawals of $80 reach two servers at the same moment. Both add up the events, 1 to 5, and find $100. What keeps both from being stored?",
        options: [
          {
            text: "Each says that its event is to be number 6, and the store takes only one number 6 per account.",
            correct: true,
            explanation:
              "The second is refused, adds up the events again, now with the first withdrawal, and finds too little. It is a version check, as against any [[lostUpdate|lost update]], and it needs no lock. Accounts do not get in each other's way, because each has its own numbers.",
          },
          {
            text: "Nothing has to: events are only ever added, so two of them cannot conflict.",
            correct: false,
            explanation:
              "The two events do not overwrite each other, but together they take $160 from an account with $100. Adding is safe for the data, not for the rule.",
          },
          {
            text: "The view, in which each of the servers checks the balance before a withdrawal.",
            correct: false,
            explanation:
              "The view may be behind, and shows $100 to both. Decisions have to be made from the events.",
          },
        ],
      },
    },
    {
      title: "Long histories",
      body: `Most accounts have a few hundred events, which add up in a millisecond. A large company's account gets 20,000 a day. Say reading and adding up a million events takes a second.`,
      design: drawing(`
          data events 0,0 20,000 events a day
          service sum 1.2,0 Adds them all up
          data balance 2.2,0 Balance
          events > sum : from the very first
          sum > balance
          note 0,0.9 Day 1: 20,000. Day 2: 40,000. Day 3: 60,000. And so on for a year.
          note 1.2,0.9 Reads and adds up a million events in a second.
        `),
      question: {
        prompt: "After a year, how long does it take to add up that account, and what helps?",
        options: [
          {
            text: "About 7 seconds. Store the balance now and then, and add only what came after.",
            correct: true,
            explanation:
              "20,000 × 365 is 7.3 million events. Such a stored balance is called a **snapshot**. It is only a shortcut: it can be thrown away and made again, and the events stay the truth. Starting a new account period each year, with the old balance as its first event, works too.",
          },
          {
            text: "About 7 seconds. Delete events older than a month, which nobody needs any more.",
            correct: false,
            explanation:
              "Then the balance can no longer be worked out, and the history is gone, which was the reason to keep events.",
          },
          {
            text: "About 20 milliseconds, as for a day of events, so there is nothing to improve.",
            correct: false,
            explanation: "That is one day's events. The balance depends on all of them.",
          },
        ],
      },
    },
    {
      title: "Playing it again",
      body: `Someone asks for a page nobody had thought of: how much each customer has withdrawn in all. The events have held the answer from the start. Write a new view and let it read them from the first one on. In the diagram, empty the view and update it.`,
      widget: "eventSourcing",
      question: {
        prompt:
          "One of the programs that read the events sends an email for every withdrawal. What happens when it reads them all again?",
        options: [
          {
            text: "Every customer gets all those emails again, unless a replay leaves them out.",
            correct: true,
            explanation:
              "Making a table again is harmless, because it ends up the same. An email, a payment or a call to another company is not. Keep them in readers of their own that are never replayed, and that remember which events they have handled.",
          },
          {
            text: "Nothing, since the emails were already sent and the events carry a note of it.",
            correct: false,
            explanation:
              "The events do not know that. For the program, a replayed event looks like a new one.",
          },
          {
            text: "The withdrawals are made a second time, and the emails tell customers about it.",
            correct: false,
            explanation:
              "The events say what has happened. Reading them does not make it happen again; what the reader does with them may.",
          },
        ],
      },
    },
    {
      title: "Events cannot be changed",
      body: `A bug stored a deposit of $500 as $50. In a table one would correct the row. But other programs have already read this event, and changing history quietly would leave them with something that nobody can explain.`,
      design: drawing(`
          data e1 0,0 Event 811: +$20
          data e2 1,0 Event 812: +$50
          data e3 2,0 Event 813: -$30
          e1 > e2
          e2 > e3
          service report 1,1.6 Monthly report
          service mail 2,1.6 Email to the customer
          note 1,-1 This deposit was $500. A bug stored $50.
          note 0,1.3 These two have already read event 812 and acted on it.
          area Other programs : report mail
        `),
      question: {
        prompt: "How is it put right?",
        options: [
          {
            text: "With another event, a correction of $450 that refers to the wrong one.",
            correct: true,
            explanation:
              "Every reader gets the correction the same way as any event, and the history shows both the mistake and its repair. In the same way, old events keep their old form when the format changes: the code that reads them has to understand every version there ever was.",
          },
          {
            text: "By editing the wrong event, and making all of the views again.",
            correct: false,
            explanation:
              "It can be done for your own views. Emails that were sent, reports that were printed and other systems that read the event still have the old number, and nothing shows why they differ.",
          },
          {
            text: "By changing the balance in the view, which is what everyone reads.",
            correct: false,
            explanation: "The next time the view is made again, the mistake is back.",
          },
        ],
      },
    },
    {
      title: "The right to be forgotten",
      body: `A customer closes their account and asks for their personal data to be deleted, which the law in many countries lets them do. Their name and address are in events that are never to be changed, and in backups.`,
      design: drawing(`
          data e1 0,0 Account opened
          data e2 1.2,0 Address changed
          data e3 2.4,0 Deposit of $40
          e1 > e2
          e2 > e3
          note 0,0.7 Name: Ana Petrović. Address: Main Street 5.
          note 1.2,0.7 New address: River Street 12.
          files backup 2.4,1.4 Backups of all events
        `),
      question: {
        prompt: "Which way lets the events stay and the personal data go?",
        options: [
          {
            text: "Keep it out of the events, or encrypt it with a key per customer and delete the key.",
            correct: true,
            explanation:
              "An event can hold a customer number that leads to a row which can be deleted. Or without the key, the name in the event becomes unreadable everywhere at once, backups included. Either way it has to be planned before the first event is stored. What the law asks for exactly is a question for a lawyer.",
          },
          {
            text: "Leave the data out of all of the views, so that nobody can see it any more.",
            correct: false,
            explanation: "It is still stored, and anyone who reads the events finds it.",
          },
          {
            text: "None: events are never changed, and the law makes an exception for such logs.",
            correct: false,
            explanation:
              "That rule is one of the design, and the law comes first. It is why the design must have an answer.",
          },
        ],
      },
    },
    {
      title: "When not to",
      body: `Event sourcing brings a full history, new views at any time and clear rules for conflicts. It also brings views that are behind, readers that must understand years of old events, and a way of working that everybody on the team has to learn.`,
      design: drawing(`
          user staff 0,0.6 Staff
          service site 1,0.6 Room booking site
          data t 2,0 Rooms and bookings
          staff > site : 200 bookings a day
          site > t
          note 2,1.1 Moved from 10:00 to 11:00. Who did that?
        `),
      question: {
        prompt:
          "A team builds a site for booking meeting rooms and wants to know who changed a booking. What suits it?",
        options: [
          {
            text: "Ordinary tables, and a second table where each change is noted in the same transaction.",
            correct: true,
            explanation:
              "That answers the question for a small part of the effort. Separate read models are not tied to event sourcing either: a [[searchIndex|search index]] or a [[summaryTable|summary table]] fed from ordinary tables is one. Keep event sourcing for the parts where the history is the business, such as money, stock or insurance claims.",
          },
          {
            text: "Event sourcing for the whole site, since the question is about history.",
            correct: false,
            explanation:
              "Every form and list would pay for it. It is rarely right for a whole system, and moving away from it later is hard.",
          },
          {
            text: "Ordinary tables, and the nightly backups to look up what has changed.",
            correct: false,
            explanation:
              "Backups miss whatever changed twice in a day, and do not say who did it. Nobody wants to restore one to answer a question.",
          },
        ],
      },
    },
  ],
});
