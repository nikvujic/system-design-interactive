import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const FINDING_THE_FAULT = LessonSchema.parse({
  id: "lesson-96-finding-the-fault",
  title: "Something is wrong: finding it and learning from it",
  level: 7,
  summary:
    "Log lines that can be searched, one id for a whole request, what logs cost and must not contain, helping users before looking for the cause, and what to do the day after.",
  concepts: ["observability", "incidents", "logs", "feature-flags"],
  unlockedComponents: [],
  startingDesign: drawing(`
  user c 0,0.7 Customer
  service s 1.1,0.7 Four services
  logs l 2.3,0.7 200 million lines
  c > s : order 4711
  s > l
`),
  steps: [
    {
      title: "Lines that can be asked",
      body: `A customer writes that their order was never confirmed. Somewhere among 200 million log lines from today is the reason. This is what one service writes: "Could not send, trying later".`,
      question: {
        prompt: "Which line would help most?",
        options: [
          {
            text: 'Fields: time, service, order id 4711, event "email failed", reason "address refused".',
            correct: true,
            explanation:
              "This is a structured log. With fields, one search gives everything about order 4711, and another one counts how many emails were refused today, by reason.",
          },
          {
            text: 'A longer sentence: "Could not send the email to the customer because something went wrong".',
            correct: false,
            explanation:
              "It has more words and still does not say which order or why. No search can find it for this customer.",
          },
          {
            text: "A line for every function that was called, so that nothing about any order can be missing.",
            correct: false,
            explanation: "Then there are 20 billion lines, and none of them names the order either.",
          },
        ],
      },
    },
    {
      title: "One id for the whole way",
      body: `The order went through a gateway, an order service, a queue and an email worker. Each wrote its own lines, at nearly the same time as a thousand other orders.`,
      design: drawing(`
  gateway g 0,0 Gateway
  service o 0.8,0 Order service
  data q 1.6,0 Queue
  service w 2.4,0 Email worker
  g > o
  o > q
  q > w
  note 0.8,0.8 Which lines belong together?
`),
      question: {
        prompt: "How can all lines about one request be found?",
        options: [
          {
            text: "The gateway gives each request an id, which every service passes on and writes down.",
            correct: true,
            explanation:
              "One search for the id shows the whole way in order. [[distributedTrace|Traces]] are built on the same idea. Give the id to the customer in an error message, and support can start from it.",
          },
          {
            text: "By the time: lines about one request are written within the same second or two.",
            correct: false,
            explanation: "A thousand orders share that second, and the machines' clocks differ a little.",
          },
          {
            text: "Each of the services makes an id of its own and writes it into all of its lines.",
            correct: false,
            explanation: "Then there are four ids, and nothing says that they belong together.",
          },
        ],
      },
    },
    {
      title: "What they cost",
      body: `An app gets 5,000 requests a second. Each writes 20 lines of about 500 bytes.`,
      design: drawing(`
  service a 0,0 5,000 requests/s
  logs l 1.5,0 Logs, 30 days
  a > l : 20 lines of 500 bytes
`),
      question: {
        prompt: "How much is that a day, and what is a good way to have less?",
        options: [
          {
            text: "About 4.3 TB. Keep every request that failed or was slow, and 1% of the others.",
            correct: true,
            explanation:
              "5,000 × 20 × 500 bytes are 50 MB a second, times 86,400. Normal requests are all alike, and a sample shows what they look like. Choose by the request's id, so that a request is kept as a whole or not at all, and count everything in metrics, which stay small.",
          },
          {
            text: "About 4.3 TB. Keep only the errors, since nobody reads about what went well.",
            correct: false,
            explanation:
              "Then there is nothing to compare with: what does a request that works look like? Slow ones that succeed would be missing as well.",
          },
          {
            text: "About 50 GB. That is little enough to keep every line of it for a month.",
            correct: false,
            explanation: "That is what comes in in about 17 minutes. A day has 86,400 seconds.",
          },
        ],
      },
    },
    {
      title: "What must not be in them",
      body: `To find a bug in the sign-in, a developer logs each request as a whole. It works, and the line stays in the code.`,
      design: drawing(`
  user u 0,0.7 Sign-in
  service a 1,0.7 App
  logs l 2.2,0.7 Logs, 30 days
  u > a : name, password
  a > l : the whole request
`),
      question: {
        prompt: "What has happened?",
        options: [
          {
            text: "Passwords now lie readable in the logs, for everyone who may search them.",
            correct: true,
            explanation:
              "Logs are read by more people and guarded less than the user database. List the fields that may be logged, and leave out all others: passwords, tokens, card numbers. If it happens, removing the line is not enough: delete the logs, and have the passwords changed.",
          },
          {
            text: "Nothing, since the logs are only ever used by people inside the company.",
            correct: false,
            explanation:
              "Leaks often begin inside, or with one stolen account. A whole month of passwords is a reward for either.",
          },
          {
            text: "The logs get larger, so they cost more and searches in them get slower.",
            correct: false,
            explanation: "They do, and that is the smallest of the problems.",
          },
        ],
      },
    },
    {
      title: "Help first",
      body: `At 02:45 a new version went out. At 02:50 the error rate rose from 0.1% to 8%. At 03:00 the alert wakes you.`,
      design: drawing(`
  service v 0,0 02:45 new version
  service e 1.2,0 02:50 errors at 8%
  user y 2.4,0 03:00 you
  v > e
  e > y : alert
`),
      question: {
        prompt: "What do you do first?",
        options: [
          {
            text: "Go back to the version before, then look for the cause.",
            correct: true,
            explanation:
              "Something changed five minutes before the trouble, and undoing it is quick and safe. The logs and the traces are still there in the morning. The first question in an outage is not why, but what brings the service back soonest: going back, switching something off, adding servers, moving traffic away.",
          },
          {
            text: "Read the code of the new version until the bug is found.",
            correct: false,
            explanation:
              "Every minute of it fails 8% of all requests. The search can go on once nobody suffers from it.",
          },
          {
            text: "Wait a while, to see whether it goes away.",
            correct: false,
            explanation: "Trouble that begins right after a release rarely does.",
          },
        ],
      },
    },
    {
      title: "Off with a switch",
      body: `A new checkout is built into the app behind a [[featureFlag|feature flag]]: a setting, read while the app runs, that says who gets the new one. It is on for 5% of the customers when payments begin to fail.`,
      design: drawing(`
  user a 0,0 95% of customers
  user b 0,1.4 5% of customers
  service o 1.3,0 Old checkout
  service n 1.3,1.4 New checkout
  a > o : flag off
  b > n : flag on
`),
      question: {
        prompt: "What does the flag change, compared with going back to an old version?",
        options: [
          {
            text: "The new checkout is off within seconds, and the rest of the version stays.",
            correct: true,
            explanation:
              "Putting code on the servers and letting customers use it become two separate steps. The price is that both ways exist in the code and need testing. So remove a flag once its feature is on for everyone: old flags pile up, and some day someone turns the wrong one.",
          },
          {
            text: "Nothing: both take the same time, since each has to reach every server.",
            correct: false,
            explanation:
              "Going back replaces the app on every server, and takes the other changes of that release away with it.",
          },
          {
            text: "The payments that failed go through after all, on the old checkout.",
            correct: false,
            explanation: "What failed has failed. The switch stops more from failing.",
          },
        ],
      },
    },
    {
      title: "Where the time went",
      body: `An outage, afterwards: 14:00 the first errors. 14:40 the first alert. 14:50 the cause is known. 14:55 all is well again.`,
      design: drawing(`
  service a 0,0 14:00 first errors
  service b 0.8,0 14:40 alert
  service c 1.6,0 14:50 cause known
  service d 2.4,0 14:55 all is well
  a > b
  b > c
  c > d
`),
      question: {
        prompt: "What would have shortened it most?",
        options: [
          {
            text: "Noticing it sooner: 40 of the 55 minutes passed before anyone knew.",
            correct: true,
            explanation:
              "Find out why no alert came. Perhaps it watched the processors, which were calm, and not the customers' errors. Splitting an outage into noticing, understanding and repairing shows where work pays off.",
          },
          {
            text: "A quicker repair, since that is the part that ended the outage.",
            correct: false,
            explanation: "The repair took 5 minutes. Halving it saves two and a half.",
          },
          {
            text: "Better tools for finding the cause, so that no time is lost on it.",
            correct: false,
            explanation: "That took 10 minutes. It is worth improving, after the 40.",
          },
        ],
      },
    },
    {
      title: "The day after",
      body: `An engineer wanted to delete the data of a test system. The command ran against the real one, since both windows looked alike. The next day, the team writes a [[postmortem]]: what happened, how it was noticed, what helped, and what will change.`,
      design: drawing(`
  user e 0,0.7 An engineer
  data t 1.4,0 Test database
  data p 1.4,1.4 Real database
  e > t : meant
  e > p : done
`),
      question: {
        prompt: 'Which entry under "what will change" helps most?',
        options: [
          {
            text: "Deleting on the real system needs a second person, and everyday accounts cannot do it at all.",
            correct: true,
            explanation:
              "The next tired person will make the same mistake, unless the system makes it hard. That is why such a report does not look for someone to blame: people who fear blame leave things out, and then nobody learns how it really happened.",
          },
          {
            text: "The engineer checks the window twice and will be more careful before any deletion.",
            correct: false,
            explanation: "They already meant to be. It also protects from one person only, for a few weeks.",
          },
          {
            text: "Everyone reads the instructions for deleting data again and confirms having done so.",
            correct: false,
            explanation: "Instructions are forgotten by the next year. A limit in the system is still there.",
          },
        ],
      },
    },
  ],
});
