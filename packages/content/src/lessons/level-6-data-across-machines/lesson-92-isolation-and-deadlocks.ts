import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const ISOLATION_AND_DEADLOCKS = LessonSchema.parse({
  id: "lesson-92-isolation-and-deadlocks",
  title: "Transactions that meet each other",
  level: 6,
  summary:
    "What a transaction promises, what it can see of the others, two that are each right and wrong together, and two that wait for each other forever.",
  concepts: ["transactions", "isolation", "deadlocks"],
  unlockedComponents: [],
  startingDesign: drawing(`
  service s 0,0.7 Transfer of $100
  data a 1.4,0 Ana: 300, then 200
  data b 1.4,1.4 Ben: 50, then 150
  s > a : first change
  s > b : second change
  note 0,1.5 The power fails after the first change.
`),
  steps: [
    {
      title: "All or nothing",
      body: `Moving $100 from one account to another takes two changes: 100 less here, 100 more there. A [[transaction]] promises that both happen or neither, even if the machine stops in between. And once the database has answered "saved", the change is there after a restart too.`,
      question: {
        prompt: "How can the database know after the restart that Ana's change must not stay?",
        options: [
          {
            text: "Changes are first noted in a log, which has no note that this one was finished.",
            correct: true,
            explanation:
              'This is the write-ahead log. After a restart, the database repeats what belongs to finished transactions and takes back the rest. The answer "saved" is only given once the final note is on the disk.',
          },
          {
            text: "It compares the sum of all accounts with the sum that it had before the restart.",
            correct: false,
            explanation:
              "It does not know that sums should stay the same. That rule exists only in the heads of the people who wrote the app.",
          },
          {
            text: "Ben's row is still locked, which shows that something was in the middle of it.",
            correct: false,
            explanation:
              "Locks live in memory and are gone after a restart. Only what was written to the disk can tell.",
          },
        ],
      },
    },
    {
      title: "A report in the middle",
      body: `Ana and Ben have $100 each. A report adds up all accounts, one after another, while $50 move from Ben to Ana. It reads Ben before the transfer and Ana after it.`,
      design: drawing(`
  service r 0,0.7 Report: the sum
  data b 1.4,0 Ben: 100, later 50
  data a 1.4,1.4 Ana: 100, later 150
  r > b : 1. before the transfer
  r > a : 2. after the transfer
`),
      question: {
        prompt:
          "The report says $250, though there were never more than $200. It only ever read finished changes. What does it need?",
        options: [
          {
            text: "To see everything as it was at one moment, the moment it started.",
            correct: true,
            explanation:
              'This is a snapshot, and the level that gives it is called [[snapshotIsolation|snapshot isolation]] (some databases say "repeatable read"). At "read committed", a common default, each query sees whatever is finished when that query starts, so two queries can see two different moments.',
          },
          {
            text: "To read only changes that are finished, and never one in the middle.",
            correct: false,
            explanation: "It did. Both numbers were correct, only not at the same time.",
          },
          {
            text: "To run faster, so that no transfer can happen in between.",
            correct: false,
            explanation:
              "That makes the mix-up rarer. With millions of accounts and constant transfers, it would still happen every time.",
          },
        ],
      },
    },
    {
      title: "Old versions",
      body: `To give each reader its moment, many databases never overwrite a row. A change writes a new version, and the old one stays for as long as somebody may still need it. So readers do not wait for writers, and writers do not wait for readers.`,
      design: drawing(`
  service r 0,0 Report, since 9:00
  service n 0,1.4 A new query, 15:00
  data v1 1.5,0 Version of 8:55
  data v2 1.5,0.7 Version of 11:20
  data v3 1.5,1.4 Version of 14:59
  r > v1 : sees
  n > v3 : sees
`),
      question: {
        prompt:
          "Someone opens a transaction at 9:00 for a report and forgets to close it. What does the database do all day?",
        options: [
          {
            text: "It keeps every old version since 9:00, so tables grow and queries get slower.",
            correct: true,
            explanation:
              "Nobody else needs those versions, but the open transaction might ask for them. Close transactions soon, set a limit on how long one may stay open, and run long reports on a copy.",
          },
          {
            text: "It stops all writes to the tables it has read until the transaction is closed.",
            correct: false,
            explanation:
              "Writers do not wait for readers here. Everything seems fine, which is why it takes hours to notice.",
          },
          {
            text: "Nothing, since the transaction only waits and has no more work to do.",
            correct: false,
            explanation: "It does none, but its moment has to be kept alive.",
          },
        ],
      },
    },
    {
      title: "Each right, together wrong",
      body: `A company has two payment cards with a shared limit of $1,000 a day. For each payment, a transaction adds up today's payments, checks the limit, and adds a row. Two payments of $600 arrive at the same moment. Both work on a snapshot.`,
      design: drawing(`
  service a 0,0 Card 1 pays $600
  service b 0,1.4 Card 2 pays $600
  data t 1.6,0.7 Payments today: none
  a > t : adds up: 0
  b > t : adds up: 0
`),
      question: {
        prompt: "Do both go through?",
        options: [
          {
            text: "Yes: each sees no payments, each adds its own row, and no row is changed twice.",
            correct: true,
            explanation:
              'This is **write skew**: the rule covers rows that the two do not share, so there is no conflict to notice. At the level "serializable", the database would stop one of them. Or let both change one row, such as the company\'s total for the day: then one has to wait for the other.',
          },
          {
            text: "No: a snapshot prevents that one change overwrites the other.",
            correct: false,
            explanation: "Nothing is lost here. Both rows are stored, and together they break the rule.",
          },
          {
            text: "No: the second one sees the first one's row and stops at the limit.",
            correct: false,
            explanation: "Its snapshot is from before that row was finished.",
          },
        ],
      },
    },
    {
      title: "Waiting for each other",
      body: `To be safe, a transfer locks both accounts before it changes them. In the diagram, transfer X moves money from account 1 to account 2, and transfer Y from 2 to 1. Each first locks the account it takes money from. Step through it.`,
      widget: "deadlock",
      question: {
        prompt: "Neither transfer does anything wrong. Why do they get stuck?",
        options: [
          {
            text: "Each holds the lock that the other needs next, and gives it up only at its end.",
            correct: true,
            explanation:
              "This is a [[deadlock]]. Waiting longer does not help, since each waits for the other. The database notices the circle and ends one of the two, which frees its lock.",
          },
          {
            text: "The accounts have too little money, so each waits for the other's to come in.",
            correct: false,
            explanation: "The amounts play no part. The same happens with full accounts.",
          },
          {
            text: "Two transactions may not lock rows of the same table at the same time.",
            correct: false,
            explanation: "They do so all the time. Here they want the same two rows in opposite order.",
          },
        ],
      },
    },
    {
      title: "One order for all",
      body: `In the diagram, choose "Lower account number first". Both transfers now lock account 1 before account 2, whichever way the money goes.`,
      widget: "deadlock",
      question: {
        prompt:
          "The app has many kinds of transactions, and a deadlock still happens now and then. What should the app do with the one that was ended?",
        options: [
          {
            text: "Run the whole transaction again, from its first read.",
            correct: true,
            explanation:
              "Nothing of it was stored, so it is safe to repeat, and the other one is done by then. Reading again matters: the balances may have changed. A fixed order and short transactions keep such cases rare.",
          },
          {
            text: "Repeat only the last statement, the one that failed.",
            correct: false,
            explanation:
              "The transaction is gone, with everything it had done and all its locks. There is nothing left for the statement to belong to.",
          },
          {
            text: "Tell the user that the transfer is not possible.",
            correct: false,
            explanation: "It is possible, a moment later. The user should not have to know about it.",
          },
        ],
      },
    },
    {
      title: "How strict?",
      body: `The strictest level makes transactions behave as if they ran one after another. The database pays for it by making some wait and ending others.`,
      design: drawing(`
  data a 0,0 Read committed
  data b 1.2,0 Snapshot
  data c 2.4,0 Serializable
  a > b : stricter
  b > c : stricter
  note 0,0.7 Each query sees what is finished by then.
  note 1.2,0.7 The transaction sees one moment.
  note 2.4,0.7 As if one ran after another.
`),
      question: {
        prompt: "What is a sensible choice for a shop?",
        options: [
          {
            text: "The usual level, and the strictest one only where a rule covers several rows.",
            correct: true,
            explanation:
              "Most transactions touch one order or one cart and are safe that way. The few that check a rule across rows get the strict level, and code that runs them again when they are ended. Look up what the levels of your database really promise: the same name can mean different things.",
          },
          {
            text: "The strictest level everywhere, so that nobody ever has to think about it.",
            correct: false,
            explanation:
              "It is a fair start for a small app, and some databases make it cheap. In a busy one, popular rows cause many ended transactions, and every one of them has to be repeated.",
          },
          {
            text: "The weakest level everywhere, since it is the fastest and problems are rare.",
            correct: false,
            explanation:
              "Then the shared limit above breaks without an error, and nobody knows why the numbers are off.",
          },
        ],
      },
    },
  ],
});
